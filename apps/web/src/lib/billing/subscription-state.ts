import { eq } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";

export type SubscriptionRow = typeof schema.subscriptions.$inferSelect;

/**
 * The single authoritative definition of "this billing customer currently has a real paid
 * subscription" — used by everything that needs to agree on it: the billing UI, new-checkout
 * eligibility (`/api/billing/checkout`), plan-change eligibility (`getActiveSubscriptionContext`
 * in `plan-change.ts`), and anywhere else that would otherwise re-derive its own definition.
 *
 * Found live in Production (Phase 3, 2026-09-22): the billing page and the plan-change endpoint
 * each independently ran `SELECT ... FROM subscriptions WHERE billing_customer_id = ? LIMIT 1`
 * with no `ORDER BY` and no check for more than one row. For most accounts (one subscription row,
 * ever) this coincidentally worked. The owner's own admin account has **three** rows with
 * `status = 'active'`: a 2026-07-28 Solo row missing `billing_interval`/`paddle_price_id`
 * (pre-dating full webhook field population), and *two* separately-created Agency/monthly rows
 * that are both still within their billing period as of this writing — the owner's own repeated
 * real-purchase testing, never consolidated. Whichever of the three the unordered `LIMIT 1`
 * happened to return decided the entire page: when it returned the malformed Solo row,
 * `billingInterval !== null` was false, so the page treated the account as having **no** active
 * subscription at all and rendered a fresh `CheckoutButton` for every plan — while the page's
 * separate "Current plan: Agency" text (read from `users.plan_id`, unaffected by this) showed the
 * account as a paying Agency subscriber one paragraph above. A closed overlay is exactly what
 * happened live; nothing was charged (`checkout.closed` before any payment info was entered) — but
 * the same defect would have let a real completed purchase there create a genuine duplicate
 * subscription, since `/api/billing/checkout` never checked existing billing state at all.
 */
export type CanonicalBillingState =
  | { kind: "no_subscription" }
  | { kind: "single"; subscription: SubscriptionRow }
  | { kind: "ambiguous"; candidates: SubscriptionRow[] };

const PAID_ACTIVE_STATUSES: ReadonlySet<SubscriptionRow["status"]> = new Set([
  "active",
  "trialing",
  "past_due",
]);

/**
 * A row counts as a real, actionable paid subscription only if it has everything a plan-change or
 * entitlement decision needs. `cancel_at_period_end` deliberately does **not** disqualify a row —
 * SRS billing semantics keep current entitlement active until the period genuinely ends, so a
 * subscription scheduled to cancel is still the account's one real subscription until then.
 */
function isWellFormedPaidActive(row: SubscriptionRow): boolean {
  return (
    PAID_ACTIVE_STATUSES.has(row.status) && row.billingInterval !== null && row.planId !== "free"
  );
}

/**
 * Pure classification, kept separate from the DB read so this exact decision — including the
 * "more than one real candidate is a data anomaly, never resolved by guessing" rule — is
 * unit-testable without D1, and so its result can never depend on incidental row order (unlike the
 * `LIMIT 1` it replaces, whose selected row was never guaranteed by any ORDER BY).
 */
export function classifyCanonicalBillingState(rows: SubscriptionRow[]): CanonicalBillingState {
  const candidates = rows.filter(isWellFormedPaidActive);
  if (candidates.length === 0) return { kind: "no_subscription" };
  if (candidates.length === 1) return { kind: "single", subscription: candidates[0]! };
  return { kind: "ambiguous", candidates };
}

export async function resolveCanonicalBillingState(
  db: Database,
  billingCustomerId: string,
): Promise<CanonicalBillingState> {
  const rows = await db
    .select()
    .from(schema.subscriptions)
    .where(eq(schema.subscriptions.billingCustomerId, billingCustomerId));
  return classifyCanonicalBillingState(rows);
}

/** Convenience wrapper for callers that only have a `userId` (most callers) — looks up the
 * account's one `billing_customers` row first. An account that has never subscribed (no billing
 * customer at all) is `no_subscription`, exactly like one with only cancelled/expired rows. */
export async function resolveCanonicalBillingStateForUser(
  db: Database,
  userId: string,
): Promise<CanonicalBillingState> {
  const [billingCustomer] = await db
    .select()
    .from(schema.billingCustomers)
    .where(eq(schema.billingCustomers.userId, userId))
    .limit(1);
  if (!billingCustomer) return { kind: "no_subscription" };
  return resolveCanonicalBillingState(db, billingCustomer.id);
}
