# Growth release: production evidence (2026-12-26)

SRS §42, ADR-0014. This file holds sanitized facts only. Times are UTC.

## Release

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

## Not proven in production yet

- The paid plans. They passed on Preview for all eight plans. In production they need a temporary
  grant from a Super Admin with a passkey.
- Email delivery of a scheduled report.
- The change guard inside a real GitHub pull request. The downloaded package gave the expected exit
  code in all ten local cases: pass, intended training block, accidental search block, no evidence
  and recovery, in report and enforce modes.
