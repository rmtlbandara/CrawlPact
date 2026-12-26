# Growth release runbook

For readiness, prospects, comparisons, imports, client reports, portals, log analysis and the change guard (SRS §42, [ADR-0014](../architecture/adr/ADR-0014-GROWTH-RELEASE.md)). Screens and addresses: [GROWTH_RELEASE_ROUTES.md](../product/GROWTH_RELEASE_ROUTES.md). Storage: [STORAGE_EXPANSION_RUNBOOK.md](./STORAGE_EXPANSION_RUNBOOK.md).

## Switches (`/admin/settings`, audited)

| Key                            | Default | Off means                                                             |
| ------------------------------ | ------- | --------------------------------------------------------------------- |
| `feature_readiness_enabled`    | true    | Scans run without the page sample. Saved results stay readable.       |
| `feature_prospects_enabled`    | true    | No new prospect audits, comparisons or hosted checks.                 |
| `feature_webhooks_enabled`     | true    | Events wait in the queue.                                             |
| `feature_report_email_enabled` | false   | Reports are prepared and shown in the app. No email leaves.           |
| `scheduled_page_sample_limit`  | 20      | Most important pages checked per site in a scheduled scan. 0 is none. |
| `history_archive_mode`         | off     | See the storage runbook.                                              |

## Jobs

`17 * * * *` runs `hourly_jobs`: due reports, weekly digests, sites the daily sweep left over, the queue, then the history archive. One row per hour in `scheduled_job_runs` shows each part. One failing part does not stop the next. A scheduled report that fails is tried again each hour and skipped after a day, so it cannot block later ones. Maintenance mode skips all of it.

## Queue (`/admin/deliveries`)

Rows move from `queued` to `sending` to `sent`. A failed webhook is tried up to six times with growing waits. `dead` means it stopped. `uncertain` means the send may have happened and CrawlPact did not get an answer.

- **Replay** sends one stopped row again with the same event id, so a receiver that keeps ids ignores a duplicate. It needs a reason and is audited.
- An `uncertain` email is never sent again by the system. Cloudflare Email Sending has no idempotency key. Ask the recipient before a replay.
- `cancelled` means it must not be sent any more: the recipient stopped, the plan changed, or the report link ended or was replaced.
- `deliveries.queue_age`: something is due for three hours. Check `hourly_jobs`, then `feature_webhooks_enabled`.
- `deliveries.stopped`: five deliveries stopped in 24 hours. If they share one host, the receiver is down. If they do not, check recent changes.

Addresses are not shown in full, and response bodies are not stored.

## Email

The sender is `reports@mail.crawlpact.com`. The subdomain has its own DKIM, SPF and return-path records, so support mail on the main domain is not affected. Preview has no email binding.

To turn it on: send one scheduled report to a mailbox the company owns, confirm the message arrived and that its links work, then set `feature_report_email_enabled` to `true`. If complaints or bounces rise, set it to `false`. Reports continue in the app.

A recipient must open the confirmation link before the first report. Every message has a link that stops it. A stopped or suppressed address cannot be turned on again by the account owner.

## Common questions

- **"My readiness score is missing."** Less than 80% of the checks had evidence, or a critical check was unknown. The report lists which ones. Scan again later.
- **"The score changed and my site did not."** Compare the model version on both results. A new version is a different method, and the page says so.
- **"My hosted page stopped."** Check the plan limit. After a downgrade the oldest pages stay on.
- **"A client cannot open the link."** It expired or was ended. Make a new one. Links are stored as hashes, so support cannot recover an old one.
- **"The command line exits with 2 or 3."** 2 is a usage error or refused access. 3 is a source that could not be read. 1 is a blocking change with `--enforce`.
- **"Someone left contact details and wants them removed."** Their confirmation page has a removal link. The account owner can also delete the lead.

## Provider outage

| Provider         | What customers see                        | Action                                                              |
| ---------------- | ----------------------------------------- | ------------------------------------------------------------------- |
| Email Sending    | Reports in the app, no email              | None. Rows retry. Do not replay `uncertain` rows.                   |
| Webhook receiver | Their own destination misses events       | None. Six attempts within about half a day, then replay on request. |
| R2               | Old reports say they cannot be opened now | Set `history_archive_mode` to `off`.                                |
| D1               | The whole app is affected                 | [Disaster recovery](./DISASTER_RECOVERY_RUNBOOK.md)                 |

## Rollback

Migration 0057 only adds tables and columns, so the previous Worker runs on it. Before the first archive run, 0058 is the same. The previous Worker does not run the hourly job, so scheduled reports and webhooks wait and are sent after the next release. Never roll back past migration 0055 or the lifetime-grant Worker ([ADR-0013](../architecture/adr/ADR-0013-APPSUMO-LIFETIME-GRANTS.md)).
