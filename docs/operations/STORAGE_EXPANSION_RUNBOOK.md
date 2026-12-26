# Storage expansion runbook

How to keep the D1 database below its fixed 10 GB limit by moving old scan evidence to private object storage. Decision: [ADR-0014](../architecture/adr/ADR-0014-GROWTH-RELEASE.md). Code: `apps/web/src/lib/history-archive.ts`, migration `0058_history_archives.sql`. Forecast: [SCAN_CAPACITY_BUDGET.md §7](./SCAN_CAPACITY_BUDGET.md).

## When to start

| Alert `storage.database_size` | Size | Do this                                                              |
| ----------------------------- | ---- | -------------------------------------------------------------------- |
| warning                       | 4 GB | Run the forecast script again with real account counts. Plan a date. |
| critical                      | 5 GB | Turn the archive on (below). Do not wait for the next alert.         |
| none, over 8 GB               | 8 GB | Also pause new page samples (`scheduled_page_sample_limit` = 0).     |

The alert has the owner of `/admin/operations`. It clears by itself when the size falls. D1 reuses freed pages, so the reported size can stay flat after an archive run while free space inside it grows.

## What moves

One gzip file for each site, month and kind, in the bucket bound as `HISTORY_ARCHIVE` (`crawlpact-history`, Preview `crawlpact-history-preview`). The bucket is private. It has no public address and no custom domain.

A month moves only when all of these are true:

- it ended at least 120 days ago
- the site has 30 newer scans
- for baseline checks, each baseline has 201 newer ones, which is more than any screen or export can show

Accounts, scans, scores, findings, change events, usage, billing and reports stay in D1. So monthly limits and trends do not change.

## Turn it on

1. Check that both buckets exist and that `wrangler.jsonc` has the binding. A deployment without the bucket fails before it changes anything.
2. Record the current D1 Time Travel bookmark (`wrangler d1 time-travel info crawlpact-db`).
3. In `/admin/settings`, set `history_archive_mode` to `archive`. The change is audited. `history_archive_batch` (default 40) is the number of site-months for each hourly run.
4. After the next run at minute 17, open the newest `hourly_jobs` row. It shows `history_archive=<batches> rows=<rows> failed=0`.
5. Open one archived report and one comparison across the boundary. They look the same as before.
6. Leave it on. It keeps up by itself.

To pause, set the mode to `off`. Archived reports stay readable.

## Why nothing can be lost

1. The file is written, read back and checked against its SHA-256 and row count.
2. One D1 transaction then records the file and removes the rows. If it fails, D1 still has everything.
3. A month has one record per kind. A second run on the same month fails as a whole.
4. A file with no record is kept for 30 days, the length of D1 Time Travel, then deleted.
5. A file that is missing or damaged makes the report say it cannot be opened now. It never shows "no robots.txt".

## Bring data back

Set `history_archive_mode` to `restore`. Each hourly run brings back the newest months first. When `SELECT count(*) FROM history_archives` is 0, set the mode to `off`.

**Do this before rolling back to a Worker older than migration 0058.** That Worker does not know about archives. Restoring needs room in D1 for the rows. If there is no room, fix forward.

## Problems

| Sign                                                           | Meaning and action                                                                                                                                                                                       |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `history_archive=… failed=N` in `hourly_jobs`                  | Those months stayed in D1 and are tried again next hour. Look for `history archive step failed` in the Worker log. If it repeats, set the mode to `off` and check R2 status.                             |
| `retention.job_degraded` with "archived files are missing"     | A record has no file. Compare `SELECT object_key FROM history_archives` with the bucket listing to find it. Recover the rows with Time Travel, as described below.                                       |
| A customer sees "This older report cannot be opened right now" | R2 did not answer, or the file is missing or damaged. Look for `history archive read failed` in the Worker log for the reason.                                                                           |
| D1 was restored to an earlier time                             | Files written after that time have no record and are deleted 30 days later. Their rows are back in D1. Files recorded at that time are still in the bucket if the restore was within 30 days. No action. |
| An account was deleted                                         | Its records go with the account. The files are deleted 30 days after the next daily check. D1 Time Travel has the same 30-day window.                                                                    |

**Recover rows for a missing file.** Export the affected month from a Time Travel clone, not from the live database. Write the file again under the same key only if its SHA-256 equals the recorded one. If it does not, insert the rows into D1, set `archive_id` to NULL on the scans and delete the record, in one transaction. Record the incident.

## Rehearsal

`apps/web/tests/integration/history-archive.integration.test.ts` runs against a real local D1 and R2 and covers a refused write, a partial write, a missing file, damage, two runs at once, a restore, a deleted account, plan retention and tenant separation. Repeat the "Turn it on" and "Bring data back" steps on Preview before the first production use, and note the result in the private evidence index.

## If the archive is not enough

One database with the archive holds about 1,000 buyers in the target plan mix for 36 months at typical use, and 1,750 for the first year. Larger or heavier cohorts need another step ([forecast](./SCAN_CAPACITY_BUDGET.md)). Decide when the 5 GB alert opens, not at 8 GB:

1. Run the forecast script with the real number of accounts for each plan.
2. If the forecast stays under 8 GB for the next 12 months, the archive is enough. Set a date to check again.
3. If it does not, move the next immutable tables with the same mechanism. `readiness_blobs`, `evaluation_blobs` and `baseline_verifications` are about half of what stays in D1 for a typical Agency account.
4. If the forecast still passes 8 GB, split accounts across databases. Sign-in, billing and AppSumo grants stay in the first database, because they need one place to look an account up. Each account gets one evidence database, recorded on the account. This is not built. Allow time to build and rehearse it before the forecast date.

RISK-069 tracks steps 3 and 4.
