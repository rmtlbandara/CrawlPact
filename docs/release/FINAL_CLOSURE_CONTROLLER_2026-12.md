# Final closure controller (opened 2026-12-15)

The durable record of where the final production closure stands. A session, or a scheduled task,
that resumes this work reads this file first. It updates the **State** table when a step finishes
and appends a line to the **Log**.

**Rules**

- **Evidence gates, not dates.** A step starts only when the evidence its gate names is recorded.
  The calendar date alone never advances a step. If a scheduled run finds a gate unmet, it records
  that and stops. Evidence lives in production D1 (baseline verifications, notifications, scans),
  so a run that wakes late can still read it after the fact.
- **No manufactured evidence.** A planned or scheduled step is never marked done. A failed check
  is recorded as a failure and is not re-run until it passes. Never publish a release, or create a
  billable subscription, only to satisfy a check.
- **Production deploys** go only through the guarded `deploy-production` workflow, with
  in-the-moment owner authorization (CLAUDE.md). **Registry publication** needs the owner's
  passkey step-up in Super Admin. There is no other route: no direct SQL, no auth bypass, no
  test-only endpoint in production.
- **The repository is public.** This file holds id prefixes only: no customer data, Paddle ids,
  amounts or credentials.

Procedure detail: `docs/registry/REGISTRY_RELEASE_CANDIDATE_2026_12.md` (RC §1–§9). Evidence:
`docs/baseline/2026-12-08-policy-workflows/PRODUCTION_RELEASE_EVIDENCE.md`. Risks: RISK-063,
RISK-065 in `docs/risks/ACTIVE_RISKS.md`.

## State

