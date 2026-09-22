---
Document owner: Engineering owner
Status: current-authoritative
---

# Activation Continuity & First Monitored Domain — evidence

Work package 2 of Phase 3, 2026-09-21. Starts from `PHASE_3_BASELINE.md`'s strongest verified gap
(account created → saved/monitored domain: 1 of 6 accounts, all 11 domains ever saved belonging
to one account) and the baseline's reading that the anonymous continuation bridge "has never been
exercised". This document traces the intended journey, answers the two root-cause questions, records
what was changed and why, and reports the separate read-only checkout investigation. Everything
below was checked against Production or the code, not assumed. No customer identity, domain, email
or Paddle identifier appears.

## 1. The intended journey, and what each hop actually does

`anonymous audit → result → activation CTA → auth → continuation → domain adoption → valid baseline
→ monitoring → monitored-domain view`

| Hop                           | Mechanism                                                                                                  | Verified by                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Anonymous audit → result      | `POST /api/audit` → real scan → `/audit/:id` (public, no account needed)                                   | Existing E2E; real scan of the controlled fixture                             |
| Result → CTA                  | `AuditConversionCta` (not shown to the domain's owner)                                                     | E2E (existing + new)                                                          |
| CTA → continuation            | `POST /api/audit/:id/continuation` (public origin; 60-min single-use record; IP rate limit)                | Integration + E2E                                                             |
| Continuation → auth           | `app.crawlpact.com/sign-in?continuation=…`; sign-up is the default tab; `redirectTo=/app/continue?…`       | E2E (sign-up **and** existing-user sign-in); Production probe of the redirect |
| Auth → confirm                | `/app/continue` → explicit "Confirm and save" (never auto-fires)                                           | E2E; unchanged security posture, re-tested                                    |
| Confirm → adoption + baseline | `POST /api/audit/continuation/:id`: atomic consume → `createDomain` → `establishBaseline` (adopt or rerun) | Integration (real D1) + E2E                                                   |
| Baseline → monitoring         | Separate explicit step, only for plans that include monitoring                                             | Integration + E2E (paid plan; free plan)                                      |
| Monitoring → domain view      | `/app/domains/:id`, "Scheduled monitoring" switch                                                          | E2E                                                                           |

The cross-origin hop (public audit page → app host) was checked read-only against Production:
`https://crawlpact.com/sign-in?continuation=…` and `/app/continue?continuation=…` both `308` to the
app host **with the query string preserved**; the app-host sign-in returns `200`. `route-ownership`
classifies creation (`/api/audit/:id/continuation`) as public and consumption
(`/api/audit/continuation/*`) as `APP_ONLY`, matching where each is called from. The design holds on
paper and at the HTTP layer.

## 2. Why `audit_continuations` has 0 rows

Not "the bridge is unused". Two independent facts:

- **The bridge was exercised.** Six `anonymous_conversion_cta_clicked` events fall in one 21-second
  window on 2026-09-09. They are **three clicks**: every click recorded the event twice ~100 ms
  apart with different property shapes — once client-side (`AuditConversionCta`, with the copy
  variant), once server-side (`POST /api/audit/:id/continuation`, without). Each click created a
  continuation.
- **They were deleted.** Migration `0023` makes a continuation cascade-delete with its scan, and an
  unadopted anonymous scan is purged after `anonymous_scan_retention_days` = 7. By 2026-09-16 those
  rows were gone.

What is genuinely true: **no continuation was ever consumed** (zero `audit_domain_save_started`
events, ever) and **no CTA has been viewed since 2026-09-11** — nothing has tried this flow since
the app-subdomain cutover. `PHASE_3_BASELINE.md` has a dated correction for its earlier claim.

## 3. Why no external account has ever saved a domain

Reconstructed from each non-owner account's authenticated event sequence (aggregate; no identifiers):

| Account | Created    | What it did                                                                                                                                                     |
| ------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A       | 2026-07-30 | account → landing → `checkout_started` ×5, all within 22 minutes. Never audited or saved.                                                                       |
| B       | 2026-09-07 | Viewed the agency workspace, saved-domains and notifications; one CTA click (2026-09-09); then a systematic plan × interval checkout walk-through (2026-09-11). |
| C       | 2026-09-11 | account → `plan_selected` → `checkout_opened` within 18 seconds. Nothing else.                                                                                  |
| D       | 2026-09-11 | account created, no further event.                                                                                                                              |

1. **Two of the four signed up straight into checkout, not to save an audited domain** (A and C:
   account → checkout within 22 minutes and within 18 seconds). For them the account was a
   prerequisite of checkout (sign-in carries a `plan` through to billing), so "account → saved
   domain" was never their step. A third (B) reached checkout days after its account; the fourth (D)
   did nothing at all.
2. **At most one non-owner account ever touched the audit → save flow (B)**, once, and never reached
   the confirm step. Whether B is an external person is **unverified** (§6).
3. **There is essentially no audit-result traffic.** 9 CTA views ever; none since 2026-09-11;
   32 real audits ever, 22 of them in launch week. The bridge has almost never been offered to anyone.
4. **Product structure, independent of traffic.** The free plan is 1 domain, monitoring **none**. The
   primary CTA said "Save and monitor this domain", so for every new account the promised end state —
   a monitored domain — was unreachable without paying, and the manual "Add a domain" path labelled a
   free-plan domain **Active**. Strong activation for a free account is impossible by plan design;
   this work makes that explicit and truthful. **It does not change the plan design or any price.**

## 4. Defects found by tracing the journey, and what changed

Each was reproduced before being fixed: the regression tests were written first and run against the
pre-fix source — **6 of the new integration cases failed there, for the reasons below; the other 20
(tamper, concurrent double-confirm, replay, expiry, limit, adoption) already passed**, i.e. those
protections were sound and are not weakened.

| #   | Defect (evidence)                                                                                                                                                                                                                                              | Fix                                                                                                                                                                                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **A domain saved on the free plan is never monitored, even after the owner upgrades.** The sweep selects on the domain's _stored_ `monitoring_frequency`; nothing re-derived it when a plan changed (billing writes only `users.plan_id`). UI showed "Active". | `setDomainMonitoring` re-derives frequency and `next_scan_at` from the owner's current plan when monitoring is switched on. Test proves the sweep then scans it.                           |
| 2   | Free-plan domains were created `active` (a green chip on a domain the sweep can never scan); `PATCH` accepted "active" on a plan with no monitoring.                                                                                                           | Created `paused` when the plan has no monitoring; `PATCH` returns `MONITORING_NOT_INCLUDED` (403). Domain page: disabled switch + plain "View plans" link. List view surfaces the refusal. |
| 3   | Consume-first ordering: a recoverable failure (saved-domain limit) burnt the link — "already used" on retry, audited domain lost.                                                                                                                              | Compare-and-swap release when no domain was saved. Retry works after freeing a slot. Error screen offers Try again / Manage domains / See plans.                                           |
| 4   | Expired / already-used links all rendered one generic dead end (incl. refresh after a _successful_ save, and abandon-and-return).                                                                                                                              | One read-only resolver for sign-in and `/app/continue`: expired → link back to the still-available report; already-saved → link to the domain; others generic with a way out.              |
| 5   | "Enable monitoring" flipped to "Monitoring enabled" and fired `monitoring_enabled` before the request ran, ignoring the response.                                                                                                                              | Waits for the server; failure shown with retry; `monitoring_enabled` retired.                                                                                                              |
| 6   | CTA, sign-in page and confirm screen promised monitoring regardless of plan; sign-in heading said "save and monitor" even for "Save without monitoring".                                                                                                       | Copy follows the real plan and the chosen action.                                                                                                                                          |
| 7   | Duplicate `anonymous_conversion_cta_clicked` (see §2). `domain_monitoring_enabled/disabled` were dead events. `anonymous_id` never populated, so the anonymous funnel could not be joined across sign-up.                                                      | Server emits `audit_continuation_created`; the two dead events now fire on real change; opaque journey key (below).                                                                        |
| 8   | Dashboard "monitored domains" counted `active` alone.                                                                                                                                                                                                          | Counts active **and** frequency ≠ none.                                                                                                                                                    |

**Journey key** (`lib/journey-key.ts`): a keyed HMAC of the single-use continuation id, truncated,
stored in `product_events.anonymous_id` on the server-side conversion-path events only. It cannot link
two journeys, derives from no IP/cookie/user agent, is not reversible to the continuation id (never
stored), and is never an event property; page-view beacons still carry no identifier. Tests assert the
raw continuation id, scan id and domain appear in no event row.

**Not changed:** pricing, plan limits, checkout, the free/paid boundary, validation, SSRF protection,
auth, CSRF, rate limits, or the explicit confirm click.

## 5. Regression coverage

Integration (real D1, real route handlers): free-plan domain created `paused`; refusal on a
no-monitoring plan; **free → paid upgrade → sweep scans the domain**; paid domain created `active`
and pause/resume keeps its frequency; limit-hit does not burn the link (retry succeeds after a slot
is freed); exactly one issuance event and no duplicate click event; journey key links issue → save →
baseline, raw ids/domains absent from every event; **two simultaneous confirmations save exactly one
domain**; client-supplied body cannot change the saved origin or action; five tamper shapes (flipped
character, 5 000-char id, SQL metacharacters, path traversal, nil uuid) are ordinary invalid links,
never a 500, and never touch the genuine link; a different signed-in user cannot reuse a consumed
link; resolver states (usable / expired-with-audit / already-saved / consumed-reveals-nothing /
not-found); dashboard counts only scannable domains.

E2E (real browser, real scan of the controlled fixture, WebAuthn virtual authenticator): the two
existing journeys (one updated for the "already saved" state) plus two new — **existing user signs in
(not up) through a continuation on a paid plan and monitoring shows as on only after the server
confirms**; **abandon sign-up → return within the hour → link expires → sign up from the expired page →
back to the audit → save → refresh says "already saved" → tampered link is a safe dead end**. Every new
state is scanned with axe (WCAG 2.2 AA), and the free-plan domain page asserts a disabled, unchecked
switch with a plain upgrade link.

## 6. Read-only investigation: the account that opened checkout 9 times

Reconstructed from its full event sequence and checked against billing state and the live Paddle
catalog. **Nothing about pricing or checkout was changed.**

- **Pattern:** on 2026-09-11 (03:21–03:43) it selected agency, solo, pro, agency, agency on _yearly_,
  switched to _monthly_ and cycled solo, pro, agency — every plan × both intervals in ~8 minutes —
  with `plan_selected`, `checkout_started` and `checkout_opened` in the **same second** each time.
  Accounts C and D were created a minute apart in the same 02:14–04:21 window. This reads as a QA
  walk-through, not a hesitant buyer. **It is not verified external** — the baseline's "external"
  means only "not classified internal" (the owner confirmed two accounts).
- **No technical failure found.** All six current plan × interval prices (and the three legacy
  yearly) are mapped in the DB catalog and match **active** live Paddle prices by masked id, amount
  and cycle. No non-owner account has ever produced a Paddle customer or transaction, so no payment
  attempt reached Paddle's customer-creation step. Webhooks: 20 `failed` events, **all from
  2026-07-28/29** (launch week), none since; no subscription has a `sync_error`.
- **Untested, not broken:** no `pro` price and no current _yearly_ price has ever completed a real
  purchase (only solo-legacy-annual and agency-monthly have). `plan_prices.last_verified_at` is null
  on every row.
- **The real, verified gap is instrumentation.** `CheckoutButton` (the in-app upgrade path) registers
  no Paddle `eventCallback`: `checkout_opened` fires _before_ `Checkout.open()` is called (an
  attempt, not "the overlay rendered"); nothing observes `checkout.loaded`, `checkout.closed`,
  `checkout.error` or `checkout.completed`; there is no event name for close/cancel; and
  `checkout_failed` covers only server-side creation failure. So abandonment, close and an in-overlay
  error are indistinguishable today. This is recorded for the checkout work package, not implemented
  here.

## 7. What could not be validated where — stated plainly

- **Preview cannot run the full journey.** Preview is deliberately isolated (audit engine off,
  billing off, Google OAuth unregistered); a continuation needs a real scan, so none can exist there.
  I did not change that posture to validate. The real-scan journey is proven in the real-browser
  E2E against the controlled fixture; Preview validation covers deployment-specific behaviour.
- **Production will not be given a synthetic customer.** Completing the authenticated half in
  Production would create a real account and domain that would immediately register as an "external
  account reaching baseline" — the exact metric this work is meant to read honestly. The Production
  validation is therefore read-only plus an owner-run 2-minute check (below).
- **The recurring fixture/CI instability** (`audit-conversion` and `saved-domain-timeline` scan a real
  external domain) remains documented in `CI_RELIABILITY_INVESTIGATION.md`; the new journeys share
  that exposure and were kept to two extra scans.

## 8. Remaining dead ends and open items

- No CTA traffic since 2026-09-11: the fixes cannot be judged by conversion until real anonymous
  audits flow. Nothing here should be read as evidence they _increase_ conversion.
- A free account can never have a monitored domain. That is a plan-design fact, now stated honestly
  up front; whether it should change is a pricing/packaging decision deliberately not made here.
- Owner-side: cancel the two stale `active` Paddle subscriptions on the admin account; confirm whether
  accounts A–D are internal (each you confirm becomes `is_internal_test`).

## 9. Production validation (2026-09-21)

Shipped as `54f14a8` / PR #223. Migrations 44/44 (latest `0044_users_internal_test_classification.sql`,
none in this release), Production Worker `ea9acfa0-0881-401c-b6f7-d9f915159094` at 100%,
`pnpm run smoke:production` 43/43, Preview real-passkey validation 14/14 before deploy. Re-queried
Production read-only (aggregates only, no row-level detail retained here):

