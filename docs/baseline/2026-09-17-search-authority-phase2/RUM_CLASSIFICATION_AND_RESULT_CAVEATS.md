---
Document owner: Engineering owner
Status: current-authoritative (Phase 2 — RUM real/synthetic classification and audit-result crawler caveats)
---

# RUM Real/Synthetic Classification and Audit-Result Crawler Caveats — 2026-09-20

Implements the two engineering items required before this phase's runtime batch goes to
Production: `rum_vitals` must stop blending lab traffic into the real-user cohort, and audit
results for crawlers with a documented robots.txt exception must carry that caveat, not just the
public crawler pages.

## RUM real/synthetic classification

### Schema

Migration `0041_rum_sample_source.sql` adds `sample_source TEXT NOT NULL DEFAULT 'real' CHECK
(sample_source IN ('real', 'synthetic'))` to `rum_vitals`, applied and validated against a local
D1 instance (`pnpm run db:migrate` + `pnpm run db:validate`, both clean) — **not yet applied to
Production**; it ships with the rest of this phase's runtime batch through the normal guarded
deploy pipeline, not a direct write.

The same migration backfills the two specific contamination windows already documented in
`docs/baseline/2026-09-17-growth-control-plane-phase1/CRUX_AND_RUM_BASELINE.md`'s 2026-09-19
addendum:

- **2026-09-17, all rows** (157) → `synthetic`. This is a volume-based call, not row-level
  certainty: 157 RUM rows in one day is inconsistent with this origin's real traffic that week
  (roughly one organic session/day), and Phase 1's own Lighthouse baseline plus deploy-smoke runs
  landed that day. Stated as a confidence basis, not false precision — see §8 of the owning
  directive ("truthful uncertainty, not false precision").
- **2026-09-19, 24 rows** (`route = '/guides/'`, `device_category = 'mobile'`, a 61-second
  timestamp window) → `synthetic`. This one is an exact match, not an inference — it's this
  phase's own Production Lighthouse baseline run, correlated by route/device/timestamp.

No row was deleted. Everything else (including the ~18 rows from 2026-09-18/19 with no specific
synthetic correlation) keeps the column's `real` default — presumed real by default in the
absence of contrary evidence, not independently confirmed as human traffic.

### Going-forward mechanism

`scripts/lighthouse-check.mjs` now passes `--extra-headers='{"x-crawlpact-rum-sample-source":
"synthetic"}'` to every Lighthouse run. `POST /api/rum` (`apps/web/src/pages/api/rum.ts`) checks
that exact request header and classifies the beacon `synthetic` only on an exact match, `real`
otherwise — derived only from the header, never from a client-supplied body field.

**No secret was provisioned for this**, a deliberate choice: Chrome's `Network.setExtraHTTPHeaders`
(which both Lighthouse's `--extra-headers` and Playwright's `setExtraHTTPHeaders` use) applies to
every network request in that browser tab, including the page's own `fetch()` calls — so this
correctly tags Lighthouse's own beacon without touching `WebVitalsRUM.astro`. Forging this header
only self-excludes that one beacon from the real-user cohort; it grants no privilege and creates
no trust problem, so a secret-gated header would add provisioning cost without closing a real gap.

**Verified empirically, not assumed**: ran the actual `lighthouse` CLI with this exact flag
against a throwaway local HTTP server that echoes back which header it received on a page-injected
`fetch()` call. Result: the header reached the fetch call server-side
(`{"capturedHeader":"synthetic"}`), confirming the mechanism works end-to-end before relying on it.

### Dashboard behavior

`getGrowthDashboard`'s RUM summary now:

- Excludes `sample_source = 'synthetic'` rows from the query entirely (never blended into the
  p75), and separately reports `syntheticExcludedCount` for transparency.
- Withholds a p75 below **20** clean real-user samples in the trailing 7 days
  (`MIN_REAL_SAMPLES_FOR_P75`) — a deliberately conservative, documented floor for this
  dashboard's low-traffic reality, not a general statistical standard. Below that threshold,
  `p75` is `null` (the existing UI already renders `null` as "—") and `/admin/growth` shows an
  explicit "Insufficient clean real-user data" message alongside the real sample count, rather
  than a misleading number.
