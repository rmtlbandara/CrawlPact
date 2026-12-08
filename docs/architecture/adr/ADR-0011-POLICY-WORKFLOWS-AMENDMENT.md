# ADR-0011: Policy workflows — Scenario Lab, Fix Packs, Policy Baseline & Verify

- **Status**: Accepted (2026-12-08)
- **Authority**: Product owner's execution order of 2026-12-08 ("CrawlPact FINAL Master Execution
  Prompt") authorising the December 2026 amendment to the SRS. The amendment text is SRS §41.
- **Supersedes**: nothing. Extends ADR-0005 (scanner isolation) without changing it.

## Context

Customers could see what their robots.txt declares but had no safe way to answer "what happens if
I change it?", no minimal-change guidance beyond append-only report suggestions, and no record of
the policy they _intended_ to serve. The owner authorised four additions across every plan:
Content Signals v2 parity, an AI Policy Scenario Lab, Smart Policy Fix Packs, and a Policy
Baseline with Verify live — under hard constraints: no new fetch path, no automatic writes to any
customer system, no new recurring expense, no price change, and honest labelling of every
simulated value.

## Decision

1. **One deterministic, offline engine** (`packages/policy/src/scenario.ts`) evaluates a current
   and a candidate robots.txt for every registry crawler (plus tokens named in either file and the
   `*` fallback) across bounded paths, under the ruleset-pinned robots semantics
   (`rules_2026_12_1` = RFC 9309 semantics; older rulesets replay legacy semantics). It never
   fetches anything. Fix Packs (`fix-pack.ts`) and baselines (`baseline.ts`) reuse it.
2. **Ruleset `2026.12.1`** fixes three robots.txt evaluation defects found while building the
   engine (empty `Disallow:` treated as block-all, empty `Allow:` overriding a Disallow, no
   percent-encoding normalisation) and replaces the regex matcher with a linear one (ReDoS). Stored
   reports keep their original semantics — results are never re-evaluated at view time.
3. **Verify live is a manual rescan.** It calls the one manual-rescan pipeline
   (`lib/manual-scan.ts`, extracted unchanged from the scan route), so it uses the existing safe-
   fetch chokepoint and the plan's existing manual-rescan allowance. Scheduled monitoring compares
   each scan with the active baseline too (paid plans only — Free has no automatic monitoring).
4. **Quota ledger in D1** (`scenario_usage`): reserve-before-process with a conditional
   `INSERT … SELECT … WHERE count < limit`, finalize on success, release on failure, stale
   reservations stop counting after 10 minutes, idempotency per (user, key) with payload-hash
   conflict detection. Opening, exporting and sharing never touch the ledger.
5. **Entitlements live in the DB catalog** (`plans` columns added by migration 0046), never in
   code: evaluations 15/75/300/1,200 per UTC month; paths 3/10/25/50 (root included); saved
   scenarios 1/15/100/500; prior baseline versions 0/3/5/10. Prices unchanged.
6. **Baseline outcomes**: Match, Not yet matching, Website regression, User-approved replacement,
   Registry-only change, Ruleset-only change, Mixed change, Inconclusive. "Not yet matching" is an
   addition to the brief's list: a freshly approved baseline whose intended change has not yet been
   deployed is not a _regression_ (the site never matched), and calling it one would alert the
   owner falsely. It becomes "Website regression" only after an observation has matched.
7. **Notifications reuse the existing type** `high_severity_policy_change` (category
   `policy_changes`) with `source_type = 'baseline_verification'`, deduplicated by baseline +
   outcome + observed file hash. Adding a new notification type would require rebuilding the
   `notifications` CHECK constraint; reusing the type keeps preferences, grouping and the Atom
   feed semantics unchanged.
8. **Feature switches** in `runtime_configuration` (`feature_scenario_lab_enabled`,
   `feature_fix_packs_enabled`, `feature_policy_baselines_enabled`,
   `scenario_anonymous_daily_limit`) give a no-deploy kill switch. Switching a feature off keeps
   saved results readable.

## Alternatives considered

- **Client-side evaluation for the public lab**: no server cost, but the anonymous daily limit
  could not be enforced and the engine + registry would ship to every visitor. Rejected.
- **Running a live fetch in the lab**: would add a second customer-URL fetch path, violating
  ADR-0005. Rejected; signed-in users start from the retained scan snapshot instead.
- **A Durable Object/KV quota counter**: stronger atomicity, but a new binding and recurring cost.
  D1 serialises writes, which is sufficient for the conditional insert.
- **Re-planning stale Fix Packs automatically**: would silently change advice; packs are marked
  stale instead and the user regenerates.

## Consequences

- New tables (migration 0046) cascade on user/domain deletion; scan references are `SET NULL`.
- The retained robots.txt snapshot is capped at 100,000 characters (persist-scan.ts). A snapshot at
  the cap, or marked truncated, is treated as _unknown_ for scenarios/Fix Packs (RISK-056);
  verification uses the scan's full in-memory body instead.
- Public copy may never say a change was "deployed", a crawler was "stopped", ranking "improved",
  or a result was "verified live" unless a real scan says so.