| #   | Step                                                                                               | Gate (evidence required before starting)                                                                      | Status (2026-12-15)                                                                                                                                                                                                                                                       | Rollback                                     |
| --- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 1   | Main CI green (RISK-038 trigger fixed)                                                             | —                                                                                                             | **Done.** #290 merged as `9183290`. Main CI run `49489760323` passed on the first attempt, with the Agency client-link test passing without a retry. Preview deploy `49491888318` passed (bindings, smoke, Lighthouse).                                                   | Revert #290 (dev config and CI only).        |
| 2   | Release-candidate drafts rebased                                                                   | Step 1                                                                                                        | **Done.** Rebased onto `9183290`, CI green. Later the same day the owner merged #285 (squash `f7de747`, 08:36Z), and #286 was merged early (`a19965c`, 09:06Z) and then reverted exactly by #294 before any deploy. Phase C re-applies `a19965c` in a fresh successor PR. | —                                            |
| 3   | Scheduled sweep 1 (`website_regression`, one notification)                                         | Fixture serves `baseline-regression` from 2026-12-21T06:00Z (bundled schedule)                                | **Scheduled** (sweep 2026-12-22 03:00Z; T3 checks on 12-21 07:00Z and 18:00Z, and 12-22 04:00Z).                                                                                                                                                                          | Fixture: dispatch `override_variant=none`.   |
| 4   | Sweep 2 (de-duplication: no second notification)                                                   | Step 3 recorded                                                                                               | **Scheduled** (sweep 2026-12-29 or 12-30 03:00Z; T3 checks on 12-29 and 12-30).                                                                                                                                                                                           | —                                            |
| 5   | Free-QA recovery `match`, then delete domain `75d23ec0…`                                           | Fixture back to `standard` (2026-12-30T06:00Z)                                                                | **Scheduled** (T3, 2027-01-01 00:30Z, backup 2027-01-02).                                                                                                                                                                                                                 | —                                            |
| 6   | Owner recovery sweep `match`; result written to the evidence file                                  | Steps 3–4 recorded; fixture `standard`                                                                        | **Scheduled** (sweep about 2027-01-05; T3 writes the evidence PR on 2027-01-06).                                                                                                                                                                                          | —                                            |
| 7   | Registry source re-verification; RC branches rebased                                               | Step 6 written (RC §1 hold lifted)                                                                            | **Scheduled** (T3, 2027-01-07; preparation only).                                                                                                                                                                                                                         | —                                            |
| 8   | Phase A: caveat (#285) merged and deployed                                                         | Step 7 recorded; main green; release-order preflight passes; owner present                                    | **Partly done.** #285 merged to `main` by the owner (`f7de747`, 2026-12-15). Inert until Google-Agent is in the active registry. **Not deployed:** the production deploy still needs this gate plus in-the-moment owner authorization.                                    | None needed (inert until activation), RC §8. |
| 9   | Phase B: registry `2027.01.1` published                                                            | Step 8 verified live; sources re-fetched within 2 weeks; owner passkey                                        | Not started.                                                                                                                                                                                                                                                              | RC §8 registry rollback to `2026.09.1`.      |
| 10  | §5: registry-only Verify on baseline `5e903242…` → `registry_only_change`                          | Step 9 verified; fixture `standard`                                                                           | Not started. **Do not re-approve or delete the baseline afterwards.**                                                                                                                                                                                                     | —                                            |
| 11  | Phase C: successor PR re-applying `a19965c` (#286) merged and deployed; IndexNow                   | Step 9 verified                                                                                               | Not started.                                                                                                                                                                                                                                                              | Revert the pages PR and redeploy.            |
| 12  | §7: scheduled mixed-change window over the first post-release sweep                                | Step 10 recorded; `next_scan_at` read from D1; reviewed schedule PR with a window of at least 3 h either side | Not started. Expected: one scheduled `mixed_change` and one notification with key `baseline:<id>:mixed_change:<robotsHash>`.                                                                                                                                              | Revert the schedule PR.                      |
| 13  | Post-mixed recovery → `registry_only_change`, no notification                                      | Step 12 recorded; window ended                                                                                | Not started.                                                                                                                                                                                                                                                              | —                                            |
| 14  | Plan-limit reconfirmation; security, billing, infra and cost checks; Lighthouse; a11y 360/768/1280 | Step 13 recorded                                                                                              | Not started.                                                                                                                                                                                                                                                              | —                                            |
| 15  | Cleanup: QA store; owner domain `de1936d0…` only after steps 10–13                                 | Step 14 recorded                                                                                              | Not started. The QA store is excluded from Time Machine (`tmutil isexcluded` → Excluded, 2026-12-15; no backup destination was configured, so no earlier backup holds it).                                                                                                | —                                            |
| 16  | RISK-063 archived; RISK-065 disposition; final report                                              | Every criterion of RISK-063 production-verified                                                               | Not started. RISK-063 is never archived because a step is merely scheduled.                                                                                                                                                                                               | —                                            |

## Retries

- Manual Verify on the Free plan: at most 2 per domain per UTC month. Run it at most once per
  scheduled run.
- Fixture: if the live Worker is stale, redeploy main once (`override_variant=none`), then
  re-check. Never pass another override.
- A failed acceptance outcome is recorded, not re-run until it passes.

## Log

- 2026-12-15: steps 1–2 done (see State). Production at the time: Worker `0c570dea` (commit
  `14898b5`), ruleset `2026.12.2`, registry `2026.09.1` (`8d192f1d…`). Domain `de1936d0…` is active
  and weekly, with next scan 2026-12-21T04:21Z. Free QA domain `75d23ec0…` is paused. All
  read-only checks.
- 2026-12-15 (later): the owner merged #285 (`f7de747`). No production deploy followed; the last `deploy-production` run was on 2026-12-14. #286 was retargeted to `main`, rebased to `1294410` without the duplicate caveat commit, and passed `registry:public:validate` (24 pages against 26 records). It must not merge before registry activation (RC §1).
- 2026-12-15 (later still): the owner merged #286 (`a19965c`, 09:06Z) before registry activation. This violated the RC §1 hold.
  - Read-only checks: no production deploy since 2026-12-14; production D1 still has 24 crawlers and 9 operators with no new rows; both pages return 404 in production; Preview served them behind noindex and `Disallow: /`.
  - Corrections: #294 reverts it exactly. The `deploy-production` release-order preflight (`scripts/release-order-preflight.mjs`) blocks any repeat; it passed read-only against production registry 2026.09.1.
  - Phase C now re-applies `a19965c` in a fresh successor PR after activation (RC §6).