- The synthetic-excluded count, when nonzero, is shown on the same page for transparency.

### Tests

- `apps/web/src/lib/rum.test.ts`: `recordRumMetrics` stamps every row with the caller-supplied
  `sampleSource`.
- `apps/web/tests/integration/rum-endpoint.integration.test.ts` (real D1): an ordinary beacon
  defaults to `real`; the approved header produces `synthetic`; an unrecognized header value is
  ignored and still defaults to `real`.
- `apps/web/tests/integration/growth-dashboard.integration.test.ts` (real D1): a p75 is withheld
  below 20 real samples even though the sample size is still reported; a real p75 is computed
  correctly at 20+ samples; synthetic rows are excluded from the cohort and counted separately.

## Update — 2026-09-20: the visitor cohort is public-surface only

Found by post-deploy verification of Production (read-only D1 aggregates), not by a test:
migration `0041` and the classification worked as designed (482 rows present afterwards — 181
`synthetic`, 301 `real` — and the migration contains no `DELETE`, only an `ALTER` and two `UPDATE`s), but 279 of the 301 `real` rows were written on 2026-09-20 alone, and
212 of all real rows had `surface = 'app'`. That day's Super Admin session (publishing the
registry release and the research publication) is real-browser traffic on `app.crawlpact.com` —
correctly _not_ synthetic, but not a public visitor either. Per metric, the real cohort was LCP 63,
CLS 67, INP 45, all above the 20-sample floor, so `/admin/growth` would have reported a p75
describing the admin UI as if it were visitor experience.

Fix: `getRumSummary()` now counts only `sample_source = 'real' AND surface = 'public'` and reports
the app-origin rows separately (`appSurfaceExcludedCount`, shown on the dashboard beside the
synthetic count). Rows are untouched — this is a read-side definition, no migration and no
historical data changed. On the same Production data the public-surface real cohort is LCP 19,
CLS 19, INP 10 — all below the floor, so the honest "insufficient clean real-user data" state
holds. Covered by an integration test (30 real app-origin rows must not clear the floor).

Residual limit, recorded as `RISK-037`: beacons carry no session identity by design, so the
operator's own browsing of public pages cannot be separated out, and the cohort is only just
under the floor.

## Correction — 2026-09-21: the header alone did not classify every Lighthouse beacon

The "Going-forward mechanism" above says the header reaches every beacon and was "verified
empirically". That verification was **incomplete**: it proved the header reaches `fetch()` calls
made while Lighthouse is driving the page, but not the beacons flushed at teardown. This was found
because the post-deploy check after a Production Lighthouse run (run only once migration `0041`
was live, on the strength of that verification) showed `real` rows rising: 84 beacons were
classified `synthetic`, and **51 were classified `real`** — every CLS and about half the LCP
beacons, all `mobile`, on exactly the six audited routes, in the run's own 15-minute window.

Root cause, reproduced locally with the real `web-vitals` build and the exact Lighthouse flags
(3 runs, 24 beacons): `web-vitals` emits CLS and the final LCP only when the page is hidden, i.e.
at teardown, and Lighthouse restores the browser's original identity by then. Beacons sent during
load (FCP, TTFB, an early LCP) carried the header and the emulated mobile user agent (15); the
page-hide beacons carried **no header and a plain `HeadlessChrome/<v>` user agent** (9). The two
sets were disjoint and matched one-to-one by user agent.

Fix (two parts):

1. `POST /api/rum` now classifies with `classifyRumSampleSource()`: `synthetic` if the harness
   header is present **or** the user agent is an automated browser (`HeadlessChrome`,
   `Chrome-Lighthouse`), otherwise `real`. The user agent is inspected, never stored. A real
   visitor's browser does not identify as headless; forging either signal only self-excludes.
2. Migration `0042` reclassifies the 51 leaked rows by exact window, route and device. Before
   writing it, the predicate was checked read-only against Production: it matched exactly 51 rows,
   which is every `real` row in that window, and there is no `real` mobile row anywhere else, so no
   organic row can be caught. Rows are reclassified, never deleted.

