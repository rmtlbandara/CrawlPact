# Operational Alert Model

**Level 2 document.** Phase 14 (§26/§32-34). First-party, deduplicated internal operational
alerting — no third-party paging/alerting service (PagerDuty, Opsgenie, Better Uptime, UptimeRobot,
Statuspage.io, Sentry, Datadog, New Relic, Grafana Cloud, Slack, Teams, SMS, email) is used or
added. Never publicly visible — consumed only by `/admin/operations` and its API.

## Schema

`operational_alerts` (migration `0032_operational_alerts.sql`,
`packages/database/src/schema/admin-security.ts`):

| Field                                         | Meaning                                                                                              |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `alert_key`                                   | Stable, human-readable identifier for the condition (e.g. `monitoring.backlog_critical`)             |
| `severity`                                    | `info` \| `warning` \| `critical` — an internal priority, never reused from public incident severity |
| `source`                                      | The table/signal the condition was derived from                                                      |
| `detail`                                      | Human-readable current detail, updated on every re-evaluation                                        |
| `first_seen_at`                               | When this exact condition (by `alert_key`) was first opened                                          |
| `last_seen_at`                                | Most recent evaluation that found the condition still present                                        |
| `occurrence_count`                            | How many evaluations have found it present, without a resolution in between                          |
| `resolved_at`                                 | `NULL` while active; set the moment the condition is no longer detected                              |
| `acknowledged_at` / `acknowledged_by_user_id` | Purely informational — does not resolve the alert                                                    |

A partial unique index (`idx_operational_alerts_open_key`, `WHERE resolved_at IS NULL`) enforces
"at most one open row per `alert_key`" at the database level, not just in application logic.

## Evaluation

`evaluateOperationalAlerts(db, rawDb, agencyLogos, now)`
(`apps/web/src/lib/admin/operational-alerts.ts`):

1. `computeAlertCandidates()` derives the current condition set from signals that already exist —
   `detectSchedulerAnomalies` (Phase 10/11), `getComponentHealth`/`getRecentWebhookFailureCount`/
   `getRecentAuthFailureCount` (`lib/admin/health.ts`), `getOperationalCapacitySnapshot` (Phase 11
   capacity). This function computes nothing new about the system's health — it only decides which
   already-known conditions are worth a persistent alert.
2. For each candidate: if an open row with the same `alert_key` exists, update `last_seen_at`/
   `occurrence_count`/`detail`/`severity` in place; otherwise insert a new row.
3. For each currently-open row whose `alert_key` is **not** in the candidate set, set
   `resolved_at` — resolution is fully automatic and only happens when the underlying condition is
   objectively no longer present, never manually (acknowledging an alert does not resolve it).

Runs once per day, from the same `scheduled()` invocation as the other daily jobs (see
`docs/operations/PHASE_14_SCHEDULED_JOB_ISOLATION_DECISION.md` for why), and on demand via
`POST /api/admin/operations/evaluate` (§44 "Re-run health evaluation").

## Current alert conditions

