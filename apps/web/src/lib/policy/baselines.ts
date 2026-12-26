import { and, desc, eq, inArray, max } from "drizzle-orm";
import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import {
  BASELINE_APPROVAL_STATEMENT,
  BASELINE_OUTCOME_LABELS,
  buildBaselineExpectations,
  classifyObservation,
  compareBaseline,
  isNotifiableBaselineOutcome,
  sha256Hex,
} from "@crawlpact/policy";
import type {
  BaselineExpectations,
  BaselineObservation,
  BaselineOutcome,
  BaselineVerificationDetails,
  FixPack,
} from "@crawlpact/policy";
import { getBoolConfig } from "../runtime-config";
import { getActiveRegistry } from "../registry-data";
import { getPlan } from "../plan";
import { trackEvent } from "../analytics";
import { createNotificationOnce } from "../notifications";
import { enqueueEvent } from "../readiness/events";
import type { ManualScanOutcome } from "../manual-scan";
import { loadRetainedRobots } from "./scenarios";

export { BASELINE_APPROVAL_STATEMENT };

export type BaselineRow = typeof schema.policyBaselines.$inferSelect;
export type VerificationRow = typeof schema.baselineVerifications.$inferSelect;

export async function getActiveBaseline(
  db: Database,
  domainId: string,
): Promise<BaselineRow | null> {
  const [row] = await db
    .select()
    .from(schema.policyBaselines)
    .where(
      and(
        eq(schema.policyBaselines.domainId, domainId),
        eq(schema.policyBaselines.status, "active"),
      ),
    )
    .limit(1);
  return row ?? null;
}

export type ApproveBaselineInput = {
  userId: string;
  planId: string;
  domain: { id: string; ownerUserId: string };
  reference:
    | { kind: "fix_pack"; id: string }
    | { kind: "scenario"; id: string }
    | { kind: "observed_scan"; id: string };
  paths: string[];
  reason: string | null;
  confirmation: string;
  /** Optimistic concurrency: the active baseline id the user saw (null = none). */
  expectedActiveBaselineId: string | null;
  /** Where archived scan evidence is, for a reference scan picked from old history. */
  history?: R2Bucket;
};

async function referenceText(
  db: Database,
  input: ApproveBaselineInput,
): Promise<{ text: string; scanId: string | null }> {
  const { reference, userId, domain, history } = input;
  if (reference.kind === "fix_pack") {
    const [pack] = await db
      .select()
      .from(schema.policyFixPacks)
      .where(
        and(
          eq(schema.policyFixPacks.id, reference.id),
          eq(schema.policyFixPacks.userId, userId),
          eq(schema.policyFixPacks.domainId, domain.id),
        ),
      )
      .limit(1);
    if (!pack) throw new ApiError("NOT_FOUND", "That Fix Pack does not exist.");
    const parsed = JSON.parse(pack.packJson) as FixPack;
    if (pack.state === "rejected_unsafe") {
      throw new ApiError(
        "BASELINE_APPROVAL_INVALID",
        "A Fix Pack rejected as unsafe cannot become your intended policy.",
      );
    }
    const text = parsed.proposal?.proposedText ?? parsed.proposal?.originalText ?? null;
    if (text === null) {
      throw new ApiError(
        "BASELINE_APPROVAL_INVALID",
        "This Fix Pack has no policy text to approve.",
      );
    }
    return { text, scanId: pack.sourceScanId };
  }
  if (reference.kind === "scenario") {
    const [scenario] = await db
      .select()
      .from(schema.policyScenarios)
      .where(
        and(eq(schema.policyScenarios.id, reference.id), eq(schema.policyScenarios.userId, userId)),
      )
      .limit(1);
    if (!scenario || (scenario.domainId !== null && scenario.domainId !== domain.id)) {
      throw new ApiError("NOT_FOUND", "That scenario does not exist.");
    }
    return { text: scenario.candidateText, scanId: scenario.sourceScanId };
  }
  // observed_scan: the reference must be a scan of this domain with a usable robots.txt.
  const [scan] = await db
    .select({ id: schema.scans.id, domainId: schema.scans.domainId })
    .from(schema.scans)
    .where(eq(schema.scans.id, reference.id))
    .limit(1);
  if (!scan || scan.domainId !== domain.id)
    throw new ApiError("NOT_FOUND", "That scan does not exist.");
  const retained = await loadRetainedRobots(db, scan.id, history);
  if (!retained.usable) {
    throw new ApiError(
      "BASELINE_APPROVAL_INVALID",
      `That scan's robots.txt cannot be approved as intent: ${retained.reason}`,
    );
  }
  return { text: retained.text, scanId: scan.id };
}

/**
 * Records the owner's intended policy. Requires the exact approval
 * statement (the UI shows it next to a required checkbox), a signed-in
 * same-origin session (requireSession at the route) and an explicit
 * reference. Never called by scans, registry updates or jobs.
 */
