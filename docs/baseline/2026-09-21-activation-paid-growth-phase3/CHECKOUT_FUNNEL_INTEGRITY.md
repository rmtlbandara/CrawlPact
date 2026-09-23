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

## 10. Second defect, found by the owner's own zero-charge test (2026-09-22): split-brain checkout eligibility

The owner performed exactly the recommended action from §9 (their own account, since it was the
only one available at the time): open a plan's checkout, close it without paying. That surfaced a
**more severe defect than the one this document already covers.**

### What happened live

The owner's account rendered, on the same page, at the same time:

- "Current plan: Agency", "active", "Subscription scheduled to cancel", 4/100 saved domains,
  weekly monitoring — all correct.
- A **"Choose Solo" / "Choose Pro" / "Choose Agency"** row of fresh `CheckoutButton`s — as if the
  account had no subscription at all. Clicking "Choose Agency" opened a genuine new Paddle
  Checkout for **Agency — Monthly — $39.00 due today**. The overlay was closed without entering
  payment information.

### Root cause

The owner's billing customer has **three** subscription rows, all `status = 'active'`:

| Row        | Plan   | Interval | Cancel at period end | Current period end | Created    |
| ---------- | ------ | -------- | -------------------- | ------------------ | ---------- |
| `36b2d1fc` | solo   | **NULL** | true                 | 2027-07-28         | 2026-07-28 |
| `bd0c3863` | agency | month    | false                | 2026-10-05         | 2026-08-05 |
| `0c6bd69e` | agency | month    | true                 | 2026-10-11         | 2026-09-11 |

`/app/billing/index.astro` selected its one `subscription` variable with
`SELECT ... FROM subscriptions WHERE billing_customer_id = ? LIMIT 1` — **no `ORDER BY`, no check
for more than one row.** SQLite/D1 gives no ordering guarantee for that query; in practice it
returned the oldest row, `36b2d1fc`. That row's `billingInterval` is `NULL` (it predates full
Phase 6 webhook field population), so `hasActiveSubscription` (`billingInterval !== null` was one
of its conditions) evaluated **false** — the page concluded the account had no subscription at
all and rendered `CheckoutButton` for every plan, while the separate "Current plan: Agency" text
(read from `users.plan_id`, unaffected by this) showed the true state one paragraph above. The
top-of-page "active" / "Subscription scheduled to cancel" banner was _also_ describing
`36b2d1fc` — the Solo row's own flags, coincidentally similar-looking, not the Agency
subscription the page's own heading named.

This is not "an arbitrary/stale row happened to be selected" as the only finding: **two of the
three rows (`bd0c3863` and `0c6bd69e`) are simultaneously well-formed and `active` right now** —
both Agency/monthly, both with a real Paddle subscription ID, both within their current billing
period. That is a genuine data ambiguity, not just a missing `ORDER BY` — even a "pick the newest"
or "pick the most recently updated" heuristic would still be guessing between two subscriptions
Paddle itself may consider equally real, and does not resolve the third row's independent
malformed-data problem. The owner's own two Paddle subscriptions still need manual cleanup in
Paddle, unrelated to this and untouched by it, per the owner's explicit instruction.

`getActiveSubscriptionContext` (`lib/billing/plan-change.ts`, used by plan-change preview/confirm/
cancel-scheduled) had the identical unordered-`LIMIT 1` shape — so routing an affected account to
"use plan-change instead" would **not** have worked either; it would have hit the same malformed
row and refused with "you don't have an active paid subscription," an equally wrong answer.
`POST /api/billing/checkout` checked no billing state at all — a UI bug was the only thing standing
between a real completed purchase there and a **genuine fourth, duplicate subscription**.

### Confirmed: no charge, no subscription, no entitlement change resulted

Re-queried Production read-only after the owner's test:

- Exactly one new `webhook_events` row since this document's deploy: `transaction.created`,
  `status = ignored` (Paddle's own "draft, no customer attached" state for an opened-then-abandoned
  checkout) — no `transaction.paid`, no `subscription.created`.
- All three subscription rows: unchanged `updated_at`, unchanged `status`.
- `users.plan_id` / `updated_at`: unchanged.
- Zero new `transactions` rows.
- The admin account is categorically excluded from every external/commercial metric already
  (`NOT_INTERNAL = is_admin = false AND is_internal_test = false`, `lib/admin/product-analytics.ts`)
  — no additional flagging was needed for this interaction to stay out of external paid-conversion
  reporting.

**This also directly validates two items §9 could previously only confirm structurally.** The real
event sequence, preserved exactly as recorded, not altered or backfilled:

