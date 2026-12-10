# Product Metric Dictionary

**Level 2 document.** Phase 13. Precise definitions for every metric shown in the Super Admin
product-analytics dashboard (`/admin/analytics`, `apps/web/src/lib/admin/product-analytics.ts`).

**Phase 3 update (2026-09-21, migration 0043):** every row below now additionally requires
`sample_source = 'real'` — found live that a Production Lighthouse run wrote 17 page-view-style
events through the same beacon a real visitor's browser uses. `sample_source` is classified with
`classifyRumSampleSource` (`lib/rum.ts`), shared with `rum_vitals`. The two "Measurement health"
rows below are the deliberate exception (they intentionally count everything, to answer "is
analytics still flowing" rather than "is the funnel accurate") — a new `syntheticEventsLast24h`
reports the excluded count for transparency.

**Further Phase 3 update (2026-09-21, migration 0044):** "Active paid accounts" and MRR moved from
counting `subscriptions` rows to counting distinct `users` with `plan_id != 'free'` — found live
that one account can hold several simultaneously `active` subscription rows (repeated real
checkouts that never cancelled the prior one), which the old query counted as several paying
customers. "External paid accounts" additionally excludes `is_admin`/`is_internal_test` accounts;
see `docs/pilot/PHASE_17_COMMERCIAL_VALIDATION_DECISION.md` for why that distinction matters.

**Revenue-accuracy update (2026-12-10, no migration):** "Active paid accounts", "Active
subscriptions by plan" and MRR now also require the account to hold at least one real Paddle
subscription in `active`/`trialing`/`past_due` (`BACKED_BY_REAL_SUBSCRIPTION`,
`apps/web/src/lib/admin/revenue.ts`). A Super Admin temporary entitlement grant changes
`users.plan_id` but creates no subscription, so before this fix a grant counted as a paying
account and as revenue. MRR is now priced from the DB-backed `plan_prices` catalog (migration
0021): the subscription's own `paddle_price_id` (current or legacy row), else the plan's current
price for the subscription's billing interval. A yearly price counts as amount ÷ 12. The retired
`plans.annual_price_usd_cents` column, which still holds the pre-2026-08-04 annual amounts, is no
longer read, and the `/admin` dashboard's ARR is MRR × 12 from the same helper. The table rows
below for those three metrics are superseded by this paragraph.

| Metric                               | Exact definition                                                                                                                                                       | Source                                                                                 |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Total accounts                       | `count(*)` from `users` where `deleted_at IS NULL`                                                                                                                     | `users`                                                                                |
| Activated accounts                   | `count(distinct owner_user_id)` from `domains` where `last_scan_id IS NOT NULL` and not deleted                                                                        | `domains`                                                                              |
| Active paid accounts                 | `count(*)` from `subscriptions` where `status IN ('active','trialing')`                                                                                                | `subscriptions`                                                                        |
| Monitored domains                    | `count(*)` from `domains` where `monitoring_state = 'active'` **and `monitoring_frequency != 'none'`** and not deleted (the two things the scheduled sweep selects on) | `domains`                                                                              |
| WAU                                  | Distinct `product_events.user_id` (non-null) with a row in the last 7 days                                                                                             | `product_events`                                                                       |
| MAU                                  | Same, last 30 days                                                                                                                                                     | `product_events`                                                                       |
| Audit → saved-domain conversion      | `domain_saved` events ÷ `audit_started` events, in range                                                                                                               | `product_events`                                                                       |
| Audit funnel rates                   | See `CRAWLPACT_PRODUCT_MEASUREMENT_STRATEGY.md` "Audit funnel"                                                                                                         | `product_events`                                                                       |
| Accounts with a baseline             | Activated accounts ÷ total accounts                                                                                                                                    | `domains`, `users`                                                                     |
| Monitoring enabled (of activated)    | Accounts with an _actually monitored_ domain (as above) ÷ activated accounts                                                                                           | `domains`                                                                              |
| Retention (simplified)               | Accounts created in range who also have a `product_events` row in the last 30 days, ÷ accounts created in range                                                        | `users`, `product_events` — see the strategy doc's disclosed limitation                |
| Active subscriptions by plan         | `group by plan_id` on `subscriptions` where status active/trialing                                                                                                     | `subscriptions`                                                                        |
| Estimated MRR                        | Σ(plan's `annual_price_usd_cents` ÷ 12 × active-subscription-count for that plan)                                                                                      | `subscriptions`, `plans` — explicitly labelled "estimated," not Paddle-reconciled      |
| Agency adoption metrics              | See the strategy doc's "Agency adoption" section                                                                                                                       | `users`, `domains`, `portfolio_import_jobs`, `product_events`, `agency_brand_profiles` |
| Measurement health — last event      | `max(created_at)` from `product_events`                                                                                                                                | `product_events`                                                                       |
| Measurement health — events (24h)    | `count(*)` from `product_events` where `created_at >= now - 24h` (all traffic, not `sample_source`-filtered)                                                           | `product_events`                                                                       |
| Measurement health — synthetic (24h) | Same window, `sample_source = 'synthetic'` only — already excluded everywhere else, shown for transparency                                                             | `product_events`                                                                       |
| Consent granted/declined (30d)       | `count(*)` of `analytics_consent_granted`/`analytics_consent_declined` events in the last 30 days                                                                      | `product_events`                                                                       |

## Low-volume presentation rule

Every ratio metric is presented as `numerator / denominator — percent%`; a zero denominator
renders "Insufficient historical data" rather than an undefined or misleading percentage. No
metric here is ever derived from Google Analytics.
