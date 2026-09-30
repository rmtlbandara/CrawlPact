# CrawlPact Insights, Phase 1: Stage A baseline (2026-09-30)

Recorded **before any code or content change**. Everything below was observed directly on
2026-09-30 unless it says otherwise. The implementation brief this phase follows was reconciled
against repository reality first; conflicts found are listed at the end.

## Repository and deployment state

| Item                   | Value                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| Branch at start        | `main`, clean working tree, identical to `origin/main`                                    |
| `main` HEAD            | `18afe02594210459b3b96794f7d7a8cb7bdf04ac` (PR #240, docs-only)                           |
| Live production commit | `2cb9098` (`Deploy production` run 36595447760, 2026-09-29). `main` is ahead by docs only |
| Live Preview commit    | `18afe02` (`Deploy preview` run 36666530647, 2026-09-30)                                  |
| Working branch         | `feat/insights-phase1`                                                                    |
| Deploy topology        | merge to `main` → CI → Preview (automatic); Production is manual `workflow_dispatch` only |

## Live search surface (production)

- **Sitemap**: `https://crawlpact.com/sitemap.xml` lists **81** URLs: 23 `/crawlers/*`, 22
  `/guides/*`, 6 `/platforms/*`, 6 `/tools/*`, 4 `/for/*`, 3 `/observatory/*`, 1 `/research/*`, and
  16 single pages. No `<priority>`/`<changefreq>`. `lastmod` only on content-collection entries
  (`updatedDate ?? publishedDate`, or `lastVerified` for crawlers).
- **robots.txt (production)**: `User-agent: *`, `Allow: /`, `Disallow: /api/`, `/app`,
  `/sign-in`, `/dev/`, plus the `Sitemap:` line. No AI-crawler block.
- **Preview**: robots.txt `Disallow: /`; every response carries
  `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet`. Search isolation intact.
- **`/insights`, `/insights/`, `/insights/<anything>/`**: 404 on production (nothing exists yet).
- **Headers**: CSP, HSTS (`max-age=63072000; includeSubDomains; preload`) served on static pages;
  prerendered pages are edge-cached (`cf-cache-status: HIT`).
- **Pre-existing defect found**: `/platforms/*` pages reference `og:image`
  `/og/platforms.png` and `/for/*` pages reference `/og/for.png`. Neither file exists; both
  return **404** live. Social previews for those 10 pages have no image. Not caused or fixed by
  this phase's scope by default — recorded in the completion report and `KNOWN_RISKS.md`.

## Architecture relevant to Insights (repository reading)

- **Content collections** (`apps/web/src/content.config.ts`): `crawlers`, `guides`, `verticals`,
  `platforms`. Research lives in D1, not a collection.
- **Canonical/route registry** (`apps/web/src/lib/route-registry.ts`): `PRERENDERED_ROUTES`
  (exact, 301 via `public/_redirects` and the Worker), `PRERENDERED_COLLECTION_PREFIXES`
  (`/crawlers/`, `/guides/`, `/platforms/`), Static Assets alias resolution
  (`/x/index.html`, `/x/index`, `/x.html`), `isNonIndexablePath`. Consumed by `sitemap.xml.ts`,
  `worker.ts`, `route-ownership.ts` (app-host boundary) and three test suites.
- **Production `run_worker_first`** is a selective array: every path runs the Worker first except
  `/_astro/*`, `/branding/*`, `/og/*`, `/favicon.png`, `/og-image.svg`. New social-preview images
  under `/og/` are therefore served asset-first with no Worker cost.
- **Structured data**: one JSON-LD `@graph` in `BaseLayout.astro` (Organization, WebSite,
  `Article` when `ogType="article"`, BreadcrumbList, plus `extraJsonLd`). Article author is
  `{"@type":"Organization","name":"CrawlPact"}`. No `image`/`publisher` on Article today.
- **Title model**: `lib/seo-title.ts` — editorial `title` owns H1/`og:title`/Article `headline`;
  optional hand-written `seoTitle`; `" | CrawlPact"` suffix; 70-character ceiling (Bing),
  review above 65. `scripts/seo-rendered-validate.ts` gates every prerendered page post-build.
- **Indexability invariant**: `lib/indexability-invariant.test.ts` rebuilds the sitemap route
  set from the registry + collection directories and evaluates the real production robots.txt
  with `@crawlpact/robots` for `*`, Googlebot, bingbot. `tests/e2e/seo-metadata.spec.ts` walks the
  served sitemap (200, self-canonical, no noindex/nocache/noarchive/nosnippet, H1, OG, JSON-LD).
- **Navigation**: header has 7 links (Product, Free tools, AI crawlers, Guides, Platforms,
  Pricing, Methodology) plus Sign in and the audit CTA; footer Resources column has Guides,
  Observatory, Methodology, Scoring methodology, Scanner information.
- **Analytics**: first-party `product_events` via `POST /api/analytics/track`
  (`PRODUCT_EVENT_NAMES` allowlist; prohibited property-key pattern; `sampleSource` synthetic
  classification for Lighthouse/headless). `/api/` is robots-disallowed for every user agent, so
  compliant Googlebot/bingbot never send beacons. GA4 and Clarity load only in production, only
  with current-version (v2) consent, only on the `isGaEligibleRoute` allowlist (`/guides/*`,
  `/platforms/*`, `/crawlers/*`, `/for/*`, `/tools/*` and named pages; hubs such as `/guides/`
  are not on it).
- **Corrections**: the live process is `/methodology/#corrections` (`support@crawlpact.com`,
  `TRUST_CONFIG.correctionsContact`). `docs/seo/EDITORIAL_SOURCE_AND_CONTENT_POLICY.md` still
  says no public correction channel exists — stale; see conflicts below.
- **Social images**: `scripts/generate-og-images.mjs` rasterises `scripts/og-image-sources/*.svg`
  with Playwright into committed PNGs under `apps/web/public/og/`.

## Search evidence available

- **Google Search Console** (production D1 `gsc_daily_metrics`, read-only, 2026-09-13 →
  2026-09-27): 91 impressions, 3 clicks sitewide. Top pages: `/crawlers/amazonbot/` (14 impr.),
  `/guides/` (13), `/crawlers/amzn-searchbot/` (8). Top queries are crawler entity names
  (`amazonbot`, `amazon web crawler`) and `crawler registration system`. **No query touches any of
  the five proposed Insight topics** — there is no existing ranking signal an Insight could
  cannibalise.
- **Bing Webmaster Tools** (owner-reported, 2026-09-30,
  `docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md`): Site Scan 81 pages / 0 errors / 81
  warnings (accepted decorative-alt only). No AI Performance data has been recorded in the repo.
- **IndexNow / Crawler Hints**: the zone flag `cache.crawlhints_enabled` is `true` (applied
  2026-09-29T07:49Z, read via the Cloudflare API). Cloudflare's documentation (updated
  2026-08-14) says Crawler Hints reports a cache MISS to IndexNow and skips 4xx/5xx responses.
  Every prerendered page is edge-cached, so a new URL's first fetch is a MISS. No direct IndexNow
  code exists in the repo; none will be added this phase (see the completion report's Bing
  owner actions for the verification step).

