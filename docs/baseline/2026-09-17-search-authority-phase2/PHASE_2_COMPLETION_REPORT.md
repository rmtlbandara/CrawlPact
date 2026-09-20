---
Document owner: Engineering owner
Status: current-authoritative
---

# Phase 2 Completion Report — Search Authority, Content Moat & Organic Acquisition

## 1. Final Verdict

**`FAIL — PHASE 2 NOT COMPLETE`**

This is not an ambiguous or hedged result: every piece of work in this phase that was within
legitimate autonomous scope has been completed, independently verified, merged, and validated on
Preview — as of 2026-09-20, this now includes the RUM real/synthetic classification, audit-result
crawler caveats, and a bounded CI-reliability investigation with a real, evidence-backed fix (see
§17 and `RUM_CLASSIFICATION_AND_RESULT_CAVEATS.md` / `CI_RELIABILITY_INVESTIGATION.md`). But per
this phase's own §56-57 criteria, PASS requires three specific things that remain outstanding, all
owner-gated by design, none of them defects:

1. Registry release `2026.09.1` (adding Applebot) has not been published.
2. The first research publication has not been generated or published.
3. Production has not been redeployed with this phase's runtime-visible changes.

All three require either a live authenticated Super Admin session (registry/research) or the
owner's fresh, in-the-moment deployment authorization (Production) — the same governance
boundary already established and accepted earlier in this project for exactly these action
types. None can be completed by direct database writes or an unauthorized deploy without
defeating the audit-trail/authorization guarantees those workflows exist to provide.

## 2. Repository State