| Metric                                            | Value                                    |
| ------------------------------------------------- | ---------------------------------------- |
| Continuations issued / consumed since deploy      | 0 / 0                                    |
| Conversion-path events since deploy               | 0                                        |
| Accounts (internal / external)                    | 6 total — 2 internal, 4 external         |
| External accounts that ever had a domain          | 0                                        |
| External accounts reaching a valid baseline       | 0                                        |
| External accounts reaching monitored-domain value | 0                                        |
| Time from account creation to baseline            | one data point only (owner, ~31 minutes) |

All zeros are expected: there has been no anonymous-audit traffic at all since 2026-09-11 (§8), so
the fix has had no real visitor to exercise it. This is not evidence the fix works or doesn't —
only that it hasn't been exercised yet. Re-check once audit traffic resumes.

Owner confirmed 2026-09-22: account A (created 2026-07-30; `account_created → landing_viewed →
checkout_started` with no browsing between — a direct-buy-attempt shape, not organic exploration)
is internal/test and is now flagged `is_internal_test`. Accounts B–D remain externally-sourced by
exclusion. This does not change the §9 table above (all counts there were already 0 for external
accounts either way) but does change the external-account denominator elsewhere in this baseline
from 4 to 3 going forward.

## 10. Stale monitoring frequency on plan change (found and fixed, 2026-09-22)

