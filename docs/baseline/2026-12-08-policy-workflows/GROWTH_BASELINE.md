# Policy workflows — growth baseline and 60/120-day reviews

Extracted 2026-12-08T11:20Z, read-only. The policy-workflows release went live on 2026-12-08
(`4eec086`). The closure release (grouped review, client links, export) is annotated separately in
the review checklists below. This file supplements the October 15 review framework
(`docs/baseline/2026-10-15-seo-geo-aeo-program/`); it does not replace its Dec 14 and Feb 12 checkpoints.

Commercial figures (subscriptions, revenue, account counts by plan) are deliberately **not** in
this repository, which is public. They were recorded in a private local file for the owner (see the
closure report). Every number below is traffic or anonymous event counts.

## Windows

| Window                 | Dates (inclusive)     | Why                                                               |
| ---------------------- | --------------------- | ----------------------------------------------------------------- |
| Intended               | 2026-11-10…2026-12-07 | 28 days before the Dec 8 release                                  |
| Settled GSC (used)     | 2026-11-09…2026-12-06 | GSC `final` data ended 2026-12-06 at extraction; Dec 7 not final  |
| GA4 / first-party used | 2026-11-10…2026-12-07 | Not subject to GSC settlement; the two are not mixed in any ratio |

**Backfill:** after 2026-12-10, re-run the GSC query for 2026-11-10…2026-12-07 and replace the
settled-window row, keeping both.

## Google Search Console (`sc-domain:crawlpact.com`, read-only, `dataState` final, UTC dates)

| Metric                    | 2026-11-09…2026-12-06 |
| ------------------------- | --------------------: |
| Clicks                    |                     6 |
| Impressions               |                 2,860 |
| CTR                       |                 0.21% |
| Average position          |                  64.4 |
| Distinct queries returned |                   233 |

Page groups by impressions (intended window, 2026-11-10…2026-12-07 as of extraction): `/crawlers/`
1,908; `/tools/` 249 (2 clicks); `/guides/` 226 (1); `/insights/` 171 (2); `/for/` 112;
`/platforms/` 58; `/` 30; `/observatory/` 18; `/compare/` 15; `/pricing/` 15; `/sample-report/`
13 (1); trust pages ≤ 8 each. Top queries are "ai crawler checker"/"ai crawl test" variants at
positions 77–95.

## GA4 (property `547512440`, consent-gated)

2026-11-10…2026-12-07: 6 sessions, 2 active users, 3 engaged sessions, 0 key events; channel
"Direct" 6. GA4 runs only after analytics consent, so it heavily undercounts; first-party events
below are the primary signal.

## Bing Webmaster Tools

**Unavailable** from this session: no Bing Webmaster API credential is configured. The owner can
export AI Performance and search performance for the same window from the dashboard. IndexNow:
5 policy-workflow URLs returned HTTP 200 on 2026-12-08T10:05:55Z (receipt, not indexing).

## First-party funnel (production D1 `product_events`, `sample_source='real'`, admin and internal-test accounts excluded)

Raw event counts, 2026-11-10…2026-12-07. Anonymous events have no visitor id, so these are events,
not unique visitors (see Phase 3 baseline §4); no conversion rate is derived from them.

| Step                                      |  Events | Note                                                          |
| ----------------------------------------- | ------: | ------------------------------------------------------------- |
| Landing viewed                            |     320 |                                                               |
| Crawler reference page opened             |     195 |                                                               |
| Insight viewed                            |      65 |                                                               |
| Tool page viewed                          |      13 |                                                               |
| Audit started / completed                 | 11 / 11 |                                                               |
| Result viewed                             |      28 |                                                               |
| Anonymous conversion CTA viewed / clicked |  28 / 3 |                                                               |
| Audit continuation created                |       3 |                                                               |
| Account started                           |       6 |                                                               |
| Account created (external)                |   **0** | zero, not missing: no `users` row created in the window       |
| Domain saved (external)                   |   **0** | zero: no `domains` row created in the window                  |
| Pricing viewed / plan selected            |   3 / 1 |                                                               |
| Checkout / subscription activated         |   **0** | zero external                                                 |
| Scenario run / Fix Pack / baseline        |     n/a | features first shipped 2026-12-08: no pre-release denominator |

Excluded: 2 synthetic events; 0 events from admin or internal-test accounts.

## 60-day review — 2027-02-06 (policy workflows) · closure release annotation 2026-12-08

Compare the settled 28-day window 2027-01-07…2027-02-03 (or the latest settled equivalent, stated
exactly) against the baseline above. Owner: Product.

| Measure                                                               | Source                                                                               | Threshold / decision rule                                                                                                                |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| GSC impressions and clicks, `/tools/` + `/tools/policy-scenario-lab/` | GSC page filter                                                                      | Impressions for `/tools/` ≥ 2× baseline (249) → keep investing; flat → review titles and links                                           |
| Anonymous Scenario Lab runs                                           | `product_events` / `scenario_usage`                                                  | ≥ 30 real runs in window, else revisit tool discoverability                                                                              |
| External accounts created                                             | `users` (excl. admin/internal)                                                       | > 0 required to evaluate anything downstream; 0 → activation, not features, is the bottleneck                                            |
| Saved scenario → Fix Pack → baseline approved → Verify live           | `policy_scenarios`, `policy_fix_packs`, `policy_baselines`, `baseline_verifications` | Report each count and same-cohort step rates only where the denominator ≥ 5                                                              |
| Monitoring activation (external)                                      | `domains.monitoring_state`                                                           | Any external active monitored domain                                                                                                     |
| Plan upgrades / paid conversions (external)                           | `subscriptions`, private surface only                                                | Recorded privately; ≥ 1 → write a case note                                                                                              |
| Group review and client-link adoption                                 | `domain_groups`, `group_review_shares`                                               | Any external Pro/Agency use; 0 with paid Pro/Agency accounts → UX review                                                                 |
| Policy export use                                                     | Worker logs for `/api/account/policy-export`                                         | Reported; no threshold                                                                                                                   |
| Quota rejections (`SCENARIO_QUOTA_EXCEEDED`)                          | Worker logs / `scenario_usage`                                                       | > 10% of runs for a plan → review that plan's limit with the owner (no change without approval)                                          |
| Support contacts about policy workflows                               | support inbox                                                                        | Any confusion pattern ≥ 2 → copy fix                                                                                                     |
| Capacity                                                              | Workers observability `$workers.cpuTimeMs`                                           | p95 for `/api/scenario-lab/evaluate` and `/api/workspace/baseline-review` within the Preview figures in `PRODUCTION_RELEASE_EVIDENCE.md` |

## 120-day review — 2027-04-07

Same table, window 2027-03-09…2027-04-05 (or the latest settled equivalent), plus:

- Retention: external accounts active in both the 60-day and 120-day windows.
- Repeat usage: accounts with ≥ 2 Verify live runs on different days.
- Decision: keep, simplify or retire each of Scenario Lab, Fix Packs, Baseline & Verify, grouped
  review and client links, based on the counts above. A feature with zero external use across both
  reviews is a candidate for simplification, not more scope.

These dates are calendar commitments for a person to run the review; nothing runs automatically,
and no reminder is sent.
