---
Document owner: Engineering owner
Status: current-authoritative
---

# Phase 3 Baseline — Activation, Engagement & Paid-Customer Acquisition

Built 2026-09-21 against Production `d219de0e12356367c044244069e1a20f414cc5f2` (Worker
`d6ec8077-c246-485c-a5b7-0fe8f29c17d6`, migrations 44/44), after the measurement-integrity fixes
in PRs #216-#221. Every number below is a fresh, independent query against Production D1 run for
this document — none are reused from an earlier pass or from the dashboard's own cached rendering.
No customer identity, email, domain, or Paddle identifier appears anywhere below; user rows are
referred to only by role (owner/admin, internal-test, external) or an anonymized letter.

**Headline finding, stated up front:** the real, verified, human-usage sample here is extremely
small — 6 accounts ever created, of which only 1 (the owner's own admin account) has ever saved a
domain. Every number and rate below is reported honestly at that scale. Do not read anything here
as validating or invalidating product-market fit; there isn't yet enough independent external
usage to say either way.

## 0. Validation performed before trusting any number below

Per this baseline's own instruction not to smooth over mismatches:

- **Re-confirmed the three prior measurement fixes are live and correct**, by direct query, not by
  re-reading test output: `product_events.sample_source` has exactly 19 `synthetic` rows (the
  known Lighthouse-leak set, IDs 2098-2116) out of 2114 total, none deleted. `users.is_internal_test`
  correctly marks exactly 1 non-admin account. `SELECT COUNT(*) FROM users WHERE plan_id != 'free'
AND deleted_at IS NULL` returns 2, matching the dashboard's `activePaidAccounts`; the same
  query with `is_admin=0 AND is_internal_test=0` returns 0, matching `externalPaidAccounts`.
- **`account_started`** was re-checked post-fix: no new events have been recorded since the fix
  deployed (expected — no new signups occurred in that window). The historical 84 raw events
  predate the fix and are reported as raw counts only, never as a proxy for unique signup attempts.
- **A real, initially alarming mismatch was found and resolved, not smoothed over:** 32 real
  `audit_started`/`audit_completed` events exist (all-time), but the `scans` table — which every
  real audit synchronously writes to — has only 1 `anonymous`-triggered row (my own manual
  verification scan from Phase 2 closure, itself marked `synthetic` in `product_events`) and 2
  `manual` rows. Root cause, confirmed from `apps/web/src/lib/data-retention.ts` and the live
  `anonymous_scan_retention_days` runtime-config value (`7`): **anonymous scans not adopted into a
  saved domain are purged from `scans` after 7 days by design** (data minimization). This is not a
  funnel-integrity bug — `product_events` (which has no such purge) is the only complete
  historical record of anonymous audit volume; `scans` is authoritative only for scans still
  within retention or attached to an owned domain. Both are used below, for what each is actually
  good for.
- **Domain/subscription state cross-checked against product_events and reconciled exactly:**
  `domain_saved` events (11, all real) = domains ever created (11). `account_created` events (6) =
  total accounts (6). `subscription_activated` distinct users (2) = active paid accounts (2).
- **`audit_continuations` (the anonymous-audit-to-account context-preservation bridge) has 0 rows,
  ever.** Not "low volume" — genuinely zero. This mechanism has never been exercised by a real
  request in Production.

## 1. Corrected funnel table

All counts are `sample_source = 'real'`, all-time (2026-07-26 through 2026-09-21, the full life of
`product_events`), unless stated otherwise. "Distinct users" is only meaningful for
authenticated events (page-view and pre-signup events carry no anonymous session identifier at
all — see §4).

| Step                               |           Raw event count | Distinct accounts (if authenticated) | Source                                      |
| ---------------------------------- | ------------------------: | -----------------------------------: | ------------------------------------------- |
| Landing viewed                     |                     1,058 |         not attributable (anonymous) | `product_events`                            |
| Audit started                      |                        32 |   not attributable (anonymous/mixed) | `product_events`; see `scans` note above    |
| Audit completed                    |                        32 |                     not attributable | `product_events`                            |
| Audit failed                       |                         0 |                                    — | `product_events` (never fired)              |
| Result viewed                      |                        46 |         not attributable (anonymous) | `product_events`                            |
| Anonymous conversion CTA viewed    |                         9 |                     not attributable | `product_events`                            |
| Anonymous conversion CTA clicked   |                         6 |                     not attributable | `product_events`                            |
| Audit continuations issued         |                         0 |                                    0 | `audit_continuations` (table empty)         |
| Audit continuations consumed       |                         0 |                                    0 | `audit_continuations`                       |
| Account started                    | 84 (raw; pre-fix, see §0) |                                  1\* | `product_events`                            |
| Account created                    |                         6 |                                    6 | `product_events`; = `users` total           |
| Domain saved / adopted             |                        11 |                                    1 | `product_events`; = `domains` total-ever    |
| Valid baseline established         |          11 (of 11 saved) |                                    1 | `domains.last_scan_id IS NOT NULL`          |
| Monitoring enabled (distinct step) |                         0 |                                    0 | `product_events` (never fired; see §3)      |
| Monitoring skipped                 |                         0 |                                    0 | `product_events` (never fired)              |
| Currently monitored domains        |                         4 |                                    1 | `domains.monitoring_state = 'active'`       |
| Pricing viewed                     |                       221 |                                    2 | `product_events`                            |
| Plan selected                      |                        38 |                                    4 | `product_events`                            |
| Checkout started                   |                        49 |                                    5 | `product_events`                            |
| Checkout opened                    |                        22 |                                    4 | `product_events`                            |
| Checkout failed                    |                         0 |                                    0 | `product_events` (never fired)              |
| Subscription activated             |           4 (event count) |                         2 (accounts) | `product_events`; see billing-truth note §5 |
| Customer portal opened             |                         3 |                                    2 | `product_events`                            |

\* `account_started`'s one "distinct user" is a single event recorded with a non-null `user_id`
against an already-authenticated session — an edge case, not a real signed-in "started signup"
event (the event fires from the pre-auth tab UI). Not investigated further in this pass; flagged
in §9.

## 2. Valid funnel transitions

Only transitions where numerator and denominator describe the same eligible population are
calculated. Where they don't (most of the anonymous funnel — see §4), no rate is given.

| Transition                                                     | Numerator / Denominator | Rate               | Note                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------- | ----------------------: | :----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Audit completed / audit started                                |                 32 / 32 | 100%               | Every real audit attempt this history has record of completed — n is very small                                                                                                                                                                                          |
| Account created / account started                              |   6 / 84 (raw, pre-fix) | not calculated     | Denominator is raw-event, not unique-visitor; invalid before the fix (§0), and even after it, "started" fires client-side with no way to link to a specific completed signup                                                                                             |
| Domain saved / account created                                 |               6 / 6\*\* | 100% (n=1 account) | \*\*Only 1 of the 6 created accounts ever saved a domain — the "11 domain_saved events / 6 accounts" framing would overstate this; the honest statement is 1/6 accounts (17%) ever saved any domain                                                                      |
| Valid baseline / domain saved                                  |                 11 / 11 | 100%               | Every domain ever saved reached a valid baseline (`last_scan_id` set)                                                                                                                                                                                                    |
| Monitoring enabled / activated accounts                        |          not calculable | —                  | No account has ever explicitly "enabled" monitoring as a distinct step — domains are created with monitoring active by default (§3); 1/1 activated accounts currently has an active-monitoring domain                                                                    |
| Pricing viewed (accounts) / activated accounts                 |                   2 / 1 | not meaningful     | The 1 activated account viewed pricing; the 2nd pricing-viewer never activated (never saved a domain) — see §6                                                                                                                                                           |
| Checkout started (accounts) / pricing-viewing accounts         |                   5 / 2 | n/a (5 > 2)        | Checkout was started by 3 accounts that have no recorded `pricing_viewed` event — plausible instrumentation gap (checkout can likely be reached without the tracked pricing page, e.g. an in-app upgrade prompt) rather than a funnel anomaly; not resolved in this pass |
| Checkout opened / checkout started (accounts)                  |                   4 / 5 | 80%                | n=5, one account's checkout never visibly opened                                                                                                                                                                                                                         |
| Subscription activated (accounts) / checkout opened (accounts) |                   2 / 4 | 50%                | n=4. The 2 that converted are the owner's 2 accounts (admin + internal-test); the other 2 are external accounts that opened checkout and did not convert — see §6                                                                                                        |

## 3. Activation metrics

With a true activated-account sample of **n = 1**, every metric below is reported as a single
data point, not a distribution, per this document's own instruction not to imply confidence that
doesn't exist.

- **Account activation (account → first valid baseline):** 1 of 6 accounts (17%). The one that
  did was the owner's admin account, created 2026-07-28; first domain saved the same day
  (within about 31 minutes). No external account has ever completed this step.
- **Strong activation (account → first monitored domain):** currently indistinguishable from
  account activation in this data — `createDomain()` (`apps/web/src/lib/domains.ts`) sets
  `monitoring_state = 'active'` unconditionally at creation. There is no product path today where
  a user saves a domain with monitoring off and later turns it on as a separate, trackable step;
  `monitoring_setup_viewed`/`monitoring_enabled`/`monitoring_skipped` have 0 real events, ever.
  This is a genuine measurement/product gap, not a rounding: **"monitoring activation" as a
  distinct funnel step does not currently exist to measure.**
- **Audit-to-account (useful audit result → account creation):** not calculable with confidence.
  `result_viewed` (46) and `account_created` (6) share no linking identifier (no anonymous session
  ID is ever recorded — §4), so no true conversion rate can be computed. The 6 accounts and 46
  result views could reflect anywhere from 6 to 46 distinct visitors reaching a result.
- **Time to first useful result (audit start → result):** not calculable — same missing linkage.
- **Time to activation (account creation → first valid baseline):** n=1. ~31 minutes (owner
  account, 2026-07-28T07:58:17Z → 2026-07-28T07:58:48Z). Too small to generalize; recorded as the
  only real data point that exists.
- **Time to strong activation:** same as time to activation, for the reason given above (n=1).

## 4. Population integrity

| Population                      | Attributable?                                   | Value                                                                                                                                                                                                                                                                                                                   |
| ------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Synthetic/lab traffic           | Yes (migration 0043)                            | 19 `product_events` rows, all-time; excluded from every count above                                                                                                                                                                                                                                                     |
| Owner/internal/test accounts    | Yes (`is_admin` + migration 0044)               | 2 accounts (1 admin, 1 internal-test)                                                                                                                                                                                                                                                                                   |
| External accounts               | Yes (by exclusion)                              | 4 accounts                                                                                                                                                                                                                                                                                                              |
| Anonymous visitors (pre-signup) | **Not attributable from privacy-safe evidence** | No anonymous session/visitor identifier is ever recorded (`product_events.anonymous_id` exists in schema but is never populated by any current call site — checked directly in `lib/analytics-client.ts` and `pages/api/analytics/track.ts`). Anonymous-funnel counts above are raw events only, never unique visitors. |
| Authenticated users             | Yes                                             | 6 total, all reachable via `users`                                                                                                                                                                                                                                                                                      |
| Free accounts                   | Yes                                             | 4                                                                                                                                                                                                                                                                                                                       |
| Paid accounts                   | Yes                                             | 2 (0 external — see §5)                                                                                                                                                                                                                                                                                                 |

**Verified external paid customers: 0.** This is not an estimate; it is a direct, re-confirmed
query result (`users` where `plan_id != 'free' AND NOT is_admin AND NOT is_internal_test`), cross-
checked against the owner's own direct confirmation of both non-free accounts' identity
(2026-09-21). No owner/test subscription is counted as commercial validation anywhere in this
document.

## 5. Billing truth

- **Active subscription rows (Paddle):** 4.
- **Distinct active paid accounts:** 2 (`users.plan_id != 'free'`, the field the billing webhook
  processor itself writes — never a `subscriptions` row count; see PR #221).
- **Distinct external active paid accounts:** 0.
- **Why these differ:** one account (the owner's admin account) holds 3 of the 4 subscription
  rows, all still marked `active` in the database, from real repeated checkout-flow testing across
  July-September 2026 (two of the three have `cancel_at_period_end = true` and will lapse
  naturally; they were not cancelled immediately). The 4th row belongs to the owner's second,
  internal-test account.
- **MRR and plan mix are test-contaminated and not reported as commercial figures here.** The
  `/admin/analytics` dashboard's "Estimated MRR"/"External estimated MRR" fields are mechanically
  correct (computed from distinct accounts, per PR #221) but every dollar behind them today is
  the owner's own test spend, not revenue — reporting a dollar figure in this document would
  invite exactly the "commercial validation" misreading this baseline exists to prevent. Owner
  action still open: cancel the two stale `active` rows in Paddle directly (not done in this
  session — no live Paddle subscription state was altered).
- **No direct alteration of any subscription row was made** to produce cleaner reporting; the
  distinct-account counting fix is a read-side query change only (PR #221), already deployed.

## 6. Largest verified drop-offs

Ranked by evidence quality first (can this be stated with confidence at all, given the sample),
then by the size of the loss where evidence quality allows a real ranking.

| Drop                                                                   |                                         Eligible start |                         End | Absolute loss | Rate           | Evidence quality                                                                                                                                                                                               | Limitation                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------- | -----------------------------------------------------: | --------------------------: | ------------: | :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Account created → domain saved**                                     |                                             6 accounts |                   1 account |    5 accounts | 17% reach      | **High** — both sides are authoritative state-table counts (`users`, `domains`), fully reconciled against `product_events`                                                                                     | n is very small; "5 accounts never saved a domain" could mean anything from "didn't get the value proposition" to "created the account for an unrelated reason (checkout testing)" — this data cannot distinguish those                                                            |
| **Checkout opened → subscription activated (external accounts only)**  |                                    2 external accounts |                           0 |    2 accounts | 0%             | **High** — one of the 2 external accounts opened the real Paddle checkout overlay 9 times and selected a plan 10 times across those attempts, and still has `plan_id = 'free'` today; the other opened it once | Only 2 data points; no `checkout_failed` event has ever fired, so there is no technical signal for _why_ (Paddle-reported decline, user-abandoned, price objection, etc.) — this is a real, verified drop, with an unknown cause                                                   |
| **Anonymous conversion CTA viewed → clicked**                          |                                                      9 |                           6 |             3 | 67%            | Low — anonymous, unlinked to any later account; n=9                                                                                                                                                            | Cannot connect to whether any of those 6 clicks became one of the 6 real accounts                                                                                                                                                                                                  |
| **Pricing viewed (anonymous+auth, raw) → checkout started (accounts)** | 221 raw views / 2 accounts with a pricing_viewed event | 5 accounts started checkout |           n/a | not calculable | Low                                                                                                                                                                                                            | 3 of the 5 accounts that started checkout have no `pricing_viewed` event at all — the two signals don't share a consistent population, most likely because checkout is also reachable from other in-app entry points that aren't instrumented with a `pricing_viewed` beacon first |
| Anonymous audit → account creation                                     |      32 real audits (event count, not unique visitors) |                  6 accounts |           n/a | not calculable | None (no linking identifier exists — §4)                                                                                                                                                                       | This is the transition Phase 3's own directive most wants measured (§8/§16), and it currently cannot be, at all, for any account created before today — see §9                                                                                                                     |

## 7. The single strongest evidence-backed conclusion

**CrawlPact is not currently losing a measurable number of users partway through an in-product
activation funnel, because almost no one outside the product owner has gotten far enough into the
product for a funnel to exist yet.** Every domain ever saved (11 of 11, across the product's
entire history) belongs to the owner's own account. Of the product's 6 real accounts, 4 external
ones exist, and their entire recorded interaction is: one viewed pricing once; three started a
real Paddle checkout (one of them 9 times, opening the actual payment overlay every time and
selecting a plan) and none converted. Zero external accounts have ever saved a domain, established
a baseline, or enabled monitoring.

The most concrete, well-evidenced individual finding — and the best available lead for anyone
looking for a next investigation, not yet a recommendation to change anything — is the one
external account that reached the Paddle checkout overlay itself nine separate times and never
completed a purchase, with no `checkout_failed` event ever recorded to say why. That is a real
person who wanted the product enough to open the payment screen repeatedly and did not pay. That
single account, plus the fact that no external account has ever saved a domain at all, together
say more about where CrawlPact stands today than any percentage in this document can.

## 8. Data still too sparse to interpret

- Any audit → account conversion rate (no anonymous linkage exists at all — §4/§6).
- Any time-to-value distribution (median, min/max) beyond the single n=1 owner data point.
- Monitoring activation as a concept distinct from domain creation (§3) — the product doesn't yet
  have this as a separable step, so there's nothing to measure.
- Why checkout is abandoned (`checkout_failed` has never fired — no technical signal exists).
- Why 3 of 5 checkout-starting accounts have no `pricing_viewed` event (instrumentation gap or a
  real, un-instrumented entry point — not determined in this pass).
- Retention, cohort, or day-N return behavior (§57-60 of the Phase 3 directive) — with 1 activated
  account total, there is no cohort to analyze.
- Agency-specific activation (§40-41) — the one account on the agency plan with any usage is the
  owner's own.

## Open items for the owner (not acted on in this pass)

- Cancel the two stale `active` Paddle subscription rows on the admin account (§5).
- Consider whether the external account that opened checkout 9 times without paying is worth a
  direct, personal outreach — this document does not recommend a specific action, only surfaces
  the evidence; any outreach is a real, sensitive human decision for the owner, not something to
  automate.

## Correction — 2026-09-21 (found while tracing the journey in the activation-continuity work package)

Two statements above were wrong or overstated. The counts in the tables are unchanged; what they
were taken to _mean_ is corrected here, and the evidence is in `ACTIVATION_CONTINUITY.md`.

1. **"`audit_continuations` … has never been exercised by a real request in Production" is wrong.**
   The bridge was exercised: six `anonymous_conversion_cta_clicked` events on 2026-09-09 (a
   21-second window) are **three** clicks, each recorded twice by a duplicate-firing defect, and
   each created a continuation. Those rows are gone because a continuation is deleted together with
   its unadopted anonymous scan when `anonymous_scan_retention_days` (7) elapses — the same purge
   §0 already explained for `scans`. "0 rows" therefore says nothing about whether the mechanism
   works. What _is_ true: no continuation was ever consumed (no `audit_domain_save_started`, ever),
   and there has been no CTA view at all since 2026-09-11.
2. **"Domains are created with monitoring active by default; monitoring activation isn't a real
   separate step" is true only of the manual "Add a domain" path** — the only path the owner's
   domains ever used. The conversion path (continuation) creates the domain `paused` and presents
   monitoring as an explicit choice for plans that include it. The 4 "currently monitored"
   domains are the owner's, on weekly-frequency plans; `monitoring_state = 'active'` alone was
   never a valid measure (a free-plan domain was labelled active and could never be scanned),
   so the dashboard now counts only domains the sweep can actually pick up.

A third reading is also refined: of the four non-owner accounts, two signed up straight into
checkout (account → checkout within 22 minutes; account → plan selected within 18 seconds), one did
nothing at all, and one (the only one to touch the audit → save flow) reached checkout days later.
For the first two "account → saved domain" was never the relevant step, so the 1-of-6 figure
understates activation among accounts that came for the product's audit value — of which there is,
on this evidence, at most one. And the "external account that opened
checkout 9 times" is **not verified external**: its pattern is a systematic plan × interval
walk-through inside one 8-minute window on the same day two other accounts were created a minute
apart, which reads as QA. The baseline's "external" means "not classified internal" — only the two
accounts the owner confirmed are marked internal.