Verification of the fix on the real code path, not Production: the real app was run locally in
production-env mode, the exact `lighthouse` flags from `scripts/lighthouse-check.mjs` were run
against it, and the local database afterwards held 23 beacons from those runs — CLS 5, FCP 6,
LCP 5, TTFB 7 — **all `synthetic`, none `real`**. Unit tests cover the classifier with the
captured user-agent strings; an integration test drives the endpoint with a header-less
`HeadlessChrome` beacon.

The lesson recorded here: a classifier verified only against the beacons that happen to be easy to
observe is not verified. The effect of the leak was real — for a period `/admin/growth` would have
reported a p75 for LCP and CLS made of lab data — which is exactly the integrity failure this
work exists to prevent, and it was caused by the verification run itself.

## Audit-result crawler caveats

### Governed source

`packages/registry/src/robots-compliance-caveats.ts` exports `ROBOTS_COMPLIANCE_CAVEATS` (keyed
by `userAgentToken`/display name — identical for every governed crawler, verified against the
seed data) and `getRobotsComplianceCaveat()`. The four entries (`ChatGPT-User`,
`Meta-ExternalFetcher`, `Amzn-User`, `Perplexity-User`) reuse the exact vendor wording already
verified in `CRAWLER_AUTHORITY_AUDIT.md` (2026-09-19) — no new vendor research performed, no
crawler added without a primary-source quote already on record.

### Wiring

- `packages/core/src/api/contracts/audit.ts`: `crawlerMatrixRowSchema` gains an **optional**
  nullable `robotsComplianceCaveat` field — optional so `packages/policy` (a separate, internal
  pipeline-stage type, confirmed not the same schema) and every existing fixture/test literal
  building this shape stay valid without a required-field ripple through the whole scan pipeline
  for what is a presentation-only annotation.
- `apps/web/src/lib/get-scan-report.ts`: the crawler-matrix row construction was extracted into a
  named, exported `buildCrawlerMatrixRow()` (matching this file's existing `build*Signal` helper
  pattern) so the caveat wiring is unit-testable without a full scan pipeline or D1.
- `apps/web/src/lib/sample-report.fixture.ts`: the public sample report's `ChatGPT-User` row now
  carries the real caveat too — visible proof-of-concept on `/sample-report/`, confirmed present
  in the actual built HTML.
- `apps/web/src/components/AuditReportView.tsx`: renders the caveat as a small muted caption under
  the crawler name, only for rows that have one — no new column, no icon-only affordance.
- `apps/web/src/pages/limitations.astro`: a new section names the four crawlers and links to their
  pages, so the public crawler page, the audit result, and `/limitations` all agree.

### Why not a required field / why the D1 test harness wasn't touched

`apps/web/tests/integration/d1-harness.ts` seeds one minimal fixture crawler ("TestBot") for scan
pipeline tests generally — it was not extended to include a real governed crawler name, to avoid
widening a shared fixture's blast radius for one feature's test needs. Instead:

- `packages/registry/src/robots-compliance-caveats.test.ts`: unit-tests the governed map directly.
- `apps/web/src/content/crawlers/robots-compliance-caveat-consistency.test.ts`: a drift guard —
  every crawler page carrying the established "A `robots.txt` limitation worth knowing" heading
  must have a matching map entry, and vice versa, so the two can't silently diverge.
- `apps/web/src/lib/build-crawler-matrix-row.test.ts`: unit-tests the extracted row-builder
  directly with a fake row, proving the positive path (`ChatGPT-User` → caveat present) and
  negative path (`GPTBot` → `null`) without needing the fixture registry to contain a real
  crawler name.
- `apps/web/tests/integration/audit-report-signals.integration.test.ts`: asserts the field is
  present (and correctly `null`, since the fixture's "TestBot" isn't in the governed map) on a
  real end-to-end scan report, proving the field survives the actual persist → read round trip.

## What this does not do

Does not touch the registry release, research publication, or Production deployment — all three
remain owner-gated exactly as before (see `PHASE_2_COMPLETION_REPORT.md`). This work exists
specifically so the eventual Production deployment carries the RUM/caveat fixes in the same batch
as the rest of Phase 2's runtime changes, per the owning directive's own sequencing.