## Lighthouse baseline

Production, `lighthouse:check`, median of 3, 2026-09-29 (recorded in the Bing baseline):
performance 99–100, accessibility 100, best practices 92, SEO 100, LCP 1.52–1.61 s, CLS ≈ 0.0001
on `/`, `/pricing/`, `/sample-report/`, `/crawlers/amazonbot/`, `/for/agencies/`,
`/platforms/cloudflare/`. Thresholds in `scripts/lighthouse-check.mjs`: perf 85, a11y 95, BP 85,
SEO 90 (skipped on noindexed Preview), LCP 3000 ms, CLS 0.1.

## Analytics consent state

Consent v2 live since 2026-09-29; `scripts/verify-analytics-consent.mjs https://crawlpact.com`
passed 27/27 (Bing baseline). Unchanged at the start of this phase.

## Official-source re-verification (2026-09-30)

Every time-sensitive claim in the owner's draft articles was re-checked against the first-party
page itself (fetched this session; JS-rendered pages via headless Chromium):

| Claim in the drafts                                                                     | Result                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google announced gen-AI performance reports on 3 June 2026                              | **Confirmed** (blog post dated Wednesday, June 3, 2026)                                                                                                                                                         |
| Rolled out to all websites worldwide on 31 August 2026                                  | **Confirmed**, but it is a note on the blog post ("As of August 31, 2026…"), not a documentation update — wording corrected                                                                                     |
| Search report covers AI Overviews and AI Mode; Discover has its own report              | **Confirmed** (Search Console Help 16984139)                                                                                                                                                                    |
| Metric is impressions; dimensions page/country/device/date; Search Labs excluded        | **Confirmed**; the report has no clicks, CTR, position or query dimension                                                                                                                                       |
| Data remains in the overall performance report                                          | **Confirmed** (blog post)                                                                                                                                                                                       |
| Google: AI features rooted in core ranking/quality systems; no special schema; llms.txt | **Confirmed** (AI optimization guide, updated 2026-07-10)                                                                                                                                                       |
| Google: separate content per query variation "primarily to manipulate rankings"         | **Confirmed**; Google ties it to the scaled-content-abuse spam policy                                                                                                                                           |
| "No required chunking format"                                                           | **Partially** — the guide says you "don't need to write in a specific way just for generative AI search"; "chunking" wording removed                                                                            |
| Bing AI Performance public preview, 10 February 2026                                    | **Confirmed** (post `datePublished` 2026-02-10)                                                                                                                                                                 |
| Intents/Topics/Citation Share/Compare in preview, 16 June 2026                          | **Confirmed** (post `datePublished` 2026-06-16, "preview globally")                                                                                                                                             |
| Citation Share not traffic share / quality score / ranking / competitor list            | **Confirmed**; Microsoft does **not** say "authority score" for Citation Share specifically (it says AI Performance overall does not measure "rankings, authority, performance, or importance") — wording fixed |
| Grounding queries are grouped phrases, not user prompts; data is sampled                | **Confirmed**                                                                                                                                                                                                   |
| Bing: robots.txt controls crawl; NOINDEX keeps a URL out of Bing, Copilot, grounding    | **Confirmed** (Webmaster Guidelines §10)                                                                                                                                                                        |
| Bing: NOSNIPPET/NOCACHE/NOARCHIVE effects                                               | **Corrected**: NOARCHIVE _prevents_ use in Copilot/grounding; NOCACHE limits Copilot to URL/title/snippet; NOSNIPPET/DATA-NOSNIPPET stop captions and may limit citation quality                                |
| IndexNow: 200 = received, not indexed; FAQ pairs IndexNow with sitemaps                 | **Confirmed**; the FAQ also says each engine "makes its own decision about whether to index"                                                                                                                    |
| Google is not an IndexNow participant                                                   | **Confirmed**: `indexnow.org/searchengines.json` lists bing, yandex, seznam, naver, yep, internetarchive, amazonbot                                                                                             |
| Google Indexing API limited to JobPosting / BroadcastEvent in a VideoObject             | **Confirmed** (Indexing API quickstart)                                                                                                                                                                         |
| Google ignores `priority`/`changefreq`; `lastmod` if consistently, verifiably accurate  | **Confirmed** (build-sitemap page)                                                                                                                                                                              |
| Google: robots.txt is not a mechanism to keep a page out of Google; blocked noindex     | **Confirmed** (robots intro; robots meta spec)                                                                                                                                                                  |
| Google: `nosnippet` also prevents use as direct input for AI Overviews and AI Mode      | **Confirmed** (robots meta spec)                                                                                                                                                                                |
| Google Article structured data supports `BlogPosting`; `image` should be representative | **Confirmed**; 16x9/4x3/1x1 examples; Discover recommends ≥1200 px images with `max-image-preview:large`                                                                                                        |

