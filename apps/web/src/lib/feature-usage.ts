import { and, eq, gt, or, sql } from "drizzle-orm";
import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { STALE_RESERVATION_MS, nextUtcPeriodStart, utcPeriod } from "./policy/quota";

/**
 * Monthly work allowances for prospect audits and peer comparisons. Same rules as the Scenario Lab
 * ledger (policy/quota.ts): one conditional INSERT decides the last slot, a key is charged once,
 * a failed attempt is released, and an abandoned reservation stops counting after 10 minutes.
 */
type Kind = (typeof schema.featureUsage.$inferSelect)["kind"];

const LABEL: Record<Kind, string> = {
  prospect_audit: "prospect audits",
  peer_comparison: "comparisons",
};

const staleBefore = (now: Date) => new Date(now.getTime() - STALE_RESERVATION_MS).toISOString();

export async function countFeatureUsage(
  db: Database,
  userId: string,
  kind: Kind,
  now = new Date(),
): Promise<number> {
  const t = schema.featureUsage;
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(t)
    .where(
      and(
        eq(t.userId, userId),
        eq(t.kind, kind),
        eq(t.period, utcPeriod(now)),
        or(
          eq(t.status, "finalized"),
          and(eq(t.status, "reserved"), gt(t.createdAt, staleBefore(now))),
        ),
      ),
    );
  return Number(row?.n ?? 0);
}

function quotaError(kind: Kind, limit: number, now: Date): ApiError {
  const resetsAt = nextUtcPeriodStart(now);
  return new ApiError(
    "FEATURE_QUOTA_EXCEEDED",
    limit === 0
      ? `Your plan does not include ${LABEL[kind]}.`
      : `You have used all ${limit} ${LABEL[kind]} for this month. The allowance resets on ${resetsAt.slice(0, 10)} (UTC).`,
    { limit, resetsAt },
  );
}

/**
 * Runs `work` for one unit. A repeated key returns the earlier result id without a charge or a
 * second run. The unit is charged only when `work` succeeds.
 */
export async function chargeOnce(
  db: Database,
  params: {
    userId: string;
    kind: Kind;
    limit: number;
    idempotencyKey: string;
    payloadHash: string;
    now?: Date;
  },
  work: () => Promise<string>,
): Promise<{ resultId: string; replayed: boolean }> {
  const now = params.now ?? new Date();
  const at = now.toISOString();
  const period = utcPeriod(now);
  const t = schema.featureUsage;
  const id = crypto.randomUUID();
  const hasRoom = sql`(SELECT count(*) FROM feature_usage WHERE user_id=${params.userId} AND kind=${params.kind}
    AND period=${period} AND (status='finalized' OR (status='reserved' AND created_at>${staleBefore(now)})))<${params.limit}`;
  await db.run(sql`INSERT INTO feature_usage(id,user_id,kind,period,idempotency_key,payload_hash,status,created_at)
    SELECT ${id},${params.userId},${params.kind},${period},${params.idempotencyKey},${params.payloadHash},'reserved',${at}
    WHERE ${hasRoom} ON CONFLICT(user_id,idempotency_key) DO NOTHING`);
  const [row] = await db
    .select()
    .from(t)
    .where(and(eq(t.userId, params.userId), eq(t.idempotencyKey, params.idempotencyKey)))
    .limit(1);
  if (!row) throw quotaError(params.kind, params.limit, now);
  if (row.id !== id) {
    if (row.payloadHash !== params.payloadHash || row.kind !== params.kind)
      throw new ApiError("IDEMPOTENCY_CONFLICT", "This request key was used for something else.");
    if (row.status === "finalized" && row.resultId)
      return { resultId: row.resultId, replayed: true };
    // Take over a failed or abandoned attempt; a live one is still working.
    const retaken =
      await db.run(sql`UPDATE feature_usage SET status='reserved',created_at=${at},period=${period}
      WHERE id=${row.id} AND (status='released' OR (status='reserved' AND created_at<=${staleBefore(now)})) AND ${hasRoom}`);
    if (!retaken.meta.changes) {
      if (row.status === "released") throw quotaError(params.kind, params.limit, now);
      throw new ApiError("SCAN_ALREADY_RUNNING", "This request is still running.");
    }
  }
  try {
    const resultId = await work();
    await db
      .update(t)
      .set({ status: "finalized", resultId, finalizedAt: new Date().toISOString() })
      .where(eq(t.id, row.id));
    return { resultId, replayed: false };
  } catch (error) {
    await db
      .update(t)
      .set({ status: "released" })
      .where(and(eq(t.id, row.id), eq(t.status, "reserved")));
    throw error;
  }
}