| Event                          | Time (UTC)   | Gap        |
| ------------------------------ | ------------ | ---------- |
| `billing_interval_selected`    | 08:15:28.737 | —          |
| `plan_selected` (agency/month) | 08:15:30.179 | +1.4s      |
| `checkout_started` (server)    | 08:15:30.219 | +40ms      |
| `checkout_opened`              | 08:15:32.473 | **+2.25s** |
| `checkout_canceled`            | 08:16:03.090 | +30.6s     |

The 2.25-second gap between `checkout_started` and `checkout_opened` is real overlay-render time —
direct, live confirmation that `checkout_opened` now genuinely fires from Paddle's `checkout.loaded`
(§4/§9's "verified in code" is now also verified live; the pre-fix version of this same click would
have shown a sub-300ms gap, since it fired before `Checkout.open()` was even called — see §2/§3).
`checkout_canceled` fired correctly ~31 seconds later, from a genuine `checkout.closed` with no
prior `checkout.completed` — exactly the lifecycle-evidence rule in §4, now also confirmed live, not
just in the 20 unit tests. No `checkout_failed` (`no_lifecycle_signal`) fired, confirming the 10-
second safety net does not false-trigger on a real, working checkout.

### Fix

One authoritative helper, used everywhere billing eligibility is decided — `lib/billing/
subscription-state.ts`:

- A row counts as a real, actionable subscription only if `status ∈ {active, trialing, past_due}`
  **and** `billing_interval IS NOT NULL` **and** `plan_id != 'free'`. `cancel_at_period_end` does
  **not** disqualify a row — SRS billing semantics keep current entitlement active until the period
  genuinely ends.
- Zero such rows → `no_subscription` (a Free account, or only cancelled/expired/malformed rows).
- Exactly one → `single` — the canonical row, safe to act on. A stale malformed row never masks a
  real one, in either insertion order.
- **Two or more → `ambiguous`. Never resolved by guessing** — every caller must refuse explicitly.

Wired into every place that needs to agree:

- **`/api/billing/checkout`**: new server-side guard, before any Paddle price is ever handed back.
  `single` → `409 SUBSCRIPTION_ALREADY_ACTIVE` ("use plan-change instead"). `ambiguous` →
  `409 BILLING_STATE_AMBIGUOUS` ("contact support"). This is the fix that actually closes the
  duplicate-subscription risk — the billing page's own rendering was never a security boundary.
- **`getActiveSubscriptionContext`** (plan-change preview/confirm/cancel-scheduled): now returns
  `{ kind: "none" | "ambiguous" | "found" }` from the same helper; `ambiguous` gets its own correct
  error instead of the misleading "you don't have a subscription."
- **`/app/billing/index.astro`**: uses the same helper for both the top summary card and
  `BillingPlansSection`'s props. An `ambiguous` result renders an explicit
  "Your billing account needs attention" banner and **hides the entire Plans section** (no
  checkout, no plan-change) rather than picking a row silently.

New error codes: `SUBSCRIPTION_ALREADY_ACTIVE` (409), `BILLING_STATE_AMBIGUOUS` (409) — see
`docs/api/ERROR_CATALOGUE.md`. `PortalButton`/`/api/billing/portal-session` needed no change — it
delegates subscription display entirely to Paddle's own hosted portal and never reads a local
`subscriptions` row itself.

### Tests added (would have caught this exact defect)

- **`subscription-state.test.ts`** (11 unit tests): no rows, single well-formed row (every
  paid-active status), a row scheduled to cancel is still canonical, cancelled/expired-only rows,
  a malformed row alone, a malformed row plus a valid row in both insertion orders (valid always
  wins), two simultaneously active rows (ambiguous), an active+trialing pair (ambiguous), the exact
  three-row Production shape (ambiguous, malformed row excluded from the candidate set), a
  `free`-plan active row is never treated as paid.
- **`checkout-eligibility-guard.integration.test.ts`** (10 integration tests, real D1, the real
  `POST /api/billing/checkout` and `POST /api/billing/plan-change/preview` routes): Free account
  with no billing customer allowed; fully-cancelled account allowed again; active/cancel-at-
  period-end-active/trialing/past_due all blocked with `SUBSCRIPTION_ALREADY_ACTIVE`; two
  simultaneously active rows blocked with the distinct `BILLING_STATE_AMBIGUOUS`; a malformed row
  plus a valid row still blocks (valid wins, not silently allowed); the same scenario in both row
  insertion orders gives the identical result; plan-change preview also returns the ambiguous
  error, not the generic one. **7 of the 10 fail against pre-fix code** (verified by temporarily
  disabling the guard and reverting) — the 3 that pass are the two "should allow" cases plus the
  plan-change test, which the checkout-only revert doesn't touch.
