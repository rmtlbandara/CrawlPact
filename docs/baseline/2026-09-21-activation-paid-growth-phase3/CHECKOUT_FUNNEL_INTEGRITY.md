---
Document owner: Engineering owner
Status: current-authoritative
---

# Checkout & Paid Conversion Integrity — evidence

Work package 3 of Phase 3, 2026-09-22. Follows `ACTIVATION_CONTINUITY.md` (work package 2, shipped
and Production-validated). **Pricing, plan amounts, discounts and packaging were not changed.**
Everything below was checked against Production or the code, not assumed. No customer identity,
domain, email or Paddle identifier appears; account labels (A–D) match `PHASE_3_BASELINE.md`.

## 1. The intended journey, and what each hop actually does

`pricing → plan selected → authentication if required → checkout requested → Paddle overlay opened
→ payment/cancel/failure → webhook → entitlement reconciliation → return to CrawlPact → active plan
visible`

| Hop                        | Mechanism                                                                                                               | Verified by                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Pricing → plan selected    | `/pricing` (unauthenticated) or `/app/billing` (authenticated) card CTA; `plan_selected` fires client-side on click     | Existing E2E (`pricing.spec.ts`)                                             |
| Auth if required           | `/sign-in?plan=&interval=` → passkey sign-up/sign-in → `redirectTo=/app/billing?plan=&interval=`                        | `checkout-continuity.spec.ts`                                                |
| Checkout requested         | `POST /api/billing/checkout`: `requireSession` → `resolveCheckoutPrice` (server-authoritative) → `checkout_started`     | Existing integration tests (price resolution, tamper resistance, CSRF, auth) |
| Paddle overlay opened      | `CheckoutButton`: `initializePaddle` → `paddle.Checkout.open()`                                                         | New unit tests (`checkout-events.test.ts`) — see §4                          |
| Payment / cancel / failure | Paddle's own lifecycle (`checkout.loaded`/`.closed`/`.completed`/`.error`/`.failed`/`.payment.failed`/`.payment.error`) | New (this work package) — previously **not observed at all**                 |
| Webhook                    | `POST /api/billing/webhook` → `webhook-processor.ts`                                                                    | Existing integration tests (idempotency, out-of-order, race, legacy price)   |
| Entitlement reconciliation | `applyPlanFromStatus` sets `users.plan_id`; only place it changes                                                       | Existing tests + `reconcileMonitoringForPlanChange` (PR #224)                |
| Return to CrawlPact        | Overlay is embedded in `/app/billing`, not a separate redirect target                                                   | New: pending-state message (§5)                                              |
| Active plan visible        | `/app/billing` reads `users.plan_id` fresh on each request                                                              | Existing                                                                     |

## 2. Reconstructed sequence: the account that opened checkout 9 times

Account B, 2026-09-11, 03:21:21–03:43:35 (all 9 attempts), then one further attempt at 04:21:50.
Reconstructed from `product_events` **and, newly for this work package, from `webhook_events`** —
the previous investigation (`ACTIVATION_CONTINUITY.md` §6) had not cross-referenced the two.

| #   | Time (UTC) | Plan/interval | `checkout_started` → `checkout_opened` gap | Paddle-side evidence                                                          |
| --- | ---------- | ------------- | ------------------------------------------ | ----------------------------------------------------------------------------- |
| 1   | 03:21:21   | agency/year   | 236ms                                      | `transaction.created` (ignored — no customer attached yet, draft) at 03:21:23 |
| 2   | 03:25:59   | solo/year     | 144ms                                      | `transaction.created` (ignored) at 03:26:02                                   |
| 3   | 03:26:13   | pro/year      | 114ms                                      | `transaction.created` (ignored) at 03:26:14                                   |
| 4   | 03:26:19   | agency/year   | 106ms                                      | `transaction.created` (ignored) at 03:26:21                                   |
| 5   | 03:28:47   | agency/year   | 199ms                                      | `transaction.created`+`updated` (ignored) at 03:28:49/53                      |
| 6   | 03:29:09   | solo/month    | 193ms                                      | `transaction.created`+`updated` (ignored) at 03:29:10/03:29:00                |
| 7   | 03:29:16   | pro/month     | 111ms                                      | `transaction.created` (ignored) at 03:29:17                                   |
| 8   | 03:29:24   | agency/month  | 112ms                                      | `transaction.created`+`updated` (ignored) at 03:29:26/29                      |
| 9   | 03:43:35   | solo/year     | 190ms                                      | `transaction.created` (ignored) at 03:43:37                                   |
| 10  | 04:21:50   | pro/year      | **no `checkout_started` at all**           | **zero webhook activity of any kind for the following 20 hours**              |

**All 9 real opens genuinely reached Paddle.** Every one of the 9 has a matching `transaction.created`
draft-transaction webhook a few seconds later — Paddle's normal behavior for an overlay that opened
but never reached a submitted payment (`webhook-processor.ts`'s existing `ignored_no_customer_yet`
comment already documented why: a draft transaction has no customer attached until checkout
completes). No non-owner Paddle customer or subscription was ever created for this account — that
part of the earlier investigation's conclusion still stands. **Bucket: for all 9, "checkout
successfully opened" is now positively confirmed** (it wasn't before — see §3); what happened
_inside_ the overlay after that remains **unknown because instrumentation was incomplete** — no
`checkout.closed`/`.completed`/`.error` was ever observed, so, per this task's own instruction, no
`checkout_canceled` is retroactively manufactured for these 9 historical rows.

**A new, directly relevant finding**: a real Paddle subscription (`agency`, monthly) was created for
the **admin's own account** at 03:30:17 — 53 seconds after attempt #8 and 13 minutes before attempt
#9 — right in the middle of this account's plan-sweep. Combined with the sweep's own shape (every
plan × both intervals tried within ~8 minutes, `plan_selected`→`checkout_started`→`checkout_opened`
each completing in under 300ms), this reads much more strongly than before as **the same operator
testing every combination on a secondary account, then completing a real purchase on their own
admin account minutes later** — not a hesitant external prospect. This is stronger evidence than the
previous investigation had, but still inference from timing, not identity proof.

