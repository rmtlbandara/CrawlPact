import { and, desc, eq, inArray, isNull, max, type SQL } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import type { AgencyBranding, BaselineReviewState } from "@crawlpact/core";
import { BASELINE_REVIEW_STATES } from "@crawlpact/core";
import { BASELINE_OUTCOME_LABELS } from "@crawlpact/policy";
import type { BaselineOutcome, BaselineVerificationDetails } from "@crawlpact/policy";
import { bytesToBase64Url } from "../base64url";

/**
 * Grouped baseline review (SRS §41.6, closure release 2026-12-08).
 *
 * One bounded read of every saved domain the caller owns, at most the plan's saved-domain limit
 * (100 for Agency). Each domain gets its active baseline and its latest *comparable* verification,
 * meaning a manual Verify live or a scheduled monitoring comparison, never a baseline replacement.
 * The result is a review state with counts that always reconcile:
 * the sum of `counts` equals `total`.
 *
 * Read-only. It never approves, replaces or re-verifies a baseline and never starts a scan.
 * Every query is scoped to `ownerUserId`.
 */

export const BASELINE_REVIEW_STATE_LABELS: Record<BaselineReviewState, string> = {
  missing_approval: "No approved baseline",
  unverified: "Approved, not yet verified",
  ...BASELINE_OUTCOME_LABELS,
};

/** Display order: what needs a person first. */
const STATE_PRIORITY: BaselineReviewState[] = [
  "website_regression",
  "mixed_change",
  "inconclusive",
  "not_yet_matching",
  "missing_approval",
  "unverified",
  "registry_only_change",
  "ruleset_only_change",
  "user_approved_replacement",
  "match",
];

/**
 * Evidence older than this is flagged stale. It is two monitoring intervals for paid cadences.
 * Manual-only domains use the monthly window, because nothing refreshes them automatically.
 */
export const EVIDENCE_FRESHNESS_DAYS: Record<"none" | "monthly" | "weekly", number> = {
  weekly: 14,
  monthly: 62,
  none: 62,
};

const MAX_REVIEW_DOMAINS = 500;

/**
 * Cloudflare D1 rejects a statement with more than 100 bound parameters (local Miniflare/SQLite
 * allows far more, which is why only the Preview fixture of 100 domains caught it). Every id-list
 * query below runs in chunks small enough to leave room for the query's other parameters.
 */
export const D1_ID_CHUNK = 40;

