import { describe, expect, it } from "vitest";
import { classifyCanonicalBillingState, type SubscriptionRow } from "./subscription-state";

let seq = 0;
function row(overrides: Partial<SubscriptionRow>): SubscriptionRow {
  seq += 1;
  const now = new Date(2026, 0, 1).toISOString();
  return {
    id: `sub-row-${seq}`,
    billingCustomerId: "bc-1",
    paddleSubscriptionId: `sub_${seq}`,
    planId: "agency",
    status: "active",
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    lastPaddleEventId: null,
    lastAppliedOccurredAt: null,
    syncError: null,
    paddlePriceId: "pri_1",
    billingInterval: "month",
    scheduledPlanId: null,
    scheduledPaddlePriceId: null,
    scheduledChangeEffectiveAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("classifyCanonicalBillingState", () => {
  it("classifies no rows as no_subscription (a Free account that never subscribed)", () => {
    expect(classifyCanonicalBillingState([])).toEqual({ kind: "no_subscription" });
  });

  it("classifies a single well-formed active row as single", () => {
    const active = row({ status: "active" });
    expect(classifyCanonicalBillingState([active])).toEqual({
      kind: "single",
      subscription: active,
    });
  });

  it("classifies trialing and past_due as single too — both are paid-active states", () => {
    expect(classifyCanonicalBillingState([row({ status: "trialing" })])).toMatchObject({
      kind: "single",
    });
    expect(classifyCanonicalBillingState([row({ status: "past_due" })])).toMatchObject({
      kind: "single",
    });
  });

  it("a row scheduled to cancel at period end is still the one real subscription until then", () => {
    const scheduled = row({ status: "active", cancelAtPeriodEnd: true });
    expect(classifyCanonicalBillingState([scheduled])).toEqual({
      kind: "single",
      subscription: scheduled,
    });
  });

  it("classifies only cancelled/expired/paused rows as no_subscription — a new checkout may be allowed", () => {
    const state = classifyCanonicalBillingState([
      row({ status: "cancelled" }),
      row({ status: "expired" }),
      row({ status: "paused" }),
    ]);
    expect(state).toEqual({ kind: "no_subscription" });
  });

  it("a cancelled/expired row with incomplete data is still ignorable — status alone decides whether it counts at all", () => {
    const state = classifyCanonicalBillingState([
      row({ status: "cancelled", billingInterval: null, paddlePriceId: null }),
      row({ status: "expired", billingInterval: null, paddlePriceId: null }),
    ]);
    expect(state).toEqual({ kind: "no_subscription" });
  });

  it("fails closed (incomplete), never no_subscription, for a lone active row missing billing_interval — local incompleteness is never proof there is no live subscription", () => {
    const malformed = row({ status: "active", billingInterval: null, paddlePriceId: null });
    expect(classifyCanonicalBillingState([malformed])).toEqual({
      kind: "incomplete",
      subscription: malformed,
    });
  });

  it.each(["active", "trialing", "past_due"] as const)(
    "a lone malformed %s row is incomplete, blocking new checkout and plan-change alike",
    (status) => {
      const malformed = row({ status, billingInterval: null, paddlePriceId: null });
      const state = classifyCanonicalBillingState([malformed]);
      expect(state.kind).toBe("incomplete");
    },
  );

  it("a valid active row next to a malformed active row is ambiguous, not single — the malformed row is never silently ignored beside a valid one", () => {
    const malformed = row({
      status: "active",
      billingInterval: null,
      paddlePriceId: null,
      createdAt: new Date(2026, 0, 1).toISOString(),
    });
    const valid = row({
      status: "active",
      billingInterval: "month",
      createdAt: new Date(2026, 5, 1).toISOString(),
    });

    // Same two rows, both possible arrival/storage orders — the result must not depend on it, and
    // must fail closed either way (never resolve to "single: valid").
    const stateA = classifyCanonicalBillingState([malformed, valid]);
    const stateB = classifyCanonicalBillingState([valid, malformed]);
    expect(stateA.kind).toBe("ambiguous");
    expect(stateB.kind).toBe("ambiguous");
    if (stateA.kind === "ambiguous") expect(stateA.candidates).toHaveLength(2);
  });

  it("two simultaneously well-formed active rows are genuinely ambiguous — never resolved by guessing", () => {
    // The exact shape found live: two separately-created Agency/monthly rows, one scheduled to
    // cancel and one not, both still status=active.
    const first = row({ status: "active", cancelAtPeriodEnd: false });
    const second = row({ status: "active", cancelAtPeriodEnd: true });

    const stateA = classifyCanonicalBillingState([first, second]);
    const stateB = classifyCanonicalBillingState([second, first]);
    expect(stateA).toEqual({ kind: "ambiguous", candidates: [first, second] });
    expect(stateB.kind).toBe("ambiguous");
    if (stateB.kind === "ambiguous") {
      expect(stateB.candidates).toHaveLength(2);
    }
  });

  it("an active row plus a trialing row for the same customer are also ambiguous (different statuses, both paid-active)", () => {
    const state = classifyCanonicalBillingState([
      row({ status: "active" }),
      row({ status: "trialing" }),
    ]);
    expect(state.kind).toBe("ambiguous");
  });

  it("three rows — one malformed active, two simultaneously valid active — matches the exact Production shape: ambiguous, with all three counted as candidates", () => {
    const staleMalformed = row({
      status: "active",
      billingInterval: null,
      paddlePriceId: null,
      planId: "solo",
    });
    const validA = row({ status: "active", cancelAtPeriodEnd: false });
    const validB = row({ status: "active", cancelAtPeriodEnd: true });

    const state = classifyCanonicalBillingState([staleMalformed, validA, validB]);
    expect(state.kind).toBe("ambiguous");
    if (state.kind === "ambiguous") {
      // All three status-active-like rows are surfaced for the diagnostic — the malformed one is
      // never quietly dropped from the picture just because it's incomplete.
      expect(state.candidates).toHaveLength(3);
      expect(state.candidates).toEqual([staleMalformed, validA, validB]);
    }
  });

  it("a free-plan row is never treated as an active paid subscription even if its status is active — but still fails closed as incomplete, not no_subscription, when it's the only row", () => {
    const freeRow = row({ status: "active", planId: "free", billingInterval: null });
    expect(classifyCanonicalBillingState([freeRow])).toEqual({
      kind: "incomplete",
      subscription: freeRow,
    });
  });
});