export async function approveBaseline(db: Database, input: ApproveBaselineInput) {
  if (!(await getBoolConfig(db, "feature_policy_baselines_enabled", true))) {
    throw new ApiError("FEATURE_DISABLED", "Baseline approval is temporarily switched off.");
  }
  if (input.confirmation !== BASELINE_APPROVAL_STATEMENT) {
    throw new ApiError(
      "BASELINE_APPROVAL_INVALID",
      "Approval requires confirming that this records your intended policy and that CrawlPact has not changed or verified your site.",
    );
  }
  if (input.domain.ownerUserId !== input.userId)
    throw new ApiError("NOT_FOUND", "This domain does not exist.");

  const plan = await getPlan(db, input.planId, input.userId);
  const registry = await getActiveRegistry(db);
  if (!registry)
    throw new ApiError("SERVICE_UNAVAILABLE", "No active crawler registry release is configured.");

  const { text, scanId } = await referenceText(db, input);
  let expectations: BaselineExpectations;
  try {
    expectations = buildBaselineExpectations({
      referenceText: text,
      crawlers: registry.crawlers,
      paths: input.paths,
      maxPaths: plan.scenarioPathsPerRun,
      rulesetVersion: registry.rulesetVersionId,
    });
  } catch (error) {
    throw new ApiError(
      "SCENARIO_INPUT_INVALID",
      error instanceof Error ? error.message : "Invalid paths.",
    );
  }

  const current = await getActiveBaseline(db, input.domain.id);
  if ((current?.id ?? null) !== input.expectedActiveBaselineId) {
    throw new ApiError(
      "BASELINE_CONFLICT",
      "The approved baseline changed since you opened this page. Reload and try again.",
    );
  }
  const [versionRow] = await db
    .select({ v: max(schema.policyBaselines.version) })
    .from(schema.policyBaselines)
    .where(eq(schema.policyBaselines.domainId, input.domain.id));
  const version = (versionRow?.v ?? 0) + 1;
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const referenceHash = await sha256Hex(text);
  const reason = input.reason?.trim().slice(0, 500) || null;

  const insertNew = db.insert(schema.policyBaselines).values({
    id,
    domainId: input.domain.id,
    userId: input.userId,
    version,
    status: "active",
    preset: await domainPreset(db, input.domain.id),
    pathsJson: JSON.stringify(expectations.paths),
    expectationsJson: JSON.stringify(expectations),
    referenceKind: input.reference.kind,
    referenceId: input.reference.id,
    referenceScanId: scanId,
    referenceRobotsHash: referenceHash,
    registryVersionId: registry.registryVersionId,
    rulesetVersionId: registry.rulesetVersionId,
    approvedByUserId: input.userId,
    approvedAt: now,
    approvalReason: reason,
    createdAt: now,
  });

  try {
    if (current) {
      const supersede = db
        .update(schema.policyBaselines)
        .set({ status: "superseded", supersededAt: now })
        .where(
          and(
            eq(schema.policyBaselines.id, current.id),
            eq(schema.policyBaselines.status, "active"),
          ),
        );
      const replacementRecord = db.insert(schema.baselineVerifications).values({
        id: crypto.randomUUID(),
        baselineId: id,
        domainId: input.domain.id,
        scanId: null,
        trigger: "baseline_replaced",
        outcome: "user_approved_replacement",
        observedRobotsHash: null,
        registryVersionId: registry.registryVersionId,
        rulesetVersionId: registry.rulesetVersionId,
        detailsJson: JSON.stringify({
          schemaVersion: 1,
          replacedBaselineId: current.id,
          replacedVersion: current.version,
          summary: `You approved version ${version}, replacing version ${current.version}. This records intent only.`,
        }),
        createdAt: now,
      });
      await db.batch([supersede, insertNew, replacementRecord]);
    } else {
      await insertNew;
    }
  } catch (error) {
    if (error instanceof Error && /UNIQUE|constraint/i.test(error.message)) {
      throw new ApiError(
        "BASELINE_CONFLICT",
        "Another approval for this domain finished first. Reload and try again.",
      );
    }
    throw error;
  }

  await pruneBaselineRevisions(db, input.domain.id, plan.baselineRevisionsRetained);
  await trackEvent(db, "baseline_approved", {
    userId: input.userId,
    properties: { plan: plan.id, reference: input.reference.kind, replacement: current !== null },
  });
  return { id, version, approvedAt: now, statement: BASELINE_APPROVAL_STATEMENT };
}

async function domainPreset(db: Database, domainId: string) {
  const [row] = await db
    .select({ preset: schema.domains.preset })
    .from(schema.domains)
    .where(eq(schema.domains.id, domainId))
    .limit(1);
  return row?.preset ?? "maximum_ai_visibility";
}

