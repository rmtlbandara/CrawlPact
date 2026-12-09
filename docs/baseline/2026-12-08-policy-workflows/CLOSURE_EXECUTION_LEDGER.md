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

| #   | Requirement (closure order section)                              | State                      | Proof / next action                                                                                                                                                                              |
| --- | ---------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R1  | §3 Share 404 (GET/HEAD) + `no-referrer` kept by middleware       | live-verified              | `middleware.test.ts` (3 tests); `e2e/policy-closure.spec.ts` 404/headers for `/shared/scenario`, `/shared/group`, `/shared/:token`; live check after deploy                                      |
| R2  | §3 `notifications-flow` 5 s timeout under full parallelism       | done                       | root cause: CPU contention (48/515 timeouts with a concurrent build at default workers; 515/515 with `maxWorkers: "50%"`). `TEST_STRATEGY.md` "Integration test concurrency"                     |
| R3  | §4 Pro grouped baseline review (filters, counts, pagination)     | deployed; Preview-verified | `group-baseline-review.integration.test.ts` (17); e2e Pro journey; a11y 0 violations                                                                                                             |
| R4  | §4 Agency client-scoped group view (scoped, revocable, expiring) | deployed; Preview-verified | same suite: scope, no leaks, downgrade, delete, tokens, retention; e2e Agency journey                                                                                                            |
| R5  | §4 Agency-branded baseline output (print-friendly, preview)      | deployed; Preview-verified | `ClientReviewReport.tsx`; owner preview page; e2e 360/768/1280 overflow checks                                                                                                                   |
| R6  | §5 Self-service export (RISK-059)                                | deployed; Preview-verified | `policy-export.integration.test.ts` (6), `export.test.ts`; e2e export                                                                                                                            |
| R7  | §6 RISK-061 minimum Paddle scopes                                | derived; owner action      | `customer_portal_session.write` + `subscription.write` (Worker); `price.read` for the operator script with a separate key. Owner edits key permissions in the Paddle dashboard (API cannot)      |
| R8  | §6 RISK-060 first natural `paddle_api_key_check` row             | done                       | 2026-12-09T03:00:20Z `ok=1`, `scheduled_job_runs` #604 completed; archived as ARC-043                                                                                                            |
| R9  | §7 4×4 evidence matrix + per-tier live proof                     | partial (owner grant)      | Free/anonymous live proof possible without grants. Solo/Pro/Agency live proof needs a Super Admin temporary-entitlement grant (passkey step-up, audited) to internal test accounts: owner action |
| R10 | §8 Preview Worker CPU measurements                               | done                       | Preview on the final main SHA                                                                                                                                                                    |
| R11 | §9 Growth baseline + 60/120-day checklists                       | done                       | `GROWTH_BASELINE.md`; Bing unavailable; commercial figures kept out of the repo                                                                                                                  |
| R12 | §10 Integrated release                                           | done                       | quality gate → PR → CI → merge → Preview → one production dispatch                                                                                                                               |
| R13 | §11 Docs                                                         | done                       | SRS §41.6, matrix, traceability, retention, group/branding models, risks, Paddle config, privacy, changelogs; evidence supplement after deploy                                                   |

## Final state (2026-12-09)

- **R10:** done. CPU p50/p95 per route is in the closure supplement of
  `PRODUCTION_RELEASE_EVIDENCE.md`.
- **R12:** done. #266 merged as `bbf3d0e`, #267 as `2a6de3f`. CI and Preview are green on both.
  The single production dispatch was run 48105613257, which deployed Worker `a05eed4e`.
- **R9:** partial. The full 4×4 matrix is proven on Preview. In production, the anonymous gates
  and share pages are verified; signed-in proof per tier still needs the owner grants listed in
  the supplement.
- **R7:** owner action.
- **R8:** done. The first natural row has `ok=1`; RISK-060 is archived as ARC-043.
