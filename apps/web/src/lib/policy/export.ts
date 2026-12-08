import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { toCsv } from "../csv";

/**
 * Owner self-service export of policy-workflow data (closure order §5, RISK-059).
 *
 * The export contains only what CrawlPact still retains for the calling account:
 * - saved scenarios;
 * - approved baselines, active and retained prior versions, with their verifications;
 * - Fix Pack metadata.
 *
 * Nothing is reconstructed. A purged or never-stored source is reported as such, not
 * re-derived. Share tokens and token hashes are never included; only share status
 * counts are. Other accounts' rows are excluded at the query level: every query filters
 * on the caller's user ID, and baselines additionally on owned, non-deleted domains.
 * The export never charges scenario or scan quota.
 */

export const POLICY_EXPORT_SCHEMA = "crawlpact.policy-export.v1";
/** The largest plan's saved-scenario limit (Agency: 500). */
export const EXPORT_MAX_SCENARIOS = 500;
/** 100 domains (Agency) × (1 active + 10 prior versions). */
export const EXPORT_MAX_BASELINE_VERSIONS = 1_100;
export const EXPORT_MAX_VERIFICATIONS_PER_BASELINE = 200;
export const EXPORT_MAX_FIX_PACKS = 1_000;

type ScenarioSourceKind = "pasted" | "scan_snapshot" | "illustration";

function currentInputLabel(kind: ScenarioSourceKind): string {
  if (kind === "pasted") return "user_supplied";
  if (kind === "scan_snapshot") return "live_observed";
  return "illustration";
}

function parseJson(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { unparseable: true };
  }
}

function hostnameOf(canonicalOrigin: string | null, displayName: string | null): string | null {
  if (canonicalOrigin) {
    try {
      return new URL(canonicalOrigin).host;
    } catch {
      // fall through to the display name
    }
  }
  return displayName;
}

export type PolicyExport = {
  schema: typeof POLICY_EXPORT_SCHEMA;
  generatedAt: string;
  account: { planId: string };
  notes: string[];
  scenarios: Array<{
    name: string;
    domain: string | null;
    preset: string;
    sourceKind: ScenarioSourceKind;
    labels: { current: string; candidate: "simulated" };
    currentState: "retained" | "not_retained";
    currentText: string | null;
    currentHash: string | null;
    candidateText: string;
    candidateHash: string;
    candidateHeader: string | null;
    paths: unknown;
    registryVersion: string | null;
    rulesetVersion: string | null;
    inputHash: string;
    summary: unknown;
    shares: { active: number; revoked: number; expired: number };
    createdAt: string;
    updatedAt: string;
  }>;
  scenariosTruncated: boolean;
  baselines: Array<{
    domain: string | null;
    version: number;
    status: string;
    preset: string;
    paths: unknown;
    expectations: unknown;
    referenceKind: string;
    referenceRobotsHash: string | null;
    registryVersion: string | null;
    rulesetVersion: string | null;
    approvedAt: string;
    approvalReason: string | null;
    sourceStatus: "retained" | "purged";
    supersededAt: string | null;
    createdAt: string;
    verifications: Array<{
      trigger: string;
      outcome: string;
      observedRobotsHash: string | null;
      registryVersion: string | null;
      rulesetVersion: string | null;
      details: unknown;
      createdAt: string;
    }>;
    verificationsTruncated: boolean;
  }>;
  baselinesTruncated: boolean;
  fixPacks: Array<{
    domain: string | null;
    version: number;
    state: string;
    preset: string;
    sourceHash: string | null;
    registryVersion: string | null;
    rulesetVersion: string | null;
    createdAt: string;
  }>;
  fixPacksTruncated: boolean;
};

async function versionLabels(db: Database) {
  const [registry, rulesets] = await Promise.all([
    db
      .select({ id: schema.registryVersions.id, label: schema.registryVersions.versionLabel })
      .from(schema.registryVersions),
    db
      .select({ id: schema.rulesetVersions.id, label: schema.rulesetVersions.versionLabel })
      .from(schema.rulesetVersions),
  ]);
  const registryLabels = new Map(registry.map((r) => [r.id, r.label]));
  const rulesetLabels = new Map(rulesets.map((r) => [r.id, r.label]));
  return {
    registry: (id: string | null) => (id ? (registryLabels.get(id) ?? id) : null),
    ruleset: (id: string | null) => (id ? (rulesetLabels.get(id) ?? id) : null),
  };
}

