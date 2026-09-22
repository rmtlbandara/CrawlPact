import { useState } from "react";
import { initializePaddle } from "@paddle/paddle-js";
import { Alert, Button } from "@crawlpact/ui";
import { track } from "../../lib/analytics-client";
import { classifyPaddleCheckoutEvent } from "../../lib/billing/checkout-events";

/** Bounded safety net for a checkout that goes completely silent — no `checkout.loaded`,
 * `checkout.closed`, `checkout.completed` or any Paddle error event ever fires (e.g. an ad
 * blocker or a CSP quietly drops the overlay's iframe). Without this, that failure mode is
 * genuinely invisible: nothing to catch, nothing to classify, no event at all. Generous on
 * purpose — this must never fire for a real, still-loading overlay. */
const NO_LIFECYCLE_SIGNAL_TIMEOUT_MS = 10_000;

/**
 * Phase 3 (Checkout & Paid Conversion Integrity, 2026-09-22): this previously had no `catch`
 * around any of its async work — a network failure, a non-JSON response (e.g. a lost session
 * redirecting to sign-in instead of returning the expected JSON), or `Paddle.Checkout.open`
 * itself throwing all silently left the click looking like it had simply done nothing: the
 * spinner cleared, no error shown, no event tracked. Found live: one external account's very last
 * event ever recorded was a `plan_selected` with no `checkout_started` and no `checkout_failed`
 * after it — the exact shape this produces. It also had no Paddle `eventCallback` at all, so
 * `checkout_opened` fired *before* `Checkout.open()` was even called (proof of an attempt, never
 * proof anything rendered), and close/cancel/completion/error were never observed — see
 * `checkout-events.ts` and docs/baseline/2026-09-21-activation-paid-growth-phase3/
 * CHECKOUT_FUNNEL_INTEGRITY.md.
 *
 * None of this ever grants an entitlement: `subscription_activated` / `users.plan_id` is only
 * ever set from a verified Paddle webhook (apps/web/src/pages/api/billing/AGENTS.md) — everything
 * here, including `checkout_payment_completed`, is diagnostics, not an authorization path.
 */
export function CheckoutButton({
  planId,
  interval,
  label,
}: {
  planId: "solo" | "pro" | "agency";
  interval: "month" | "year";
  label: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [awaitingActivation, setAwaitingActivation] = useState(false);

  async function handleClick() {
    setBusy(true);
    setError(null);
    setAwaitingActivation(false);
    track("plan_selected", { planId, interval });
    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, interval }),
      });
      const body = (await response.json()) as {
        ok: boolean;
        data?: {
          priceId: string;
          customData: { userId: string };
          clientToken: string;
          environment: "sandbox" | "production";
        };
        error?: { message: string };
      };
      if (!body.ok || !body.data) {
        setError(body.error?.message ?? "Could not start checkout.");
        track("checkout_failed", { planId, interval, reason: "checkout_unavailable" });
        return;
      }

      let completed = false;
      let noSignalTimer: ReturnType<typeof setTimeout> | undefined;
      const clearNoSignalTimer = () => {
        if (noSignalTimer !== undefined) clearTimeout(noSignalTimer);
      };

      const paddle = await initializePaddle({
        token: body.data.clientToken,
        environment: body.data.environment,
        eventCallback: (event) => {
          const decision = classifyPaddleCheckoutEvent(event.name, completed);
          if (!decision) return;
          clearNoSignalTimer();
          if (decision.event === "checkout_payment_completed") {
            completed = true;
            setAwaitingActivation(true);
          }
          if (decision.event === "checkout_failed") {
            track("checkout_failed", { planId, interval, reason: decision.reason });
          } else {
            track(decision.event, { planId, interval });
          }
        },
      });
      if (!paddle) {
        setError("Checkout could not be loaded. Please try again.");
        track("checkout_failed", { planId, interval, reason: "paddle_init_failed" });
        return;
      }

      paddle.Checkout.open({
        items: [{ priceId: body.data.priceId, quantity: 1 }],
        customData: body.data.customData,
      });
      noSignalTimer = setTimeout(() => {
        track("checkout_failed", { planId, interval, reason: "no_lifecycle_signal" });
      }, NO_LIFECYCLE_SIGNAL_TIMEOUT_MS);
    } catch {
      setError("Something went wrong starting checkout. Please try again.");
      track("checkout_failed", { planId, interval, reason: "client_exception" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {error && (
        <div className="mb-2">
          <Alert tone="error" title="Checkout unavailable">
            {error}
          </Alert>
        </div>
      )}
      {awaitingActivation && (
        <div className="mb-2">
          <Alert tone="info" title="Payment received">
            Activating your plan — this can take a few seconds. Refresh this page if it doesn't
            update automatically.
          </Alert>
        </div>
      )}
      <Button isLoading={busy} onClick={() => void handleClick()}>
        {label}
      </Button>
    </div>
  );
}
