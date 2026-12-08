import { and, eq, gt, or, sql } from "drizzle-orm";
import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { getBoolConfig } from "../runtime-config";

/**
 * Authenticated Scenario Lab usage ledger (December 2026 amendment §7).
 *
 * - Counts *completed distinct evaluations* per account per UTC calendar
 *   month (`period` = "YYYY-MM").
 * - Reserve before processing: one conditional INSERT … SELECT that only
 *   inserts while the month's live count is under the limit. D1 serialises
 *   writes, so two concurrent requests cannot both take the last slot.
 * - Idempotent: (user, Idempotency-Key) is unique. A retry with the same key
 *   and the same payload replays without charging; the same key with a
 *   different payload is IDEMPOTENCY_CONFLICT.
 * - Finalize on success; release on internal failure. A reservation older
 *   than STALE_RESERVATION_MS stops counting (bounded recovery from a
 *   crashed request) and is shown to Super Admin as stale.
 * - Opening, exporting or sharing a saved result never touches this ledger.
 */

export const STALE_RESERVATION_MS = 10 * 60 * 1000;

export type FeatureFlag =
  "feature_scenario_lab_enabled" | "feature_fix_packs_enabled" | "feature_policy_baselines_enabled";

export async function assertFeatureEnabled(db: Database, flag: FeatureFlag): Promise<void> {
  if (!(await getBoolConfig(db, flag, true))) {
    throw new ApiError(
      "FEATURE_DISABLED",
      "This capability is temporarily switched off. Saved results remain available.",
    );
  }
}

export function utcPeriod(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function nextUtcPeriodStart(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
}

function liveCondition(userId: string, period: string, now: Date) {
  const staleBefore = new Date(now.getTime() - STALE_RESERVATION_MS).toISOString();
  return and(
    eq(schema.scenarioUsage.userId, userId),
    eq(schema.scenarioUsage.period, period),
    or(
      eq(schema.scenarioUsage.status, "finalized"),
      and(
        eq(schema.scenarioUsage.status, "reserved"),
        gt(schema.scenarioUsage.createdAt, staleBefore),
      ),
    ),
  );
}

export async function countUsage(db: Database, userId: string, now: Date = new Date()) {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(schema.scenarioUsage)
    .where(liveCondition(userId, utcPeriod(now), now));
  return Number(row?.n ?? 0);
}

export type Reservation =
  | { kind: "reserved"; usageId: string }
  | { kind: "replay"; usageId: string; status: "reserved" | "finalized" | "released" };

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,128}$/;

export function parseIdempotencyKey(request: Request): string {
  const key = request.headers.get("Idempotency-Key") ?? "";
  if (!IDEMPOTENCY_KEY.test(key)) {
    throw new ApiError(
      "VALIDATION_FAILED",
      "An Idempotency-Key header (16–128 URL-safe characters) is required.",
    );
  }
  return key;
}

export async function reserveEvaluation(
  db: Database,
  params: {
    userId: string;
    idempotencyKey: string;
    payloadHash: string;
    limit: number;
    kind: "evaluation" | "fix_pack";
    now?: Date;
  },
): Promise<Reservation> {
  const now = params.now ?? new Date();
  const period = utcPeriod(now);

  const [existing] = await db
    .select()
    .from(schema.scenarioUsage)
    .where(
      and(
        eq(schema.scenarioUsage.userId, params.userId),
        eq(schema.scenarioUsage.idempotencyKey, params.idempotencyKey),
      ),
    )
    .limit(1);
  if (existing) {
    if (existing.payloadHash !== params.payloadHash) {
      throw new ApiError(
        "IDEMPOTENCY_CONFLICT",
        "This Idempotency-Key was already used for a different request.",
      );
    }
    if (existing.status !== "released") {
      return { kind: "replay", usageId: existing.id, status: existing.status };
    }
    // A released (failed) attempt may be retried with the same key: re-reserve it in place.
    const staleBefore = new Date(now.getTime() - STALE_RESERVATION_MS).toISOString();
    const result = await db.run(sql`
      UPDATE scenario_usage SET status = 'reserved', created_at = ${now.toISOString()}, period = ${period}
      WHERE id = ${existing.id} AND status = 'released'
        AND (SELECT count(*) FROM scenario_usage
             WHERE user_id = ${params.userId} AND period = ${period}
               AND (status = 'finalized' OR (status = 'reserved' AND created_at > ${staleBefore}))) < ${params.limit}
    `);
    if ((result.meta?.changes ?? 0) === 0) throw quotaError(params.limit, now);
    return { kind: "reserved", usageId: existing.id };
  }

  const usageId = crypto.randomUUID();
  const staleBefore = new Date(now.getTime() - STALE_RESERVATION_MS).toISOString();
  await db.run(sql`
    INSERT INTO scenario_usage (id, user_id, period, idempotency_key, payload_hash, kind, status, created_at)
    SELECT ${usageId}, ${params.userId}, ${period}, ${params.idempotencyKey}, ${params.payloadHash},
           ${params.kind}, 'reserved', ${now.toISOString()}
    WHERE (SELECT count(*) FROM scenario_usage
           WHERE user_id = ${params.userId} AND period = ${period}
             AND (status = 'finalized' OR (status = 'reserved' AND created_at > ${staleBefore}))) < ${params.limit}
    ON CONFLICT (user_id, idempotency_key) DO NOTHING
  `);

  const [row] = await db
    .select()
    .from(schema.scenarioUsage)
    .where(
      and(
        eq(schema.scenarioUsage.userId, params.userId),
        eq(schema.scenarioUsage.idempotencyKey, params.idempotencyKey),
      ),
    )
    .limit(1);
  if (!row) throw quotaError(params.limit, now);
  if (row.id !== usageId) {
    // A concurrent request with the same key won the insert.
    if (row.payloadHash !== params.payloadHash) {
      throw new ApiError(
        "IDEMPOTENCY_CONFLICT",
        "This Idempotency-Key was already used for a different request.",
      );
    }
    return { kind: "replay", usageId: row.id, status: row.status };
  }
  return { kind: "reserved", usageId };
}

function quotaError(limit: number, now: Date): ApiError {
  return new ApiError(
    "SCENARIO_QUOTA_EXCEEDED",
    `Your plan includes ${limit.toLocaleString("en-US")} scenario evaluations per calendar month (UTC). The allowance resets on ${nextUtcPeriodStart(now).slice(0, 10)}.`,
    { limit, resetsAt: nextUtcPeriodStart(now) },
  );
}

export async function finalizeEvaluation(db: Database, usageId: string): Promise<void> {
  await db
    .update(schema.scenarioUsage)
    .set({ status: "finalized", finalizedAt: new Date().toISOString() })
    .where(and(eq(schema.scenarioUsage.id, usageId), eq(schema.scenarioUsage.status, "reserved")));
}

export async function releaseEvaluation(db: Database, usageId: string): Promise<void> {
  await db
    .update(schema.scenarioUsage)
    .set({ status: "released" })
    .where(and(eq(schema.scenarioUsage.id, usageId), eq(schema.scenarioUsage.status, "reserved")));
}
