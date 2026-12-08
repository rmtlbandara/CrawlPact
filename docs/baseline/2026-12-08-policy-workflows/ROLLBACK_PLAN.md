# Policy workflows — rollback plan (2026-12-08)

## Fastest: switch a feature off (no deploy)

`/admin/settings` (runtime configuration, audited): set any of

- `feature_scenario_lab_enabled = false` — public and in-app evaluations return `FEATURE_DISABLED`.
- `feature_fix_packs_enabled = false` — Fix Pack generation refused; saved packs stay readable.
- `feature_policy_baselines_enabled = false` — approvals/verifications refused; scheduled
  monitoring stops comparing; existing baselines stay readable.
- `scenario_anonymous_daily_limit` — change the anonymous allowance (0–50; 0 disables anonymous runs).

## Code rollback (Worker version)

Redeploy the previous Worker version through the guarded workflow (or Cloudflare version
rollback) — the rollback target is recorded in `PRODUCTION_RELEASE_EVIDENCE.md` at deploy time.
The previous code ignores the new tables and plan columns entirely, so it runs correctly against
the migrated database.

**Rollback target is Worker version `55bb9271-57d4-4f49-a7f7-9cff84bdcb44`, not `bb01a0e0`.**
Cloudflare binds secrets per version. `55bb9271` is the 2026-12-08 08:42Z version created by
`wrangler secret put PADDLE_API_KEY` (RISK-060); it runs the same code as `bb01a0e0` but carries
the new, active Paddle key. Rolling back to `bb01a0e0` would bring back the expired key and break
billing again.

## Database

Migration `0046_policy_workflows.sql` is additive (new tables, new nullable-default plan columns,
new runtime settings, a new ruleset row). It is **forward-only** (ADR-0002) and is not reverted.
Two effects to know:

1. **Ruleset `rules_2026_12_1` becomes active** (only if `rules_2026_10_1` was the active one).
   New scans use RFC 9309 semantics. To return new scans to the previous semantics, publish the
   previous ruleset again via `/admin/registry/rulesets` (a new forward action — never a raw
   `is_active` update). Stored scans keep the semantics they were evaluated with.
2. Plan entitlement columns have no effect on old code.

## Customer impact of a rollback

Saved scenarios, Fix Packs and baselines remain in D1 and reappear when the feature returns. No
customer website was ever changed, so nothing on any customer site needs to be undone.