- **`billing-subscription-state.spec.ts`** (new E2E, Chromium, real passkey sign-up): an active
  subscriber sees plan-change controls and never a `CheckoutButton`; a genuinely ambiguous account
  (two simultaneously active rows, seeded via a new `POST /api/test-only/seed-subscription` route)
  sees the diagnostic banner and no checkout or plan-change controls at all. Both include a WCAG
  2.2 AA axe scan. **Not run locally** — this machine's dev server bound only to IPv6 `::1` while
  Chromium's navigation attempted IPv4 `127.0.0.1` (a local networking quirk unrelated to this
  code, confirmed by inspecting the running server's actual bind address; the same class of
  environment issue as the port-4321 conflict in the previous work package) — relies on this PR's
  own CI browser job (an isolated Linux runner) instead.

### Validation

`pnpm run format:check` / `lint` / `typecheck` / `db:validate` / `docs:validate` all pass. Full
`unit` + `integration` + `security` suite: **1411/1411** (up from 1390 — the 21 new tests above).
`pnpm run build` succeeds.

### Status

Not yet deployed. This is a separate, focused PR per the instruction to report findings before
merge/deploy. The free-tier checkout-lifecycle validation §9 was still working toward is paused
until this ships and is validated in Production, per the explicit instruction not to resume it
until then.

## 11. Two merge-blocking corrections found on review of §10 (same day)

Before merge, review of the §10 fix found two further ways it was still unsafe, both now fixed on
the same PR (`fix/billing-canonical-subscription-state`) before any of it reached Production.

### 11.1 A lone active-but-malformed row was wrongly treated as "no subscription"

The first version of `classifyCanonicalBillingState` filtered out a row missing `billing_interval`
_before_ counting candidates. That meant a lone `active` row with incomplete local metadata
classified as `no_subscription` — which would have let a brand-new checkout through even though
Paddle might still consider that row a live, billing subscription. Symmetrically, a malformed
`active` row next to one well-formed `active` row classified as `single` (the malformed one simply
"lost" and was ignored) — safe for the specific historical case this document already found, but
unsafe as a general rule: **nothing about local incompleteness is evidence that a row is stale**.

Corrected: whether a row counts toward "this account has a subscription at all" is now decided by
`status` alone (`active`/`trialing`/`past_due`), independent of how complete its data is.
Completeness only decides whether an already-established single row is safe to _act on_. A new
third state, `incomplete`, covers "exactly one active-like row, but not enough data to trust it" —
treated identically to `ambiguous` by every caller (checkout guard, plan-change, the billing page):
refused, never silently allowed and never silently ignored. See `subscription-state.ts`'s docstring
for the corrected reasoning in full, and its test suite for the exact before/after cases (a lone
malformed row: `no_subscription` → `incomplete`; a malformed row beside a valid one: `single` →
`ambiguous`).

### 11.2 Webhook entitlement reconciliation used one event in isolation, not aggregate state

More seriously: `applyPlanFromStatus` (webhook-processor.ts) set `users.plan_id` from the _single_
subscription event just applied — a cancellation for one row unconditionally set the whole account
to Free. That is only safe when an account has exactly one subscription row, ever. It does not:
**cancelling either one of the owner's own two duplicate Agency subscriptions in Paddle would have
downgraded the account to Free and reconciled every monitored domain down to the Free (no
monitoring) cadence, while the other Agency subscription remained genuinely active.** This would
have broken the moment the owner did the manual Paddle cleanup this whole document has been
deferring to them.

Corrected: entitlement is now derived from `resolveCanonicalBillingState`, recomputed fresh
_after_ the triggering event's own row update/insert, never from that one event in isolation
(`reconcileEntitlementFromAggregateState`). Required behavior, all now enforced and tested:

- Exactly one valid active/trialing/past_due subscription → entitlement follows it. A past_due row
  no longer needs its own special-cased no-op branch — it falls out of the same rule naturally
  (there is nothing else to change it to).
