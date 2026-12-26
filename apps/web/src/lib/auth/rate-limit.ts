import { and, eq, gte, notInArray, sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";

type SecurityEventType = (typeof schema.securityEvents.$inferInsert)["eventType"];

export async function recordSecurityEvent(
  db: Database,
  eventType: SecurityEventType,
  fields: {
    userId?: string | null;
    ipHash?: string | null;
    target?: string | null;
    details?: unknown;
  } = {},
): Promise<void> {
  await db.insert(schema.securityEvents).values({
    eventType,
    userId: fields.userId ?? null,
    ipHash: fields.ipHash ?? null,
    target: fields.target ?? null,
    details: fields.details !== undefined ? JSON.stringify(fields.details) : null,
    createdAt: new Date().toISOString(),
  });
}

/**
 * D1-backed sliding-window counter (no KV/Durable Object binding exists in
 * this deployment — see apps/web/wrangler.jsonc). Adequate for the volumes
 * this endpoint class sees; revisit with a dedicated store if abuse volume
 * ever makes the extra query per request a real cost.
 */
/**
 * Every `target` value a scoped caller writes for "rate_limit" events. The anonymous-audit limiter
 * records the audited origin as its target, so it cannot use a single scope; it excludes these
 * instead. Before 2026-10-15 it counted all of them — including one RUM beacon per page view — so
 * a visitor who browsed about 20 pages was refused an audit for 24 hours. Keep this list in sync
 * with each caller's own constant (asserted in audit-abuse-prevention.integration.test.ts).
 */
export const NAMED_RATE_LIMIT_SCOPES = [
  "rum",
  "audit_continuation",
  "admin_action",
  "domain_csv_export",
  "agency_logo_upload",
  "scenario_lab_anonymous",
  "policy_data_export",
  "public_check",
  "public_form",
  "api_token",
] as const;

/** Anonymous Scenario Lab runs (UTC-day window) — see pages/api/scenario-lab/evaluate.ts. */
export const SCENARIO_LAB_RATE_LIMIT_SCOPE = "scenario_lab_anonymous";

export async function isRateLimited(
  db: Database,
  eventType: SecurityEventType,
  ipHash: string,
  options: { max: number; windowMs: number; scope?: string; excludeScopes?: readonly string[] },
): Promise<boolean> {
  const cutoff = new Date(Date.now() - options.windowMs).toISOString();
  const conditions = [
    eq(schema.securityEvents.eventType, eventType),
    eq(schema.securityEvents.ipHash, ipHash),
    gte(schema.securityEvents.createdAt, cutoff),
  ];
  // `scope` keeps unrelated callers of the same eventType (e.g. anonymous
  // audit rate limiting vs. admin-action rate limiting, both "rate_limit")
  // from sharing one counter — see require-admin.ts for the admin usage.
  if (options.scope) conditions.push(eq(schema.securityEvents.target, options.scope));
  if (options.excludeScopes?.length) {
    conditions.push(notInArray(schema.securityEvents.target, [...options.excludeScopes]));
  }
  // Served by idx_security_events_rate_limit (migration 0049), so the check reads only this
  // caller's recent rows, and it stops as soon as the threshold is reached. Without both, every
  // rate-limited request scanned the whole rate-limit history (2026-12-10 D1 read-limit incident).
  const rows = await db
    .select({ id: schema.securityEvents.id })
    .from(schema.securityEvents)
    .where(and(...conditions))
    .limit(Math.max(1, options.max));
  return rows.length >= options.max;
}

/**
 * Takes one slot in a window, or returns null when none is left. The count and the insert are one
 * statement, so requests that arrive together cannot all pass. Use this wherever the work behind
 * the limit is expensive. `releaseRateLimitSlot` gives the slot back when no work was done.
 */
export async function takeRateLimitSlot(
  db: Database,
  key: string,
  options: { scope: (typeof NAMED_RATE_LIMIT_SCOPES)[number]; max: number; windowMs: number },
): Promise<number | null> {
  const now = Date.now();
  const cutoff = new Date(now - options.windowMs).toISOString();
  const [row] = await db.all<{ id: number }>(sql`
    INSERT INTO security_events(event_type,ip_hash,target,created_at)
    SELECT 'rate_limit',${key},${options.scope},${new Date(now).toISOString()}
    WHERE (SELECT count(*) FROM security_events WHERE event_type='rate_limit' AND ip_hash=${key}
      AND target=${options.scope} AND created_at>=${cutoff})<${options.max}
    RETURNING id`);
  return row?.id ?? null;
}

export async function releaseRateLimitSlot(db: Database, id: number): Promise<void> {
  await db.delete(schema.securityEvents).where(eq(schema.securityEvents.id, id));
}
