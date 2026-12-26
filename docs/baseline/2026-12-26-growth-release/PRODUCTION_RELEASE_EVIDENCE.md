# Growth release: production evidence (2026-12-26)

SRS §42, ADR-0014. This file holds sanitized facts only. Times are UTC.

## First release

| Item                | Value                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------- |
| Pull request        | #340, squash commit `e6d72dca2c60e39bed2cbb1e94365de4821f11ab` on `main`                 |
| CI on that commit   | Run 51940496362, success                                                                 |
| Preview deployment  | Run 51941437775, success                                                                 |
| Production workflow | Run 51948081965, started 12:31:19Z, finished 12:38:49Z, success                          |
| Worker version      | `b103ba72-f6cf-4319-b508-033ffc60e5d7` at 100%, from 12:38:21Z                           |
| Rollback candidate  | `e11acdd9-ab25-41c6-9487-53b6892c0e93` (runs against the new schema, which only expands) |
| Artifact checksum   | `f4dd0ce1a973a4ca9f5153f5dd57e554849dd1a5156188efc012f95c4149c8f3`                       |
| Migrations          | 0057 at 12:38:09Z, 0058 at 12:38:10Z                                                     |
| Smoke test          | 47 of 47 checks, first attempt                                                           |

## Data and configuration after the release

- The row counts of 14 core tables are the same as in the snapshot taken at 12:30:59Z. This covers
  users, sites, scans, findings, subscriptions, transactions, licenses, grants and baselines.
- `PRAGMA foreign_key_check` returned no rows.
- All eight plan rows are the same in production and Preview, apart from their dates.
- The active registry is still 2026.09.1 with 24 crawlers. The seed did not change it.
- The new bindings are present: private history bucket and email sender. Both cron schedules are present.
- Report email and the history archive are off.

## Follow-up releases on the same day

|                     | Second                                                             | Third                                                                  | Fourth (runs now)                                                              |
| ------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Commit              | `72e3f70d31c5c6443a1e515a8f308410d9479fa5`                         | `52d7d1c26f04682119b52962d031bbefa4dd2c6e`                             | `b7756fc5926d390a8c3c5eee9d53b543013d4ef1`                                     |
| Pull requests       | #341, #342, #343, #344                                             | #347, #348                                                             | #349                                                                           |
| Content             | Demo, four guides, platform facts, dependency alerts, video ranges | Example prospect report, corrected evidence claim, consented page list | Large text fits on phones in Firefox, main heading first, Lighthouse page list |
| Preview             | Run 51960098338, 43 of 43                                          | Run 51972863149, 43 of 43                                              | Run 51986619305, 43 of 43                                                      |
| Production workflow | Run 51964281726, 14:55:04Z to 15:03:23Z                            | Run 51977936835, 16:49:30Z to 16:56:32Z                                | Run 52001257877, 20:03:30Z to 20:11:19Z                                        |
| Worker at 100%      | `b8c0478d-5f93-4b7a-b2c1-b1762d227c8e`                             | `e83b3454-7ded-4cb6-8000-9a425dfef9df` from 16:56:03Z                  | `13551f3c-1978-46ec-9e0e-ae808350f50b` from 20:10:51Z                          |
| Artifact checksum   | `2c6c4285384f68f0a3d0e48e87664cfaea3cbc1dbecb8973d87f603294491263` | `1120bf1d2f0ffe5544dbb17b4a2d84e82697cbbc703188ab0d8bbc53dda4f98e`     | `cd2868046c6cf37ad25360b9a1bc159118fc9ea5decb925b375502067149df6c`             |
| Smoke test          | 47 of 47                                                           | 47 of 47                                                               | 47 of 47                                                                       |
| Migrations          | None, 58 of 58 applied                                             | None, 58 of 58 applied                                                 | None, 58 of 58 applied                                                         |
| Rollback            | `b103ba72`                                                         | `b8c0478d`, same schema                                                | `e83b3454`, same schema                                                        |

Row counts of users, sites, scans, subscriptions, licenses, grants, plans and prices were the same
before and after each release. Bindings and both cron schedules were read back.

## Checked on the live site

| Check                                                                                                  | Result                                                                                                                                                                                     | Time (UTC)      |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| Every page in the sitemap                                                                              | 114 of 114 answer 200 with their own canonical address                                                                                                                                     | 17:05           |
| 21 public pages in three browsers and six widths, keyboard, 200% text, reduced motion (second release) | 396 checks. The only messages were refused page-speed posts from the test itself                                                                                                           | 15:10           |
| The eight pages of the third release, same method                                                      | 162 checks, 0 problems                                                                                                                                                                     | 17:03           |
| Demo video                                                                                             | Plays and seeks in Chromium, WebKit and Firefox. Not requested before play                                                                                                                 | 17:03           |
| Owner journey, signed out, keyboard only, 400 kbit/s with 400 ms delay                                 | From the home page to the first fix of our own test shop in 13 seconds, without an article                                                                                                 | 16:57           |
| Agency journey, signed out, touch, 390 px WebKit                                                       | For agencies → example prospect report → pricing. Prospect audits, saved sites and rescans are separate rows                                                                               | 16:58           |
| Free account                                                                                           | 24 of 24 plan checks. On the third release the test shop was repaired and checked again: the policy score went from 88 to 96, readiness showed 97, and three problems were listed as fixed | 12:54 and 16:59 |
| Analytics consent                                                                                      | No choice and Decline: no request to Google or Clarity. Accept: one Google tag per page, a clean page address, advertising signals denied                                                  | 16:58           |
| Errors after the third release                                                                         | 666 requests, 0 Worker errors, 0 responses with 5xx. CPU 1.6 ms median, 24 ms p95, 92 ms p99                                                                                               | 17:05           |
| Fourth release, public pages                                                                           | 114 of 114 sitemap pages answer 200 with their own address and one main heading. The eight pages: 162 checks, 0 problems                                                                   | 20:15           |
| Fourth release, signed-in pages                                                                        | Seven pages of the Free account at 390 px with 200% text in three browsers: no page is wider than the screen, one main heading each                                                        | 20:16           |
| Errors after the fourth release                                                                        | 521 requests, 0 Worker errors, 0 responses with 5xx on the live site. CPU 1.2 ms median, 18 ms p95, 41 ms p99. In the 3 hours before: 1,198 requests, 0 errors                             | 20:16           |

