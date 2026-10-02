# Phase 1 completion report — product-wide UI/UX, trust, SEO and image overhaul

## FINAL VERDICT

`PASS — PHASE 1 COMPLETE / PRODUCTION LIVE`

Live since 2026-10-01T22:20:55Z (deployment `111cbb61-7f1e-4bc1-b36b-3877160ff209`). Two items
are recorded honestly below rather than claimed: one meta description that only the research
correction process may change (RISK-045, narrowed), and the Google button on **Preview**, which
cannot render because Preview's host is not registered on the Google OAuth client (production is
verified).

## Repository

- Starting SHA: `d5c700e` (`main`, clean; production then ran `f140596`).
- Branch: `feat/product-wide-ui-ux-overhaul`; PR #247 (12 commits, squash-merged).
- Final `main` SHA: `8e370d2b46f2eb75a22700bd6cdbfc3580e923e6`, then this docs-only record.
- Working tree: clean.

## Production

- Production SHA `8e370d2`; Worker version `e8dc5885-c9d0-416a-9642-ccec1a162855`; deployment
  `111cbb61-7f1e-4bc1-b36b-3877160ff209`; workflow `deploy-production.yml` run `36932993517`;
  artifact checksum `a51223bf…c2292`.
- Rollback target: Worker `18be8620-27c0-4e81-b050-eb5f7ead527d`.
- Migrations: none (44/44 unchanged).

## Design

Evidence Observatory 2.0 — the existing navy/teal system kept (contrast-tested), extended
additively: paper editorial surface, desktop type steps, site container, the previously undefined
tokens, and the shared `.cp-prose` reading system. Signature patterns: Policy Signal Map, proof
boundary (declared / observed / outside the audit), purpose lanes, Trust Ledger / FactSheet,
provenance header + SRS §10.51 finding cards. Decisions: `DESIGN_SYSTEM_DECISION.md`.

## Navigation / IA

- Public: five entries (Product ▾, AI crawlers, Free tools, Resources ▾, Pricing) on crawlable
  `<details>` menus, grouped drawer, site-map footer.
- App: SRS §10.15 left sidebar (Monitor / Organise / Account / Help) + left drawer.
- Admin: seven groups; Product analytics linked (was orphaned); app + Paddle environment in text.
- No URL, canonical or H1-intent change. Rationale: `INFORMATION_ARCHITECTURE_DECISION.md`.

## Homepage

Rebuilt around the audit form and an inline Policy Signal Map (replacing a 608 KB generic PNG that
mobile also downloaded); computed trust strip; purposes with real registry tokens; proof boundary;
fixture-rendered sample report (the old preview contradicted the fixture); monitoring; agencies and
audiences; tools and signals; trust ledger; all ten SRS §9.17 FAQ questions. No invented metrics,
logos or testimonials; "Most Popular" → "Recommended".

## Public website

Every non-app public page now uses a shared layout (source sweep): `ArticleShell` (guides,
crawlers, platforms, audiences, Insights), `PageIntro` hubs, `TrustPageShell` (company, legal and
method pages with switcher + automatic contents), redesigned tool pages, research publication,
report frames, sign-in, payment handoff and 404.

## Audit / reports

Score beside the purpose impact summary; UTC provenance; readable purpose labels; labelled finding
cards; section navigation; explicit limitations; honest time-based submit progress; report context
bands.

## Customer app

Sidebar shell; Overview built on the portfolio attention queue (same definition as the Agency
workspace — the two previously disagreed) with a first-use state for empty accounts; humanised
labels; UTC timestamps across 51 render sites.

## Super Admin

Regrouped IA, environment text, breadcrumb, denser page header, consistent UTC timestamps. Admin
page bodies otherwise unchanged (already consistent tables and dialogs).

## SEO

- Metadata: 15 descriptions rewritten into 25–160; `seo:rendered:validate` now errors on
  out-of-range descriptions and missing `og:image` files.
- Sitemap 87 URLs, canonical/indexability invariants unchanged; Preview isolation intact.
- Structured data: unchanged types (no `SoftwareApplication` — no honest eligibility).
- Internal links: contextual related links on every editorial template; footer site map.
- GSC (production D1, 16 settled days): 103 impressions / 3 clicks — too small to change intent.
- Bing: no programmatic access in this environment; latest recorded Site Scan 87/0/87 (accepted
  decorative-alt only, RISK-039).
- IndexNow: Cloudflare Crawler Hints `crawlhints_enabled = true` (read live); no second mechanism.

## Images

Deterministic HTML/CSS → Playwright pipeline. Signature `policy-signal-map` (1200×630 png,
1200×675/900/1200 webp, 640 thumbnail), redesigned default/crawlers/guides/tools cards, new
platforms/for/observatory cards, Insight cards re-themed into the same family. All live (200).

## Accessibility

Chromium a11y suite 118–119/119 locally across runs (flakes only) and green in CI; navigation,
sticky-stacking and overflow regression tests added. Decorative `alt=""` kept where correct.

## Responsive

320/360/390/480/640/768/1024/1280/1440/1920 covered by the e2e responsive suite and live sweeps;
no horizontal overflow on 17 production pages × 6 widths.

## Performance

Preview Lighthouse (median of 3): performance 98–100 on all 8 pages, accessibility 100, LCP
1.52–1.93 s versus the production baseline 1.63–2.38 s. Field RUM baseline (desktop LCP mean
399 ms) to be re-read once post-release samples accrue.

## Testing

`pnpm quality` green (unit 1209, integration 465, security 45, every validator, build, rendered
SEO); chromium e2e 192/193 locally (known passkey flake) and green in CI; production smoke 43/43
(in-workflow and independent).

## Risks

- Closed: RISK-041 (editorial typography), RISK-042 (missing OG images) — see `RISK_ARCHIVE.md`.
- Narrowed: RISK-045 — only the research publication summary (216 characters, immutable).
- Recorded: RISK-038 recurrence (main CI attempt 1); Preview Google origin not registered.
- Found and fixed in this phase: undefined z-index utilities (content over sticky headers),
  undefined tokens, preview/fixture contradiction, empty-account "all clear", Overview vs
  Workspace attention mismatch, locale/timezone timestamps, a pre-existing production overflow on
  the research publication.

## Production live verification

Independent smoke 43/43; new-code markers present on 8 templates; OG assets 200; artwork 404;
robots/sitemap/indexability unchanged; origin redirects intact; Google sign-in renders in English
at phone width; sticky headers never covered; Cloudflare reports `e8dc5885` at 100%.