export function chunkIds<T>(items: readonly T[], size: number = D1_ID_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export type BaselineReviewRow = {
  domainId: string;
  displayName: string;
  canonicalOrigin: string;
  groupId: string | null;
  groupName: string | null;
  monitoringFrequency: "none" | "monthly" | "weekly";
  state: BaselineReviewState;
  stateLabel: string;
  baseline: {
    version: number;
    approvedAt: string;
    preset: string;
    coverage: { tokens: number; paths: number };
  } | null;
  latest: {
    outcome: BaselineOutcome;
    trigger: "manual" | "scheduled";
    observedAt: string;
    mismatchCount: number;
    causes: Array<"website" | "registry" | "ruleset">;
    summary: string;
    inconclusiveReason: string | null;
    registryVersionLabel: string | null;
    rulesetVersionLabel: string | null;
  } | null;
  stale: boolean;
  actionPath: string;
};

export type BaselineReviewScope = {
  /** A group id, "ungrouped", or undefined for every owned domain. */
  groupId?: string;
  /** Restrict to these domain ids (client shares). */
  domainIds?: string[];
};

function safeJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

/** Builds every review row in scope, unfiltered by state, sorted by priority then name. */
export async function buildBaselineReviewRows(
  db: Database,
  ownerUserId: string,
  scope: BaselineReviewScope,
  now: Date = new Date(),
): Promise<BaselineReviewRow[]> {
  const conditions = [
    eq(schema.domains.ownerUserId, ownerUserId),
    isNull(schema.domains.deletedAt),
  ];
  if (scope.groupId === "ungrouped") conditions.push(isNull(schema.domains.groupId));
  else if (scope.groupId) conditions.push(eq(schema.domains.groupId, scope.groupId));
  if (scope.domainIds && scope.domainIds.length === 0) return [];

  const selectDomains = (extra: SQL[]) =>
    db
      .select({
        id: schema.domains.id,
        displayName: schema.domains.displayName,
        canonicalOrigin: schema.domains.canonicalOrigin,
        groupId: schema.domains.groupId,
        monitoringFrequency: schema.domains.monitoringFrequency,
        groupName: schema.domainGroups.name,
        groupDeletedAt: schema.domainGroups.deletedAt,
      })
      .from(schema.domains)
      .leftJoin(
        schema.domainGroups,
        and(
          eq(schema.domains.groupId, schema.domainGroups.id),
          eq(schema.domainGroups.ownerUserId, ownerUserId),
        ),
      )
      .where(and(...conditions, ...extra))
      .limit(MAX_REVIEW_DOMAINS);
  const domainRows = scope.domainIds
    ? (
        await Promise.all(
          chunkIds([...new Set(scope.domainIds)]).map((ids) =>
            selectDomains([inArray(schema.domains.id, ids)]),
          ),
        )
      )
        .flat()
        .slice(0, MAX_REVIEW_DOMAINS)
    : await selectDomains([]);
  if (domainRows.length === 0) return [];

  const domainIds = domainRows.map((d) => d.id);
  const baselines = (
    await Promise.all(
      chunkIds(domainIds).map((ids) =>
        db
          .select({
            id: schema.policyBaselines.id,
            domainId: schema.policyBaselines.domainId,
            version: schema.policyBaselines.version,
            approvedAt: schema.policyBaselines.approvedAt,
            preset: schema.policyBaselines.preset,
            expectationsJson: schema.policyBaselines.expectationsJson,
          })
          .from(schema.policyBaselines)
          .where(
            and(
              inArray(schema.policyBaselines.domainId, ids),
              eq(schema.policyBaselines.userId, ownerUserId),
              eq(schema.policyBaselines.status, "active"),
            ),
          ),
      ),
    )
  ).flat();
  const baselineByDomain = new Map(baselines.map((b) => [b.domainId, b]));

  // Latest comparable verification per active baseline.
  const latestByBaseline = new Map<string, typeof schema.baselineVerifications.$inferSelect>();
  const comparable = inArray(schema.baselineVerifications.trigger, ["manual", "scheduled"]);
  // Per chunk of baselines: the max timestamp per baseline, then the matching rows. A chunk of 40
  // baselines binds at most 40 ids + 40 timestamps + 2 triggers.
  for (const baselineIds of chunkIds(baselines.map((b) => b.id))) {
    const maxima = await db
      .select({
        baselineId: schema.baselineVerifications.baselineId,
        latest: max(schema.baselineVerifications.createdAt),
      })
      .from(schema.baselineVerifications)
      .where(and(inArray(schema.baselineVerifications.baselineId, baselineIds), comparable))
      .groupBy(schema.baselineVerifications.baselineId);
    const wanted = new Map(maxima.filter((m) => m.latest).map((m) => [m.baselineId, m.latest]));
    if (wanted.size === 0) continue;
    const rows = await db
      .select()
      .from(schema.baselineVerifications)
      .where(
        and(
          inArray(schema.baselineVerifications.baselineId, [...wanted.keys()]),
          inArray(schema.baselineVerifications.createdAt, [
            ...new Set(wanted.values()),
          ] as string[]),
          comparable,
        ),
      )
      .orderBy(desc(schema.baselineVerifications.createdAt));
    for (const row of rows) {
      if (wanted.get(row.baselineId) === row.createdAt && !latestByBaseline.has(row.baselineId)) {
        latestByBaseline.set(row.baselineId, row);
      }
    }
  }

  const versionIds = new Set<string>();
  for (const v of latestByBaseline.values()) {
    if (v.registryVersionId) versionIds.add(v.registryVersionId);
    if (v.rulesetVersionId) versionIds.add(v.rulesetVersionId);
  }
  const labels = new Map<string, string>();
  for (const ids of chunkIds([...versionIds])) {
    const [registry, rulesets] = await Promise.all([
      db
        .select({ id: schema.registryVersions.id, label: schema.registryVersions.versionLabel })
        .from(schema.registryVersions)
        .where(inArray(schema.registryVersions.id, ids)),
      db
        .select({ id: schema.rulesetVersions.id, label: schema.rulesetVersions.versionLabel })
        .from(schema.rulesetVersions)
        .where(inArray(schema.rulesetVersions.id, ids)),
    ]);
    for (const r of [...registry, ...rulesets]) labels.set(r.id, r.label);
  }

  const rows: BaselineReviewRow[] = domainRows.map((d) => {
    const baseline = baselineByDomain.get(d.id) ?? null;
    const latest = baseline ? (latestByBaseline.get(baseline.id) ?? null) : null;
    const expectations = safeJson<{ tokens?: unknown[]; paths?: unknown[] }>(
      baseline?.expectationsJson,
      {},
    );
    const details = safeJson<Partial<BaselineVerificationDetails>>(latest?.detailsJson, {});
    const state: BaselineReviewState = !baseline
      ? "missing_approval"
      : !latest
        ? "unverified"
        : (latest.outcome as BaselineReviewState);
    const observedAt = latest?.createdAt ?? null;
    const freshnessMs = EVIDENCE_FRESHNESS_DAYS[d.monitoringFrequency] * 86_400_000;
    const stale =
      baseline !== null &&
      (observedAt === null || now.getTime() - new Date(observedAt).getTime() > freshnessMs);
    return {
      domainId: d.id,
      displayName: d.displayName,
      canonicalOrigin: d.canonicalOrigin,
      groupId: d.groupName && !d.groupDeletedAt ? d.groupId : null,
      groupName: d.groupName && !d.groupDeletedAt ? d.groupName : null,
      monitoringFrequency: d.monitoringFrequency,
      state,
      stateLabel: BASELINE_REVIEW_STATE_LABELS[state],
      baseline: baseline
        ? {
            version: baseline.version,
            approvedAt: baseline.approvedAt,
            preset: baseline.preset,
            coverage: {
              tokens: Array.isArray(expectations.tokens) ? expectations.tokens.length : 0,
              paths: Array.isArray(expectations.paths) ? expectations.paths.length : 0,
            },
          }
        : null,
      latest: latest
        ? {
            outcome: latest.outcome as BaselineOutcome,
            trigger: latest.trigger as "manual" | "scheduled",
            observedAt: latest.createdAt,
            mismatchCount: typeof details.mismatchCount === "number" ? details.mismatchCount : 0,
            causes: Array.isArray(details.causes) ? details.causes : [],
            summary: typeof details.summary === "string" ? details.summary : "",
            inconclusiveReason:
              typeof details.inconclusiveReason === "string" ? details.inconclusiveReason : null,
            registryVersionLabel: latest.registryVersionId
              ? (labels.get(latest.registryVersionId) ?? null)
              : null,
            rulesetVersionLabel: latest.rulesetVersionId
              ? (labels.get(latest.rulesetVersionId) ?? null)
              : null,
          }
        : null,
      stale,
      actionPath: `/app/domains/${d.id}/policy/?tab=baseline`,
    };
  });

  rows.sort(
    (a, b) =>
      STATE_PRIORITY.indexOf(a.state) - STATE_PRIORITY.indexOf(b.state) ||
      a.displayName.localeCompare(b.displayName),
  );
  return rows;
}

export type BaselineReviewPage = {
  asOf: string;
  total: number;
  counts: Record<BaselineReviewState, number>;
  staleCount: number;
  filteredTotal: number;
  page: number;
  pageSize: number;
  pageCount: number;
  rows: BaselineReviewRow[];
};

export function emptyStateCounts(): Record<BaselineReviewState, number> {
  return Object.fromEntries(BASELINE_REVIEW_STATES.map((s) => [s, 0])) as Record<
    BaselineReviewState,
    number
  >;
}

/** Counts cover the whole scope; `filteredTotal` and `rows` reflect the state/stale filters. */
export function paginateBaselineReview(
  all: BaselineReviewRow[],
  filters: { state?: BaselineReviewState; stale?: boolean; page: number; pageSize: number },
  now: Date = new Date(),
): BaselineReviewPage {
  const counts = emptyStateCounts();
  for (const row of all) counts[row.state] += 1;
  const filtered = all.filter(
    (row) =>
      (!filters.state || row.state === filters.state) &&
      (filters.stale === undefined || row.stale === filters.stale),
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / filters.pageSize));
  const page = Math.min(filters.page, pageCount);
  return {
    asOf: now.toISOString(),
    total: all.length,
    counts,
    staleCount: all.filter((r) => r.stale).length,
    filteredTotal: filtered.length,
    page,
    pageSize: filters.pageSize,
    pageCount,
    rows: filtered.slice((page - 1) * filters.pageSize, page * filters.pageSize),
  };
}

