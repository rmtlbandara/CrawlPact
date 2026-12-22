import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import {
  DEFAULT_ABUSE_DETECTION_MIN_DISTINCT_CALLERS,
  DEFAULT_ABUSE_DETECTION_WINDOW_MS,
  getHighFrequencyTargets,
} from "../target-abuse";

/**
 * Operational capacity snapshot (Phase 11, Stage 11H). A read-only admin
 * view of the metrics `docs/operations/PHASE_11_OPERATIONAL_CAPACITY_VIEW.md`
 * documents in full, including which ones this function deliberately does
 * NOT compute and why (several of the metrics the phase named — Cloudflare
 * account plan, Worker CPU-limit error counts, build bundle size — are not
 * obtainable from inside a running Worker's own bindings at all; they
 * require the Cloudflare account-management API or CI build output, both
 * outside what this Worker can query about itself. Fabricating a number for
 * any of those would violate this codebase's "never present fabricated
 * data as a real outcome" rule — see CLAUDE.md — so this function reports
 * `null` for them with an explanation, not a guess).
 *
 * Every number below is a real, current D1/R2 query — no cached/estimated
 * values, matching this phase's "measure, don't assume" discipline
 * throughout (see `docs/performance/PHASE_11_PRODUCTION_CAPACITY_BASELINE.md`).
 */

export type OperationalCapacitySnapshot = {
  d1: {
    tableCount: number;
  };
  r2: {
    /** Bounded to the first 1,000 objects in AGENCY_LOGOS — this bucket has
     * no pagination need at real volume (see the Stage 11D orphan-cleanup
     * doc), but this is still a real count of what was actually listed, not
     * an extrapolation, and `truncated` discloses if the bound was hit. */
    agencyLogosObjectCount: number;
    truncated: boolean;
  };
  scans: {
    last24h: number;
    avgResourceBytesPerScan: number | null;
    avgFindingsPerScan: number | null;
    /** Derived from the same real formula used in the Stage 11A baseline:
     * 1 (scans) + real scan_resources rows/scan + real scan_crawler_results
     * rows/scan + real findings rows/scan, all measured from actual rows,
     * not the original design-time estimate. */
    avgD1StatementsPerScan: number | null;
  };
  monitoring: {
    dueNowCount: number;
    /** Null if nothing is currently overdue. */
    oldestOverdueNextScanAt: string | null;
    /** Phase 10: `domains.monitoring_state = 'paused'` — reached the consecutive target-failure pause threshold. */
    pausedDomainCount: number;
    /** Phase 10 (§22-23): `scans.status = 'internal_failure'` in the last 24h — CrawlPact's own processing failed, never counted toward a domain's failure streak. */
    platformFailureCountLast24h: number;
    /** Phase 10: a completed audit run that legitimately couldn't reach/parse the target in the last 24h (`target_unavailable`/`incomplete`). */
    targetFailureCountLast24h: number;
    /** Phase 10 (§26): active domains whose `next_scan_at` is more than 48h in the past — if this is ever nonzero, the claim-lock self-heal isn't keeping up (see docs/operations/MONITORING_STATE_RECONCILIATION.md). */
    longOverdueActiveDomainCount: number;
  };
  notifications: {
    /** Phase 10 (§55): created in the last 24h, across every source. */
    createdLast24h: number;
    /** Phase 10: currently active (unrevoked) private Atom feed tokens, in aggregate — never a raw token or a per-user breakdown. */
    activeAtomTokenCount: number;
    reconciliationLastRun: { status: string; startedAt: string; completedAt: string | null } | null;
  };
  /** Phase 12 (RISK-022): detection-only, never auto-blocking. Both fields
   * are counts derived from opaque HMAC digests — no raw target domain or
   * caller IP is surfaced here. */
  abuseMonitoring: {
    highFrequencyTargetCount: number;
    detectionWindowMinutes: number;
    minDistinctCallersThreshold: number;
  };
  retention: {
    lastRun: { status: string; startedAt: string; completedAt: string | null } | null;
  };
  /** Deliberately not computed — see the module doc comment and
   * docs/operations/PHASE_11_OPERATIONAL_CAPACITY_VIEW.md for why each is
   * out of a Worker's own reach. `d1SizeBytes` was attempted (`PRAGMA
   * page_count`/`page_size`) and found, via a real failing D1 call against
   * both this Miniflare harness and (per the Stage 11A baseline doc's own
   * methodology) production, to be a PRAGMA D1's binding API rejects with
   * SQLITE_AUTH — genuinely not obtainable from inside a Worker, not merely
   * unimplemented. */
  notAvailableFromThisWorker: {
    cloudflarePlan: null;
    workerCpuLimitErrors: null;
    bundleSizeBytes: null;
    d1SizeBytes: null;
  };
  /** Phase 9 (§39): aggregate-only, no per-account or per-domain detail. */
  agencyWorkspace: {
    accountsUsingDomainGroups: number;
    accountsWithAgencyBranding: number;
    importJobsLast30d: number;
    importJobFailuresLast30d: number;
    bulkActionJobsLast30d: number;
    bulkActionJobFailuresLast30d: number;
    domainCountsByPlan: Record<string, number>;
  };
};

