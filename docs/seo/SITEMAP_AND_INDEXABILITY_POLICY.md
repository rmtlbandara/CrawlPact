# Sitemap and indexability policy (Phase 7 addendum)

`docs/seo/ROUTE_REGISTRY.md` remains the sitewide authoritative route/indexability table; this
document records the Phase 7-specific additions and rules.

## New routes

| Route                                                                                    | Indexable           | Rendering                                                       |
| ---------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------- |
| `/for/agencies`, `/for/publishers`, `/for/saas-and-documentation`, `/for/web-developers` | Yes                 | **SSR** (`prerender = false`), content collection (`verticals`) |
| `/platforms`                                                                             | Yes                 | Prerendered                                                     |
| `/platforms/[slug]` (5 priority, up to 5 extended)                                       | Yes, once published | Prerendered (content collection, `platforms`)                   |

**Why vertical pages are SSR, unlike guides/crawlers**: each vertical page's "pricing guidance"
section reads live pricing via `getPlanCatalog()` (the same Phase 6 single source of truth
`pricing.astro` itself reads) — a prerendered page has no live D1 binding at `astro build` time
(the exact constraint Phase 6 hit and documented for the homepage's pricing teaser; see
`apps/web/src/components/homepage/PricingPreviewSection.astro`'s doc comment). Rather than bake in
a snapshot that can go stale between deploys, vertical pages follow `pricing.astro`'s own
precedent (`export const prerender = false`) so pricing is always current. Platform guides
reference no pricing at all and remain prerendered, matching guides/crawlers exactly.

`apps/web/src/pages/sitemap.xml.ts` gains two new `getCollection()` calls (`verticals`,
`platforms`) alongside the existing `crawlers`/`guides` calls, plus `/platforms` added to
`STATIC_ROUTES` — the same pattern as every prior content-collection addition, so the sitemap can
never silently drift from what's actually published (unchanged mechanism, per
`docs/seo/ROUTE_REGISTRY.md`'s "Sitemap accuracy" section). `getCollection()` works identically
regardless of a given page's own prerender setting — the SSR vertical pages still contribute their
frontmatter to the sitemap exactly like a prerendered collection would.

## Indexability rule for deferred/unpublished platform guides

A `platforms` collection entry only exists in `src/content/platforms/` (and therefore only appears
in `getStaticPaths()`, the sitemap, and the hub page's link list) once it has actually passed
Phase 7's content-quality gate — there is no "draft" state visible in production. A deferred
platform guide (Stage 7D, if applicable) simply has no corresponding Markdown file yet; it cannot
accidentally leak into the sitemap or become indexable, because the file that would make that
possible doesn't exist. This is stricter than a `noindex`/draft-flag mechanism — it structurally
cannot happen.

## `robots.txt`

No change — `/for/` and `/platforms/` are not covered by any existing `Disallow` rule, and don't
need a new one (both are meant to be fully indexable). `apps/web/src/lib/robots-txt.test.ts`'s
existing assertions (no AI-crawler-specific blocks, only the pre-existing path-prefix
`Disallow`s) remain correct and unchanged.

## `lastmod`

Sitemap `lastmod` for each `/for/*`/`/platforms/*` entry uses `updatedDate ?? publishedDate` from
frontmatter — the same pattern `guides`/`crawlers` already use — never the build timestamp. A page
that hasn't been substantively reviewed does not get its `lastmod` bumped on an unrelated deploy.

## Phase 2 closure addendum: published research in the sitemap (2026-09-20)

`/research/<slug>/` is listed once per _published or corrected_ publication (the same set the
article page serves as indexable — withdrawn, draft and in-review are never listed). `/research/`
itself is not listed: it is a one-item index, which this policy's "no thin index pages" rule
excludes until the library is larger. Because those slugs live in D1, `sitemap.xml.ts` is now
server-rendered (`prerender = false`) rather than a build-time file; it previously listed nothing
under `/research`, which post-deploy verification showed to be wrong once the first publication
was published. `apps/web/tests/e2e/research-sitemap.spec.ts` publishes a real publication through
the admin workflow's own library functions and asserts exactly one sitemap entry at an indexable,
self-canonical URL.

## 2026-09-29 addendum: `/audit/` robots correction and the sitemap ⇔ robots ⇔ noindex invariant

**Trigger.** Bing Webmaster Tools Site Scan of `/sitemap.xml` (81 pages): 1 error, "Blocked by
robots.txt", on `https://crawlpact.com/audit/`. Root cause: production `robots.txt` carried
`Disallow: /audit/`, meant for `/audit/<auditId>` result pages. Robots matching is prefix-based, so
the rule also blocked the indexable, sitemap-listed `/audit/` landing page. Evidence:
`docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md`.

**Policy.**

| Route              | Crawlable | Indexable                                                                          | Sitemap |
| ------------------ | --------- | ---------------------------------------------------------------------------------- | ------- |
| `/audit/`          | Yes       | Yes (self-canonical, no meta/header noindex)                                       | Listed  |
| `/audit/<auditId>` | Yes       | **No**: `X-Robots-Tag: noindex, nofollow, noarchive` plus meta `noindex, nofollow` | Never   |

Result pages stay crawlable on purpose. Google documents that a robots-blocked page's `noindex` is
never seen, and the bare URL can still be indexed from links. `noindex`, not robots.txt, is the
deindexing mechanism (the same reasoning as the app-host robots file, ADR-0010). A wildcard
`Allow: /audit/$` exception was rejected because it would keep result pages unobservable.
`/audit/<id>` no longer counts `result_viewed` for self-identifying crawler user agents
(`isCrawlerUserAgent`, `lib/analytics.ts`), so crawl traffic cannot inflate the funnel.

**One classifier.** `isNonIndexablePath` / `isAuditResultPath` (`apps/web/src/lib/route-registry.ts`)
replace the scattered `startsWith` chain in `middleware.ts`. `startsWith("/audit/")` also matched
the landing page. Production escaped only because `/audit/` is served from assets, but under
`astro dev`, or any future middleware path, it stamped `noindex` on the landing page.

**Invariant, enforced three ways.**

- `apps/web/src/lib/indexability-invariant.test.ts` (unit, `pnpm quality`): every route the sitemap
  lists is `allowed` for `*`, `Googlebot` and `bingbot` under the real production robots.txt,
  evaluated by CrawlPact's own RFC 9309 parser (`@crawlpact/robots`), and is never noindex-classified.
  Every private family (`/audit/<id>`, `/shared/`, `/app*`, `/admin*`, `/api/`, `/dev/`, `/sign-in`)
  is classified and absent. Re-adding `Disallow: /audit/` was confirmed to fail it.
- `apps/web/tests/e2e/seo-metadata.spec.ts` (CI `browser-smoke`): walks the **served**
  `/sitemap.xml` and, for every URL, checks all of the following:
  - HTTP 200 with no redirect, and a self-canonical;
  - exactly one H1, a unique title and a unique description;
  - no meta `noindex` and no `X-Robots-Tag: noindex`;
  - no `nocache`/`noarchive`/`nosnippet` on public pages (Bing/Copilot grounding eligibility);
  - robots.txt `allowed` for `*`, Googlebot and bingbot, evaluated against the served robots.txt;
  - the title passes the title rules, images the alt rules, and JSON-LD the structural rules;
  - guides: Article `headline` and `og:title` equal the H1.

  A dedicated test pins the `/audit/` landing-vs-result behaviour end to end.

- `scripts/seo-rendered-validate.ts` (`pnpm quality` and CI after `build`): the same title, alt and
  JSON-LD rules applied to every prerendered page in the build output.

## 2026-09-30 addendum: CrawlPact Insights (`/insights/`)

| Route               | Crawlable | Indexable                           | Sitemap | `lastmod`                                                                                    |
| ------------------- | --------- | ----------------------------------- | ------- | -------------------------------------------------------------------------------------------- |
| `/insights/`        | Yes       | Yes                                 | Listed  | Newest Insight `publishedDate` (the hub's listing changes only when an Insight is published) |
| `/insights/<slug>/` | Yes       | Yes, plus `max-image-preview:large` | Listed  | `updatedDate ?? publishedDate`                                                               |

- **One sitemap.** Insights join the existing `/sitemap.xml`; a separate Insights sitemap is only
  worth adding when volume makes segmented diagnostics useful.
- **No taxonomy URLs.** No category, tag, date, author, pagination, feed, AMP or print variants
  exist; the four categories are editorial labels only.
- **robots.txt unchanged.** `/insights/` matches no `Disallow` prefix; the invariant test covers
  every Insight automatically (collection directory → sitemap route set).
- **`lastmod` precision.** Bing's July 2025 sitemap guidance recommends a full ISO 8601 date and
  time; Google's own example uses a plain date, and the sitemaps protocol accepts one. Editorial
  dates are day-granular, so a date alone is the truthful value; no invented time is added.
- **Discovery.** Crawlable internal links + the sitemap for every engine; IndexNow for
  participating engines through Cloudflare Crawler Hints (zone flag `crawlhints_enabled`, verified
  2026-09-30 — reports first-fetch cache MISSes). No direct IndexNow client and no use of Google's
  Indexing API (restricted to `JobPosting`/`BroadcastEvent` pages).
- **Enforcement.** `indexability-invariant.test.ts` (sitemap route set incl. every Insight),
  `route-registry.test.ts` (`/insights` + `/insights/:slug` one-hop 301s and Static Assets
  aliases), `seo-metadata.spec.ts` (served sitemap walk, now also rejecting `nocache`/`noarchive`/
  `nosnippet` in the `X-Robots-Tag` header), `insights.spec.ts` (hub `lastmod`, exact Insights URL
  count, redirects), `seo-rendered-validate.ts` (per-article rendered checks).

## 2026-10-03 addendum: `/compare/` and a direct IndexNow client

| Route                   | Crawlable | Indexable                           | Sitemap | `lastmod`                                                                  |
| ----------------------- | --------- | ----------------------------------- | ------- | -------------------------------------------------------------------------- |
| `/compare/`             | Yes       | Yes                                 | Listed  | Newest comparison `updatedDate ?? publishedDate`                           |
| `/compare/methodology/` | Yes       | Yes                                 | Listed  | `COMPARE_METHODOLOGY_UPDATED` in `lib/compare.ts` (substantive edits only) |
| `/compare/<slug>/`      | Yes       | Yes, plus `max-image-preview:large` | Listed  | `updatedDate ?? publishedDate`                                             |

- **Still one sitemap.** Seven URLs do not justify a sitemap index; the existing generator was
  extended. Drafts (`draft: true`) are never built; `indexable: false` renders noindex and is never
  listed. No `priority`/`changefreq`, no query variants.
- **No snippet restrictions.** Comparison pages carry no `noarchive`/`nocache`/`nosnippet` or
  `data-nosnippet`; `seo-rendered-validate.ts` fails a compare page that does.
- **IndexNow — direct, manual client added.** `scripts/indexnow-submit.mjs` (`pnpm indexnow:submit`)
  submits an explicit list of changed canonical URLs to `api.indexnow.org` with the public key file
  `apps/web/public/<key>.txt` (served at the site root). It is a dry run unless `--submit` is passed,
  pre-flights the key file and each URL's 200 status and self-canonical, and never resubmits on its
  own. Cloudflare Crawler Hints stays on as the passive path. Submission is a notification, not a
  guarantee of crawling or indexing. Still no Google Indexing API.
- **Enforcement.** `indexability-invariant.test.ts` (every comparison in the sitemap route set),
  `route-registry.test.ts` (`/compare`, `/compare/methodology`, `/compare/:slug` one-hop 301s and
  aliases), `compare.spec.ts` (sitemap membership and dates, redirects), `seo-rendered-validate.ts`
  (per-page rendered checks), `scripts/lib/compare-validate.mjs` (content gate).

## 2026-10-15 addendum: `/monitoring/`, `/for/`, `/research/`, `/llms.txt`

| Route          | Crawlable | Indexable                        | Sitemap                             | `lastmod`                |
| -------------- | --------- | -------------------------------- | ----------------------------------- | ------------------------ |
| `/monitoring/` | Yes       | Yes (SSR, plan limits read live) | Listed                              | none (no editorial date) |
| `/for/`        | Yes       | Yes (prerendered hub)            | Listed                              | none                     |
| `/research/`   | Yes       | Yes once a publication exists    | Listed exactly when it is indexable | newest publication date  |
| `/llms.txt`    | Yes       | n/a (plain text)                 | Not listed                          | —                        |

- `/research` (bare) now 301s to `/research/`: `needsTrailingSlashRedirect` treats the bare path of
  every SSR prefix like its children. `/for` 301s via `public/_redirects`.
- Unknown `/audit/<id>/` returns HTTP 404 (still noindex).