// ---------------------------------------------------------------------------
// Agency client-scoped group review shares.
// ---------------------------------------------------------------------------

export type ClientReviewRow = Omit<
  BaselineReviewRow,
  "domainId" | "groupId" | "groupName" | "actionPath"
>;

/** Strips everything internal: domain and group ids, group names, links into the app. */
export function toClientRow(row: BaselineReviewRow): ClientReviewRow {
  const { domainId: _d, groupId: _g, groupName: _n, actionPath: _a, ...rest } = row;
  return rest;
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export type GroupShareSummary = {
  id: string;
  title: string;
  domainCount: number;
  branded: boolean;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  status: "active" | "expired" | "revoked";
};

function shareStatus(row: { expiresAt: string; revokedAt: string | null }, now: Date) {
  if (row.revokedAt) return "revoked" as const;
  if (new Date(row.expiresAt).getTime() <= now.getTime()) return "expired" as const;
  return "active" as const;
}

export async function createGroupReviewShare(
  db: Database,
  params: {
    ownerUserId: string;
    groupId: string;
    title: string;
    domainIds: string[];
    days: number;
    branding: AgencyBranding | null;
  },
  now: Date = new Date(),
): Promise<{ ok: true; id: string; token: string; expiresAt: string } | { ok: false }> {
  const unique = [...new Set(params.domainIds)];
  // Every selected domain must be the caller's own, live, and in this group right now.
  const owned = (
    await Promise.all(
      chunkIds(unique).map((ids) =>
        db
          .select({ id: schema.domains.id })
          .from(schema.domains)
          .where(
            and(
              inArray(schema.domains.id, ids),
              eq(schema.domains.ownerUserId, params.ownerUserId),
              eq(schema.domains.groupId, params.groupId),
              isNull(schema.domains.deletedAt),
            ),
          ),
      ),
    )
  ).flat();
  if (owned.length !== unique.length) return { ok: false };

  const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const id = crypto.randomUUID();
  const expiresAt = new Date(now.getTime() + params.days * 86_400_000).toISOString();
  await db.insert(schema.groupReviewShares).values({
    id,
    ownerUserId: params.ownerUserId,
    groupId: params.groupId,
    tokenHash: await hashToken(token),
    title: params.title,
    domainIdsJson: JSON.stringify(unique),
    agencyBranding: params.branding ? JSON.stringify(params.branding) : null,
    expiresAt,
    createdAt: now.toISOString(),
  });
  return { ok: true, id, token, expiresAt };
}

export async function listGroupReviewShares(
  db: Database,
  ownerUserId: string,
  groupId: string,
  now: Date = new Date(),
): Promise<GroupShareSummary[]> {
  const rows = await db
    .select()
    .from(schema.groupReviewShares)
    .where(
      and(
        eq(schema.groupReviewShares.ownerUserId, ownerUserId),
        eq(schema.groupReviewShares.groupId, groupId),
      ),
    )
    .orderBy(desc(schema.groupReviewShares.createdAt))
    .limit(100);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    domainCount: safeJson<string[]>(r.domainIdsJson, []).length,
    branded: r.agencyBranding !== null,
    expiresAt: r.expiresAt,
    revokedAt: r.revokedAt,
    createdAt: r.createdAt,
    status: shareStatus(r, now),
  }));
}