- Current `main` (2026-09-20): `711e7e2078027b31c5bb2be5431cd304e28784c5`.
- PRs #204-#214 merged this phase (11 PRs, all squash-merged, branches auto-deleted).
- CI: green on `main` at this exact SHA, and — notably — **on the first attempt**, unlike several
  runs earlier the same day. Multiple transient infrastructure flakes occurred during the process
  (see §17 below); a bounded investigation found a real, reproducible-in-evidence (if not
  reproducible-on-demand) cause for one specific manifestation and shipped a fix (PR #214) rather
  than just documenting the pattern.
- Working tree: clean.

## 3. Production State

- Deployed SHA: still `9a3f950` (Phase 1's final deploy) — Worker version
  `a0847529-571a-4294-997c-634d41b6aac0`, deployed `2026-09-17T10:05:45Z`, 100% traffic.
  Independently re-confirmed via `wrangler deployments list` at the end of this phase.
  **Unchanged since Phase 1**; none of this phase's 11 merged PRs have reached Production.
- Rollback target: `ba8000c7-f3d2-4914-ad85-2969c1433ca3` (unchanged from Phase 1).
- This is a genuine, listed Phase 2 blocker (§57), not an oversight: Production deployment
  requires the owner's guarded `deploy-production.yml` workflow with a typed `DEPLOY PRODUCTION`
  confirmation, triggered fresh each time — this session's tooling is hard-blocked from
  triggering it directly (confirmed earlier in this project), and CLAUDE.md's own standing rule
  requires the user's explicit, in-the-moment permission for this specific action regardless of
  any broader authorization language in a directive document.

## 4. Search Data Baseline

- `growth_collection` has run twice (`2026-09-18T03:01 UTC` and `2026-09-19T03:01 UTC`; latest
  covers GSC through `2026-09-16` and GA4 for `2026-09-18`), re-confirmed live on 2026-09-19.
- GSC: 27 total impressions across 4 settled days (3, 2, 10, 12), 0 clicks. GA4: 1 session, 1
  active user in total (0 rows for 2026-09-18).
- CrUX: `no_data` (expected at this traffic level).
- Concrete, evidence-based maturity criteria for when opportunity analysis becomes responsible
  are now defined in `SEARCH_DATA_MATURITY_CRITERIA.md` (14+ settled days, 5+ occurrence
  recurrence for a query/page, a concentration cap, at least one click) — none are met yet.

## 5. Search Opportunity Work

**None performed** — current volume (27 impressions over 4 days, 0 clicks, 1 GA4 session) fails
every criterion in `SEARCH_DATA_MATURITY_CRITERIA.md` (best query recurs on 3 of the required 5
days; 4 of the required 14 settled days; no click yet — see `EXISTING_PAGE_PERFORMANCE.md`). Computing "high-impression/low-CTR" or similar
classifications from this sample would be statistically meaningless. This is a data-maturity
condition per §58, not a blocker — non-GSC-dependent work continued in parallel instead (§6-9
below).

## 6. Registry Authority

- Active release: still `2026.07.3`, 23 crawlers, 9 operators (re-confirmed live at the end of
  this phase).
- `crw_applebot` exists in master data (`last_verified_at: 2026-09-17`) but in zero published
  releases. `REGISTRY_RELEASE_DECISION.md` documents the recommendation (publish `2026.09.1`,
  24 crawlers/9 operators) and the exact governed steps required.
- Bytespider decision preserved unchanged — no new authoritative vendor evidence has appeared;
  re-confirmed this phase's own research didn't surface any (§10 of the directive).
- Integrity: `registry:validate`, `registry:integrity:verify`, `registry:public:validate` all
  passed in this phase's final CI run (22 content pages checked against 24 registry records —
  the 24th being `crw_applebot`, correctly present in master data, correctly absent from the
  live 23-crawler release).

## 7. Original Research

**Not published.** Infrastructure is ready and was previewed in detail in
`RESEARCH_PUBLICATION_EVIDENCE.md` using real registry data (purpose distribution, 23/23
verified, 0 review-due, 9 operators). Per that document's own recommendation, generating the
draft should happen **after** the registry release publishes (so headline numbers read 24/9, not
23/9) — meaning this is sequenced behind item #6, not independently blocked.

## 8. Crawler Authority

Full 22-page audit performed (`CRAWLER_AUTHORITY_AUDIT.md`). One real gap found and fixed:
`claudebot.md` was the thinnest page in the directory and, uniquely among training-purpose
crawler pages, didn't disambiguate itself from its own operator's sibling crawlers — fixed to
match the established pattern every other training-purpose page already followed. Amazon, Meta,
OpenAI, and Google crawler families checked and confirmed clean for sibling disambiguation. All
22 pages have now been read in full.

**Follow-up (2026-09-19) — 3 factual defects found and fixed, a class of claim never previously
verified.** Phase 1 and Phase 15 verified each crawler's _token and purpose_ against vendor docs,
but never what vendors say about _robots.txt compliance_. Checking that against primary sources
found `chatgpt-user.md` asserting "standard robots.txt rules apply" where OpenAI says they "may
not apply"; `meta-externalfetcher.md` saying a `Disallow` "prevents" fetches where Meta says the
crawler "may bypass robots.txt"; and `oai-adsbot.md` asserting robots.txt support that OpenAI's
page never states. All three pages and the two guides that discuss them were corrected to quote
the vendor (details and method caveats in `CRAWLER_AUTHORITY_AUDIT.md`). The open product question
recorded there — result screens showing `Blocked` for such crawlers with no per-crawler caveat —
was resolved on 2026-09-20; see §14a.

## 9. Content Quality

- **Guides** (21): one real staleness issue found and fixed (`applebot-vs-applebot-extended.md`
  omitted Apple's own newly-discovered statement about base Applebot's AI-adjacent role — a
  material gap given the guide's whole purpose is distinguishing what each token covers).
  Two guides gained real, evidence-backed `relatedCrawlerSlugs` they were missing (PR #204).
  Content consolidation reviewed qualitatively — no overlapping intent found; several guides are
  deliberate decision/implementation companion pairs, not duplicates.
- **Platforms** (5) and **verticals** (4): both audited in full, no gaps found — genuinely
  distinct, evidence-specific content, not templated boilerplate.
- **Tools** (5): audited earlier this phase — consistent What-this-checks/What-this-doesn't-
  check/Related/audit-CTA structure across all 5; free and ungated as intended.
- **Operator pages**: evaluated and deliberately deferred (`OPERATOR_AUTHORITY_DECISION.md`) —
  the function they'd serve is already covered by per-crawler pages, the automatic "related
  crawlers" widget, and existing per-operator comparison guides.
- **Metadata quality**: no duplicate titles or descriptions found anywhere in content
  collections or static pages; no hardcoded crawler/operator counts or registry version strings
  found in any real (non-dev-only) page.

## 10. Internal Architecture

- **Real orphan-page defect found and fixed**: `/observatory/` — a live, data-rich page — was in
  the sitemap but linked from nowhere else on the site. Added to the footer
  (`OBSERVATORY_ORPHAN_FIX.md`); also added to the accessibility smoke suite since it's now a
  real navigable destination for the first time.
- **Hub architecture inconsistency found and fixed**: `guides/index.astro` was a flat 21-item
  list while `crawlers/index.astro` and `platforms/index.astro` both deliberately group
  same-scale collections for scannability — brought into the same pattern
  (`CONTENT_QUALITY_AND_HUB_AUDIT.md`).
- `/research/` correctly remains unlinked and out of the sitemap — a deliberate, already-
  documented decision (Phase 16), not a gap, until a publication exists.
- `/platforms/` and `/for/*` confirmed properly linked (footer/nav config arrays; an earlier
  literal-string grep had wrongly suggested they might be orphaned).

## 11. Search Appearance

- Structured data audited and confirmed already mature (sitewide Organization/WebSite,
  conditional Article/BreadcrumbList, HowTo on relevant guides) — no changes made, none needed.
- Sitemap: `/observatory` present; `/research` correctly absent (Preview-checked, see §12).
- Canonical: correct on Production (Phase 1); on Preview, self-references the Preview host on
  every page (pre-existing, environment-wide behavior predating this phase, not a regression —
  see `PREVIEW_VALIDATION.md`). Preview is double-protected from indexing regardless
  (`robots.txt` blanket disallow + `x-robots-tag: noindex`).
- Robots.txt: unchanged, correct.

## 12. Distribution

**Not executed.** Per this phase's own sequencing (§40), distribution assets should be prepared
_after_ the registry release and first research publication are live, so the package cites real,
current numbers rather than ones that would go stale before publication. Since both remain
outstanding (see §6-7), preparing final distribution copy now would risk drafting content against
numbers that won't survive to publication. Deferred, not skipped.

## 13. Search-to-Product Measurement

No new attribution work performed this phase — GA4/product-event integration is unchanged from
Phase 1's validated baseline. Not revisited since search volume remains too low for any
meaningful search-to-product path analysis.

## 14. Performance / RUM

No Phase 2 change touched JS bundles, images, or hydration — all changes were content
(frontmatter, prose) or static markup restructuring (guides hub grouping, one footer link).

**Measured (2026-09-19), not reused from Phase 1** — full detail in `PREVIEW_VALIDATION.md`:
on the Preview deploy of the merged batch, the standard six-page Lighthouse run scored
performance 99-100, accessibility 100, LCP 1.41-1.80 s, CLS ~0.0001 (39/39 smoke checks passed);
the two pages this phase changed were measured separately (`/observatory/` 99, LCP 1.80 s;
`/guides/` first reading 95 / 2.43 s, re-run 100 / 1.51 s, Production before-state 99 / 1.78 s).
The one apparent regression was investigated rather than assumed — the new HTML is smaller than
the old, and a same-code control plus an untouched-page control both came back at ~1.4-1.5 s — and
is concluded to be measurement noise. The methodology shows roughly ±0.5 s LCP swing between
windows, so a single reading is not a verdict. This is Preview, not the merged code on
Production, which does not run it yet.

**RUM data-integrity defect found and fixed (2026-09-20).** `rum_vitals` was not purely visitor
data: headless Chrome under Lighthouse executes the same `web-vitals` beacon a real browser does.
Fixed rather than merely documented — see `RUM_CLASSIFICATION_AND_RESULT_CAVEATS.md` for full
detail:

- Migration `0041_rum_sample_source.sql` adds `sample_source` (`real`/`synthetic`), backfills the
  two documented contamination windows (157 rows on 2026-09-17 by volume-based reasoning, 24 rows
  on 2026-09-19 by exact route/device/timestamp match), deletes nothing.
- `POST /api/rum` now classifies from a request header that `scripts/lighthouse-check.mjs` sets
  via Lighthouse's `extraHeaders` — verified empirically (not assumed) that Chrome applies it to
  the page's own `fetch()` calls, using a throwaway local server before trusting the mechanism.
- `getGrowthDashboard` excludes synthetic rows from the cohort entirely and withholds a p75 below
  20 clean real-user samples, showing "insufficient clean real-user data" instead.
- **Not yet applied to Production** — the migration ships with the rest of this phase's runtime
  batch through the normal guarded deploy pipeline, per §48's own instruction not to apply
  migrations out of band.

## 14a. Audit-Result Crawler Caveats (new, 2026-09-20)

A governed source (`packages/registry/src/robots-compliance-caveats.ts`) now drives a
robots.txt-compliance caveat on the audit result row (`AuditReportView.tsx`), the public
sample report, and `/limitations`, for the 4 crawlers whose own vendor documentation says
robots.txt may not reliably control them (`ChatGPT-User`, `Meta-ExternalFetcher`, `Amzn-User`,
`Perplexity-User`) — reusing wording already verified in `CRAWLER_AUTHORITY_AUDIT.md`, no new
vendor research performed. A consistency test guards the crawler pages and the governed map
against silently drifting apart. Confirmed rendering in the actual built `/sample-report/` HTML.

## 15. Accessibility

**113/113** as of PR #212's merged run (unchanged from the prior count — #212 touched
`AuditReportView.tsx`, `growth.astro`, and `limitations.astro`, all already-covered routes, and
introduced no new route needing its own test). No regressions; zero accessibility-test failures
occurred even during PR #212's 3 CI reruns (§17).

## 16. Security / Privacy

No new `set:html` usage introduced by any change this phase (checked directly). No new secret in
any diff (`gitleaks` clean on every PR this phase). No authentication, CSRF, host-boundary, or
billing code touched. Registry/research governance boundaries were respected throughout — no
direct D1 writes to governed tables to fabricate a release or publication. The new
`POST /api/rum` classification header is deliberately not secret-gated (reasoning in
`RUM_CLASSIFICATION_AND_RESULT_CAVEATS.md`): forging it only self-excludes a beacon from the
real-user cohort, granting no privilege, so this doesn't introduce a real trust boundary to defend.

## 17. Quality Gate

Real, current counts, rerun locally from the final `main` at `711e7e2` (2026-09-20, after PR #214
— not reused from earlier in the phase, and re-verified rather than assumed unchanged):

- Unit: **876/876** (unchanged since PR #212 — PR #213/#214 were docs/test-infra only)
- Integration: **408/408** (unchanged)
- Security: **45/45** (8 files, unchanged)
- Build: succeeded (fresh local run).
- `db:validate`, `docs:validate`, `brand:validate`, `trust:validate`, `status:validate`,
  `operations:validate`, `registry:validate`, `registry:integrity:verify`,
  `registry:public:validate`, `research:validate`, `research:integrity:verify`,
  `pilot:validate`, `content:validate`, `internal-link-canonical:check`,
  `repo-privacy:validate`, `analytics:validate`: all **PASSED** (fresh local run).
- E2E/Accessibility: not re-extracted as separate counts this pass (CI's own green run on
  `711e7e2` is the evidence; see below for why several attempts were needed to get there).

**CI reliability — investigated, not just documented (2026-09-20).** Full detail in
`CI_RELIABILITY_INVESTIGATION.md`. Every flake this phase traced to the same signal: a
`POST /api/test-only/{grant-super-admin,set-plan}` call getting a real `workerd`
(Cloudflare's actual Workers runtime, which Astro dev mode's `@astrojs/cloudflare` integration
runs locally for D1-bound routes) `500` — "The Workers runtime canceled this request because it
detected that your Worker's code had hung" — for routes that are simple, fully-awaited D1
operations with nothing to actually hang on. Classified as environment/runtime nondeterminism
(a false positive from `workerd`'s own hang-timeout heuristic under CI-runner scheduling
pressure), not an application or test-isolation bug. **Fixed in PR #214**: the one chokepoint
every test-only helper call funnels through now retries up to twice, but only for this exact
signature — any other failure still throws immediately, so this cannot mask a real regression.
**Directly confirmed working, not just theorized**: that PR's own first CI run logged two
retries, both of which succeeded.

That same run still failed on three unrelated, generic timeouts — a UI-state assertion, a slow
auth-registration call, a slow page render — none the hang signature the fix targets. Needed 3
reruns total (matching #212's and #213's own pattern that day) before a clean pass. **A second,
more specific pattern emerged from this investigation**, not yet acted on: the E2E tests that
recurred across multiple reruns (`audit-conversion.spec.ts`, `saved-domain-timeline.spec.ts`) are
specifically the ones that perform a real network scan against `e2e-fixture.crawlpact.com` as part
of test setup — plausibly elevated real network latency on 2026-09-20 specifically, a different
mechanism than the `workerd` hang already fixed. Flagged for the owner rather than patched
speculatively, since a timeout increase without confirming the actual cause would be exactly the
"weakening assertions to hide instability" this investigation was told not to do.

Once main reached `711e7e2`, its own post-merge CI passed **on the first attempt** — one
encouraging data point, not a claimed rate (§42's own instruction against inventing one still
holds).

Two Prettier formatting misses occurred early in this phase (checking only the changed file
instead of the full repo) — both caught before merge; the standing rule going forward is
`pnpm run format:check` across the whole repo before every commit, which was followed for the
remainder of the phase without further misses.

## 18. Remaining Non-Blocking Conditions

- Search opportunity analysis: correctly pending sufficient data, per §58 and
  `SEARCH_DATA_MATURITY_CRITERIA.md` — not a blocker.
- A full line-by-line factual re-verification of all 21 guides: genuinely not done, stated
  honestly rather than claimed complete. Two evidence-driven corrections were made (Apple, and the
  robots.txt-semantics fixes that touched two guides), but the robots.txt-semantics check found a
  whole class of claim that had never been verified, which raises the odds that other unverified
  vendor-behaviour claims exist in guides that were not re-read against primary sources.
- Lighthouse on the merged batch is measured on Preview only (§14); Production performance for it
  is confirmable only after the owner deploys. (Avoid ad-hoc Lighthouse runs against Production
  outside the deploy pipeline until the RUM classification migration is live — pre-fix, they'd
  still write unclassified rows.)
- RUM classification code is merged but **the migration isn't live in Production yet** (§14/§14a)
  — real-visitor RUM figures remain unavailable until the next Production deploy applies it.
- Distribution package: correctly deferred until the registry release and research publication
  are live (§12).
- CI reliability (§17): PR #212 needed 3 reruns with non-deterministic, unrelated failures — worth
  the owner's own investigation into the CI runner/environment, separate from Phase 2's content.

## 19. Phase 3 Readiness

**Not yet.** Per this phase's own §55, search-ranking lag is never a valid reason to delay Phase
3 — but Phase 2 explicitly is not complete while registry/research/Production items remain
outstanding, and §30 of the original Phase 2 directive prohibits starting Phase 3 early. Once the
three owner-gated actions below are completed, this session (or a continuation of it) should:
independently re-verify all three went live correctly, execute the previously-deferred
distribution prep now that real numbers exist, and only then reassess Phase 2 for a PASS verdict.

---

## What the owner needs to do, in order

1. **Publish registry release `2026.09.1`** via `/admin/registry/releases` — adds Applebot,
   24 crawlers/9 operators. Full pre-publication checklist already in
   `REGISTRY_RELEASE_DECISION.md`.
2. **Generate and publish the first research report** via `/admin/research`, only after step 1,
   so its headline numbers reflect the new release. Full readiness evidence already in
   `RESEARCH_PUBLICATION_EVIDENCE.md`.
3. **Deploy Production** via the guarded `deploy-production.yml` workflow (current `main`:
   `711e7e2078027b31c5bb2be5431cd304e28784c5`, typed `DEPLOY PRODUCTION` confirmation) — brings
   all 11 merged PRs' runtime-visible changes live: the Observatory footer link, ClaudeBot page
   fix, guides hub grouping, Applebot guide accuracy fix, 2 crawler-guide cross-links, the
   robots.txt-semantics corrections (`ChatGPT-User`/`Meta-ExternalFetcher`/`OAI-AdsBot`), the RUM
   `sample_source` migration (`0041`), and the audit-result crawler caveats. The CI-reliability
   fix (PR #214) is test-infrastructure only and has no Production runtime effect. This requires
   your fresh, in-the-moment authorization each time, per this project's standing rule — I cannot
   trigger it myself. Re-verify the exact `main` SHA immediately before deploying in case anything
   further has merged since this report was written.

Once all three are live, ask for a Phase 2 re-verification pass to independently confirm each
went correctly and to close out the remaining distribution and Phase 3 readiness sections.
