import { describe, expect, it } from "vitest";
import { classifyPaddleCheckoutEvent } from "./checkout-events";

describe("classifyPaddleCheckoutEvent", () => {
  it("treats checkout.loaded as the true 'opened' signal — the overlay actually rendered", () => {
    expect(classifyPaddleCheckoutEvent("checkout.loaded", false)).toEqual({
      event: "checkout_opened",
    });
  });

  it("treats checkout.completed as a diagnostic-only payment-completed signal", () => {
    expect(classifyPaddleCheckoutEvent("checkout.completed", false)).toEqual({
      event: "checkout_payment_completed",
      marksCompleted: true,
    });
  });

  it("treats checkout.closed as a cancellation when nothing completed first", () => {
    expect(classifyPaddleCheckoutEvent("checkout.closed", false)).toEqual({
      event: "checkout_canceled",
    });
  });

  it("never records a cancellation for a close that follows a real completion", () => {
    // Paddle fires checkout.completed before the overlay closes itself — a completed-then-closed
    // sequence is the normal successful ending, not an abandonment.
    expect(classifyPaddleCheckoutEvent("checkout.closed", true)).toBeNull();
  });

  it.each([
    ["checkout.error", "paddle_checkout_error"],
    ["checkout.failed", "paddle_checkout_failed"],
    ["checkout.payment.failed", "payment_failed"],
    ["checkout.payment.error", "payment_error"],
  ])("maps Paddle failure event %s to checkout_failed with reason %s", (eventName, reason) => {
    expect(classifyPaddleCheckoutEvent(eventName, false)).toEqual({
      event: "checkout_failed",
      reason,
    });
    // Whether or not a payment had already completed makes no difference to a failure signal.
    expect(classifyPaddleCheckoutEvent(eventName, true)).toEqual({
      event: "checkout_failed",
      reason,
    });
  });

  it.each([
    "checkout.updated",
    "checkout.items.updated",
    "checkout.items.removed",
    "checkout.customer.created",
    "checkout.customer.updated",
    "checkout.customer.removed",
    "checkout.payment.selected",
    "checkout.payment.initiated",
    "checkout.discount.applied",
    "checkout.discount.removed",
    "checkout.upsell.canceled",
  ])(
    "does not record anything for %s — real activity, but not an outcome this classifies",
    (eventName) => {
      expect(classifyPaddleCheckoutEvent(eventName, false)).toBeNull();
    },
  );

  it("does not record anything for an unrecognised or missing event name", () => {
    expect(classifyPaddleCheckoutEvent(undefined, false)).toBeNull();
    expect(classifyPaddleCheckoutEvent("some.future.paddle.event", false)).toBeNull();
  });
});
