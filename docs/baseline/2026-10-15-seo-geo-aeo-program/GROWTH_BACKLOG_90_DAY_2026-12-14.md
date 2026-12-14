# 90-day commercial growth backlog (2026-12-15 → 2027-03-14)

Prepared 2026-12-14, after the December operational closure. It ranks the next growth work by
evidence. It is a backlog, not a development programme. Every item is small, reversible and
measured against the review windows already in place:

- October release: `REVIEW_60_DAY_2026-12-14.md`, with its 120-day review on 2027-02-12.
- December release: `docs/baseline/2026-12-08-policy-workflows/GROWTH_BASELINE.md`, with its
  60-day review on 2027-02-06.

The two windows stay independent. Nothing here attributes growth to the December release before
its 60-day review.

Commercial figures (revenue, prices paid, account counts by plan) stay out of this public
repository. The starting point is search traffic, anonymous event counts and zeros.

## Starting point (from the October 60-day review)

| Signal                                   | Before (09-17…10-14) | October release (11-10…12-07) |
| ---------------------------------------- | -------------------: | ----------------------------: |
| GSC impressions / clicks                 |              469 / 6 |                     2,929 / 7 |
| `/crawlers/` impressions / clicks / pos. |         176 / 1 / 28 |              2,000 / 0 / 72.1 |
| `/tools/` impressions / clicks / pos.    |           7 / 0 / 18 |                254 / 3 / 58.4 |
| `/for/` impressions / clicks             |               29 / 0 |                       114 / 0 |
| `/monitoring/` impressions               |                    0 |                             0 |
| Audits completed (anonymous events)      |                    6 |                            11 |
| Conversion CTA viewed / clicked          |                7 / 0 |                        28 / 3 |
| `account_started` events                 |                    4 |                             6 |
| Genuine external accounts created        |                    — |                             0 |
| External paying customers / external MRR |                    — |                         0 / 0 |

The sharpest gap is between `account_started` and an account that exists. There were 6 starts in
the October window and no genuine external account. That step comes before activation, pricing or
payment, and nothing downstream can be measured until it works.

## Prioritised backlog

| #   | Item                                                                                                                                                                                                                                                                                            | Evidence                                                    | Measure (review)                                       | Size |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------ | ---- |
| 1   | **Find the account-start drop-off.** Read the `account_started` sessions' following events and passkey registration errors (security_events, Workers logs) for the last 90 days. Decide whether the cause is the passkey step, a Google sign-in fallback gap or abandonment. Fix only a defect. | 6 starts → 0 genuine accounts (Oct window)                  | Starts vs. accounts created, per 28 days (2027-02-06)  | S    |
| 2   | **Ten customer conversations** with agencies and publishers before any new feature: recruit from the pilot cohort process (`docs/pilot/`). Ask what they would pay for and what blocks sign-up.                                                                                                 | 0 external accounts; Phase 18 held pending pilot evidence   | Interviews held; written findings in `docs/pilot/`     | M    |
| 3   | **Tool pages for high-intent queries.** Rewrite titles, H1s and above-the-fold copy of `/tools/` pages around the "ai crawler checker / ai crawl test" queries (position 77–95). Keep claims accurate.                                                                                          | `/tools/` 254 impressions, position 58, first 3 clicks      | `/tools/` clicks and position (2027-02-12)             | S    |
| 4   | **Crawler pages → commercial workflows.** On `/crawlers/*`, add one contextual link to Scenario Lab ("test this crawler against your robots.txt") and one to the free audit. Improve the titles and meta of the 10 highest-impression crawler pages for CTR.                                    | `/crawlers/` 2,000 impressions, 0 clicks, position 72       | `/crawlers/` CTR; crawler → tool/audit events          | S    |
| 5   | **Give `/monitoring/` an entry point.** Link it from audit results, crawler pages and the Scenario Lab result, where monitoring is the natural next step. Don't build a new page.                                                                                                               | 0 impressions in both windows; 2 page views                 | `monitoring_page_viewed` events (2027-02-06)           | S    |
| 6   | **Audit → account.** Make the post-audit CTA name the concrete next step (save the domain, get the weekly check) and measure CTA views → clicks → account starts.                                                                                                                               | 28 CTA views → 3 clicks → 0 external accounts               | CTA click rate on events, not people (2027-02-06)      | S    |
| 7   | **Activation: first saved domain.** Once item 1 yields accounts, track time from account creation to the first saved domain and to the first approved baseline.                                                                                                                                 | Nothing to measure yet                                      | Accounts with a saved domain within 7 days             | S    |
| 8   | **Agency and publisher acquisition through outreach, not more pages.** `/for/` grew ×3.9 in impressions with no clicks. Use the conversations from item 2 and direct outreach.                                                                                                                  | `/for/` 114 impressions, 0 clicks                           | Qualified conversations; pilot sign-ups                | M    |
| 9   | **Paid conversion: no pricing change.** Revisit only after ≥10 activated external accounts exist.                                                                                                                                                                                               | 0 activated external accounts                               | n/a until accounts exist                               | —    |
| 10  | **Lifetime-deal marketplace readiness (owner decision).** Decide whether a lifetime deal fits only after items 1–2 produce real customer evidence. If yes, run the marketplace's licensing conformance tests before any submission.                                                             | No external activation evidence yet                         | Owner decision recorded                                | M    |
| 11  | **Restore Bing Webmaster Tools** (owner signs in) so the February reviews include Bing.                                                                                                                                                                                                         | Unavailable on 2026-12-14                                   | Bing data present in the 2027-02-06 review             | XS   |
| 12  | **One genuine registry release.** The 180-day source re-verification falls due from 2026-12-28. DuckAssistBot has an official DuckDuckGo help page and is the candidate addition. Publish only through registry governance; it also closes RISK-063's registry-only check.                      | `docs/registry/REGISTRY_REVERIFICATION_POLICY.md`; RISK-063 | Release published with sources; RISK-063 procedure run | M    |

## Not in scope

- Any new broad feature programme, pricing change, paid acquisition, or infrastructure purchase.
- Conversion rates computed from anonymous event counts. Events are not people.