| `alert_key`                              | Severity           | Trigger                                                                                                  |
| ---------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------- |
| `scheduler.missed.<job>`                 | critical           | No run recorded in > 2× the expected interval                                                            |
| `scheduler.stuck.<job>`                  | critical           | A `running` row older than 15 minutes                                                                    |
| `scheduler.overlapping.<job>`            | warning            | >1 concurrent `running` row                                                                              |
| `scheduler.long_execution.<job>`         | warning            | A run took longer than 5 minutes                                                                         |
| `scheduler.excessive_failure_rate.<job>` | warning            | >30% of the last 20 runs failed                                                                          |
| `billing.appsumo_quarantine`             | critical           | An unresolved signed license receipt needs partner reconciliation. Review the queue on `/admin/appsumo`. |
| `billing.webhook_processing_failures`    | warning            | ≥3 webhook failures in the last hour                                                                     |
| `billing.ambiguous_subscription_state`   | critical           | A billing customer has more than one active-like subscription row, or one missing required data          |
| `billing.checkout_account_mismatch`      | critical           | A new subscription was held in the last 14 days: the checkout's account differs from the customer's      |
| `auth.failure_spike`                     | critical           | >50 authentication failures in the last hour                                                             |
| `retention.job_degraded`                 | warning            | Last retention run `failed` or `completed_with_errors`                                                   |
| `monitoring.backlog_critical`            | critical           | ≥1 active domain significantly overdue for monitoring                                                    |
| `monitoring.platform_failure_spike`      | warning            | ≥5 platform-side scan failures in the last 24 hours                                                      |
| `billing.paddle_api_key_unusable`        | critical           | Latest daily key check: Paddle rejected the Worker's `PADDLE_API_KEY`, or reports it as not `active`     |
| `billing.paddle_api_key_permissions`     | critical           | Latest key check: the key lacks `customer_portal_session.write` or `subscription.write`                  |
| `billing.paddle_api_key_expiring`        | warning → critical | Key `expires_at` within 14 days (critical within 3 days, or already expired)                             |
| `billing.paddle_api_key_exposed`         | critical           | Paddle secret scanning set `exposed_at` on the key                                                       |
| `deliveries.queue_age`                   | critical           | A webhook or email has been due for 3 hours or more                                                      |
| `deliveries.stopped`                     | warning            | ≥5 deliveries stopped in the last 24 hours                                                               |
| `storage.database_size`                  | warning → critical | The D1 database holds 4 GB (critical at 5 GB) of its fixed 10 GB                                         |

The two `deliveries.*` alerts are handled in `GROWTH_RELEASE_RUNBOOK.md` and `storage.database_size`
in `STORAGE_EXPANSION_RUNBOOK.md`. All three belong to the operator on `/admin/operations`, are
raised once while the condition lasts, and clear by themselves on the next evaluation after it ends.
A missing archived file raises `retention.job_degraded`.

The four `billing.paddle_api_key_*` alerts come from the `paddle_api_key_check` job (RISK-060
follow-up, 2026-12-08). Once a day, and only when `BILLING_ENABLED=true`, the Worker calls the
Paddle API root and its own key record with its own key. The result goes into
`paddle_api_key_checks`: metadata only, never the key, kept 90 days. Alerts read only checks from
the last 3 days. If the job stops running, `scheduler.missed.paddle_api_key_check` covers it. The
alert evaluation in the same cron waits for the check, so a bad key alerts on the same day.

## Deduplication and flapping

One persistent condition produces exactly one logical row over its lifetime — never one row per
evaluation (enforced by the partial unique index, not just application discipline). Because
evaluation runs once daily (not continuously), rapid healthy/unhealthy oscillation within a single
day cannot occur by construction; a genuine flapping condition would show as repeated open/resolve
cycles across days, visible via `listRecentOperationalAlerts()`'s history — no additional
consecutive-failure/grace-window logic was added on top of the daily cadence, since the cadence
itself already provides the debounce the Phase 14 prompt's §34 asks for.

## Relationship to public incidents

None, automatically. An operational alert is never auto-published as a public incident (§24) — it
can only ever be an internal signal an administrator sees at `/admin/operations` and manually acts
on (including, if warranted, creating a real public incident through the existing, separate
incident-admin flow). See `docs/operations/PUBLIC_INCIDENT_COMMUNICATION_STANDARD.md`.

## Retention

Resolved alerts are not purged by this phase — see `docs/data/PHASE_14_OPERATIONS_QUERY_AND_INDEX_AUDIT.md`
for the current row-count/index reasoning and why unbounded growth is not yet a concern at
CrawlPact's real volume (one evaluation per day, a handful of conditions at most). Revisit if/when
`operational_alerts` row count becomes large enough to matter — the retention discipline
established in `lib/data-retention.ts` (Phase 11/13) is the pattern to reuse when that happens.
