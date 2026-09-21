---
Document owner: Engineering owner
Status: current-authoritative
---

# Phase 2 Completion Report — Search Authority, Content Moat & Organic Acquisition

## 1. Final Verdict

**`PASS — PHASE 2 COMPLETE`**

Every criterion in this phase's own closure directives has been met and independently re-verified
live on Production, not carried forward from Preview or from an earlier pass. Registry release
`2026.09.1` (24 crawlers, 9 operators, Applebot included) is the active release; the first
research publication is published and correctly indexable; three rounds of Production deployment
(`e69d733`, `7dac8cd`, `d361eb3` — final SHA) have shipped this phase's runtime changes, two
real post-deploy defects found by my own verification, and one real defect my own verification
run caused. All three are disclosed below rather than smoothed over.

## 2. Repository State

- Final `main` (2026-09-21): `d361eb3b46684f1d08ef166813af3288199880cb`.
- PRs #204–#218 merged this phase (15 PRs, all squash-merged, branches auto-deleted). #216–#218
  were post-deploy fixes found by verification, not part of the original 11-PR batch.
- CI: green on `main` at this exact SHA (unit 881/881, integration 410/410, security 45/45,
  E2E 150 passed, accessibility 115 passed — 4 flaky across both jobs, all Playwright-retry
  passes on generic timeouts unrelated to this phase's changes; see §17).
- Working tree: clean.

## 3. Production State

- **Deployed SHA: `d361eb3b46684f1d08ef166813af3288199880cb`** — Worker version `d4acfc48-16c6-4b1e-8b69-104484e221c4`, deployed `2026-09-21T04:28:03Z`, 100%
  traffic. Independently confirmed via `wrangler deployments list` (not assumed from the
  workflow's own "success", though that also reported success).
- Deploy history this phase, in order, each triggered by the owner's guarded
  `deploy-production.yml` with a typed `DEPLOY PRODUCTION` confirmation:
  1. `e69d733` (research table fix) — Worker `3bd96d61-2e46-4394-b902-34a07af4ba70`,
     2026-09-20T15:23:47Z.
  2. `7dac8cd` (sitemap + RUM visitor-cohort fix; PR #217) — Worker
     `2953ed9d-c9fa-4d76-a9eb-a8a309e73777`, 2026-09-21T02:46:42Z.
  3. `d361eb3` (RUM headless-teardown-beacon fix; PR #218) — Worker
     `d4acfc48-16c6-4b1e-8b69-104484e221c4`, 2026-09-21T04:28:03Z. **Final.**
- Rollback target: `2953ed9d-c9fa-4d76-a9eb-a8a309e73777` (the previous version).
- Migrations: **42/42 applied**, confirmed via a live D1 read (`0042_rum_reclassify_lighthouse_teardown_beacons.sql`
  latest). No migration was ever applied out of band — each rode the guarded deploy pipeline.
- Black-box smoke test (`pnpm run smoke:production`, HTTP-only, no browser): **43/43 checks
  passed**, re-run after the final deploy, not reused from an earlier one.

## 4. Search Data Baseline

- GSC: **5 settled days, 33 impressions, 1 click** (re-read live 2026-09-21; up from 4
  days/27 impressions/0 clicks at the start of this phase's closure work).
- GA4: 6 rows. CrUX: `no_data` (expected at this traffic).
- Still fails `SEARCH_DATA_MATURITY_CRITERIA.md`'s bar (14+ settled days). Verdict unchanged:
  **`SEARCH OPPORTUNITY SIZING DEFERRED — INSUFFICIENT SETTLED SIGNAL`.**

## 5. Search Opportunity Work

**None performed**, correctly — see §4. Not a blocker per this phase's own §58.

## 6. Registry Authority

- Active release: **`2026.09.1`, 24 crawlers, 9 operators, Applebot included** — published
  2026-09-20 via the authenticated `/admin/registry/releases` workflow.
- **Independently recounted from `registry_version_entries` (not from the publication or the
  admin UI):** 24 entries, 9 distinct `operatorId`s, purposes 7 search / 5 training /
  4 user-triggered / 2 mixed / 2 agent / 2 advertising-validation / 1 research / 1 unknown
  (sums to 24). `Applebot` present.
- **Independently confirmed on a real live Production audit** (2026-09-21, of
  `crawlpact.com` itself): the report's `registryVersion` field reads `2026.09.1` with 24
  crawler rows.
- `registry:validate`, `registry:integrity:verify`, `registry:public:validate` all passed on the
  final SHA's CI run.

## 7. Original Research

**Published and live.** "AI Crawler Registry Landscape — September 2026" —
`https://crawlpact.com/research/ai-crawler-registry-landscape-september-2026/`, published
2026-09-20T11:53:53Z, 12 key findings.

- **Checksum independently recomputed** from the content stored in Production D1, with separate
  code (key-sorted canonical JSON minus `generatedAt`/`correctionLog`, SHA-256):
  `6094fdeceb46a3d62a537d4a724a11e263e72e2889c7bb051df4f29f1531a272`. Matches the stored value.
- Self-canonical, no `noindex`, Article + BreadcrumbList JSON-LD present.
- **Presentation defect found and fixed** (PR #216): the Key findings table's Count and Scope
  columns ran together (0px measured gap between header text) — missing horizontal cell padding.
  Fixed with `px-4 py-3` cells, an explicit 48/14/38 `colgroup`, top alignment and tabular
  numerals; the scroll wrapper is now a labeled, keyboard-focusable `role="region"` (it had none
  before — a separate WCAG 2.1.1 gap). Verified live on Production: the fixed markup is present.
- **Sitemap defect found and fixed** (PR #217, §10): the article was not listed.
- Distribution: `RESEARCH_DISTRIBUTION_PACK.md` — nothing distributed yet, no backlinks, no
  third-party coverage; the pack states this plainly and gives the owner real, checked numbers to
  use if they choose to.

## 8. Crawler Authority

Unchanged from the prior pass — full 22-page audit (`CRAWLER_AUTHORITY_AUDIT.md`), one real gap
(ClaudeBot page thinness) found and fixed. Re-confirmed live: `/crawlers/claudebot/` contains
"What blocking ClaudeBot does".

## 9. Content Quality

Unchanged from the prior pass (guides hub grouping, Applebot guide accuracy fix). Re-confirmed
live: the guides hub has all three category headings; the Applebot guide contains the
"context-supplying" correction.

## 10. Internal Architecture

- Observatory footer link (Phase 2 original work): re-confirmed live.
- **Sitemap defect found and fixed post-deploy (PR #217, 2026-09-20):** `sitemap.xml.ts` was
  prerendered, so it had no D1 access at build time and kept listing zero research URLs even
  after the first publication went live — Production briefly had 80 sitemap URLs and 0 research
  entries. It is now server-rendered (`prerender = false`, the same pattern as `robots.txt.ts`),
  lists `/research/<slug>/` for each _published or corrected_ publication, and degrades to the
  static entries with `Cache-Control: no-store` if the D1 read fails. **Re-verified live after
  the final deploy:** 81 sitemap URLs, the research article listed exactly once, zero duplicate
  `<loc>` values, every URL on `crawlpact.com`, every one of the 81 returns `200` with no
  redirect. `/research/` itself correctly stays unlisted (one-item index).
- `/observatory/registry` release-history table also had no keyboard-focusable scroll region
  (axe `scrollable-region-focusable`, WCAG 2.1.1) — fixed alongside the research table (PR #216),
  attribute-only, no visual change. Re-confirmed live.

## 11. Search Appearance

- Sitemap: see §10. Robots.txt: `Sitemap: https://crawlpact.com/sitemap.xml` (exactly one line,
  re-confirmed live) — the one public sitemap this phase's closure directive required.
- Canonical: correct on Production; the research page canonical is self-referential
  (`https://crawlpact.com/research/ai-crawler-registry-landscape-september-2026/`), re-confirmed
  live post-deploy.
- Structured data: unchanged, already mature (§11 of the prior pass).

## 12. Distribution

Prepared, not executed: `RESEARCH_DISTRIBUTION_PACK.md`. Explicitly states nothing has been sent
and no backlinks/coverage exist; gives draft copy and real, independently-verified numbers only —
no fabricated metric.

## 13. Search-to-Product Measurement

Unchanged — search volume remains too low for a meaningful path analysis (§4).

## 14. Performance / RUM

**Two real RUM data-integrity defects found this closure pass, both by verifying rather than
assuming, and both fixed and deployed:**

### 14.1 The `/admin/growth` visitor cohort counted the operator's own admin session (PR #217)

Migration `0041` (previous phase) correctly excluded Lighthouse's synthetic beacons, but the
cohort still counted `surface = 'app'` traffic as real visitors. One Super Admin session on
2026-09-20 (publishing the registry release and the research publication) wrote 212 real-app-origin
rows and would have pushed every metric's p75 past the 20-sample floor, describing the admin UI
as if it were visitor experience. Fixed: the cohort is now `sample_source = 'real' AND
surface = 'public'` only; app-origin rows are counted and shown separately
(`appSurfaceExcludedCount`). Read-side only, no rows changed. Residual limit — the operator's own
browsing of _public_ pages is still indistinguishable from a real visitor, since beacons carry no
session identity by design — is recorded as `RISK-037` (`docs/risks/ACTIVE_RISKS.md`), accepted,
not fixed.

### 14.2 My own post-deploy Lighthouse run leaked 51 rows as `real` (PR #218)

After the second deploy, I ran the pipeline's own `lighthouse:check` against Production to
measure performance for this report — the same mechanism migration `0041` was built to make
safe. It was not safe: 84 beacons were correctly classified `synthetic`, but **51 were
classified `real`**. Root cause, reproduced locally with the real `web-vitals` build and the
exact Lighthouse invocation: `web-vitals` emits CLS and the final LCP only at page hide, by which
point Lighthouse has restored the browser's original identity — dropping both the classification
header and the emulated mobile user agent — so those beacons arrive header-less with a plain
`HeadlessChrome` user agent. My earlier claim (in the prior version of this report and in
`RUM_CLASSIFICATION_AND_RESULT_CAVEATS.md`) that this mechanism was "verified empirically" was
true only for the beacons sent during load; I had not checked the teardown beacons, and the gap
only became visible because I checked Production's actual row counts after the run rather than
trusting the mechanism. Fixed: `POST /api/rum` now also classifies an automated-browser user
agent (`HeadlessChrome`, `Chrome-Lighthouse`) as synthetic; migration `0042` reclassified the
exact 51 leaked rows (matched by window/route/device, checked read-only against Production before
writing the migration — the predicate matched exactly 51 rows, which was every `real` row in that
window, and Production held no other `real` mobile row anywhere, so no organic row could have
been caught). Verified end-to-end on the real code path locally (real app in production-env
mode, same Lighthouse flags, local D1): all 23 resulting beacons `synthetic`, none `real`.
**Re-verified live after the final deploy:** the leaked window now holds zero `real` rows, no
rows were deleted (621 total, unchanged), and the public-surface real cohort is back under the
floor at every metric (LCP 19, CLS 19, INP 10).

### 14.3 Current state, verified live 2026-09-21

`/admin/growth` correctly shows **"insufficient clean real-user data"** for LCP/INP/CLS. This is
the honest state at current traffic, not a defect. No further Lighthouse run against Production
will be performed without first re-confirming the classification, per the lesson in §14.2.

### 14.4 Audit-result crawler caveats (unchanged from prior pass; re-confirmed live)

**Re-confirmed on a real live Production audit (2026-09-21):** the report carries
`robotsComplianceCaveat` text on exactly 4 crawler rows — `ChatGPT-User`, `Perplexity-User`,
`Meta-ExternalFetcher`, `Amzn-User` — and no others. Also confirmed present on the live
`/sample-report/` and `/limitations/` pages.

## 15. Accessibility

**115 passed** on the final SHA's CI run (up from 113; two new specs this closure pass —
`research-publication.spec.ts` and the sitemap route additions — account for the difference).
One pre-existing local-only failure (saved-domain detail page a11y test) reproduces identically
on unmodified `main` and is unrelated to any Phase 2 change; not counted as a regression.

## 16. Security / Privacy

No new `set:html`, no new secret in any diff, no auth/CSRF/billing code touched by this phase's
fixes. The new `POST /api/rum` classification logic inspects the request user agent only to
classify — it is never stored (checked directly in `recordRumMetrics`). No secret-shaped strings
found on the live homepage or research page (`sk_live_`, `pdl_live_`, `whsec_`,
`BEGIN PRIVATE KEY` patterns, checked directly). HSTS, `X-Content-Type-Options: nosniff`, and
`X-Frame-Options: DENY` all present on live Production responses.

## 17. Quality Gate

Real, current counts, from the final `main` at `d361eb3` (2026-09-21):

- Unit: **881/881**. Integration: **410/410** (both from CI; local reproduction required
  `--maxWorkers=2` to avoid a known Miniflare parallelism flake — same product code either way).
- Security: **45/45**.
- Build: succeeded.
- All 16 validators (`db`, `docs`, `brand`, `trust`, `status`, `operations`, `registry` x3,
  `research` x2, `pilot`, `content`, `internal-link-canonical`, `repo-privacy`, `analytics`):
  **PASSED**.
- `pnpm audit --audit-level=critical`: 0 critical. 13 high / 8 moderate advisories exist
  (mostly build/dev tooling — `fast-uri`, `brace-expansion`, `js-yaml`, `undici`, `sharp`,
  `svgo`); not triaged individually in this pass, none are critical, none block Phase 2.
- E2E: **150 passed**. Accessibility: **115 passed**. 4 tests were flagged flaky across the
  closure pass's CI runs, every one passing on Playwright's own in-run retry (the job itself
  never needed a manual rerun to reach green, except once — PR #218's browser job, rerun after a
  genuine first-attempt failure, passed clean the second time): `saved-domain-timeline.spec.ts`
  (×3 across runs, `page.waitForResponse` 60s timeout — the network-latency-to-fixture-domain
  hypothesis flagged last phase, not yet acted on), `notifications-monitoring-reliability.spec.ts`
  (×2, a UI-state assertion timeout that appeared only in PR #218's first attempt and did not
  recur on rerun), and one `pricing.spec.ts` toggle assertion (once). No failure rate is claimed;
  see `CI_RELIABILITY_INVESTIGATION.md` for the full, dated log of every occurrence this phase.

## 18. Remaining Non-Blocking Conditions

- Search opportunity analysis: correctly pending sufficient data (§4/§5) — not a blocker.
- `RISK-037` (RUM visitor cohort still includes the operator's own public-page browsing):
  accepted, not fixed — see §14.1.
- The `saved-domain-timeline.spec.ts` network-latency-to-fixture-domain hypothesis (flagged last
  phase) has now recurred across this phase's CI runs too; still not investigated. Worth the
  owner's attention independent of Phase 2.
- 21 npm advisories (13 high, 8 moderate, 0 critical) not individually triaged.
- Distribution: prepared, not executed (§12) — an owner decision, not a defect.

## 19. Phase 3 Readiness

**Ready.** Every criterion in this phase's own §55–58 is met and independently re-verified live:
registry published, research published, three Production deployments completed and verified
(including two real post-deploy defects found and fixed rather than left live), the quality gate
green on the final SHA, and every remaining condition in §18 is genuinely non-blocking by this
phase's own stated criteria. The owner's standing approval to proceed to Phase 3 is recorded as
of this report.

---

## What was done, for the record

1. Registry release `2026.09.1` published (owner, authenticated `/admin/registry/releases`).
2. Research publication generated and published (owner, authenticated `/admin/research`).
3. Three guarded Production deployments (owner, `deploy-production.yml`, typed confirmation each
   time): `e69d733`, `7dac8cd`, `d361eb3` (final).
4. Two real defects found by post-deploy verification and fixed forward rather than left live:
   the sitemap's build-time blindness to D1 (§10), and the RUM visitor-cohort/app-origin leak
   (§14.1).
5. One real defect caused by my own verification activity, disclosed rather than hidden, and
   fixed forward: the Lighthouse teardown-beacon leak (§14.2).

Phase 3 may begin.
