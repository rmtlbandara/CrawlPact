# Insight release baseline — Google Preferred Sources (2026-10-02)

A single new governed Insight (the sixth), added to the existing Insights architecture. Not an
Insights Phase 1 reopening: no schema, route, sitemap, navigation, analytics or layout change.

## Repository and production baseline (captured before any content edit)

| Item                           | Value                                                                                                                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `origin/main`                  | `8e370d2` — PR #247 (Phase 1 UI/UX overhaul), latest merged PR                                                                                                                                                     |
| Production                     | Worker version `e8dc5885-c9d0-416a-9642-ccec1a162855`, deployment `111cbb61-7f1e-4bc1-b36b-3877160ff209` (100%), 2026-10-01T22:20:55Z, `deploy-production.yml` run `36932993517` on `8e370d2`                      |
| Production vs `main`           | **Parity** — production serves `8e370d2` = `origin/main`; no unreleased `main` commits to bundle                                                                                                                   |
| Preview                        | Worker `crawlpact-web-preview` version `05d51275-7ae9-48fb-8356-3de6d1caa551` (`8e370d2`, run `36897394757`)                                                                                                       |
| Rollback target (this release) | Worker version `e8dc5885-c9d0-416a-9642-ccec1a162855` (`8e370d2`)                                                                                                                                                  |
| Live sitemap                   | 87 `<loc>` entries; 5 Insight articles + hub                                                                                                                                                                       |
| Live Insights                  | `google-generative-ai-performance-reports`, `bing-ai-performance-intents-topics-citation-share`, `google-vs-bing-ai-search-visibility`, `indexnow-vs-xml-sitemaps`, `robots-txt-noindex-bing-site-scan-case-study` |
| Migrations                     | none expected (content-only release)                                                                                                                                                                               |
| Not bundled                    | local, unpushed commit `bc34164` (Phase 1 UI release record, branch `docs/ui-overhaul-phase1-release-record`) awaits the owner's own push decision; this release branches from `origin/main`                       |

## Research log (all fetched as raw HTML and read on 2026-10-02)

| Source                                                                               | Page date                                   | Used for   |
| ------------------------------------------------------------------------------------ | ------------------------------------------- | ---------- |
| Search Central — Help your readers find your site through preferred sources          | last updated 2026-09-18                     | P1–P5      |
| Search Help 16379181 — Preferred Sources in Google Search                            | undated help article                        | P6         |
| Search Central — Latest documentation updates                                        | entries 30 Jan, 30 Apr, 27 May, 20 Aug 2026 | P2, P5, P7 |
| Keyword — How to select Preferred Sources in Google Search                           | published 2025-08-12                        | P7         |
| Keyword — Preferred Sources now available in all languages                           | published 2026-04-30                        | P7, P8     |
| Keyword — New ways to find your favorite sources and original content in AI Search   | published 2026-05-27                        | P7, P8, P9 |
| Keyword — Personalize the content you see on Search, Discover, and News              | published 2026-08-20                        | P7         |
| Search Central — Optimizing your website for generative AI features on Google Search | last updated 2026-07-10                     | P10        |
| Search Console Help 16908024 — Search generative AI control                          | rolled out to all sites 2026-08-31          | P3         |
| Search Console Help 16984139 — Generative AI performance report (Search)             | rolled out to all sites 2026-08-31          | P13        |
| Search Central — Robots meta tag, data-nosnippet, and X-Robots-Tag specifications    | last updated 2026-03-24                     | P11        |
| Google Crawling Infrastructure — Google's common crawlers                            | last updated 2026-07-14                     | P12        |

Third-party SEO coverage was seen in search results but not used as evidence. One stale snippet
(Preferred Sources "US and India, English only, via Search Labs") does not appear on the current
Search Help page and was discarded. The Keyword posts' "AI-generated summary" blocks were not
quoted — only the article text.

Claim IDs P1–P13 and the intent gate: `docs/seo/INSIGHTS_SEARCH_INTENT_AND_SOURCE_REGISTER.md`
(Gate 6).

## Scope decisions

- **No schema change** — the existing `insights` collection represents every field.
- **No route, sitemap, navigation, analytics or CSP change** — the generic `/insights/[slug]/`
  route, `getCollection("insights")` sitemap entry, hub/homepage listing and generic Insight
  analytics events cover the article automatically.
- **Google's Preferred Source script is not added to CrawlPact.** The article explains the
  standard button, advanced button and deeplink; installing Google's third-party script would need
  its own CSP, consent and performance decision.
- **Indexing**: no Indexing API, no manual Search Console or Bing step. Discovery relies on the
  200/self-canonical page, the single sitemap, hub/homepage/related links, and the existing
  Cloudflare Crawler Hints configuration. Indexing is asynchronous and not guaranteed.