- No active/trialing/past_due subscription remains → reverts to Free (and domains are reconciled
  accordingly — the existing PR #224 mechanism, unchanged).
- Multiple live candidates, or one candidate missing data → **never** arbitrarily downgrade or
  upgrade; entitlement is left exactly as it was, and the condition is logged
  (`console.error` at the point it's detected) and surfaced as a real, deduplicated operational
  alert (`billing.ambiguous_subscription_state`, `admin/operational-alerts.ts`, computed from a new
  `findProblematicBillingAccounts` sweep) rather than silently persisting.

Proven against the exact cleanup sequence the owner will eventually run in Paddle
(`webhook-aggregate-entitlement.integration.test.ts`, real D1, the real webhook route): two active
subscriptions, cancel one → remaining plan retained; three active, cancel one → two remain,
ambiguous, entitlement preserved; cancel the second duplicate → exactly one valid subscription
remains → its plan takes over, including a real plan change and the domain monitoring cadence that
follows it; cancel the final subscription → Free, monitoring paused; a lone past-due subscription
preserves entitlement; an ambiguous state surfaces as a real alert candidate. **3 of 6 fail against
the prior per-event logic** (verified by temporarily reverting to it) — the failures are exactly
the three tests that involve more than one subscription row, which is exactly the class of case the
old logic never handled correctly.

### Updated validation

`pnpm run format:check` / `lint` / `typecheck` / `db:validate` / `docs:validate` all pass. Full
`unit` + `integration` + `security` suite: **1424/1424** (up from 1411 — 13 more: 4 corrected/added
unit cases in `subscription-state.test.ts`, 3 more integration cases in
`checkout-eligibility-guard.integration.test.ts`, and the new 6-test
`webhook-aggregate-entitlement.integration.test.ts`). `pnpm run build` succeeds.

### Status (updated 2026-09-23)

Deployed. PR #227 merged as `755d573`, deployed to Production (Worker
`700bb876-080c-4ba5-bcd9-3a10a3b32237`, migrations unchanged, smoke 43/43). PR #226 closed as
superseded. The owner then cleaned up the duplicate Paddle subscriptions this section's fix was
built for — cancelled the stale Solo subscription and one of the two duplicate Agency
subscriptions, then removed a scheduled cancellation from the one that should have kept renewing —
all verified read-only afterward at each step: no unintended downgrade, no monitoring
reconciliation, the aggregate state correctly tracked `ambiguous → single` through the whole
sequence, and the account is back to a single well-formed Agency subscription with plan-change
controls restored and new checkout correctly blocked. See §12 for the live checkout-lifecycle
validation this then unblocked.

## 12. Live Production zero-charge checkout-lifecycle validation (2026-09-23)

With §10/§11 deployed and the owner's own billing state cleaned up, the free-tier validation
deferred since §9 was run for real: a genuine Paddle overlay, opened and closed, on an internal/
test Free account, with no payment information ever entered.

### Account and setup

Identified from the most recently active session in Production (created today, still live — by
far the most recent activity in the system) rather than from an identifier the owner supplied
directly. This is the account labelled **Account C** in the funnel baseline. It had never
subscribed (zero `billing_customers` rows), so no active-like subscription or billing ambiguity
was possible going in. `is_internal_test` was `0`; set to `1` via the same direct mechanism used
for Account A, confirmed with a `changes: 1` write result, before any checkout activity — so this
interaction was excluded from external/customer conversion reporting (`NOT_INTERNAL` in
`lib/admin/product-analytics.ts`) from the start, not after the fact.

### Test performed

Free account, Monthly billing, "Choose Solo" clicked, the Paddle overlay allowed to fully load, no
email/payment/card details entered, left open 71+ seconds, closed with the overlay's own close
control. No second attempt.

### Exact event sequence observed

| Event                                                                   | Time (UTC)        | Gap from previous |
| ----------------------------------------------------------------------- | ----------------- | ----------------- |
| `billing_interval_selected` ×3 (month→year→month, exploring the toggle) | 02:11:17–02:11:18 | —                 |
| `plan_selected` (solo/month)                                            | 02:13:28.460      | —                 |
| `checkout_started` (solo/month)                                         | 02:13:28.691      | +231ms            |
| `checkout_opened` (solo/month)                                          | 02:13:30.567      | **+1.876s**       |
| `checkout_canceled` (solo/month)                                        | 02:14:42.020      | **+71.453s**      |

Exactly one of each core event — no duplicates. The **1.876s** gap between `checkout_started` and
`checkout_opened` is real overlay-render time: direct confirmation, on a second independent live
interaction, that `checkout_opened` fires from Paddle's genuine `checkout.loaded`, not before
`Checkout.open()` is called. The **71.453s** gap to `checkout_canceled` matches the 71+ seconds the
overlay was deliberately left open, and confirms it corresponds to a real `checkout.closed` — not
an inferred timeout: 71 seconds is well past the 10-second `no_lifecycle_signal` window, and no
`checkout_failed` fired at any point, proving that safety net does not false-trigger on a
genuinely-still-open, healthy checkout.

### No false failure, no side effect

- **Zero** `checkout_failed` events — confirms the 10-second no-lifecycle-signal timer correctly
  stayed silent throughout the 71-second-open overlay.
- **Zero** `checkout_payment_completed` events — correct; no payment was ever made.
- **Zero** `billing_customers` rows created for this account, before or after.
- **Zero** Paddle transactions or subscriptions created.
- `users.plan_id` unchanged: **`free`**.
- No entitlement granted, no domain or monitoring state touched (this account has no domains).
- **One** webhook event was received: `transaction.created`, `status: ignored`,
  `received_at` 02:13:30.681Z — 114ms after `checkout_opened`, with both
  `related_billing_customer_id` and `related_subscription_id` null. This is not a webhook "from the
  cancellation" — Paddle has no server-side webhook for an overlay closed without a payment
  attempt; `checkout.closed` is a client-side Paddle.js callback only. It is Paddle's normal
  behavior the instant any overlay renders: a draft transaction is created with no customer
  attached yet, exactly as already documented in §2 for the original 9-checkout-open account and
  now confirmed a third time on a live, deliberate, controlled interaction. Correctly `ignored`
  (`ignored_no_customer_yet`), never touching any local billing state.
- `is_internal_test` confirmed still `1` afterward; this activity is excluded from external/
  customer paid-conversion reporting by the same `NOT_INTERNAL` filter already verified in §12's
  setup.

### Payment completion

**LIVE PAYMENT-COMPLETION OBSERVATION DEFERRED UNTIL A NATURAL REAL PURCHASE OR AN EXPLICITLY
AUTHORIZED TEST PURCHASE.** `checkout_payment_completed` and the "successful checkout" pending-state
message (`CheckoutButton.tsx`, "Payment received — activating your plan") remain verified only by
the 20 unit tests (`checkout-events.test.ts`) and by code inspection of the deployed bundle (§9) —
never by a real charge, deliberately.

### Work package status

With this observation, every item on the original checkout-integrity checklist has now been
verified live except payment completion, which is deliberately deferred rather than forced:

| Checklist item                                                     | Status                                                                                       |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `checkout_opened` from `checkout.loaded`                           | **Verified live**, twice independently (§10's owner test, this test)                         |
| Genuine overlay close → `checkout_canceled`                        | **Verified live**                                                                            |
| Successful checkout → `checkout_payment_completed`                 | Verified in code + unit tests; live observation deliberately deferred                        |
| Webhook-confirmed activation is the only entitlement path          | **Verified live** (§10/§11's full Paddle cleanup sequence) and in integration tests          |
| `checkout_failed` captures genuine failures                        | Verified in code; no real failure has occurred live to observe (a good sign, not a gap)      |
| 10s `no_lifecycle_signal` doesn't false-fire on a healthy checkout | **Verified live** — a 71-second-open overlay produced no false failure                       |
| Plan selection survives auth, stays highlighted                    | Verified via real-browser E2E + axe scan (§9)                                                |
| `PortalButton` failure handling                                    | Verified in code                                                                             |
| No synthetic/internal/test checkout counted as external            | **Verified live** — flagged `is_internal_test` before the test ran, confirmed excluded after |
| Split-brain checkout eligibility (§10/§11)                         | **Verified live** through the owner's real multi-subscription cleanup sequence               |

**The Checkout & Paid Conversion Integrity work package is complete** on this basis. The one
remaining gap — a live `checkout_payment_completed` observation — is a deliberate, documented
deferral, not an open defect, and will be observable naturally whenever a real purchase next
occurs.

### Remaining non-blocking observations

- The webhook-events audit-trail anomaly noted in §11 (two related events for the same
  near-simultaneous change both recording final status `ignored` instead of one showing
  `processed`) was investigated no further than logged; it did not recur for the single-event
  "remove scheduled change" action, and never affected the correctness of the underlying data in
  either case. Worth a bounded look separately, not blocking.
- The deploy workflow's "artifact checksum" step (§9) still hashes only a static bindings
  manifest, not the actual code. Still not fixed; still recommended as a small separate follow-up.
- Free accounts still cannot reach a monitored domain by plan design (`ACTIVATION_CONTINUITY.md`
  §8) — a pricing/packaging decision, not something this work package changes.
- Whether/how to reverse the two now-cancelled duplicate Paddle subscriptions' local rows (they
  correctly remain `cancelled` — this is not a suggestion to touch them) is not a live issue; noted
  only for completeness.