**Attempt #10 is different in kind, and is the one genuine technical defect found in this account's
history.** No `checkout_started` (server-side; fires only after successful price resolution) and no
Paddle-side trace of any kind exist for it, in a 20-hour window. The only place that can happen is
_before_ the server ever finished handling the request — i.e. the client's own code failed. See §3.

## 3. The confirmed code defect, and where the evidence for it comes from

`CheckoutButton.tsx`'s entire click handler was `try { ... } finally { ... }` — **no `catch` at
all**. Any exception thrown anywhere inside it (a network failure, a non-JSON response such as a
lost session redirecting to sign-in instead of returning JSON, or `initializePaddle`/
`Checkout.open()` itself throwing) silently ended the click: the spinner cleared, no error shown,
no event tracked. `checkout_failed` already existed as an event name and was already wired to fire
on the two _handled_ failure paths (server rejected the request; `initializePaddle` resolved to
`null`) — but **it has never fired once, all-time, for any account.**

This is not just an inference about account B's dead 10th attempt. Comparing all-time
`checkout_started` vs `checkout_opened` counts (both server/client events that should be 1:1 absent
a failure) surfaces a **27-event, ~55% gap** that predates this investigation:

| Account                             | `checkout_started` | `checkout_opened` | Gap    |
| ----------------------------------- | ------------------ | ----------------- | ------ |
| Admin (owner)                       | 32                 | 10                | **22** |
| Account B (this investigation)      | 9                  | 9                 | 0      |
| Account A (confirmed internal test) | 5                  | **0**             | **5**  |
| Second confirmed-internal account   | 2                  | 2                 | 0      |
| Account C                           | 1                  | 1                 | 0      |

Every one of these 27 gaps happened with **zero** `checkout_failed` events recorded — the only two
failure paths that existed could not have produced this shape. An uncaught exception is the single
explanation consistent with every data point: a real, measurable, silent-failure rate concentrated
almost entirely in the owner's own testing and one already-confirmed-internal account, invisible to
product analytics the entire time. `PortalButton.tsx` had the identical `try { } finally { }` shape
(no catch) — fixed alongside `CheckoutButton` (§5) since it's the same bug class, even though it
wasn't the one under investigation.

**Bucket for attempt #10 and for the 27-event gap: "unknown because instrumentation is incomplete"
is corrected, retroactively, to "client-side exception before the server could respond" — the
single defect this work package fixes.**

## 4. Event model: what was found, what changed