export async function getOperationalCapacitySnapshot(
  db: Database,
  rawDb: D1Database,
  agencyLogos: R2Bucket,
): Promise<OperationalCapacitySnapshot> {
  const now = new Date();
  const nowIso = now.toISOString();
  const last24hIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const last30dIso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [
    tableCountRow,
    r2List,
    scansLast24hRow,
    avgResourceBytesRow,
    avgFindingsRow,
    scanCountRow,
    scanResourcesCountRow,
    scanCrawlerResultsCountRow,
    findingsCountRow,
    dueNowRows,
    lastRetentionRow,
    pausedDomainCountRow,
    platformFailureCountRow,
    targetFailureCountRow,
    longOverdueActiveDomainCountRow,
    notificationsCreatedLast24hRow,
    activeAtomTokenCountRow,
    lastReconciliationRow,
    accountsUsingDomainGroupsRow,
    accountsWithAgencyBrandingRow,
    importJobsLast30dRow,
    importJobFailuresLast30dRow,
    bulkActionJobsLast30dRow,
    bulkActionJobFailuresLast30dRow,
    domainCountsByPlanRows,
    highFrequencyTargets,
  ] = await Promise.all([
    // Raw D1 binding, not the Drizzle wrapper — sqlite_master queries
    // aren't expressible through Drizzle's query builder, and this is the
    // same real API (`D1Database.prepare().first()`) worker.ts and the
    // retention job already use directly for cases the builder can't cover.
    // (D1 database *size* was also attempted this way — `PRAGMA page_count`/
    // `page_size` — and found to be rejected by D1's binding API with
    // SQLITE_AUTH, confirmed by a real failing call against this exact
    // harness; that metric moved to `notAvailableFromThisWorker` instead.)
    rawDb
      .prepare(
        "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'",
      )
      .first<number>("n"),
    agencyLogos.list({ limit: 1000 }),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.scans)
      .where(sql`${schema.scans.startedAt} >= ${last24hIso}`),
    db
      .select({ n: sql<number>`avg(${schema.scanResources.contentSizeBytes})` })
      .from(schema.scanResources),
    db.select({ n: sql<number>`count(*)` }).from(schema.findingsAll),
    db.select({ n: sql<number>`count(*)` }).from(schema.scans),
    db.select({ n: sql<number>`count(*)` }).from(schema.scanResources),
    // Statements actually written per scan, not logical rows: scans written
    // before migration 0055 wrote one row per crawler result and finding;
    // later scans write one evaluation_blobs insert, and since migration 0054
    // one snapshot_blobs insert per stored resource snapshot.
    db.select({ n: sql<number>`count(*)` }).from(schema.scanCrawlerResults),
    db
      .select({
        n: sql<number>`(SELECT count(*) FROM findings) + (SELECT count(*) FROM scans WHERE evaluation_hash IS NOT NULL) + (SELECT count(*) FROM scan_resources WHERE snapshot_hash IS NOT NULL)`,
      })
      .from(schema.scans)
      .limit(1),
    db
      .select({ nextScanAt: schema.domains.nextScanAt })
      .from(schema.domains)
      .where(
        and(
          eq(schema.domains.monitoringState, "active"),
          isNull(schema.domains.deletedAt),
          or(isNull(schema.domains.nextScanAt), lte(schema.domains.nextScanAt, nowIso)),
        ),
      ),
    db
      .select({
        status: schema.scheduledJobRuns.status,
        startedAt: schema.scheduledJobRuns.startedAt,
        completedAt: schema.scheduledJobRuns.completedAt,
      })
      .from(schema.scheduledJobRuns)
      .where(eq(schema.scheduledJobRuns.jobName, "data_retention_purge"))
      .orderBy(sql`${schema.scheduledJobRuns.startedAt} desc`)
      .limit(1),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.domains)
      .where(and(eq(schema.domains.monitoringState, "paused"), isNull(schema.domains.deletedAt))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.scans)
      .where(
        sql`${schema.scans.status} = 'internal_failure' and ${schema.scans.startedAt} >= ${last24hIso}`,
      ),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.scans)
      .where(
        sql`${schema.scans.status} in ('target_unavailable', 'incomplete') and ${schema.scans.startedAt} >= ${last24hIso}`,
      ),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.domains)
      .where(
        and(
          eq(schema.domains.monitoringState, "active"),
          isNull(schema.domains.deletedAt),
          lte(
            schema.domains.nextScanAt,
            new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString(),
          ),
        ),
      ),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.notifications)
      .where(sql`${schema.notifications.createdAt} >= ${last24hIso}`),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.feedTokens)
      .where(isNull(schema.feedTokens.revokedAt)),
    db
      .select({
        status: schema.scheduledJobRuns.status,
        startedAt: schema.scheduledJobRuns.startedAt,
        completedAt: schema.scheduledJobRuns.completedAt,
      })
      .from(schema.scheduledJobRuns)
      .where(eq(schema.scheduledJobRuns.jobName, "notification_reconciliation"))
      .orderBy(sql`${schema.scheduledJobRuns.startedAt} desc`)
      .limit(1),
    db
      .select({ n: sql<number>`count(distinct ${schema.domains.ownerUserId})` })
      .from(schema.domains)
      .where(sql`${schema.domains.groupId} is not null`),
    db.select({ n: sql<number>`count(*)` }).from(schema.agencyBrandProfiles),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.portfolioImportJobs)
      .where(sql`${schema.portfolioImportJobs.createdAt} >= ${last30dIso}`),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.portfolioImportJobs)
      .where(
        sql`${schema.portfolioImportJobs.createdAt} >= ${last30dIso} and ${schema.portfolioImportJobs.status} != 'completed'`,
      ),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.bulkActionJobs)
      .where(sql`${schema.bulkActionJobs.createdAt} >= ${last30dIso}`),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.bulkActionJobs)
      .where(
        sql`${schema.bulkActionJobs.createdAt} >= ${last30dIso} and ${schema.bulkActionJobs.status} != 'completed'`,
      ),
    db
      .select({ planId: schema.users.planId, n: sql<number>`count(*)` })
      .from(schema.domains)
      .innerJoin(schema.users, eq(schema.domains.ownerUserId, schema.users.id))
      .where(isNull(schema.domains.deletedAt))
      .groupBy(schema.users.planId),
    getHighFrequencyTargets(db, {
      windowMs: DEFAULT_ABUSE_DETECTION_WINDOW_MS,
      minDistinctCallers: DEFAULT_ABUSE_DETECTION_MIN_DISTINCT_CALLERS,
    }),
  ]);

  const scanCount = Number(scanCountRow[0]?.n ?? 0);
  const avgD1StatementsPerScan =
    scanCount === 0
      ? null
      : 1 +
        Number(scanResourcesCountRow[0]?.n ?? 0) / scanCount +
        Number(scanCrawlerResultsCountRow[0]?.n ?? 0) / scanCount +
        Number(findingsCountRow[0]?.n ?? 0) / scanCount;

  const overdueTimestamps = dueNowRows
    .map((r) => r.nextScanAt)
    .filter((v): v is string => v !== null)
    .sort();

  return {
    d1: {
      tableCount: tableCountRow ?? 0,
    },
    r2: {
      agencyLogosObjectCount: r2List.objects.length,
      truncated: r2List.truncated,
    },
    scans: {
      last24h: Number(scansLast24hRow[0]?.n ?? 0),
      avgResourceBytesPerScan: avgResourceBytesRow[0]?.n ?? null,
      avgFindingsPerScan: scanCount === 0 ? null : Number(avgFindingsRow[0]?.n ?? 0) / scanCount,
      avgD1StatementsPerScan,
    },
    monitoring: {
      dueNowCount: dueNowRows.length,
      oldestOverdueNextScanAt: overdueTimestamps[0] ?? null,
      pausedDomainCount: Number(pausedDomainCountRow[0]?.n ?? 0),
      platformFailureCountLast24h: Number(platformFailureCountRow[0]?.n ?? 0),
      targetFailureCountLast24h: Number(targetFailureCountRow[0]?.n ?? 0),
      longOverdueActiveDomainCount: Number(longOverdueActiveDomainCountRow[0]?.n ?? 0),
    },
    notifications: {
      createdLast24h: Number(notificationsCreatedLast24hRow[0]?.n ?? 0),
      activeAtomTokenCount: Number(activeAtomTokenCountRow[0]?.n ?? 0),
      reconciliationLastRun: lastReconciliationRow[0] ?? null,
    },
    abuseMonitoring: {
      highFrequencyTargetCount: highFrequencyTargets.length,
      detectionWindowMinutes: DEFAULT_ABUSE_DETECTION_WINDOW_MS / 60_000,
      minDistinctCallersThreshold: DEFAULT_ABUSE_DETECTION_MIN_DISTINCT_CALLERS,
    },
    retention: {
      lastRun: lastRetentionRow[0] ?? null,
    },
    notAvailableFromThisWorker: {
      cloudflarePlan: null,
      workerCpuLimitErrors: null,
      bundleSizeBytes: null,
      d1SizeBytes: null,
    },
    agencyWorkspace: {
      accountsUsingDomainGroups: Number(accountsUsingDomainGroupsRow[0]?.n ?? 0),
      accountsWithAgencyBranding: Number(accountsWithAgencyBrandingRow[0]?.n ?? 0),
      importJobsLast30d: Number(importJobsLast30dRow[0]?.n ?? 0),
      importJobFailuresLast30d: Number(importJobFailuresLast30dRow[0]?.n ?? 0),
      bulkActionJobsLast30d: Number(bulkActionJobsLast30dRow[0]?.n ?? 0),
      bulkActionJobFailuresLast30d: Number(bulkActionJobFailuresLast30dRow[0]?.n ?? 0),
      domainCountsByPlan: Object.fromEntries(
        domainCountsByPlanRows.map((r) => [r.planId, Number(r.n)]),
      ),
    },
  };
}
