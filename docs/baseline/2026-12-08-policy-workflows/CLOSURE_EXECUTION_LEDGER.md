# Policy workflows closure — execution ledger (2026-12-08)

The owner issued the closure order on 2026-12-08: the production completion, verification and risk-closure
prompt. This ledger tracks every requirement in that order. It never contains secrets, tokens, portal URLs,
private policy text or customer identities.

## Starting state (verified 2026-12-08, from git, GitHub, the Cloudflare API and production D1)

| Item              | Value                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `origin/main`     | `4eec0863538ba7ad7df1edb66f1c9ca5b1eddaae` (PR #265 squash)                                                                          |
| Local branch      | `fix/shared-scenario-headers-and-release-evidence` at `723dbaee95cb4d6f66319108c9f3d82d4756cad3` (2 commits ahead of main, unpushed) |
| Worktrees         | one: the main checkout                                                                                                               |
| Production Worker | `638287c5-4b04-43fa-b395-58f29ec3c3b1`, deployment `d57ed1ea-41c7-48e6-a95d-cf1a3a6734a2`, 100%                                      |
| D1                | 47/47 migrations; ruleset `rules_2026_12_1`                                                                                          |
| Plan flags (D1)   | `domain_groups_enabled`: Pro, Agency. `agency_branding_enabled`: Agency. `csv_export_enabled`: Pro, Agency                           |
| Users             | 1 Agency (owner), 5 Free; 0 temporary entitlements                                                                                   |
| Rollback target   | `55bb9271-57d4-4f49-a7f7-9cff84bdcb44`, which carries the current `PADDLE_API_KEY`                                                   |

## Requirements

| #   | Requirement (closure order section)                                       | State          | Proof / next action                                                               |
| --- | ------------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------- |
| R1  | §3 Shared-scenario 404 + no-referrer kept by middleware                   | in progress    | `96621a6`; needs GET/HEAD/expired/revoked tests, then Preview + production checks |
| R2  | §3 `notifications-flow` 5 s timeout under full parallelism                | todo           | reproduce, root-cause                                                             |
| R3  | §4 Pro grouped baseline review (filters, counts, pagination)              | todo           |                                                                                   |
| R4  | §4 Agency client-scoped group view/output (scoped, revocable, expiring)   | todo           |                                                                                   |
| R5  | §4 Agency-branded baseline output (print-friendly, preview)               | todo           |                                                                                   |
| R6  | §5 Self-service export of scenarios, baselines, prior versions (RISK-059) | todo           |                                                                                   |
| R7  | §6 RISK-061 minimum Paddle scopes derived from code + docs                | todo           | key-permission changes need the dashboard (the public API cannot change keys)     |
| R8  | §6 RISK-060 first natural `paddle_api_key_check` row                      | pending (time) | due 2026-12-09 03:00 UTC                                                          |
| R9  | §7 4×4 evidence matrix + per-tier live proof                              | todo           |                                                                                   |
| R10 | §8 Preview Worker CPU/wall measurements                                   | todo           |                                                                                   |
| R11 | §9 Growth baseline + 60/120-day checklists                                | todo           |                                                                                   |
| R12 | §10 Integrated release: CI, Preview, one guarded production deploy        | todo           |                                                                                   |
| R13 | §11 Docs: CURRENT_STATE, traceability, SRS, matrix, risks, changelog      | todo           |                                                                                   |