The journeys are automated. They are not research with real people.

### Lighthouse, production, median of three runs

Performance / accessibility / best practices / SEO, then largest contentful paint (LCP).

| Page                                                      | Mobile                |     LCP | Desktop               |    LCP |
| --------------------------------------------------------- | --------------------- | ------: | --------------------- | -----: |
| `/`                                                       | 100 / 100 / 100 / 100 | 1464 ms | 100 / 100 / 100 / 100 | 572 ms |
| `/pricing/`                                               | 100 / 100 / 100 / 100 | 1457 ms | 100 / 100 / 100 / 100 | 522 ms |
| `/sample-report/`                                         | 100 / 100 / 100 / 100 | 1519 ms | 100 / 100 / 100 / 100 | 665 ms |
| `/crawlers/amazonbot/`                                    | 100 / 100 / 100 / 92  | 1481 ms | 100 / 100 / 100 / 92  | 541 ms |
| `/for/agencies/`                                          | 100 / 100 / 100 / 100 | 1499 ms | 100 / 100 / 100 / 100 | 573 ms |
| `/platforms/cloudflare/`                                  | 99 / 100 / 100 / 100  | 1550 ms | 100 / 100 / 100 / 100 | 573 ms |
| `/insights/`                                              | 99 / 100 / 100 / 100  | 1706 ms | 100 / 100 / 100 / 100 | 404 ms |
| `/insights/robots-txt-noindex-bing-site-scan-case-study/` | 100 / 100 / 100 / 100 | 1504 ms | 100 / 100 / 100 / 100 | 468 ms |
| `/compare/`                                               | 100 / 100 / 100 / 100 | 1455 ms | 100 / 100 / 100 / 100 | 620 ms |
| `/compare/cloudflare-ai-crawl-control/`                   | 100 / 100 / 100 / 100 | 1506 ms | 100 / 100 / 100 / 100 | 507 ms |
| `/tools/`                                                 | 100 / 100 / 100 / 100 | 1465 ms | 100 / 100 / 100 / 100 | 411 ms |
| `/tools/policy-scenario-lab/`                             | 100 / 100 / 100 / 100 | 1538 ms | 100 / 100 / 100 / 100 | 625 ms |
| `/monitoring/`                                            | 100 / 100 / 100 / 100 | 1493 ms | 100 / 100 / 100 / 100 | 495 ms |
| `/changelog/`                                             | 100 / 100 / 100 / 100 | 1445 ms | 100 / 100 / 100 / 100 | 604 ms |
| `/demo/`                                                  | 99 / 100 / 100 / 100  | 1685 ms | 100 / 100 / 100 / 100 | 344 ms |
| `/tools/ai-search-readiness-checker/`                     | 100 / 100 / 100 / 100 | 1474 ms | 100 / 100 / 100 / 100 | 610 ms |
| `/sample-dashboard/`                                      | 100 / 100 / 100 / 100 | 1480 ms | 100 / 100 / 100 / 100 | 480 ms |

Mobile is run 52002894456 on the fourth release, finished 20:58Z. Desktop is run 51978817725 on the
third release, finished 17:39Z. Layout shift was 0 on mobile and below 0.001 on desktop. The search
score on the crawler page is 92 because a source link uses its address as its text.

An earlier mobile run on the second release (51966612085) gave 99 to 100 for performance and 96 for best
practices on three pages. There, the test machine had sent more page-speed posts than one address may.

### Page-speed data to leave out

Automated Firefox, WebKit and visible Chromium windows were counted as real visitors until the third
release. On 2026-12-26 between 11:16Z and 16:56Z most `real` rows in `rum_vitals` came from these
tests. Leave that day out of any field report. The rows were not changed. Browsers that report
automation no longer send this data.

## Not proven in production yet

- The paid plans. They passed on Preview for all eight plans. In production they need a temporary
  grant from a Super Admin with a passkey.
- Email delivery of a scheduled report.
- The change guard inside a real GitHub pull request. The downloaded package gave the expected exit
  code in all ten local cases: pass, intended training block, accidental search block, no evidence
  and recovery, in report and enforce modes.
- AppSumo tiers in production. Their rows are the same as on Preview, but no AppSumo test license was
  opened in production for this release.
- The assistant server inside Claude Code or Codex, and webhook delivery to a real chat workspace
  (RISK-068).
