---
Document owner: Engineering owner
Status: current-authoritative
Last verified: 2026-12-14
---

# Ruleset 2026.12.2 (`rules_2026_12_2`) — release note

**Date:** 2026-12-14. **State:** **deployed and active in production** since 2026-12-14T09:26Z (PR
#280, commit `14898b5`, Worker `0c570dea`, deploy run 49252309572, smoke 43/43). Migration
`0050_ruleset_2026_12_2.sql` published and activated it, exactly like 0045 (2026.10.1) and 0046
(2026.12.1); production D1 shows exactly one active ruleset, `rules_2026_12_2`. Preview applied the
same migration first (deploy-preview run 49246289411).

**Why:** the 2026-12-14 ruleset correctness review of 2026.12.1 found four genuine defects (D1–D4).
Each one changes results or scores, so under the replay rule (below) they ship as a new ruleset,
never as an edit to 2026.12.1. D5 (a `User-agent: GPTBot/1.0` value is not matched) was reviewed
and deliberately **not** changed: such a line is not RFC 9309-conformant (§2.2.1 product tokens are
`[A-Za-z_-]` only).

## What changes for new scans

| #   | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Code                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | robots.txt HTTP status per RFC 9309 §2.3.1 / SRS FR-ROB-009/010. **2xx**: parsed as before. **4xx other than 429**: "no robots.txt file" — the audit is scored against an empty policy with no parser issues, every crawler is `no_explicit_rule`, and the error body is never parsed, scored, shown as the original file, or used for the proposed file, the diff, robots.txt Content Signals, or sitemap/RSL discovery. **429** (and a final 1xx/3xx): unreachable → `incomplete`, unscored, like 5xx. 5xx and redirect failures unchanged. | `apps/web/src/lib/run-audit.ts` (`robotsTxtAvailability`); scanner option `parseRobotsOnly2xx` (`packages/scanner/src/orchestrator.ts`) |
| D2  | Sitemap neutrality. The 20-point resource penalty applies only to (a) a sitemap declared by a valid `Sitemap:` line in the effective robots.txt whose fetch did not return 2xx or whose body is not a sitemap, or (b) a default `/sitemap.xml` that returned 2xx with a body that is not a sitemap. A non-2xx default `/sitemap.xml` is absence and costs nothing (as `/scoring` already said).                                                                                                                                               | `packages/policy/src/scoring.ts` (`sitemapIsBroken`), `SignalBundle.sitemapResolution`                                                  |
| D3  | Operator-documented User-agent fallback: when no group names Applebot, Applebot follows a group naming Googlebot before `*`. Source: Apple, "About Applebot", https://support.apple.com/en-us/119829 (published 2026-09-04): "If robots instructions don't mention Applebot but mention Googlebot, the Apple robot will follow Googlebot instructions." Tokens match case-insensitively and exactly — Applebot-Extended does not inherit it. The explanation states the fallback.                                                             | `packages/robots/src/user-agent-fallbacks.ts` (the single governed table), `selectApplicableGroups`                                     |
| D4  | A trailing `$` counts toward rule specificity (pattern length + 1), for parity with Google's reference parser: `Disallow: /$` + `Allow: /` at `/` is blocked.                                                                                                                                                                                                                                                                                                                                                                                 | `packages/robots/src/evaluator.ts` (`specificity`)                                                                                      |

Capabilities (`packages/policy/src/ruleset.ts`): `robotsSemantics: "rfc9309_2026_12b"`,
`robotsHttpStatusSemantics: true`, `sitemapAbsenceNeutral: true`. The scenario memo, Fix Packs and
Baseline & Verify take the semantics from the ruleset, so they apply D3/D4 under 2026.12.2 too.

**Not changed:** Content-Signal resolution per crawler (`contentSignalsForToken`) does not apply the
Applebot fallback — Apple's statement is about robots.txt crawl instructions, and Content Signals
are a separate Cloudflare-defined declaration.

## Score impact (new scans only)

- A site whose robots.txt returns **404 with an HTML page** was scored "Weak"/"Needs attention" with
  syntax penalties for HTML lines; it is now scored on an empty policy (syntax 100).
- A **403 with a robots-like body** no longer produces false `blocked` results or critical
  search-visibility findings.
- A **429** is now incomplete instead of a scored empty file.
- Any site with **no `/sitemap.xml`**: resource availability 80 → 100 (about +3 overall).
- **Applebot** results change on any file that names Googlebot but not Applebot.

Under the replay rule a score change between a 2026.12.1 scan and a 2026.12.2 scan of an unchanged
site is a ruleset change, not website drift; every report and finding names its ruleset version.

## Replay guarantee

Behaviour is keyed to each scan's own ruleset id. Scans recorded under `rules_2026_07_2`,
`rules_2026_10_1` and `rules_2026_12_1` replay unchanged: `ruleset.test.ts` pins the capabilities
of every published ruleset, the robots/policy tests assert 2026.12.1 results for each defect, and
`apps/web/tests/integration/ruleset-2026-12-2.integration.test.ts` runs the real `runAudit` under
both rulesets. Before merge, a differential probe ran the same 14 inputs × 2 presets through
origin/main's `runAudit` and this branch's under 07.2/10.1/12.1: all 84 outputs were identical.

One rendering change applies to every ruleset: the report view
(`apps/web/src/lib/report-view-data.ts`) builds the diff and proposed robots.txt from the stored
snapshot only when its status is 2xx. A non-2xx row's body is an error page that the same report
already shows as "not found"; the persisted score, findings and recommended additions are untouched.

## Rollback

Roll back with `rollbackRulesetVersion` (Super Admin → `/admin/registry/rulesets`; see
`docs/operations/RUNBOOK.md`), targeting `rules_2026_12_1`. New scans then use 2026.12.1 behaviour
exactly; scans already recorded under 2026.12.2 keep their 2026.12.2 interpretation. Migration 0050
is forward-only and only inserts a row and flips `is_active`, so a Worker rollback to the previous
version is schema-compatible — **but roll the active ruleset back to `rules_2026_12_1` first**: the
previous Worker code does not know `rules_2026_12_2` and would evaluate it with 2026.12.1 behaviour
while labelling new scans 2026.12.2.
