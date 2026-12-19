import { eq, sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";

export type Plan = typeof schema.plans.$inferSelect;

async function catalogPlan(db: Database, id: string) {
  const [plan] = await db
    .select()
    .from(schema.plans)
    .where(eq(schema.plans.id, id as Plan["id"]))
    .limit(1);
  if (!plan) throw new Error("Unknown plan id: " + id);
  return plan;
}

/** Catalog callers omit userId. Account callers combine each independently owned grant.
 * Paid-source identity remains in the subscription and license tables. */
export async function getPlan(db: Database, planId: string, userId?: string): Promise<Plan> {
  const base = await catalogPlan(db, planId);
  if (!userId) return base;
  const active = await db.get<{ tier: number }>(
    sql`SELECT CASE WHEN EXISTS(SELECT 1 FROM appsumo_licenses WHERE owner_id=${userId}) THEN
      (SELECT max(tier) FROM appsumo_account_licenses WHERE user_id=${userId} AND state='active') END AS tier`,
  );
  if (!active?.tier) return base;
  const lifetime = await catalogPlan(db, "as231510_" + active.tier);
  const combined = {
    ...lifetime,
    name: base.id === "free" ? lifetime.name : lifetime.name + " + " + base.name,
  };
  for (const k of [
    "savedDomainLimit",
    "historyRetentionDays",
    "manualRescansPerDomainPerMonth",
    "batchImportLimit",
    "scenarioEvaluationsPerMonth",
    "scenarioPathsPerRun",
    "savedScenariosLimit",
    "baselineRevisionsRetained",
  ] as const)
    combined[k] = Math.max(base[k], lifetime[k]);
  for (const k of [
    "privateAtomFeedEnabled",
    "domainGroupsEnabled",
    "csvExportEnabled",
    "agencyBrandingEnabled",
  ] as const)
    combined[k] = base[k] || lifetime[k];
  if (base.monitoringFrequency === "weekly") combined.monitoringFrequency = "weekly";
  return combined;
}