/**
 * Keeps at most `retained` superseded versions with their expectations. Older
 * versions keep only approval metadata (who/when/why/version) — Free keeps
 * none (0). Never deletes the active baseline.
 */
export async function pruneBaselineRevisions(db: Database, domainId: string, retained: number) {
  const superseded = await db
    .select({ id: schema.policyBaselines.id })
    .from(schema.policyBaselines)
    .where(
      and(
        eq(schema.policyBaselines.domainId, domainId),
        inArray(schema.policyBaselines.status, ["superseded", "retired"]),
        eq(schema.policyBaselines.payloadPruned, false),
      ),
    )
    .orderBy(desc(schema.policyBaselines.version));
  const toPrune = superseded.slice(Math.max(0, retained)).map((row) => row.id);
  if (toPrune.length === 0) return 0;
  await db
    .update(schema.policyBaselines)
    .set({ payloadPruned: true, expectationsJson: "{}", pathsJson: "[]" })
    .where(inArray(schema.policyBaselines.id, toPrune));
  return toPrune.length;
}

function observationFromScan(
  outcome: ManualScanOutcome,
  robotsHash: string | null,
): BaselineObservation {
  const fetch = outcome.auditResult.scanSignals.robotsTxt.fetch;
  const classified = classifyObservation({
    ok: fetch?.ok === true,
    statusCode: fetch?.ok ? fetch.statusCode : null,
    body: fetch?.ok ? fetch.body : null,
    truncated: fetch?.ok ? fetch.truncated : false,
  });
  if (!classified.usable) {
    return {
      kind: "inconclusive",
      reason: classified.reason,
      registryVersion: outcome.registry.registryVersionId,
      rulesetVersion: outcome.registry.rulesetVersionId,
    };
  }
  return {
    kind: "observed",
    robotsText: classified.text,
    statusCode: fetch?.ok ? fetch.statusCode : 0,
    robotsHash: robotsHash ?? "",
    registryCrawlers: outcome.registry.crawlers,
    registryVersion: outcome.registry.registryVersionId,
    rulesetVersion: outcome.registry.rulesetVersionId,
  };
}

/**
 * Compares a just-completed scan of a domain against its active baseline,
 * if any. Called after every manual rescan (including Verify live) and every
 * scheduled monitoring scan. Uses the scan's full in-memory robots.txt body
 * (never the 100,000-character retained snapshot).
 */
export async function verifyActiveBaselineAfterScan(
  db: Database,
  params: {
    domainId: string;
    userId: string;
    planId: string | null;
    trigger: "manual" | "scheduled";
    outcome: ManualScanOutcome;
  },
): Promise<{ verification: VerificationRow; details: BaselineVerificationDetails } | null> {
  if (!(await getBoolConfig(db, "feature_policy_baselines_enabled", true))) return null;
  const baseline = await getActiveBaseline(db, params.domainId);
  if (!baseline) return null;

  const fetch = params.outcome.auditResult.scanSignals.robotsTxt.fetch;
  const robotsHash = fetch?.ok ? await sha256Hex(fetch.body) : null;
  const observation = observationFromScan(params.outcome, robotsHash);
  const prior = await db
    .select({
      outcome: schema.baselineVerifications.outcome,
      observedRobotsHash: schema.baselineVerifications.observedRobotsHash,
    })
    .from(schema.baselineVerifications)
    .where(
      and(
        eq(schema.baselineVerifications.baselineId, baseline.id),
        inArray(schema.baselineVerifications.trigger, ["manual", "scheduled"]),
      ),
    )
    .orderBy(desc(schema.baselineVerifications.createdAt))
    .limit(20);

  let expectations: BaselineExpectations;
  try {
    expectations = JSON.parse(baseline.expectationsJson) as BaselineExpectations;
  } catch {
    expectations = { schemaVersion: 1, tokens: [], paths: [], expected: "" };
  }
  const { outcome, details } = compareBaseline(
    {
      expectations,
      registryVersion: baseline.registryVersionId,
      rulesetVersion: baseline.rulesetVersionId,
      referenceRobotsHash: baseline.referenceRobotsHash,
      preset: baseline.preset,
    },
    observation,
    prior as Array<{ outcome: BaselineOutcome; observedRobotsHash: string | null }>,
  );

  const now = new Date().toISOString();
  const [verification] = await db
    .insert(schema.baselineVerifications)
    .values({
      id: crypto.randomUUID(),
      baselineId: baseline.id,
      domainId: params.domainId,
      scanId: params.outcome.scanId,
      trigger: params.trigger,
      outcome,
      observedRobotsHash: robotsHash,
      registryVersionId: params.outcome.registry.registryVersionId,
      rulesetVersionId: params.outcome.registry.rulesetVersionId,
      detailsJson: JSON.stringify(details),
      createdAt: now,
    })
    .returning();

  const eventName =
    outcome === "inconclusive"
      ? "baseline_verify_inconclusive"
      : outcome === "match" ||
          outcome === "registry_only_change" ||
          outcome === "ruleset_only_change"
        ? "baseline_verify_matched"
        : "baseline_verify_regressed";
  await trackEvent(db, eventName, {
    userId: params.userId,
    properties: { trigger: params.trigger, outcome },
  });

  // Interruptive notification: scheduled (paid) monitoring only, deduplicated
  // per baseline + outcome + observed file, so a retried sweep or an
  // unchanged file never notifies twice.
  if (params.trigger === "scheduled" && isNotifiableBaselineOutcome(outcome) && verification) {
    const { created } = await createNotificationOnce(db, {
      userId: params.userId,
      domainId: params.domainId,
      type: "high_severity_policy_change",
      category: "policy_changes",
      priority: "high",
      title: `${BASELINE_OUTCOME_LABELS[outcome]}: your robots.txt no longer matches your approved baseline`,
      body: details.summary,
      sourceType: "baseline_verification",
      sourceId: verification.id,
      dedupeKey: `baseline:${baseline.id}:${outcome}:${robotsHash ?? "none"}`,
      actionPath: `/app/domains/${params.domainId}/policy/?tab=baseline`,
      modelVersion: "baseline-verify/1",
    });
    if (created) {
      const [site] = await db
        .select({ name: schema.domains.displayName })
        .from(schema.domains)
        .where(eq(schema.domains.id, params.domainId))
        .limit(1);
      await enqueueEvent(db, params.userId, "policy_change", `baseline:${verification.id}`, {
        site: site?.name ?? "Your site",
        summary: `${BASELINE_OUTCOME_LABELS[outcome]}. The live policy no longer matches your approved baseline.`,
        path: `/app/domains/${params.domainId}/policy/?tab=baseline`,
      });
      await db
        .update(schema.baselineVerifications)
        .set({ notifiedAt: now })
        .where(eq(schema.baselineVerifications.id, verification.id));
    }
  }
  return verification ? { verification, details } : null;
}