export async function buildPolicyExport(
  db: Database,
  user: { id: string; planId: string },
  now: Date = new Date(),
): Promise<PolicyExport> {
  const labels = await versionLabels(db);
  const nowMs = now.getTime();

  // ── Scenarios (per account) ──────────────────────────────────────────────
  const scenarioRows = await db
    .select({
      id: schema.policyScenarios.id,
      name: schema.policyScenarios.name,
      preset: schema.policyScenarios.preset,
      sourceKind: schema.policyScenarios.sourceKind,
      currentText: schema.policyScenarios.currentText,
      currentHash: schema.policyScenarios.currentHash,
      candidateText: schema.policyScenarios.candidateText,
      candidateHash: schema.policyScenarios.candidateHash,
      candidateHeader: schema.policyScenarios.candidateHeader,
      pathsJson: schema.policyScenarios.pathsJson,
      registryVersionId: schema.policyScenarios.registryVersionId,
      rulesetVersionId: schema.policyScenarios.rulesetVersionId,
      inputHash: schema.policyScenarios.inputHash,
      summaryJson: schema.policyScenarios.summaryJson,
      createdAt: schema.policyScenarios.createdAt,
      updatedAt: schema.policyScenarios.updatedAt,
      domainOrigin: schema.domains.canonicalOrigin,
      domainName: schema.domains.displayName,
      domainOwner: schema.domains.ownerUserId,
      domainDeletedAt: schema.domains.deletedAt,
    })
    .from(schema.policyScenarios)
    .leftJoin(schema.domains, eq(schema.policyScenarios.domainId, schema.domains.id))
    .where(eq(schema.policyScenarios.userId, user.id))
    .orderBy(desc(schema.policyScenarios.createdAt))
    .limit(EXPORT_MAX_SCENARIOS + 1);
  const scenariosTruncated = scenarioRows.length > EXPORT_MAX_SCENARIOS;
  const scenarios = scenarioRows.slice(0, EXPORT_MAX_SCENARIOS);

  const shareRows = await db
    .select({
      scenarioId: schema.scenarioShares.scenarioId,
      revokedAt: schema.scenarioShares.revokedAt,
      expiresAt: schema.scenarioShares.expiresAt,
    })
    .from(schema.scenarioShares)
    .where(eq(schema.scenarioShares.userId, user.id));
  const shareCounts = new Map<string, { active: number; revoked: number; expired: number }>();
  for (const share of shareRows) {
    const counts = shareCounts.get(share.scenarioId) ?? { active: 0, revoked: 0, expired: 0 };
    if (share.revokedAt) counts.revoked += 1;
    else if (new Date(share.expiresAt).getTime() <= nowMs) counts.expired += 1;
    else counts.active += 1;
    shareCounts.set(share.scenarioId, counts);
  }

  // A domain hostname is shown only while the domain is still the caller's own and not
  // deleted. A deleted domain's scenario stays exportable, without the hostname.
  const scenarioDomain = (row: (typeof scenarios)[number]) =>
    row.domainOwner === user.id && !row.domainDeletedAt
      ? hostnameOf(row.domainOrigin, row.domainName)
      : null;

  // ── Baselines (owned, non-deleted domains) ───────────────────────────────
  const baselineRows = await db
    .select({
      id: schema.policyBaselines.id,
      version: schema.policyBaselines.version,
      status: schema.policyBaselines.status,
      preset: schema.policyBaselines.preset,
      pathsJson: schema.policyBaselines.pathsJson,
      expectationsJson: schema.policyBaselines.expectationsJson,
      referenceKind: schema.policyBaselines.referenceKind,
      referenceRobotsHash: schema.policyBaselines.referenceRobotsHash,
      registryVersionId: schema.policyBaselines.registryVersionId,
      rulesetVersionId: schema.policyBaselines.rulesetVersionId,
      approvedAt: schema.policyBaselines.approvedAt,
      approvalReason: schema.policyBaselines.approvalReason,
      payloadPruned: schema.policyBaselines.payloadPruned,
      supersededAt: schema.policyBaselines.supersededAt,
      createdAt: schema.policyBaselines.createdAt,
      domainOrigin: schema.domains.canonicalOrigin,
      domainName: schema.domains.displayName,
    })
    .from(schema.policyBaselines)
    .innerJoin(schema.domains, eq(schema.policyBaselines.domainId, schema.domains.id))
    .where(
      and(
        eq(schema.policyBaselines.userId, user.id),
        eq(schema.domains.ownerUserId, user.id),
        isNull(schema.domains.deletedAt),
      ),
    )
    .orderBy(schema.domains.displayName, desc(schema.policyBaselines.version))
    .limit(EXPORT_MAX_BASELINE_VERSIONS + 1);
  const baselinesTruncated = baselineRows.length > EXPORT_MAX_BASELINE_VERSIONS;
  const baselines = baselineRows.slice(0, EXPORT_MAX_BASELINE_VERSIONS);

  // One windowed query for the latest N+1 verifications of every exported baseline,
  // instead of one query per baseline (bounded D1 work).
  const verificationsByBaseline = new Map<
    string,
    Array<{
      trigger: string;
      outcome: string;
      observed_robots_hash: string | null;
      registry_version_id: string | null;
      ruleset_version_id: string | null;
      details_json: string;
      created_at: string;
    }>
  >();
  if (baselines.length > 0) {
    const rows = await db.all<{
      baseline_id: string;
      trigger: string;
      outcome: string;
      observed_robots_hash: string | null;
      registry_version_id: string | null;
      ruleset_version_id: string | null;
      details_json: string;
      created_at: string;
    }>(sql`
      SELECT baseline_id, trigger, outcome, observed_robots_hash, registry_version_id,
        ruleset_version_id, details_json, created_at FROM (
        SELECT v.baseline_id, v.trigger, v.outcome, v.observed_robots_hash, v.registry_version_id,
          v.ruleset_version_id, v.details_json, v.created_at,
          ROW_NUMBER() OVER (PARTITION BY v.baseline_id ORDER BY v.created_at DESC, v.id DESC) AS rn
        FROM baseline_verifications v
        INNER JOIN policy_baselines b ON b.id = v.baseline_id
        INNER JOIN domains d ON d.id = v.domain_id
        WHERE b.user_id = ${user.id} AND d.owner_user_id = ${user.id} AND d.deleted_at IS NULL
      ) WHERE rn <= ${EXPORT_MAX_VERIFICATIONS_PER_BASELINE + 1}
      ORDER BY baseline_id, created_at DESC
    `);
    for (const row of rows) {
      const list = verificationsByBaseline.get(row.baseline_id) ?? [];
      list.push(row);
      verificationsByBaseline.set(row.baseline_id, list);
    }
  }

  // ── Fix Pack metadata (no pack text) ─────────────────────────────────────
  const fixPackRows = await db
    .select({
      version: schema.policyFixPacks.version,
      state: schema.policyFixPacks.state,
      preset: schema.policyFixPacks.preset,
      sourceHash: schema.policyFixPacks.sourceHash,
      registryVersionId: schema.policyFixPacks.registryVersionId,
      rulesetVersionId: schema.policyFixPacks.rulesetVersionId,
      createdAt: schema.policyFixPacks.createdAt,
      domainOrigin: schema.domains.canonicalOrigin,
      domainName: schema.domains.displayName,
      domainOwner: schema.domains.ownerUserId,
      domainDeletedAt: schema.domains.deletedAt,
    })
    .from(schema.policyFixPacks)
    .leftJoin(schema.domains, eq(schema.policyFixPacks.domainId, schema.domains.id))
    .where(eq(schema.policyFixPacks.userId, user.id))
    .orderBy(desc(schema.policyFixPacks.createdAt))
    .limit(EXPORT_MAX_FIX_PACKS + 1);
  const fixPacksTruncated = fixPackRows.length > EXPORT_MAX_FIX_PACKS;

  return {
    schema: POLICY_EXPORT_SCHEMA,
    generatedAt: now.toISOString(),
    account: { planId: user.planId },
    notes: [
      "Scenario candidate results are simulations. They do not show that any change was deployed.",
      "A baseline records the intent you approved. CrawlPact has not changed your site's configuration.",
      "Only data CrawlPact still retains is included. Purged sources are reported, not reconstructed.",
      "Share links are not included; only the number of active, revoked and expired shares.",
    ],
    scenarios: scenarios.map((row) => ({
      name: row.name,
      domain: scenarioDomain(row),
      preset: row.preset,
      sourceKind: row.sourceKind,
      labels: { current: currentInputLabel(row.sourceKind), candidate: "simulated" as const },
      currentState: row.currentText === null ? ("not_retained" as const) : ("retained" as const),
      currentText: row.currentText,
      currentHash: row.currentHash,
      candidateText: row.candidateText,
      candidateHash: row.candidateHash,
      candidateHeader: row.candidateHeader,
      paths: parseJson(row.pathsJson),
      registryVersion: labels.registry(row.registryVersionId),
      rulesetVersion: labels.ruleset(row.rulesetVersionId),
      inputHash: row.inputHash,
      summary: parseJson(row.summaryJson),
      shares: shareCounts.get(row.id) ?? { active: 0, revoked: 0, expired: 0 },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
    scenariosTruncated,
    baselines: baselines.map((row) => {
      const verifications = verificationsByBaseline.get(row.id) ?? [];
      return {
        domain: hostnameOf(row.domainOrigin, row.domainName),
        version: row.version,
        status: row.status,
        preset: row.preset,
        paths: parseJson(row.pathsJson),
        expectations: parseJson(row.expectationsJson),
        referenceKind: row.referenceKind,
        referenceRobotsHash: row.referenceRobotsHash,
        registryVersion: labels.registry(row.registryVersionId),
        rulesetVersion: labels.ruleset(row.rulesetVersionId),
        approvedAt: row.approvedAt,
        approvalReason: row.approvalReason,
        sourceStatus: row.payloadPruned ? ("purged" as const) : ("retained" as const),
        supersededAt: row.supersededAt,
        createdAt: row.createdAt,
        verifications: verifications.slice(0, EXPORT_MAX_VERIFICATIONS_PER_BASELINE).map((v) => ({
          trigger: v.trigger,
          outcome: v.outcome,
          observedRobotsHash: v.observed_robots_hash,
          registryVersion: labels.registry(v.registry_version_id),
          rulesetVersion: labels.ruleset(v.ruleset_version_id),
          details: parseJson(v.details_json),
          createdAt: v.created_at,
        })),
        verificationsTruncated: verifications.length > EXPORT_MAX_VERIFICATIONS_PER_BASELINE,
      };
    }),
    baselinesTruncated,
    fixPacks: fixPackRows.slice(0, EXPORT_MAX_FIX_PACKS).map((row) => ({
      domain:
        row.domainOwner === user.id && !row.domainDeletedAt
          ? hostnameOf(row.domainOrigin, row.domainName)
          : null,
      version: row.version,
      state: row.state,
      preset: row.preset,
      sourceHash: row.sourceHash,
      registryVersion: labels.registry(row.registryVersionId),
      rulesetVersion: labels.ruleset(row.rulesetVersionId),
      createdAt: row.createdAt,
    })),
    fixPacksTruncated,
  };
}

export const POLICY_EXPORT_CSV_HEADERS = [
  "record_type",
  "name",
  "domain",
  "preset",
  "source_kind",
  "current_input_label",
  "candidate_label",
  "version",
  "status",
  "source_status",
  "registry_version",
  "ruleset_version",
  "input_or_reference_hash",
  "paths_count",
  "approved_at",
  "created_at",
  "updated_or_superseded_at",
  "latest_outcome",
  "latest_verified_at",
  "verifications_exported",
];

/**
 * Human-readable CSV summary: one row per scenario and one row per baseline version.
 * Policy text lives only in the JSON export. Every cell goes through `toCsv`, which
 * prefixes formula-trigger characters (=, +, -, @, tab, CR) to stop spreadsheet
 * formula injection.
 */
export function policyExportToCsv(data: PolicyExport): string {
  const count = (value: unknown) => (Array.isArray(value) ? value.length : null);
  const rows: (string | number | null)[][] = [];
  for (const s of data.scenarios) {
    rows.push([
      "scenario",
      s.name,
      s.domain,
      s.preset,
      s.sourceKind,
      s.labels.current,
      s.labels.candidate,
      null,
      s.currentState,
      null,
      s.registryVersion,
      s.rulesetVersion,
      s.inputHash,
      count(s.paths),
      null,
      s.createdAt,
      s.updatedAt,
      null,
      null,
      null,
    ]);
  }
  for (const b of data.baselines) {
    const latest = b.verifications[0] ?? null;
    rows.push([
      "baseline_version",
      null,
      b.domain,
      b.preset,
      b.referenceKind,
      null,
      null,
      b.version,
      b.status,
      b.sourceStatus,
      b.registryVersion,
      b.rulesetVersion,
      b.referenceRobotsHash,
      count(b.paths),
      b.approvedAt,
      b.createdAt,
      b.supersededAt,
      latest?.outcome ?? null,
      latest?.createdAt ?? null,
      b.verifications.length,
    ]);
  }
  return toCsv(POLICY_EXPORT_CSV_HEADERS, rows);
}
