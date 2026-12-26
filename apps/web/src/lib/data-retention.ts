import { updateBaseEntitlement } from "./billing/appsumo";
import { and, count, eq, inArray, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { ACCOUNT_DELETION_GRACE_PERIOD_DAYS } from "./account";
import { resolveRealEntitledPlan } from "./admin/subscriptions";
import { sweepHistoryArchive } from "./history-archive";
import { getIntConfig } from "./runtime-config";
import { findAndCleanupOrphanedLogos } from "./r2-orphan-cleanup";

/**
 * Data retention purge (docs/data/DATA_RETENTION.md, SRS §34, Part 2 Step
 * 19). Runs daily from the same cron as the monitoring sweep
 * (worker.ts). Cascade-delete FKs (see every `ON DELETE CASCADE` in the
 * migrations) do the bulk of the work once the "root" row — a scan or a
 * user — is removed, so this stays a short list of targeted deletes
 * rather than needing to touch every table by hand.
 *
 * Phase 11 (Stage 11D) hardening: every category below now (1) deletes in
 * bounded chunks rather than one unbounded statement, so a large backlog
 * can never make a single cron invocation exceed its CPU/time budget — a
 * category that still has more to purge after RETENTION_MAX_CHUNKS chunks
 * simply reports `backlogRemaining: true` and finishes the rest on the next
 * scheduled run (this is safe specifically because every WHERE clause below
 * re-evaluates "is this row still eligible" from scratch each run — there is
 * no per-run state to lose); (2) runs behind a `dryRun` option that reports
 * real, exact counts (via `COUNT(*)`, not a chunk-bounded estimate) without
 * deleting anything, for admin/CLI verification before trusting a change to
 * this file; (3) isolates each category's failure — one category throwing
 * no longer prevents the others from running, matching
 * `docs/data/PHASE_11_RETENTION_DECISION_MATRIX.md`'s failure-isolation
 * requirement.
 */

const ANONYMOUS_SCAN_RETENTION_DAYS = 7;

/** Phase 13 (RISK-006, docs/analytics/PHASE_13_PRODUCT_EVENT_RETENTION_DECISION.md):
 * adopts Phase 11's own 18-month recommendation for `product_events` — long
 * enough for year-over-year product/cohort analysis, short enough to bound
 * growth. Deliberately does NOT touch `security_events`, `notifications`,
 * or billing retention — those are different data categories with their
 * own (still-open, RISK-006) decisions pending separately. */
const PRODUCT_EVENT_RETENTION_DAYS = 548; // ~18 months

/** RISK-006 (`security_events` half), owner-approved 2026-08-14 per the
 * Phase 0-18 final production release authorization — see
 * docs/data/PHASE_14_SECURITY_EVENT_RETENTION_DECISION.md for the reasoning
 * (24 months, matching SRS §34's "administrative logs, at least 24 months"),
 * previously reasoned through but withheld pending exactly this approval. */
const SECURITY_EVENT_RETENTION_DAYS = 730; // 24 months

/** RISK-006 (`notifications` half), owner-approved 2026-08-14 — see
 * docs/data/PHASE_14_NOTIFICATION_RETENTION_DECISION.md. Applies only to
 * notifications that have been read; an unread notification is never
 * purged on age alone (see purgeExpiredReadNotifications's WHERE clause). */
const NOTIFICATION_READ_RETENTION_DAYS = 90;

/** Rows deleted per DELETE statement — confirmed via a real Miniflare D1
 * integration probe that `DELETE ... LIMIT` is supported by this D1
 * dialect before relying on it here. Bounds both the single-statement cost
 * and (via RETENTION_MAX_CHUNKS) the total work a single cron invocation
 * can do. */
const RETENTION_CHUNK_SIZE = 500;

/** Safety cap on chunks per category per invocation — at the chunk size
 * above, up to 10,000 rows/category/run. A category that hits this cap
 * still made real, bounded progress and will pick up exactly where it left
 * off next run (every WHERE clause is re-evaluated fresh, not cursor-based),
 * rather than risking one oversized backlog starving every other category
 * or blowing the Worker's CPU budget in a single invocation. */
const RETENTION_MAX_CHUNKS = 20;

function daysAgo(days: number, now: Date): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

export type CategoryResult = {
  /** Real rows deleted/reverted this invocation (0 in dry-run mode — see `wouldAffect`). */
  affected: number;
  /** Dry-run only: the real, exact `COUNT(*)` of rows currently eligible — not chunk-bounded. */
  wouldAffect: number | null;
  /** True if RETENTION_MAX_CHUNKS was reached while real rows remained eligible — more work is
   * left for the next scheduled run, this was not a full purge of the current backlog. */
  backlogRemaining: boolean;
  /** Set if this category's own operation threw — never prevents other categories from running. */
  error: string | null;
};

function emptyCategoryResult(): CategoryResult {
  return { affected: 0, wouldAffect: null, backlogRemaining: false, error: null };
}

/** After a chunked loop exits with a full last chunk, whether the category's
 * bounded work is actually done is genuinely unknown without checking — the
 * eligible row count could be an exact multiple of chunkSize, in which case
 * nothing is left. Only called in that case, with a real `COUNT(*)` against
 * the same current WHERE clause — never assumed from "the last chunk was
 * full", which is wrong whenever the backlog divides evenly by chunkSize. */
async function hasRowsMatching(countQuery: Promise<{ n: number }[]>): Promise<boolean> {
  const [row] = await countQuery;
  return (row?.n ?? 0) > 0;
}

/** Anonymous (unowned) scans: 24h–7d per the retention table — purged after 7 days
 * by default, admin-tunable via runtime_configuration (SRS §28.16). */
async function purgeAnonymousScans(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const retentionDays = await getIntConfig(
    db,
    "anonymous_scan_retention_days",
    ANONYMOUS_SCAN_RETENTION_DAYS,
  );
  const cutoff = daysAgo(retentionDays, now);
  const where = and(isNull(schema.scans.domainId), lt(schema.scans.startedAt, cutoff));

  if (dryRun) {
    const [row] = await db.select({ n: count() }).from(schema.scans).where(where);
    return { ...emptyCategoryResult(), wouldAffect: row?.n ?? 0 };
  }

  let affected = 0;
  let lastChunkFull = false;
  for (let i = 0; i < maxChunks; i++) {
    const result = await db
      .delete(schema.scans)
      .where(where)
      .limit(chunkSize)
      .returning({ id: schema.scans.id });
    affected += result.length;
    lastChunkFull = result.length === chunkSize;
    if (!lastChunkFull) break;
  }
  const backlogRemaining = lastChunkFull
    ? await hasRowsMatching(db.select({ n: count() }).from(schema.scans).where(where))
    : false;
  return { ...emptyCategoryResult(), affected, backlogRemaining };
}

export function domainsForRetention(db: Database, retentionDays: number, now: Date) {
  return db
    .select({ id: schema.domains.id })
    .from(schema.domains)
    .innerJoin(schema.users, eq(schema.domains.ownerUserId, schema.users.id))
    .innerJoin(schema.plans, eq(schema.plans.id, schema.users.planId))
    .leftJoin(sql`appsumo_account_policy AS lifetime`, sql`lifetime.user_id=${schema.users.id}`)
    .where(sql`coalesce(lifetime.retention_days,${schema.plans.historyRetentionDays})=${retentionDays}
      AND (lifetime.changed_at IS NULL OR lifetime.changed_at<=${daysAgo(30, now)})
      AND NOT EXISTS (
        SELECT 1 FROM appsumo_licenses l WHERE l.owner_id=${schema.users.id} AND l.claimed=1
        AND (lifetime.user_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM appsumo_grants g WHERE g.root=l.root_hash AND g.user_id=l.owner_id
        ))
      )`);
}

/**
 * Owned-domain scan history: retention is the domain owner's *current*
 * plan (`plans.history_retention_days`) — matches the documented table
 * (free 30d ... agency 36mo). The domain's own `last_scan_id` is always
 * kept regardless of age, so a rarely-rescanned domain never loses its
 * current baseline/score.
 *
 * Grouped by distinct retention window rather than looping per domain
 * (Part 3 Step 19 fix) — the previous shape fetched every domain in the
 * system and issued one DELETE per domain on every single daily cron run,
 * which scaled with total domain count regardless of how many domains
 * actually had anything to purge. One bulk (now chunked) DELETE per plan
 * does the same work in a bounded number of statements.
 */
async function purgeExpiredDomainScans(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const plans = await db
    .selectDistinct({ retentionDays: schema.plans.historyRetentionDays })
    .from(schema.plans);

  const keptBaselines = db
    .select({ id: schema.domains.lastScanId })
    .from(schema.domains)
    .where(isNotNull(schema.domains.lastScanId));

  let affected = 0;
  let wouldAffect = dryRun ? 0 : null;
  let backlogRemaining = false;

  for (const plan of plans) {
    const cutoff = daysAgo(plan.retentionDays, now);
    const domainIdsOnPlan = domainsForRetention(db, plan.retentionDays, now);
    const where = and(
      inArray(schema.scans.domainId, domainIdsOnPlan),
      lt(schema.scans.startedAt, cutoff),
      notInArray(schema.scans.id, keptBaselines),
    );

    if (dryRun) {
      const [row] = await db.select({ n: count() }).from(schema.scans).where(where);
      wouldAffect = (wouldAffect ?? 0) + (row?.n ?? 0);
      continue;
    }

    let lastChunkFull = false;
    for (let i = 0; i < maxChunks; i++) {
      const result = await db
        .delete(schema.scans)
        .where(where)
        .limit(chunkSize)
        .returning({ id: schema.scans.id });
      affected += result.length;
      lastChunkFull = result.length === chunkSize;
      if (!lastChunkFull) break;
    }
    if (lastChunkFull) {
      const stillEligible = await hasRowsMatching(
        db.select({ n: count() }).from(schema.scans).where(where),
      );
      backlogRemaining = backlogRemaining || stillEligible;
    }
  }
  return { affected, wouldAffect, backlogRemaining, error: null };
}

/** Phase 11: audit_continuations are meant to live 60 minutes
 * (CONTINUATION_TTL_MINUTES, audit-continuation.ts) but nothing previously
 * deleted the row once it expired unconsumed — it just sat there until the
 * anonymous scan it referenced eventually aged past the 7-day anonymous
 * retention window, at which point purgeAnonymousScans's DELETE would hit
 * audit_continuations.scan_id's foreign key. Migration 0023 made that FK
 * ON DELETE CASCADE as a safety net, but this is the primary cleanup path:
 * purge the continuation itself, promptly, once it's genuinely unusable
 * (past its own expiry, never consumed) — well before its scan is anywhere
 * near its own retention cutoff. */
async function purgeExpiredAuditContinuations(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const where = and(
    isNull(schema.auditContinuations.consumedAt),
    lt(schema.auditContinuations.expiresAt, now.toISOString()),
  );

  if (dryRun) {
    const [row] = await db.select({ n: count() }).from(schema.auditContinuations).where(where);
    return { ...emptyCategoryResult(), wouldAffect: row?.n ?? 0 };
  }

  let affected = 0;
  let lastChunkFull = false;
  for (let i = 0; i < maxChunks; i++) {
    const result = await db
      .delete(schema.auditContinuations)
      .where(where)
      .limit(chunkSize)
      .returning({ id: schema.auditContinuations.id });
    affected += result.length;
    lastChunkFull = result.length === chunkSize;
    if (!lastChunkFull) break;
  }
  const backlogRemaining = lastChunkFull
    ? await hasRowsMatching(db.select({ n: count() }).from(schema.auditContinuations).where(where))
    : false;
  return { ...emptyCategoryResult(), affected, backlogRemaining };
}

/** Accounts past the cancellable grace period (lib/account.ts) are hard-deleted;
 * every owned row cascades away with them. Grace period is admin-tunable
 * (SRS §28.16), falling back to the documented 30-day default. Chunked by
 * selecting a bounded batch of overdue user ids rather than a single
 * unbounded IN-list delete, since each user's cascade fan-out (domains,
 * scans, sessions, etc.) makes this the most expensive per-row category. */
async function purgeDeletedAccounts(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const gracePeriodDays = await getIntConfig(
    db,
    "account_deletion_grace_period_days",
    ACCOUNT_DELETION_GRACE_PERIOD_DAYS,
  );
  const cutoff = daysAgo(gracePeriodDays, now);
  const where = and(
    eq(schema.users.status, "pending_deletion"),
    lt(schema.users.deletionRequestedAt, cutoff),
  );

  if (dryRun) {
    const [row] = await db.select({ n: count() }).from(schema.users).where(where);
    return { ...emptyCategoryResult(), wouldAffect: row?.n ?? 0 };
  }

  let affected = 0;
  let lastChunkFull = false;
  for (let i = 0; i < maxChunks; i++) {
    const overdue = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(where)
      .limit(chunkSize);
    if (overdue.length === 0) {
      lastChunkFull = false;
      break;
    }
    await db.delete(schema.users).where(
      inArray(
        schema.users.id,
        overdue.map((u) => u.id),
      ),
    );
    affected += overdue.length;
    lastChunkFull = overdue.length === chunkSize;
    if (!lastChunkFull) break;
  }
  const backlogRemaining = lastChunkFull
    ? await hasRowsMatching(db.select({ n: count() }).from(schema.users).where(where))
    : false;
  return { ...emptyCategoryResult(), affected, backlogRemaining };
}

/** SRS §28.5: a temporary entitlement always has an expiry — this is what
 * actually enforces it. Without this step, an expired grant would silently
 * keep a user on a paid plan forever, defeating the entire point of "always
 * requires an expiry date." Reverts to the plan the user's own real Paddle
 * subscription currently entitles them to (if any active one exists),
 * otherwise `free` — never blindly downgrades past a genuine paid
 * subscription that happens to coexist with an expiring temporary grant.
 * Not a DELETE — chunked by bounding how many entitlements are processed
 * per invocation, same backlog-remaining signal as the delete categories. */
async function revertExpiredEntitlements(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const where = and(
    isNull(schema.temporaryEntitlements.revokedAt),
    lt(schema.temporaryEntitlements.expiresAt, now.toISOString()),
  );

  if (dryRun) {
    const [row] = await db.select({ n: count() }).from(schema.temporaryEntitlements).where(where);
    return { ...emptyCategoryResult(), wouldAffect: row?.n ?? 0 };
  }

  const cap = chunkSize * maxChunks;
  const expired = await db
    .select({ id: schema.temporaryEntitlements.id, userId: schema.temporaryEntitlements.userId })
    .from(schema.temporaryEntitlements)
    .where(where)
    .limit(cap);

  for (const entitlement of expired) {
    await db
      .update(schema.temporaryEntitlements)
      .set({ revokedAt: now.toISOString() })
      .where(eq(schema.temporaryEntitlements.id, entitlement.id));

    const realPlanId = await resolveRealEntitledPlan(db, entitlement.userId);
    await updateBaseEntitlement(db.$client, entitlement.userId, realPlanId, now.toISOString());
  }
  const backlogRemaining =
    expired.length === cap
      ? await hasRowsMatching(
          db.select({ n: count() }).from(schema.temporaryEntitlements).where(where),
        )
      : false;
  return { ...emptyCategoryResult(), affected: expired.length, backlogRemaining };
}

/**
 * Phase 9 (RISK-010 closure): daily-cron orphan sweep for `AGENCY_LOGOS` R2
 * objects — the acceptance criteria the risk itself defined ("An
 * orphan-object sweep is added to the daily retention cron") rather than
 * adding cleanup to every individual revocation/deletion call site.
 * `bucket` is optional so existing callers/tests that don't set up an R2
 * binding keep working unchanged — the category is simply skipped (0
 * affected, no error) rather than the whole job failing when it's absent.
 */
async function purgeOrphanedAgencyLogos(
  db: Database,
  bucket: R2Bucket | undefined,
  dryRun: boolean,
): Promise<CategoryResult> {
  if (!bucket) return emptyCategoryResult();
  const result = await findAndCleanupOrphanedLogos(db, bucket, { dryRun });
  return {
    affected: result.orphansDeleted,
    wouldAffect: dryRun ? result.orphansFound.length : null,
    backlogRemaining: result.truncated,
    error: null,
  };
}

/** Phase 13: `product_events` older than PRODUCT_EVENT_RETENTION_DAYS. Plain
 * age-based cutoff — unlike domain_scans there is no "keep the baseline"
 * exception to apply, every row is equally eligible once it ages out. */
async function purgeExpiredProductEvents(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const cutoff = daysAgo(PRODUCT_EVENT_RETENTION_DAYS, now);
  const where = lt(schema.productEvents.createdAt, cutoff);

  if (dryRun) {
    const [row] = await db.select({ n: count() }).from(schema.productEvents).where(where);
    return { affected: 0, wouldAffect: row?.n ?? 0, backlogRemaining: false, error: null };
  }

  let affected = 0;
  let lastChunkFull = false;
  for (let i = 0; i < maxChunks; i++) {
    const result = await db
      .delete(schema.productEvents)
      .where(where)
      .limit(chunkSize)
      .returning({ id: schema.productEvents.id });
    affected += result.length;
    lastChunkFull = result.length === chunkSize;
    if (!lastChunkFull) break;
  }
  const backlogRemaining = lastChunkFull
    ? await hasRowsMatching(db.select({ n: count() }).from(schema.productEvents).where(where))
    : false;
  return { affected, wouldAffect: null, backlogRemaining, error: null };
}

/** Phase 17 (docs/pilot/PHASE_17_PILOT_DATA_RETENTION_DECISION.md): reuses
 * PRODUCT_EVENT_RETENTION_DAYS's own 18-month precedent rather than
 * inventing a fresh, unapproved retention period. Only the optional free-
 * text `comment` is cleared — the structured category/rating fields and the
 * cohort/participant relationship are aggregate-safe and retained
 * indefinitely, so this is an UPDATE (null the comment), never a DELETE. */
async function purgeExpiredPilotFeedbackComments(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const cutoff = daysAgo(PRODUCT_EVENT_RETENTION_DAYS, now);
  const where = and(
    lt(schema.pilotFeedback.createdAt, cutoff),
    isNotNull(schema.pilotFeedback.comment),
  );

  if (dryRun) {
    const [row] = await db.select({ n: count() }).from(schema.pilotFeedback).where(where);
    return { ...emptyCategoryResult(), wouldAffect: row?.n ?? 0 };
  }

  const cap = chunkSize * maxChunks;
  const expired = await db
    .select({ id: schema.pilotFeedback.id })
    .from(schema.pilotFeedback)
    .where(where)
    .limit(cap);

  for (const row of expired) {
    await db
      .update(schema.pilotFeedback)
      .set({ comment: null })
      .where(eq(schema.pilotFeedback.id, row.id));
  }

  const backlogRemaining =
    expired.length === cap
      ? await hasRowsMatching(db.select({ n: count() }).from(schema.pilotFeedback).where(where))
      : false;
  return { affected: expired.length, wouldAffect: null, backlogRemaining, error: null };
}

/** RISK-006 (`security_events`, owner-approved 2026-08-14): age-based
 * cutoff, same shape as purgeExpiredProductEvents — every row is equally
 * eligible once it ages out, no "keep the baseline" exception applies. */
async function purgeExpiredSecurityEvents(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const cutoff = daysAgo(SECURITY_EVENT_RETENTION_DAYS, now);
  const where = lt(schema.securityEvents.createdAt, cutoff);

  if (dryRun) {
    const [row] = await db.select({ n: count() }).from(schema.securityEvents).where(where);
    return { ...emptyCategoryResult(), wouldAffect: row?.n ?? 0 };
  }

  let affected = 0;
  let lastChunkFull = false;
  for (let i = 0; i < maxChunks; i++) {
    const result = await db
      .delete(schema.securityEvents)
      .where(where)
      .limit(chunkSize)
      .returning({ id: schema.securityEvents.id });
    affected += result.length;
    lastChunkFull = result.length === chunkSize;
    if (!lastChunkFull) break;
  }
  const backlogRemaining = lastChunkFull
    ? await hasRowsMatching(db.select({ n: count() }).from(schema.securityEvents).where(where))
    : false;
  return { affected, wouldAffect: null, backlogRemaining, error: null };
}

/** RISK-006 (`notifications`, owner-approved 2026-08-14): purges only
 * notifications that have actually been read, and only once `read_at` is
 * itself older than the retention window. `isNotNull(readAt)` is load-
 * bearing — an unread notification must never be purged on creation age
 * alone, regardless of how old it is. */
async function purgeExpiredReadNotifications(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const cutoff = daysAgo(NOTIFICATION_READ_RETENTION_DAYS, now);
  const where = and(
    isNotNull(schema.notifications.readAt),
    lt(schema.notifications.readAt, cutoff),
  );

  if (dryRun) {
    const [row] = await db.select({ n: count() }).from(schema.notifications).where(where);
    return { ...emptyCategoryResult(), wouldAffect: row?.n ?? 0 };
  }

  let affected = 0;
  let lastChunkFull = false;
  for (let i = 0; i < maxChunks; i++) {
    const result = await db
      .delete(schema.notifications)
      .where(where)
      .limit(chunkSize)
      .returning({ id: schema.notifications.id });
    affected += result.length;
    lastChunkFull = result.length === chunkSize;
    if (!lastChunkFull) break;
  }
  const backlogRemaining = lastChunkFull
    ? await hasRowsMatching(db.select({ n: count() }).from(schema.notifications).where(where))
    : false;
  return { affected, wouldAffect: null, backlogRemaining, error: null };
}

/** ADR-0009: mirrors purgeExpiredAuditContinuations exactly — a Google OAuth
 * intent is meant to live 10 minutes (INTENT_TTL_SECONDS, oauth-intent.ts),
 * and this is the primary cleanup path for one that expired unconsumed
 * (never completed the redirect round trip). A user's own intents are also
 * cascade-deleted if the account itself is later purged (ON DELETE CASCADE,
 * migration 0038) — this category handles the far more common case of an
 * abandoned or failed Google sign-in attempt whose account never changes. */
async function purgeExpiredOAuthIntents(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const where = and(
    isNull(schema.oauthAuthIntents.consumedAt),
    lt(schema.oauthAuthIntents.expiresAt, now.toISOString()),
  );

  if (dryRun) {
    const [row] = await db.select({ n: count() }).from(schema.oauthAuthIntents).where(where);
    return { ...emptyCategoryResult(), wouldAffect: row?.n ?? 0 };
  }

  let affected = 0;
  let lastChunkFull = false;
  for (let i = 0; i < maxChunks; i++) {
    const result = await db
      .delete(schema.oauthAuthIntents)
      .where(where)
      .limit(chunkSize)
      .returning({ id: schema.oauthAuthIntents.id });
    affected += result.length;
    lastChunkFull = result.length === chunkSize;
    if (!lastChunkFull) break;
  }
  const backlogRemaining = lastChunkFull
    ? await hasRowsMatching(db.select({ n: count() }).from(schema.oauthAuthIntents).where(where))
    : false;
  return { ...emptyCategoryResult(), affected, backlogRemaining };
}

/**
 * Shared chunked delete for the December 2026 policy-workflow categories
 * below — the same bounded shape as every other category in this file.
 */
/** Migration 0054: a shared snapshot blob that no scan resource references any more — its last
 * scan aged out of retention, was an expired anonymous scan, or belonged to a purged account.
 * Runs after every scan purge above. The `snapshot_hash` foreign key means a still-referenced
 * blob can never be deleted here (the statement would fail instead), and a new scan inserts its
 * blob in the same batch as the row that references it, so the sweep never races a write. */
function purgeOrphanedSnapshotBlobs(
  db: Database,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  return purgeOrphanedBlobs(
    db,
    schema.snapshotBlobs,
    sql`NOT EXISTS (SELECT 1 FROM scan_resources r WHERE r.snapshot_hash = ${schema.snapshotBlobs.hash})`,
    dryRun,
    chunkSize,
    maxChunks,
  );
}

/** Migration 0055: a shared evaluation record (crawler results and findings) that no scan
 * references any more. Same guarantees as the snapshot sweep: the `scans.evaluation_hash`
 * foreign key refuses to delete a record any remaining scan still uses, and a new scan writes
 * its record in the same batch as the scans row that references it. */
function purgeOrphanedEvaluationBlobs(
  db: Database,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  return purgeOrphanedBlobs(
    db,
    schema.evaluationBlobs,
    sql`NOT EXISTS (SELECT 1 FROM scans s WHERE s.evaluation_hash = ${schema.evaluationBlobs.hash})`,
    dryRun,
    chunkSize,
    maxChunks,
  );
}

/** Migration 0057: readiness assessments shared by scans, prospects and comparisons. Every
 * reference is a foreign key, so a blob still in use cannot be deleted. */
function purgeOrphanedReadinessBlobs(
  db: Database,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const hash = schema.readinessBlobs.hash;
  return purgeOrphanedBlobs(
    db,
    schema.readinessBlobs,
    sql`NOT EXISTS (SELECT 1 FROM readiness_assessments a WHERE a.blob_hash = ${hash})
      AND NOT EXISTS (SELECT 1 FROM prospects p WHERE p.blob_hash = ${hash})
      AND NOT EXISTS (SELECT 1 FROM peer_comparisons c WHERE c.target_hash = ${hash})
      AND NOT EXISTS (SELECT 1 FROM peer_comparisons c WHERE c.peer_hash = ${hash})`,
    dryRun,
    chunkSize,
    maxChunks,
  );
}

async function purgeOrphanedBlobs(
  db: Database,
  table: typeof schema.snapshotBlobs | typeof schema.evaluationBlobs | typeof schema.readinessBlobs,
  unreferenced: SQL,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the two blob tables share `hash`
  const t = table as any;
  if (dryRun) {
    const [row] = await db.select({ n: count() }).from(t).where(unreferenced);
    return { ...emptyCategoryResult(), wouldAffect: Number(row?.n ?? 0) };
  }
  let affected = 0;
  let lastChunkFull = false;
  for (let i = 0; i < maxChunks; i++) {
    const chunk = db.select({ hash: t.hash }).from(t).where(unreferenced).limit(chunkSize);
    const result = await db.delete(t).where(inArray(t.hash, chunk)).returning({ hash: t.hash });
    affected += result.length;
    lastChunkFull = result.length === chunkSize;
    if (!lastChunkFull) break;
  }
  const backlogRemaining = lastChunkFull
    ? await hasRowsMatching(
        db.select({ n: count() }).from(t).where(unreferenced) as Promise<{ n: number }[]>,
      )
    : false;
  return { ...emptyCategoryResult(), affected, backlogRemaining };
}

async function chunkedDelete(
  db: Database,
  table: SQLiteTable & { id: unknown },
  where: SQL | undefined,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- drizzle's table generics
  const t = table as any;
  if (dryRun) {
    const [row] = await db.select({ n: count() }).from(t).where(where);
    return { ...emptyCategoryResult(), wouldAffect: Number(row?.n ?? 0) };
  }
  let affected = 0;
  let lastChunkFull = false;
  for (let i = 0; i < maxChunks; i++) {
    const result = await db.delete(t).where(where).limit(chunkSize).returning({ id: t.id });
    affected += result.length;
    lastChunkFull = result.length === chunkSize;
    if (!lastChunkFull) break;
  }
  const backlogRemaining = lastChunkFull
    ? await hasRowsMatching(
        db.select({ n: count() }).from(t).where(where) as Promise<{ n: number }[]>,
      )
    : false;
  return { ...emptyCategoryResult(), affected, backlogRemaining };
}

/** Scenario share links: deleted 7 days after they expire or are revoked (they already stop
 * resolving at that instant — this only removes the dead token hash). */
async function purgeExpiredScenarioShares(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const cutoff = daysAgo(7, now);
  const where = or(
    lt(schema.scenarioShares.expiresAt, cutoff),
    lt(schema.scenarioShares.revokedAt, cutoff),
  );
  return chunkedDelete(db, schema.scenarioShares, where, dryRun, chunkSize, maxChunks);
}

/** Agency client group-review links: deleted 7 days after they expire or are revoked (they
 * already stop resolving at that instant — this only removes the dead token hash). */
async function purgeExpiredGroupReviewShares(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const cutoff = daysAgo(7, now);
  const where = or(
    lt(schema.groupReviewShares.expiresAt, cutoff),
    lt(schema.groupReviewShares.revokedAt, cutoff),
  );
  return chunkedDelete(db, schema.groupReviewShares, where, dryRun, chunkSize, maxChunks);
}

/** Scenario usage ledger: only the current UTC month is ever counted; ~13 months are kept for
 * admin capacity views and dispute questions, then deleted. */
async function purgeExpiredScenarioUsage(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const where = lt(schema.scenarioUsage.createdAt, daysAgo(400, now));
  return chunkedDelete(db, schema.scenarioUsage, where, dryRun, chunkSize, maxChunks);
}

/** Baseline verification history follows the domain owner's current plan history retention
 * (Free 30 days … Agency 36 months), exactly like owned-domain scan history. */
async function purgeExpiredBaselineVerifications(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const plans = await db
    .selectDistinct({ retentionDays: schema.plans.historyRetentionDays })
    .from(schema.plans);
  const total = emptyCategoryResult();
  if (dryRun) total.wouldAffect = 0;
  for (const plan of plans) {
    const domainIdsOnPlan = domainsForRetention(db, plan.retentionDays, now);
    const where = and(
      inArray(schema.baselineVerifications.domainId, domainIdsOnPlan),
      lt(schema.baselineVerifications.createdAt, daysAgo(plan.retentionDays, now)),
    );
    const result = await chunkedDelete(
      db,
      schema.baselineVerifications,
      where,
      dryRun,
      chunkSize,
      maxChunks,
    );
    total.affected += result.affected;
    if (dryRun) total.wouldAffect = (total.wouldAffect ?? 0) + (result.wouldAffect ?? 0);
    total.backlogRemaining = total.backlogRemaining || result.backlogRemaining;
  }
  return total;
}

/** Migration 0058: an archive goes once its newest evidence is older than the owner's plan keeps.
 * It covers one calendar month, so its oldest evidence can outlive the plan period by up to 31
 * days. The stored object is deleted by the sweep, 30 days after its record. */
async function purgeExpiredHistoryArchives(
  db: Database,
  now: Date,
  dryRun: boolean,
  chunkSize: number,
  maxChunks: number,
): Promise<CategoryResult> {
  const a = schema.historyArchives;
  const total = { ...emptyCategoryResult(), ...(dryRun ? { wouldAffect: 0 } : {}) };
  const plans = await db
    .selectDistinct({ days: schema.plans.historyRetentionDays })
    .from(schema.plans);
  for (const { days } of plans) {
    const where = and(
      inArray(a.domainId, domainsForRetention(db, days, now)),
      lt(a.lastAt, daysAgo(days, now)),
      sql`NOT EXISTS (SELECT 1 FROM scans s WHERE s.archive_id = ${a.id})`,
    );
    const result = await chunkedDelete(db, a, where, dryRun, chunkSize, maxChunks);
    total.affected += result.affected;
    if (dryRun) total.wouldAffect = (total.wouldAffect ?? 0) + (result.wouldAffect ?? 0);
    total.backlogRemaining = total.backlogRemaining || result.backlogRemaining;
  }
  return total;
}

/** Growth release (migration 0057) tables with a fixed lifetime. Client reports, portals and API
 * tokens stop resolving at once when they expire or are revoked; 30 days later the row goes too. */
function growthRules(now: Date) {
  const s = schema;
  const month = daysAgo(30, now);
  const nowIso = now.toISOString();
  return {
    expired_leads: [s.leads, lt(s.leads.expiresAt, nowIso)],
    expired_prospects: [s.prospects, lt(s.prospects.expiresAt, nowIso)],
    // Kept as long as a prospect result: both hold an assessment of a site as it was that day.
    expired_comparisons: [s.peerComparisons, lt(s.peerComparisons.createdAt, daysAgo(180, now))],
    expired_performance_imports: [
      s.performanceImports,
      lt(s.performanceImports.periodEnd, daysAgo(490, now).slice(0, 10)),
    ],
    expired_client_portals: [
      s.clientPortals,
      or(lt(s.clientPortals.expiresAt, month), lt(s.clientPortals.revokedAt, month)),
    ],
    expired_report_deliveries: [
      s.reportDeliveries,
      or(lt(s.reportDeliveries.expiresAt, month), lt(s.reportDeliveries.revokedAt, month)),
    ],
    expired_api_tokens: [
      s.apiTokens,
      or(lt(s.apiTokens.expiresAt, month), lt(s.apiTokens.revokedAt, month)),
    ],
    expired_outbox: [
      s.outbox,
      or(
        and(inArray(s.outbox.state, ["sent", "cancelled"]), lt(s.outbox.createdAt, month)),
        lt(s.outbox.createdAt, daysAgo(90, now)),
      ),
    ],
    expired_feature_usage: [s.featureUsage, lt(s.featureUsage.createdAt, daysAgo(400, now))],
  } satisfies Record<string, [SQLiteTable & { id: unknown }, SQL | undefined]>;
}

const CATEGORIES = [
  "expired_audit_continuations",
  "expired_oauth_intents",
  "anonymous_scans",
  "domain_scans",
  "deleted_accounts",
  "expired_entitlements",
  "orphaned_snapshot_blobs",
  "orphaned_evaluation_blobs",
  "orphaned_agency_logos",
  "expired_product_events",
  "expired_pilot_feedback_comments",
  "expired_security_events",
  "expired_read_notifications",
  "expired_scenario_shares",
  "expired_group_review_shares",
  "expired_scenario_usage",
  "expired_baseline_verifications",
  "expired_history_archives",
  "history_archive_sweep",
  "expired_leads",
  "expired_prospects",
  "expired_comparisons",
  "expired_performance_imports",
  "expired_client_portals",
  "expired_report_deliveries",
  "expired_api_tokens",
  "expired_outbox",
  "expired_feature_usage",
  // After everything that can hold a reference to a blob.
  "orphaned_readiness_blobs",
] as const;
type Category = (typeof CATEGORIES)[number];

export type DataRetentionResult = {
  // Flat fields preserved for existing callers/tests and the worker.ts log line.
  anonymousScansDeleted: number;
  domainScansDeleted: number;
  accountsPurged: number;
  entitlementsExpired: number;
  expiredContinuationsDeleted: number;
  expiredOAuthIntentsDeleted: number;
  orphanedAgencyLogosDeleted: number;
  productEventsDeleted: number;
  pilotFeedbackCommentsCleared: number;
  securityEventsDeleted: number;
  readNotificationsDeleted: number;
  dryRun: boolean;
  /** True if any category threw — the run still completed the categories that didn't fail. */
  hasErrors: boolean;
  /** True if any category hit its per-run chunk cap with real backlog still eligible. */
  hasBacklog: boolean;
  categories: Record<Category, CategoryResult>;
};

export type DataRetentionOptions = {
  /** When true, no data is modified — every category reports its real, exact `COUNT(*)`
   * (`wouldAffect`) instead. For admin/CLI verification before trusting a change to this job. */
  dryRun?: boolean;
  /** Overrides RETENTION_CHUNK_SIZE — exposed so tests can exercise the backlog-remaining path
   * without inserting tens of thousands of rows. Production callers should not need to set this. */
  chunkSize?: number;
  /** Overrides RETENTION_MAX_CHUNKS — same purpose as chunkSize above. */
  maxChunks?: number;
  /** The HISTORY_ARCHIVE R2 bucket: enables the history_archive_sweep category. */
  historyBucket?: R2Bucket;
  /** The AGENCY_LOGOS R2 bucket — enables the orphaned_agency_logos category (Phase 9,
   * RISK-010). Omitted in most test harnesses; the category is then a no-op. */
  agencyLogosBucket?: R2Bucket;
};

export async function runDataRetentionPurge(
  db: Database,
  now: Date = new Date(),
  options: DataRetentionOptions = {},
): Promise<DataRetentionResult> {
  const dryRun = options.dryRun ?? false;
  const chunkSize = options.chunkSize ?? RETENTION_CHUNK_SIZE;
  const maxChunks = options.maxChunks ?? RETENTION_MAX_CHUNKS;

  // Continuations before scans: an unconsumed, expired continuation is
  // never useful once its scan is gone anyway, but purging it first keeps
  // the anonymous-scan purge below from ever needing the migration
  // 0023 CASCADE as anything but a safety net, not the primary mechanism.
  const rules = growthRules(now);
  const purge = (rule: keyof typeof rules) => () =>
    chunkedDelete(db, rules[rule][0], rules[rule][1], dryRun, chunkSize, maxChunks);
  const runners: Record<Category, () => Promise<CategoryResult>> = {
    expired_audit_continuations: () =>
      purgeExpiredAuditContinuations(db, now, dryRun, chunkSize, maxChunks),
    expired_oauth_intents: () => purgeExpiredOAuthIntents(db, now, dryRun, chunkSize, maxChunks),
    anonymous_scans: () => purgeAnonymousScans(db, now, dryRun, chunkSize, maxChunks),
    domain_scans: () => purgeExpiredDomainScans(db, now, dryRun, chunkSize, maxChunks),
    deleted_accounts: () => purgeDeletedAccounts(db, now, dryRun, chunkSize, maxChunks),
    expired_entitlements: () => revertExpiredEntitlements(db, now, dryRun, chunkSize, maxChunks),
    orphaned_snapshot_blobs: () => purgeOrphanedSnapshotBlobs(db, dryRun, chunkSize, maxChunks),
    orphaned_evaluation_blobs: () => purgeOrphanedEvaluationBlobs(db, dryRun, chunkSize, maxChunks),
    orphaned_agency_logos: () => purgeOrphanedAgencyLogos(db, options.agencyLogosBucket, dryRun),
    expired_product_events: () => purgeExpiredProductEvents(db, now, dryRun, chunkSize, maxChunks),
    expired_pilot_feedback_comments: () =>
      purgeExpiredPilotFeedbackComments(db, now, dryRun, chunkSize, maxChunks),
    expired_security_events: () =>
      purgeExpiredSecurityEvents(db, now, dryRun, chunkSize, maxChunks),
    expired_read_notifications: () =>
      purgeExpiredReadNotifications(db, now, dryRun, chunkSize, maxChunks),
    expired_scenario_shares: () =>
      purgeExpiredScenarioShares(db, now, dryRun, chunkSize, maxChunks),
    expired_group_review_shares: () =>
      purgeExpiredGroupReviewShares(db, now, dryRun, chunkSize, maxChunks),
    expired_scenario_usage: () => purgeExpiredScenarioUsage(db, now, dryRun, chunkSize, maxChunks),
    expired_baseline_verifications: () =>
      purgeExpiredBaselineVerifications(db, now, dryRun, chunkSize, maxChunks),
    expired_history_archives: () =>
      purgeExpiredHistoryArchives(db, now, dryRun, chunkSize, maxChunks),
    history_archive_sweep: async () => {
      if (!options.historyBucket || dryRun) return emptyCategoryResult();
      const sweep = await sweepHistoryArchive(db, options.historyBucket, now);
      return {
        ...emptyCategoryResult(),
        affected: sweep.deleted,
        error: sweep.missing ? `${sweep.missing} archived files are missing` : null,
      };
    },
    expired_leads: purge("expired_leads"),
    expired_prospects: purge("expired_prospects"),
    expired_comparisons: purge("expired_comparisons"),
    expired_performance_imports: purge("expired_performance_imports"),
    expired_client_portals: purge("expired_client_portals"),
    expired_report_deliveries: purge("expired_report_deliveries"),
    expired_api_tokens: purge("expired_api_tokens"),
    expired_outbox: purge("expired_outbox"),
    expired_feature_usage: purge("expired_feature_usage"),
    orphaned_readiness_blobs: () => purgeOrphanedReadinessBlobs(db, dryRun, chunkSize, maxChunks),
  };

  const categories = {} as Record<Category, CategoryResult>;
  for (const category of CATEGORIES) {
    try {
      categories[category] = await runners[category]();
    } catch (error) {
      categories[category] = {
        ...emptyCategoryResult(),
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  return {
    expiredContinuationsDeleted: categories.expired_audit_continuations.affected,
    expiredOAuthIntentsDeleted: categories.expired_oauth_intents.affected,
    anonymousScansDeleted: categories.anonymous_scans.affected,
    domainScansDeleted: categories.domain_scans.affected,
    accountsPurged: categories.deleted_accounts.affected,
    entitlementsExpired: categories.expired_entitlements.affected,
    orphanedAgencyLogosDeleted: categories.orphaned_agency_logos.affected,
    productEventsDeleted: categories.expired_product_events.affected,
    pilotFeedbackCommentsCleared: categories.expired_pilot_feedback_comments.affected,
    securityEventsDeleted: categories.expired_security_events.affected,
    readNotificationsDeleted: categories.expired_read_notifications.affected,
    dryRun,
    hasErrors: CATEGORIES.some((c) => categories[c].error !== null),
    hasBacklog: CATEGORIES.some((c) => categories[c].backlogRemaining),
    categories,
  };
}
