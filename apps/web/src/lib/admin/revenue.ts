import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";

/** Subscription states that still entitle the account (matches `resolveRealEntitledPlan`). */
export const ENTITLING_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due"] as const;

/**
 * SQL predicate: the `users` row is backed by at least one real, entitling Paddle subscription.
 * A temporary entitlement grant changes `users.plan_id` but never creates a subscription, so it
 * can never make an account count as paid or contribute revenue.
 */
export const BACKED_BY_REAL_SUBSCRIPTION = sql<number>`exists (
  select 1 from subscriptions s
  join billing_customers bc on bc.id = s.billing_customer_id
  where bc.user_id = ${schema.users.id}
    and s.status in ('active', 'trialing', 'past_due')
)`;

export type RecurringRevenueEstimate = {
  /** Distinct paying accounts (one per user, however many active subscription rows it holds). */
  paidAccounts: number;
  byPlan: Record<string, number>;
  /** Monthly-equivalent recurring revenue: a monthly price as is, a yearly price ÷ 12. */
  mrrUsdCents: number;
  /** Paying accounts whose price could not be resolved from the catalog (counted at 0). */
  unpricedAccounts: number;
};

/**
 * Estimated recurring revenue from real Paddle subscriptions, priced from the DB-backed price
 * catalog (`plan_prices`, migration 0021) — never from the retired `plans.annual_price_usd_cents`
 * column, and never from temporary entitlement grants.
 *
 * Each paying account is counted once, using its most recently updated entitling subscription.
 * The price is that subscription's own `paddle_price_id` (current or legacy row, any interval);
 * if it is unknown, the current catalog price (production preferred) for the subscription's plan and billing
 * interval (monthly when the interval is unknown) is used instead.
 */
export async function estimateRecurringRevenue(
  db: Database,
  options: { excludeInternal: boolean },
): Promise<RecurringRevenueEstimate> {
  const conditions = [
    isNull(schema.users.deletedAt),
    inArray(schema.subscriptions.status, [...ENTITLING_SUBSCRIPTION_STATUSES]),
  ];
  if (options.excludeInternal) {
    conditions.push(eq(schema.users.isAdmin, false), eq(schema.users.isInternalTest, false));
  }

  const [rows, prices] = await Promise.all([
    db
      .select({
        userId: schema.users.id,
        planId: schema.subscriptions.planId,
        paddlePriceId: schema.subscriptions.paddlePriceId,
        billingInterval: schema.subscriptions.billingInterval,
      })
      .from(schema.subscriptions)
      .innerJoin(
        schema.billingCustomers,
        eq(schema.subscriptions.billingCustomerId, schema.billingCustomers.id),
      )
      .innerJoin(schema.users, eq(schema.billingCustomers.userId, schema.users.id))
      .where(and(...conditions))
      .orderBy(desc(schema.subscriptions.updatedAt)),
    db.select().from(schema.planPrices),
  ]);

  const byPriceId = new Map(prices.map((p) => [p.paddlePriceId, p]));
  // Current (non-legacy, offered-to-new-checkout) price for a plan and interval. The production
  // row is preferred; a database that only holds the sandbox catalog (local dev, tests) falls back
  // to it — both environments carry the same approved amounts.
  const currentPrice = (planId: string, interval: "month" | "year") => {
    const candidates = prices.filter(
      (p) => p.planId === planId && p.interval === interval && p.activeForNewCheckout && !p.legacy,
    );
    return candidates.find((p) => p.environment === "production") ?? candidates[0];
  };

  const seen = new Set<string>();
  const byPlan: Record<string, number> = {};
  let mrrUsdCents = 0;
  let unpricedAccounts = 0;
  for (const row of rows) {
    if (seen.has(row.userId)) continue;
    seen.add(row.userId);
    byPlan[row.planId] = (byPlan[row.planId] ?? 0) + 1;
    const price =
      (row.paddlePriceId ? byPriceId.get(row.paddlePriceId) : undefined) ??
      currentPrice(row.planId, row.billingInterval ?? "month");
    if (!price) {
      unpricedAccounts += 1;
      continue;
    }
    mrrUsdCents +=
      price.interval === "year" ? Math.round(price.amountUsdCents / 12) : price.amountUsdCents;
  }

  return { paidAccounts: seen.size, byPlan, mrrUsdCents, unpricedAccounts };
}