export async function listBaselineHistory(
  db: Database,
  domainId: string,
  planId: string,
  userId: string,
) {
  const plan = await getPlan(db, planId, userId);
  const baselines = await db
    .select()
    .from(schema.policyBaselines)
    .where(eq(schema.policyBaselines.domainId, domainId))
    .orderBy(desc(schema.policyBaselines.version))
    .limit(50);
  const verifications = await db
    .select()
    .from(schema.baselineVerifications)
    .where(eq(schema.baselineVerifications.domainId, domainId))
    .orderBy(desc(schema.baselineVerifications.createdAt))
    .limit(50);
  const active = baselines.find((b) => b.status === "active") ?? null;
  // Prior versions are user-accessible only up to the plan's retained count
  // (Free: none). Pruned versions appear as approval metadata only.
  const prior = baselines
    .filter((b) => b.status !== "active")
    .map((b) => ({
      id: b.id,
      version: b.version,
      status: b.status,
      approvedAt: b.approvedAt,
      approvalReason: b.approvalReason,
      supersededAt: b.supersededAt,
      payloadAvailable: !b.payloadPruned,
      paths: b.payloadPruned ? [] : (JSON.parse(b.pathsJson) as string[]),
    }));
  return {
    active: active ? serializeBaseline(active) : null,
    prior,
    retainedRevisions: plan.baselineRevisionsRetained,
    verifications: verifications.map((v) => ({
      id: v.id,
      baselineId: v.baselineId,
      scanId: v.scanId,
      trigger: v.trigger,
      outcome: v.outcome,
      outcomeLabel: BASELINE_OUTCOME_LABELS[v.outcome as BaselineOutcome],
      createdAt: v.createdAt,
      notifiedAt: v.notifiedAt,
      details: JSON.parse(v.detailsJson) as Record<string, unknown>,
    })),
  };
}

export function serializeBaseline(row: BaselineRow) {
  const expectations = JSON.parse(row.expectationsJson) as BaselineExpectations;
  return {
    id: row.id,
    version: row.version,
    preset: row.preset,
    paths: expectations.paths ?? [],
    tokens: expectations.tokens ?? [],
    expected: expectations.expected ?? "",
    referenceKind: row.referenceKind,
    referenceId: row.referenceId,
    referenceRobotsHash: row.referenceRobotsHash,
    registryVersionId: row.registryVersionId,
    rulesetVersionId: row.rulesetVersionId,
    approvedAt: row.approvedAt,
    approvalReason: row.approvalReason,
    statement: BASELINE_APPROVAL_STATEMENT,
  };
}