## Pages closest to the five proposed topics

| Proposed Insight                        | Closest existing CrawlPact URL(s)                                                | Overlap                                                                              |
| --------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Google gen-AI performance reports       | `/guides/google-extended-vs-googlebot/`, `/crawlers/googlebot/`, `/methodology/` | None on measurement; those own crawler-control intent                                |
| Bing AI Performance                     | none; **no `/crawlers/bingbot/` page exists**                                    | None                                                                                 |
| Google vs Bing AI visibility            | none                                                                             | None                                                                                 |
| IndexNow vs XML sitemaps                | none (no page mentions IndexNow or Crawler Hints)                                | None                                                                                 |
| robots.txt vs noindex (Bing case study) | `/guides/robots-txt-vs-meta-robots-vs-x-robots-tag/` (evergreen decision guide)  | **Real risk** — a "robots.txt vs noindex" headline competes with that guide's intent |

Decisions for each are recorded in `docs/seo/INSIGHTS_SEARCH_INTENT_AND_SOURCE_REGISTER.md`.

## Conflicts between the brief and repository reality

1. **Bingbot reference link**: the brief suggests linking a Bingbot crawler page; none exists.
   Articles link Bing's own documentation instead. Creating a crawler page is out of this phase's
   scope (registry-governed content).
2. **Article 5 headline**: the brief's "robots.txt vs noindex: …" H1 would compete with the
   existing decision guide. Reframed as a case study (intent gate decision), and the guide gains
   a contextual link to it.
3. **Authorship**: `EDITORIAL_SOURCE_AND_CONTENT_POLICY.md` permits "CrawlPact Editorial Team";
   the brief forbids manufacturing it. Insights use the Organization "CrawlPact" only (the
   stricter rule).
4. **Corrections**: the editorial policy's "no public correction channel" paragraph is stale
   against the live `/methodology/#corrections` process; amended once in this phase.
5. **Thumbnails**: the brief says not to generate decorative hero images; the owner asked for
   strong article thumbnails. Reconciled: one informative, text-bearing diagram card per article
   (the article's core distinction, not decoration), used for `og:image`, `BlogPosting.image`,
   the hub/home cards and a captioned lead figure — see the Insights content standard.
6. **Pre-existing OG 404s** (`/og/platforms.png`, `/og/for.png`): found, not in scope; recorded.
