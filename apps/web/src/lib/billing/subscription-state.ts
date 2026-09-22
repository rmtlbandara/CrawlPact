import { eq, inArray } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";

export type SubscriptionRow = typeof schema.subscriptions.$inferSelect;

/**
 * The single authoritative definition of "this billing customer currently has a real paid
 * subscription" — used by everything that needs to agree on it: the billing UI, new-checkout
 * eligibility (`/api/billing/checkout`), plan-change eligibility (`getActiveSubscriptionContext`
 * in `plan-change.ts`), entitlement reconciliation after a webhook (`webhook-processor.ts`), and
 * anywhere else that would otherwise re-derive its own definition.
 *
 * Found live in Production (Phase 3, 2026-09-22): the billing page and the plan-change endpoint
 * each independently ran `SELECT ... FROM subscriptions WHERE billing_customer_id = ? LIMIT 1`
 * with no `ORDER BY` and no check for more than one row. The owner's own admin account has
 * **three** rows with `status = 'active'`: a 2026-07-28 Solo row missing `billing_interval`/
 * `paddle_price_id` (pre-dating full webhook field population), and *two* separately-created
 * Agency/monthly rows that are both still within their billing period — the owner's own repeated
 * real-purchase testing, never consolidated.
 *
 * **Corrected on review, same day**: the first version of this file filtered out a row missing
 * `billing_interval` *before* counting candidates — so a lone `active` row with incomplete local
 * metadata was treated as `no_subscription` (would have let a new checkout through, still wrong)
 * and a malformed `active` row next to one well-formed `active` row was treated as `single` (the
 * malformed one "loses" and is ignored). Both are unsafe: nothing about *local* incompleteness is
 * evidence that Paddle doesn't still consider that row a live, billing subscription — the correct
 * response to "we don't have complete data about a row that looks active" is to refuse, the same
 * as genuine ambiguity, never to guess it away in either direction. The fix: **whether a row
 * counts toward the account having a subscription at all is decided by `status` alone**
 * (`active`/`trialing`/`past_due` — completeness plays no part in that count); metadata
 * completeness only decides whether an already-established single subscription is safe to *act
 * on* (`single` vs `incomplete`).
 */
export type CanonicalBillingState =
  | { kind: "no_subscription" }
  | { kind: "single"; subscription: SubscriptionRow }
  /** Exactly one status-active-like row exists, but it's missing data (`billing_interval`, or a
   * `free` `plan_id`) needed to safely act on it — e.g. a pre-Phase-6 row. Treated as a refusal,
   * identically to `ambiguous`, by every caller: never silently ignored (that could hide a real
   * live subscription) and never silently trusted (there's nothing complete enough to act on). */
  | { kind: "incomplete"; subscription: SubscriptionRow }
  | { kind: "ambiguous"; candidates: SubscriptionRow[] };

const PAID_ACTIVE_STATUSES: ReadonlySet<SubscriptionRow["status"]> = new Set([
  "active",
  "trialing",
  "past_due",
]);

/** Whether this row's `status` alone means "this billing customer currently has an entitlement
 * riding on this row" — independent of whether we have complete local data about it. A cancelled,
 * expired or paused row is never active-like regardless of what else is (in)complete about it. */
function isActiveLikeStatus(row: SubscriptionRow): boolean {
  return PAID_ACTIVE_STATUSES.has(row.status);
}

/** Once a row is known to be the account's one active-like row, this decides whether there's
 * enough local data to actually act on it (grant/compare a plan, offer plan-change, etc.).
 * `cancel_at_period_end` deliberately does **not** disqualify a row — SRS billing semantics keep
 * current entitlement active until the period genuinely ends. */
function isWellFormed(row: SubscriptionRow): boolean {
  return row.billingInterval !== null && row.planId !== "free";
}

/**
 * Pure classification, kept separate from the DB read so this exact decision — including the
 * "more than one real candidate, or one we can't fully trust, is never resolved by guessing" rule
 * — is unit-testable without D1, and so its result can never depend on incidental row order
 * (unlike the `LIMIT 1` it replaces, whose selected row was never guaranteed by any `ORDER BY`).
 */
export function classifyCanonicalBillingState(rows: SubscriptionRow[]): CanonicalBillingState {
  const activeLike = rows.filter(isActiveLikeStatus);
  if (activeLike.length === 0) return { kind: "no_subscription" };
  if (activeLike.length === 1) {
    const only = activeLike[0]!;
    return isWellFormed(only)
      ? { kind: "single", subscription: only }
      : { kind: "incomplete", subscription: only };
  }
  return { kind: "ambiguous", candidates: activeLike };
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

export type ProblematicBillingAccount = {
  billingCustomerId: string;
  kind: "ambiguous" | "incomplete";
  candidateCount: number;
};

/**
 * System-wide sweep for `evaluateOperationalAlerts` (`admin/operational-alerts.ts`) — every
 * billing customer whose canonical state is `ambiguous` or `incomplete` right now, so the
 * condition is a visible, deduplicated admin alert rather than something only surfaced the moment
 * a customer happens to hit `/app/billing` or try to check out. Reads every active-like
 * subscription row once (bounded by real subscriber count, not scan-scale) rather than one query
 * per billing customer.
 */
export async function findProblematicBillingAccounts(
  db: Database,
): Promise<ProblematicBillingAccount[]> {
  const rows = await db
    .select()
    .from(schema.subscriptions)
    .where(inArray(schema.subscriptions.status, ["active", "trialing", "past_due"]));

  const byCustomer = new Map<string, SubscriptionRow[]>();
  for (const row of rows) {
    const existing = byCustomer.get(row.billingCustomerId);
    if (existing) existing.push(row);
    else byCustomer.set(row.billingCustomerId, [row]);
  }

  const problems: ProblematicBillingAccount[] = [];
  for (const [billingCustomerId, customerRows] of byCustomer) {
    const state = classifyCanonicalBillingState(customerRows);
    if (state.kind === "ambiguous") {
      problems.push({
        billingCustomerId,
        kind: "ambiguous",
        candidateCount: state.candidates.length,
      });
    } else if (state.kind === "incomplete") {
      problems.push({ billingCustomerId, kind: "incomplete", candidateCount: 1 });
    }
  }
  return problems;
}
