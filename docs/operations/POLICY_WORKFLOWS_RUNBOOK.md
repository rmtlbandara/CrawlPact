# Policy workflows runbook (SRS §41, ADR-0011)

## Where to look

- `/admin/policy-workflows` — feature switches, this month's finalized/released evaluations,
  stale reservations, anonymous runs today, saved scenarios, active shares, Fix Pack states and
  baseline verification outcomes (30 days). Counts only.
- `/admin/settings` — the four runtime settings below (audited writes).

## Runtime settings

| Key                                | Default | Effect                                                                |
| ---------------------------------- | ------- | --------------------------------------------------------------------- |
| `feature_scenario_lab_enabled`     | true    | Public + in-app evaluations; false → `FEATURE_DISABLED` (503)         |
| `feature_fix_packs_enabled`        | true    | Fix Pack generation; saved packs stay readable                        |
| `feature_policy_baselines_enabled` | true    | Approvals, Verify-live comparison and monitoring comparison           |
| `scenario_anonymous_daily_limit`   | 3       | Anonymous runs per network per UTC day (0–50; 0 blocks anonymous use) |

## Common situations

- **Many stale reservations**: requests are dying between reserve and finalize (Worker exceptions
  or timeouts). Stale reservations stop counting after 10 minutes, so customers are not blocked;
  check Worker logs for errors on `/api/app/scenarios` and `/api/domains/*/fix-packs`.
- **A customer says they were charged twice**: a retry with the same `Idempotency-Key` and payload
  replays without charging; a new key is a new evaluation by design. The ledger
  (`scenario_usage`) shows each key, status and time.
- **Unexpected "Website regression" notifications**: compare the verification's details (expected
  vs observed cells, observed file hash) with the scan's retained robots.txt. A regression is
  raised only after an earlier observation matched the baseline; an un-deployed change shows
  "Not yet matching".
- **Inconclusive verifications**: the scan's robots.txt fetch failed, returned 429/5xx/HTML, a
  redirect, or was truncated. That is by design never a match or a regression.
- **Abuse of the public lab**: lower `scenario_anonymous_daily_limit` or switch the lab off. The
  evaluation never fetches anything, so it cannot be used to reach third-party hosts.