/** Owner-only revocation. Allowed on every plan, so a downgraded owner can still revoke. */
export async function revokeGroupReviewShare(
  db: Database,
  ownerUserId: string,
  groupId: string,
  shareId: string,
): Promise<boolean> {
  const result = await db
    .update(schema.groupReviewShares)
    .set({ revokedAt: new Date().toISOString() })
    .where(
      and(
        eq(schema.groupReviewShares.id, shareId),
        eq(schema.groupReviewShares.ownerUserId, ownerUserId),
        eq(schema.groupReviewShares.groupId, groupId),
        isNull(schema.groupReviewShares.revokedAt),
      ),
    )
    .returning({ id: schema.groupReviewShares.id });
  return result.length > 0;
}

export type ClientReviewView = {
  title: string;
  generatedAt: string;
  expiresAt: string;
  branding: AgencyBranding | null;
  counts: Record<BaselineReviewState, number>;
  total: number;
  staleCount: number;
  rows: ClientReviewRow[];
};

/**
 * Resolves a public client link. It returns null, and the page answers 404, when the link is
 * unknown, revoked or expired. It also returns null when the group is deleted or the owner no
 * longer holds an Agency entitlement. Before downgrade, existing links are kept, not deleted:
 * they start resolving again if Agency is restored before they expire, and the owner can
 * always list and revoke them. Only selected domains that are still the owner's, live and in
 * the group are shown.
 */