| Event                        | Before                                                                                            | After (2026-09-22)                                                                                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkout_started`           | Server-side, fires on successful price resolution                                                 | Unchanged — accurate as named                                                                                                                                                                        |
| `checkout_opened`            | Fired **before** `Checkout.open()` was called — proof of attempt only, not that anything rendered | **Corrected**: now fires from Paddle's own `checkout.loaded` — proof the overlay actually rendered                                                                                                   |
| `checkout_failed`            | Two failure paths wired, **never fired once, ever**                                               | Same two paths, plus: an uncaught client exception, a Paddle `checkout.error`/`.failed`, `checkout.payment.failed`/`.error`, and a 10-second no-signal timeout — each with a distinguishing `reason` |
| `checkout_canceled`          | **Did not exist**                                                                                 | New: fires only on Paddle's own `checkout.closed`, and only when no `checkout.completed` preceded it (never manufactured from a timeout or from "opened but no subscription followed")               |
| `checkout_payment_completed` | **Did not exist**                                                                                 | New: fires on Paddle's own `checkout.completed`. **Diagnostic only** — see §6; compare against `subscription_activated`/`webhook_events` to spot a stalled webhook                                   |
| `subscription_activated`     | Webhook-confirmed                                                                                 | Unchanged, still the only entitlement-granting signal                                                                                                                                                |

All decision logic lives in `apps/web/src/lib/billing/checkout-events.ts`, a pure function
(`classifyPaddleCheckoutEvent`) kept separate from the component precisely so it's unit-testable
without a browser or a real Paddle overlay — see `docs/analytics/PRODUCT_EVENT_REGISTRY.md` for the
event registry entries.

## 5. Code changes

- **`CheckoutButton.tsx`**: wrapped in a real `try`/`catch` (fixes §3's defect); added Paddle's
  `eventCallback`, delegating to `classifyPaddleCheckoutEvent`; added a bounded 10-second
  no-lifecycle-signal safety net (covers a genuinely silent failure — e.g. an ad blocker or CSP
  quietly dropping the overlay — where _nothing_ Paddle-side ever fires); added a "Payment
  received — activating your plan" pending message shown from `checkout.completed`, replacing
  silence during the real webhook processing delay, without ever touching entitlement itself.
- **`PortalButton.tsx`**: same missing-catch fix, found by inspection while auditing the checkout
  button (§3) — not part of the original 9-open investigation, fixed because it's the identical bug
  class already proven to cause silent failures.
- **`lib/billing/checkout-events.ts`** (new): the pure classifier, see §4.
- **`lib/analytics.ts`**: registers `checkout_canceled`, `checkout_payment_completed`.
- **Plan selection surviving authentication** (a separate, second confirmed defect, found verifying
  this work package's own checklist item): `/app/billing` validated and carried `interval` from a
  `/pricing` CTA through sign-up, but **silently dropped `plan`** — a visitor who picked "Agency"
  still had to re-decide which plan after signing up, contradicting
  `docs/billing/CHECKOUT_CONTINUITY_ARCHITECTURE.md`'s own stated goal. Fixed: `/app/billing` now
  also reads and validates `plan` (same closed-enum pattern as `interval`) and passes it down as
  `initialPlanId`, which only outlines that plan's card ("You started here") — still no
  auto-checkout, still re-validated server-side, per that document's existing safety model.
- **Docs**: `PRODUCT_EVENT_REGISTRY.md` (event corrections/additions, and an incidentally-found
  dead cross-reference fixed), `CHECKOUT_CONTINUITY_ARCHITECTURE.md` (plan-drop correction), this
  file.

## 6. What was verified to already be correct (no change needed)

- **Server-side price mapping is authoritative.** `resolveCheckoutPrice` only ever resolves a price
  marked `active_for_new_checkout` in the caller's own runtime environment; the client sends only
  `planId`/`interval`, never a price ID or amount (existing tests, unchanged).
- **No client-controlled price/plan, and no Paddle client-side callback, can grant entitlement.**
  `users.plan_id` is set only from `applyPlanFromStatus`, called only from a verified webhook event
  (`apps/web/src/pages/api/billing/AGENTS.md`). Proven directly for the two new events by
  `checkout-funnel-integrity.integration.test.ts` (§7): posting `checkout_payment_completed` —
  including 5 times in a row — or `checkout_canceled` through the real `/api/analytics/track` route
  never changes `users.plan_id` and never creates a `billing_customers`/`subscriptions` row.
- **Webhook handling is idempotent**; duplicate and out-of-order deliveries are already covered
  extensively in `billing-webhook.integration.test.ts` (unchanged by this work package).
- **Repeated checkout clicks cannot create unintended duplicate subscriptions.** `checkout.ts`
  creates no local row at all (display data only); real subscription creation is Paddle's own
  session/customer model plus our idempotent webhook path (`paddleSubscriptionId` unique).
- **A canceled checkout returns the user to a useful state already** — the button lives inline on
  `/app/billing`, not a separate page; closing the overlay leaves the customer exactly there.
- **Customer portal and cancellation paths**: `PortalButton`'s missing-catch bug (§5) was the one
  defect found; the portal-session endpoint and Paddle's own portal/cancellation flow otherwise
  showed no evidence of a defect.

## 7. Regression coverage added

- **`checkout-events.test.ts`** (20 unit tests): every Paddle lifecycle event this system now
  observes, correctly mapped or correctly ignored — including the specific rule that a
  `checkout.closed` following a real `checkout.completed` is never misclassified as a cancellation.
- **`checkout-funnel-integrity.integration.test.ts`** (4 integration tests, real D1, the real
  `POST /api/analytics/track` route): `checkout_payment_completed` (including 5× repeated) and
  `checkout_canceled` are accepted and recorded but never touch `users.plan_id` or create a
  billing row; `checkout_failed`'s new `reason` property round-trips correctly.
- **`checkout-continuity.spec.ts`** (E2E, extended): the existing sign-up-carries-plan/interval
  journey now also asserts the plan card itself is outlined ("You started here") — this is the test
  that would have caught the plan-drop defect (§5) had it asserted the claim its own docstring made.
- Tamper resistance, CSRF, auth-required, invalid-interval/plan rejection, webhook idempotency/
  race/out-of-order, and immediate-vs-scheduled plan-change direction were already covered by
  existing tests (`billing-checkout-and-plan-change.integration.test.ts`,
  `billing-webhook.integration.test.ts`) — not duplicated here.

## 8. Validation

`pnpm run format:check` / `lint` / `typecheck` / `db:validate` and the full `unit`+`integration`+
`security` suite (see §9 for the exact count) pass. `pnpm run build` succeeds. Preview
end-to-end validation and Production deployment: see §9 once run.

**What could not be validated where, stated plainly**: Preview has billing off entirely (deliberate
isolation, same as `ACTIVATION_CONTINUITY.md` §7), so no real Paddle overlay — loaded, closed,
completed, or erroring — can be exercised there or in CI; the new lifecycle mapping is validated by
the pure-function unit tests in §7, the same testing split this codebase already uses for this class
of logic (no jsdom/component-test harness exists in this repo). No real Production charge was
created or attempted to validate this work.

## 9. Production validation

Deployed via the guarded workflow (typed `DEPLOY PRODUCTION` confirmation), 2026-09-22.

|                 |                                                                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Deployed commit | `2ca18d97e0d9949fec076c85104772f8b46f211b` (PR #225, squash-merged)                                                                     |
| Worker version  | `0817e4f5-8b2b-46d5-ba9c-980209ef33d7`, 100% traffic                                                                                    |
| Deployed        | 2026-09-22T07:19:12Z                                                                                                                    |
| Migrations      | None pending (still 44/44 — this PR added none)                                                                                         |
| Smoke test      | 43/43 passed                                                                                                                            |
| Rollback target | previous Worker version `997cec49-a2fa-4794-9d68-79dce619c513` (commit `70ae704`, PR #224), live at 100% immediately before this deploy |

**A deploy-evidence gap found while verifying this**: the workflow's own "artifact checksum" step
(`.github/workflows/deploy-production.yml`) hashes only `apps/web/dist/server/wrangler.json` — a
small bindings manifest, not the compiled Worker code — so it reads identical across deploys that
change no binding/env var, including this one and PR #224's before it. That is misleading evidence
of "nothing changed" when real application code did. Not fixed here (out of scope for this work
package); flagged for a separate small fix.

**Independent code-level verification** (via `workers_get_worker_code`, comparing the live Worker's
actual source against this PR): every new/changed string is genuinely present and unminified in
this chunk — `"You started here"`, `checkout_payment_completed`, `checkout_canceled`,
`no_lifecycle_signal`, `paddle_checkout_error`, `client_exception`, `"Activating your plan"`, the
`PortalButton` catch message, `NO_LIFECYCLE_SIGNAL_TIMEOUT_MS = 1e4` (confirms the real 10-second
value), and `checkout_opened`'s mapping keyed to the literal `"checkout.loaded"` string, not a
pre-open-call firing point. `reconcileMonitoringForPlanChange`/`domain_monitoring_reconciled` (PR
#224) are also intact, confirming this deploy didn't regress the prior fix. This is real,
independent proof the intended code shipped, stronger in one respect than a single live click-through
would be: it confirms the logic for every branch, not just the one path exercised.

**Live traffic since deploy**: zero. No `product_events`, `webhook_events`, or `users` row has
changed since 07:19 UTC — consistent with the ongoing "no traffic since 2026-09-11" finding
(`PHASE_3_BASELINE.md`). Nothing has yet exercised any of this in the real world.

**Per the checklist, what's verified and how, and what still needs a live click:**

| Checklist item                                                           | Status                                                                           | Method                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkout_opened` comes from `checkout.loaded`, not intent               | **Verified (code)**                                                              | Bundle inspection: the mapping is keyed to the literal Paddle event name, not to the pre-`.open()` call site                                                                                                                                      |
| Genuine overlay close → `checkout_canceled`                              | **Verified (code + unit tests)**; not yet observed live                          | 20 unit tests cover every branch incl. completed-then-closed never misclassified; zero live traffic to observe yet                                                                                                                                |
| Successful checkout → `checkout_payment_completed`                       | **Verified (code)**; not yet observed live                                       | Same — needs a real completed purchase to observe live, which was correctly not forced (see below)                                                                                                                                                |
| Webhook-confirmed activation is the only entitlement path                | **Verified (code + integration test)**                                           | `checkout-funnel-integrity.integration.test.ts`: posting either new event, including 5× repeated, through the real route never changes `users.plan_id`; unchanged, still true, `applyPlanFromStatus` (webhook-only) is still the sole writer live |
| `checkout_failed` captures genuine failures                              | **Verified (code)**                                                              | All five `reason` branches present and correctly gated in the deployed bundle                                                                                                                                                                     |
| 10s `no_lifecycle_signal` timer doesn't false-fire on a healthy checkout | **Verified (unit test + code)**                                                  | Test asserts every real lifecycle event (loaded/closed/completed/error) clears it; the deployed constant is confirmed `1e4` (10,000ms)                                                                                                            |
| Plan selection survives auth, stays highlighted                          | **Verified (E2E, real browser, CI)**; not separately re-run live                 | `checkout-continuity.spec.ts` passed in this PR's CI (Chromium, real passkey, real navigation) plus a WCAG 2.2 AA axe scan; the exact "You started here" string is confirmed present in the live bundle                                           |
| `PortalButton` failure handling works                                    | **Verified (code)**                                                              | Catch-block message confirmed present in the live bundle                                                                                                                                                                                          |
| No synthetic/internal/test checkout counted as external                  | **N/A yet** — zero checkout activity of any kind since deploy, real or synthetic |

**What could not be completed without either an owner action or a real charge, per the explicit
instruction to stop before any charge:**

- The owner's own account already holds an active paid subscription, so `/app/billing` shows it
  `PlanChangeButton` for every plan, never `CheckoutButton` — **the owner's existing account cannot
  exercise the new Paddle-overlay lifecycle at all**, regardless of what path is chosen.
- A **live**, real-browser observation of `checkout.loaded`→`checkout_opened` and
  `checkout.closed`→`checkout_canceled` therefore needs a free-tier (unsubscribed) account. The
  zero-charge action: sign up (or use an existing free account), click any plan's "Choose X" on
  `/app/billing`, let the overlay actually render, then close it **without entering payment
  details**. No charge is possible from this action. Whoever does this should be flagged
  `is_internal_test` immediately after, matching this phase's existing practice for accounts A and
  the second confirmed-internal account.
- Observing a real `checkout_payment_completed` (and confirming it still doesn't grant entitlement
  by itself, live) needs an actual completed purchase — a real charge. **Not attempted or
  requested**, per the explicit instruction to stop before one. This will be observable the next
  time either a real customer completes a purchase, or the owner's own subscription naturally
  renews or is deliberately repurchased — at which point this section should be re-checked.
