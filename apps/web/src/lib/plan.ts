import { and, eq, sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";

export type Plan = typeof schema.plans.$inferSelect;

const GROWTH = [
  "importantUrlsPerDomain",
  "peerComparisonsPerMonth",
  "prospectAuditsPerMonth",
  "reportDestinationsLimit",
  "hostedPagesLimit",
  "widgetsLimit",
  "logAnalysisLevel",
  "clientPortalLevel",
  "guardLevel",
  "performanceImportsEnabled",
] as const;
export type GrowthAllowances = Pick<Plan, (typeof GROWTH)[number]>;
export const growthAllowances = (plan: Plan) =>
  Object.fromEntries(GROWTH.map((k) => [k, plan[k]])) as GrowthAllowances;

async function catalogPlan(db: Database, id: string) {
  const [plan] = await db
    .select()
    .from(schema.plans)
    .where(eq(schema.plans.id, id as Plan["id"]))
    .limit(1);
  if (!plan) throw new Error("Unknown plan id: " + id);
  return plan;
}

export function activeLifetimeTier(db: Database, userId: string) {
  return db
    .select({ tier: sql<number | null>`max(tier)`.as("tier") })
    .from(sql`appsumo_account_licenses`)
    .where(sql`user_id=${userId} AND state='active'`);
}

/** Catalog callers omit userId. Account callers combine each independently owned grant.
 * Paid-source identity remains in the subscription and license tables. */
export async function getPlan(db: Database, planId: string, userId?: string): Promise<Plan> {
  const base = await catalogPlan(db, planId);
  if (!userId) return base;
  const active = await activeLifetimeTier(db, userId).get();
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
    "importantUrlsPerDomain",
    "peerComparisonsPerMonth",
    "prospectAuditsPerMonth",
    "reportDestinationsLimit",
    "hostedPagesLimit",
    "widgetsLimit",
    "logAnalysisLevel",
    "clientPortalLevel",
    "guardLevel",
  ] as const)
    combined[k] = Math.max(base[k], lifetime[k]);
  for (const k of [
    "privateAtomFeedEnabled",
    "domainGroupsEnabled",
    "csvExportEnabled",
    "agencyBrandingEnabled",
    "performanceImportsEnabled",
    "executivePdfEnabled",
    "portfolioDashboardEnabled",
  ] as const)
    combined[k] = base[k] || lifetime[k];
  if (base.monitoringFrequency === "weekly") combined.monitoringFrequency = "weekly";
  return combined;
}

/** The plan of an account that is not signed in here, such as the owner of a shared page. */
export async function getPlanForUser(db: Database, userId: string): Promise<Plan> {
  const [user] = await db
    .select({ planId: schema.users.planId })
    .from(schema.users)
    .where(and(eq(schema.users.id, userId), eq(schema.users.status, "active")))
    .limit(1);
  // A suspended or closed account keeps no public allowances.
  return getPlan(db, user?.planId ?? "free", user ? userId : undefined);
}
