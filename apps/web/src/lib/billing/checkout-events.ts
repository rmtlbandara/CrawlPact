import { CheckoutEventNames } from "@paddle/paddle-js";

/**
 * Pure mapping from Paddle's own checkout lifecycle (`initializePaddle`'s `eventCallback`) to
 * what CrawlPact records — kept separate from `CheckoutButton.tsx` so the actual decision logic
 * is unit-testable without a browser or a real Paddle overlay (see that component's docstring for
 * why nothing here can substitute for a webhook: this is diagnostics only, never entitlement).
 *
 * Phase 3 (Checkout & Paid Conversion Integrity, 2026-09-22): found live that `CheckoutButton`
 * had no `eventCallback` at all — `checkout_opened` fired *before* `Checkout.open()` was even
 * called (an attempt, not proof the overlay rendered), and Paddle's own `checkout.closed`,
 * `checkout.completed`, `checkout.error`/`checkout.failed`, `checkout.payment.failed`/
 * `checkout.payment.error` were never observed. One external account opened checkout 9 times and
 * never subscribed; with no lifecycle instrumentation, "closed without paying" and "failed
 * silently" were indistinguishable. See docs/baseline/2026-09-21-activation-paid-growth-phase3/
 * CHECKOUT_FUNNEL_INTEGRITY.md.
 */
export type CheckoutEventDecision =
  | { event: "checkout_opened" }
  | { event: "checkout_payment_completed"; marksCompleted: true }
  | { event: "checkout_canceled" }
  | { event: "checkout_failed"; reason: string }
  | null;

/**
 * `alreadyCompleted` is the caller's own running state, not derived here — Paddle fires
 * `checkout.completed` before the overlay closes, so `checkout.closed` must never be read in
 * isolation: closing *after* a real completion is the normal, successful end of the flow, not a
 * cancellation. "Record cancellation only when the Paddle lifecycle provides evidence for it" —
 * a completed-then-closed sequence is evidence of a purchase, not an abandonment.
 */
export function classifyPaddleCheckoutEvent(
  eventName: string | undefined,
  alreadyCompleted: boolean,
): CheckoutEventDecision {
  switch (eventName) {
    case CheckoutEventNames.CHECKOUT_LOADED:
      // The overlay actually rendered — corrected 2026-09-22 to be `checkout_opened`'s firing
      // point (previously fired on intent to open, before Paddle confirmed anything happened).
      return { event: "checkout_opened" };
    case CheckoutEventNames.CHECKOUT_COMPLETED:
      return { event: "checkout_payment_completed", marksCompleted: true };
    case CheckoutEventNames.CHECKOUT_CLOSED:
      return alreadyCompleted ? null : { event: "checkout_canceled" };
    case CheckoutEventNames.CHECKOUT_ERROR:
      return { event: "checkout_failed", reason: "paddle_checkout_error" };
    case CheckoutEventNames.CHECKOUT_FAILED:
      return { event: "checkout_failed", reason: "paddle_checkout_failed" };
    case CheckoutEventNames.CHECKOUT_PAYMENT_FAILED:
      return { event: "checkout_failed", reason: "payment_failed" };
    case CheckoutEventNames.CHECKOUT_PAYMENT_ERROR:
      return { event: "checkout_failed", reason: "payment_error" };
    default:
      // Every other lifecycle event Paddle fires (checkout.updated, items/discount/customer
      // changes, payment method selected, etc.) is real UI activity but not one of the outcomes
      // this file exists to classify — deliberately not recorded (see this module's docstring:
      // aggregate, low-cardinality product events only, not a general activity log).
      return null;
  }
}
