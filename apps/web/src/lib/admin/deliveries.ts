import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";

/**
 * Operator view of the December 2026 release (ADR-0014): outgoing deliveries, monthly work and
 * stored volume. It returns counts, ids and error codes. It never returns a destination, an email
 * address, a payload or a customer's page.
 */
export const D1_MAX_BYTES = 10 * 1024 ** 3;
/** The storage plan starts at 5 GB. See docs/operations/STORAGE_EXPANSION_RUNBOOK.md. */
export const D1_WARNING_BYTES = 4 * 1024 ** 3;
export const D1_ACTION_BYTES = 5 * 1024 ** 3;
const HOUR = 3_600_000;

export async function databaseBytes(rawDb: D1Database): Promise<number | null> {
  const { meta } = await rawDb.prepare("SELECT 1").all();
  return typeof meta.size_after === "number" ? meta.size_after : null;
}

export async function deliverySignals(db: Database, now = new Date()) {
  const at = now.toISOString();
  const day = new Date(now.getTime() - 24 * HOUR).toISOString();
  const row = await db.get<{ oldestDue: string | null; stopped: number }>(sql`SELECT
    (SELECT min(o.next_attempt_at) FROM outbox o WHERE o.state='queued' AND o.next_attempt_at<=${at}
      AND EXISTS (SELECT 1 FROM runtime_configuration r WHERE r.value='true' AND r.key=
        CASE o.channel WHEN 'email' THEN 'feature_report_email_enabled' ELSE 'feature_webhooks_enabled' END)) AS oldestDue,
    (SELECT count(*) FROM outbox WHERE state IN ('dead','uncertain') AND created_at>=${day}) AS stopped`);
  return {
    oldestDueMinutes: row?.oldestDue
      ? Math.max(0, Math.round((now.getTime() - Date.parse(row.oldestDue)) / 60_000))
      : 0,
    stoppedLast24h: row?.stopped ?? 0,
  };
}

export async function deliveryOverview(db: Database, rawDb: D1Database, now = new Date()) {
  const week = new Date(now.getTime() - 7 * 24 * HOUR).toISOString();
  const period = now.toISOString().slice(0, 7);
  const o = schema.outbox;
  const [signals, states, stopped, usage, totals, bytes] = await Promise.all([
    deliverySignals(db, now),
    db
      .select({ channel: o.channel, state: o.state, n: sql<number>`count(*)` })
      .from(o)
      .groupBy(o.channel, o.state),
    db
      .select({
        id: o.id,
        channel: o.channel,
        state: o.state,
        error: o.lastError,
        attempts: o.attempts,
        createdAt: o.createdAt,
      })
      .from(o)
      .where(inArray(o.state, ["dead", "uncertain"]))
      .orderBy(desc(o.createdAt))
      .limit(50),
    db.all<{
      planId: string;
      kind: string;
      units: number;
      accounts: number;
    }>(sql`SELECT u.plan_id AS planId,
        f.kind, count(*) AS units, count(DISTINCT f.user_id) AS accounts
      FROM feature_usage f JOIN users u ON u.id=f.user_id
      WHERE f.period=${period} AND f.status='finalized' GROUP BY u.plan_id, f.kind ORDER BY f.kind, u.plan_id`),
    db.get<Record<string, number>>(sql`SELECT
      (SELECT count(*) FROM readiness_assessments WHERE observed_at>=${week}) AS checks,
      (SELECT count(*) FROM readiness_issues WHERE state='open') AS openIssues,
      (SELECT count(*) FROM prospect_pages WHERE state='active') AS pages,
      (SELECT count(*) FROM leads) AS leads,
      (SELECT count(*) FROM client_portals WHERE revoked_at IS NULL) AS portals,
      (SELECT count(*) FROM report_schedules WHERE state='active') AS schedules,
      (SELECT count(*) FROM report_deliveries WHERE created_at>=${week}) AS reports,
      (SELECT count(*) FROM performance_imports) AS imports,
      (SELECT count(*) FROM webhook_endpoints WHERE state='active') AS webhooks,
      (SELECT count(*) FROM api_tokens WHERE revoked_at IS NULL) AS tokens,
      (SELECT coalesce(sum(length(json)),0) FROM readiness_blobs) AS readinessBytes`),
    databaseBytes(rawDb),
  ]);
  return { signals, states, stopped, usage, totals: totals!, bytes, period };
}

/** Puts one stopped delivery back in the queue. The normal worker sends it, so consent, plan and
 * destination are checked again before anything leaves. */
export async function replayDelivery(db: Database, id: string): Promise<boolean> {
  const o = schema.outbox;
  const rows = await db
    .update(o)
    .set({
      state: "queued",
      attempts: 0,
      lastError: null,
      leaseUntil: null,
      nextAttemptAt: new Date().toISOString(),
    })
    .where(and(eq(o.id, id), inArray(o.state, ["dead", "uncertain"])))
    .returning({ id: o.id });
  return rows.length > 0;
}

/** Counts for one account, for support. */
export async function accountGrowthCounts(db: Database, userId: string) {
  const period = new Date().toISOString().slice(0, 7);
  return (await db.get<Record<string, number>>(sql`SELECT
    (SELECT count(*) FROM feature_usage WHERE user_id=${userId} AND period=${period} AND kind='peer_comparison' AND status<>'released') AS comparisonsThisMonth,
    (SELECT count(*) FROM feature_usage WHERE user_id=${userId} AND period=${period} AND kind='prospect_audit' AND status<>'released') AS prospectAuditsThisMonth,
    (SELECT count(*) FROM prospect_pages WHERE user_id=${userId} AND state='active') AS hostedPagesAndWidgets,
    (SELECT count(*) FROM report_schedules WHERE user_id=${userId} AND state='active') AS activeSchedules,
    (SELECT count(*) FROM client_portals WHERE user_id=${userId} AND revoked_at IS NULL) AS clientPortals,
    (SELECT count(*) FROM performance_imports i JOIN domains d ON d.id=i.domain_id WHERE d.owner_user_id=${userId}) AS performanceImports,
    (SELECT count(*) FROM webhook_endpoints WHERE user_id=${userId} AND state='active') AS activeWebhooks,
    (SELECT count(*) FROM outbox WHERE user_id=${userId} AND state IN ('dead','uncertain')) AS stoppedDeliveries`))!;
}