A second instance of the same defect class as §4's free→paid domain (created before this document's
first version; see `reconcileMonitoringForPlanChange` in `apps/web/src/lib/domains.ts`): a domain's
`monitoring_frequency` is stamped once — at creation, or whenever a user manually toggles monitoring
on — and nothing re-derived it when the owner's **plan itself** changed. Found live: the owner's 4
Production domains were all still stamped `monthly` (Solo's cadence, from 2026-07-29) despite the
account having been on Agency (`weekly`) since 2026-08-05/2026-09-11. The domains were correctly
`active`, so this was silent under-scanning, not a visible mislabel like §4's.

**Fix:** the billing webhook handler — the only place `users.plan_id` changes
(`apps/web/src/pages/api/billing/AGENTS.md`) — now re-derives every already-_active_ domain's
frequency (and `next_scan_at`) against the new plan on every grant or revocation. A downgrade to a
plan with no monitoring pauses the domain rather than leaving it active on an entitlement it no
longer has, mirroring the manual pause path. A `paused` domain is left untouched either way, since
`setDomainMonitoring` already re-derives its frequency fresh whenever it's turned back on. A new
`domain_monitoring_reconciled` event (aggregate counts only, no domain identifier) records it —
never fired for a no-op. Regression coverage: 6 integration tests in
`monitoring-frequency-reconciliation.integration.test.ts` against a real D1 database and a real
signed webhook delivery (upgrade re-derives frequency; no-baseline domain gets a null next-scan;
downgrade-to-free pauses without touching the stale frequency field; a paused domain is left alone;
an already-correct domain produces no write and no event; cross-account isolation). 3 of the 6 fail
against pre-fix code, proving they catch the regression. Not yet re-validated against Production
(pending deploy).
