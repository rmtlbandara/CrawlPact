# Policy workflows release — baseline (2026-12-08)

Scope: SRS §41 (December 2026 amendment), ADR-0011. Branch `feat/policy-workflows-2026-12`.

## Starting point

- `main` = `52e4b20` (docs-only on top of production commit `27d4f9f`, Worker `bb01a0e0`,
  ruleset `rules_2026_10_1`, 45/45 migrations applied) — see `docs/status/CURRENT_STATE.md`.
- Registry `2026.09.1` (24 crawlers). No policy-workflow tables, routes or entitlements existed.

## What was already true before this release (verified in code, not assumed)

| Area                         | Finding                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Content Signals (Feature A)  | Robots.txt `Content-signal` parsing with per-group provenance, yes/no/conflicting values, experimental `use=`, header labelled undocumented — already shipped in ruleset 2026.10.1. Missing: a per-token resolver with an explicit **ambiguous** scope (added: `contentSignalsForToken`).                                                    |
| robots.txt evaluation        | Three defects found and fixed under ruleset `2026.12.1`: empty `Disallow:` evaluated as block-all; empty `Allow:` overrode a Disallow; no percent-encoding normalisation. The regex matcher was exponential on many-wildcard patterns (a 12-star pattern took 56 s) — replaced by a linear matcher proved equivalent on 20,000 random cases. |
| Report suggestions           | Append-only "copyable additions" with no whole-file simulation — now qualified in the report UI (stored evidence unchanged).                                                                                                                                                                                                                 |
| Manual rescan                | Implemented inline in the scan route — extracted unchanged into `lib/manual-scan.ts` so Verify live reuses exactly one pipeline.                                                                                                                                                                                                             |
| Retained robots.txt snapshot | Capped at 100,000 characters — RISK-056.                                                                                                                                                                                                                                                                                                     |

## Delivered

| Feature                    | Code                                                                                                                                                                    |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A — Content Signals v2     | `packages/scanner/src/signals/content-signals.ts` (`contentSignalsForToken`), surfaced per crawler in every scenario result                                             |
| B — Scenario Lab           | `packages/policy/src/scenario.ts`; `/tools/policy-scenario-lab/`; `/api/scenario-lab/evaluate`; `/app/scenario-lab`; `/api/app/scenarios/**`; `/shared/scenario/:token` |
| C — Smart Policy Fix Packs | `packages/policy/src/fix-pack.ts`, `recipes.ts`; `/api/domains/:id/fix-packs`; Policy workspace "Fix Packs" tab                                                         |
| D — Baseline & Verify      | `packages/policy/src/baseline.ts`; `lib/policy/baselines.ts`; `/api/domains/:id/baseline`, `/baseline/verify`; monitoring + manual scan hooks                           |
| Entitlements & quota       | migration `0046_policy_workflows.sql`; `lib/policy/quota.ts`; pricing comparison "Policy workflows" section                                                             |
| Operations                 | `/admin/policy-workflows` (aggregates only); runtime kill switches; retention categories                                                                                |
