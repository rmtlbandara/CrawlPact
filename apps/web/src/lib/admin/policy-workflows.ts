import { and, count, eq, gte, lt, sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { STALE_RESERVATION_MS, utcPeriod } from "../policy/quota";
import { getBoolConfig, getIntConfig } from "../runtime-config";

/**
 * Super Admin aggregate view of the December 2026 policy workflows. Counts
 * only — never scenario text, paths, origins or share tokens (the same
 * privacy rule the product-event registry applies).
 */
export async function getPolicyWorkflowsDashboard(db: Database, now: Date = new Date()) {
  const period = utcPeriod(now);
  const staleBefore = new Date(now.getTime() - STALE_RESERVATION_MS).toISOString();
  const since30 = new Date(now.getTime() - 30 * 86_400_000).toISOString();

  const usageByStatus = await db
    .select({ status: schema.scenarioUsage.status, kind: schema.scenarioUsage.kind, n: count() })
    .from(schema.scenarioUsage)
    .where(eq(schema.scenarioUsage.period, period))
    .groupBy(schema.scenarioUsage.status, schema.scenarioUsage.kind);
  const [stale] = await db
    .select({ n: count() })
    .from(schema.scenarioUsage)
    .where(
      and(
        eq(schema.scenarioUsage.status, "reserved"),
        lt(schema.scenarioUsage.createdAt, staleBefore),
      ),
    );
  const [accounts] = await db
    .select({ n: sql<number>`count(distinct ${schema.scenarioUsage.userId})` })
    .from(schema.scenarioUsage)
    .where(
      and(eq(schema.scenarioUsage.period, period), eq(schema.scenarioUsage.status, "finalized")),
    );
  const [savedScenarios] = await db.select({ n: count() }).from(schema.policyScenarios);
  const [activeShares] = await db
    .select({ n: count() })
    .from(schema.scenarioShares)
    .where(
      and(
        sql`${schema.scenarioShares.revokedAt} IS NULL`,
        gte(schema.scenarioShares.expiresAt, now.toISOString()),
      ),
    );
  const packStates = await db
    .select({ state: schema.policyFixPacks.state, n: count() })
    .from(schema.policyFixPacks)
    .where(gte(schema.policyFixPacks.createdAt, since30))
    .groupBy(schema.policyFixPacks.state);
  const [activeBaselines] = await db
    .select({ n: count() })
    .from(schema.policyBaselines)
    .where(eq(schema.policyBaselines.status, "active"));
  const outcomes = await db
    .select({ outcome: schema.baselineVerifications.outcome, n: count() })
    .from(schema.baselineVerifications)
    .where(gte(schema.baselineVerifications.createdAt, since30))
    .groupBy(schema.baselineVerifications.outcome);
  const [anonymousToday] = await db
    .select({ n: count() })
    .from(schema.securityEvents)
    .where(
      and(
        eq(schema.securityEvents.eventType, "rate_limit"),
        eq(schema.securityEvents.target, "scenario_lab_anonymous"),
        gte(
          schema.securityEvents.createdAt,
          new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
          ).toISOString(),
        ),
      ),
    );

  return {
    period,
    flags: {
      scenarioLab: await getBoolConfig(db, "feature_scenario_lab_enabled", true),
      fixPacks: await getBoolConfig(db, "feature_fix_packs_enabled", true),
      baselines: await getBoolConfig(db, "feature_policy_baselines_enabled", true),
      anonymousDailyLimit: await getIntConfig(db, "scenario_anonymous_daily_limit", 3),
    },
    usage: usageByStatus.map((row) => ({
      status: row.status,
      kind: row.kind,
      count: Number(row.n),
    })),
    staleReservations: Number(stale?.n ?? 0),
    activeAccountsThisMonth: Number(accounts?.n ?? 0),
    anonymousRunsToday: Number(anonymousToday?.n ?? 0),
    savedScenarios: Number(savedScenarios?.n ?? 0),
    activeShares: Number(activeShares?.n ?? 0),
    fixPackStates30d: packStates.map((row) => ({ state: row.state, count: Number(row.n) })),
    activeBaselines: Number(activeBaselines?.n ?? 0),
    verificationOutcomes30d: outcomes.map((row) => ({
      outcome: row.outcome,
      count: Number(row.n),
    })),
  };
}