export async function resolveGroupReviewShare(
  db: Database,
  token: string,
  now: Date = new Date(),
): Promise<ClientReviewView | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [share] = await db
    .select({
      share: schema.groupReviewShares,
      groupDeletedAt: schema.domainGroups.deletedAt,
      groupOwner: schema.domainGroups.ownerUserId,
      ownerPlanId: schema.users.planId,
      ownerStatus: schema.users.status,
      brandingEnabled: schema.plans.agencyBrandingEnabled,
    })
    .from(schema.groupReviewShares)
    .innerJoin(schema.domainGroups, eq(schema.groupReviewShares.groupId, schema.domainGroups.id))
    .innerJoin(schema.users, eq(schema.groupReviewShares.ownerUserId, schema.users.id))
    .innerJoin(schema.plans, eq(schema.users.planId, schema.plans.id))
    .where(eq(schema.groupReviewShares.tokenHash, await hashToken(token)))
    .limit(1);
  if (!share) return null;
  if (shareStatus(share.share, now) !== "active") return null;
  if (share.groupDeletedAt || share.groupOwner !== share.share.ownerUserId) return null;
  if (!share.brandingEnabled || share.ownerStatus === "suspended") return null;

  const rows = await buildBaselineReviewRows(
    db,
    share.share.ownerUserId,
    { groupId: share.share.groupId, domainIds: safeJson<string[]>(share.share.domainIdsJson, []) },
    now,
  );
  const counts = emptyStateCounts();
  for (const row of rows) counts[row.state] += 1;
  return {
    title: share.share.title,
    generatedAt: now.toISOString(),
    expiresAt: share.share.expiresAt,
    branding: safeJson<AgencyBranding | null>(share.share.agencyBranding, null),
    counts,
    total: rows.length,
    staleCount: rows.filter((r) => r.stale).length,
    rows: rows.map(toClientRow),
  };
}
