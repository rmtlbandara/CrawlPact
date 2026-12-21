# Billing Security

**Implemented in Part 2** (`apps/web/src/lib/billing/`, `apps/web/src/pages/api/billing/`),
covered by `apps/web/tests/integration/billing-webhook.integration.test.ts` (10 fixture
scenarios: creation, update, renewal, past-due grace, scheduled cancellation, effective
cancellation, refund, duplicate event, out-of-order event, invalid signature).

**Verified against the live Paddle account on 2026-07-28** — a Paddle webhook simulation delivered
8 real, `Paddle-Signature`-signed events to `https://crawlpact.com/api/billing/webhook` in
production; every one was correctly signature-verified, parsed, dispatched, and recorded, and one
intentionally-unsubscribed event type was correctly never delivered. The
signature-verification/idempotency/state-machine logic, previously proven only against
self-generated HMAC fixtures, is now also proven against genuine Paddle-originated traffic. See
`docs/status/PADDLE_WEBHOOK_LIVE_DELIVERY_VERIFICATION.md` for full evidence. What remains
unverified: a real **paid** checkout lifecycle (real payment, real `custom_data.userId` linkage,
real plan grant) — deliberately not run without separate explicit authorization, since no real
charge may be triggered.

## Non-negotiables (SRS §27, §33)

- Paddle is the billing source of truth. Local tables (`billing_customers`, `subscriptions`,
  `transactions`, `webhook_events`) are a cache sufficient to identify the
  customer/subscription/plan and detect sync errors — `users.plan_id` (the actual entitlement
  gate everywhere else in the app) is only ever written from a verified webhook event, never from
  a client-supplied value.
- Every inbound webhook is signature-verified (HMAC-SHA256 over `timestamp:rawBody`, Paddle's
  documented `Paddle-Signature: ts=...;h1=...` scheme, timing-safe comparison, 5-minute replay
  window) against the **raw** request body — see `lib/billing/paddle-webhook.ts`.
- Webhook processing is idempotent by `paddle_event_id` (unique constraint on
  `webhook_events.paddle_event_id`) — a replayed event is a no-op that still returns 200, not an
  error and not a double-grant of entitlements. A `pending`/`failed`/`retrying` row is genuinely
  reprocessed on retry (not silently swallowed); only `processed`/`ignored`/`permanently_failed`
  short-circuit.
- Out-of-order events are rejected by comparing the incoming event's `occurred_at` against the
  most recent _processed_ event for that subscription — a late-arriving stale event can never
  revert a subscription to older state (`isOutOfOrder` in `webhook-processor.ts`).
- Sensitive payload fields (`custom_data`) are stripped before storage
  (`webhook_events.payload_redacted`).
- Past-due is a grace period, not an immediate downgrade: `users.plan_id` is left untouched while
  a subscription is `past_due`; only `cancelled`/`expired`/`paused` revoke the paid entitlement.

## Temporary entitlements

`temporary_entitlements` (manual grant, requiring expiry/reason/audited actor) has no
implementation yet — it's Super Admin tooling, Part 3 scope, correctly not built here.

## Definition of done for this area

Webhook signature verification, idempotency, out-of-order protection, and the full subscription
lifecycle state machine are implemented and tested (10/10 fixture scenarios pass), **and** now
verified against real, signed Paddle production traffic (2026-07-28, see above). A Super Admin
view/retry UI for failed webhooks is implemented (`/admin/webhooks`). Checkout initiation
(Paddle.js overlay) and the customer portal session endpoint are implemented but not yet
exercised against a real **paid** transaction — that remains open for a later, separately
authorized phase.

## AppSumo license grants

The app host verifies the delivery timestamp and the HMAC over the exact request bytes before decoding a webhook. A D1 batch records the receipt, advances the license state and reconciles scheduled monitoring. A live grant requires both a known tier and a confirmed partner plan name. The signed test namespace requires an internal test account. While the stage is `test`, unflagged deliveries are confined to that namespace too.

The activation callback exchanges a code at the fixed AppSumo endpoints. Its HttpOnly browser proof expires after 15 minutes. Linking requires a same-origin POST, a recently authenticated CrawlPact account and an active license. The callback itself grants no access. It accepts the issuer's `active` and `inactive` (not yet activated) statuses in any letter case, and linking still requires the signed activation. A failed callback logs a request ID and a fixed reason, never a code, token or key. The support lookup checks the administrative support role and recent authentication before returning redacted status and receipt history. [ADR-0013](../architecture/adr/ADR-0013-APPSUMO-LIFETIME-GRANTS.md)

The AppSumo code and bearer token travel only to the fixed issuer endpoints. Both native Worker requests use manual redirects and reject non-success statuses. An older account session must complete a fresh sign-in before linking. The HttpOnly claim stays scoped to the confirmation page and keeps its original expiry. Each held delivery retains its signed tier and proposed edge. A super administrator’s step-up audit request and the committed receipt resolution are joined by request ID. The conflict queue exposes receipt digests only to recently authenticated support administrators. [Recovery procedure](../billing/BILLING_DEPLOYMENT_AND_ROLLBACK_RUNBOOK.md#support-reconciliation)

A late replacement checks all claimed keys in both segments in the same D1 transaction as the receipt. Distinct owners, a deletion in progress and a deleted owner’s tombstone hold the edge for support review. An administrator can record a dismissal or apply a verified mapping from the receipt list. A held edge cannot transfer ownership. Signed deactivation still removes access for the affected key.
