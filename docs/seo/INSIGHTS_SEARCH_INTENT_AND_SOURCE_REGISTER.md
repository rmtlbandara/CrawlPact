# Insights search-intent ownership and source register

**Level 2 document.** Introduced by Insights Phase 1 (2026-09-30). The authoritative record of
which search intent each `/insights/*` URL owns, why no existing CrawlPact URL already owns it, and
which first-party source backs each material claim. Required before any Insight is committed to
`main` (`docs/content/INSIGHTS_CONTENT_STANDARD.md`, publication gate step 1 and 3). Family-level
ownership (crawlers / guides / platforms / research / insights) is in
`docs/seo/SEARCH_INTENT_AND_PAGE_MAP.md`.

Search-evidence context at the gate: production Search Console data (2026-09-13 → 2026-09-27, 91
impressions sitewide) shows no query touching any of these topics, and no Bing AI Performance
data is recorded — so no existing ranking signal is at risk from any launch article. Every source
below was fetched and read on 2026-09-30 (JavaScript-rendered pages via headless Chromium); the
full verification log is in `docs/baseline/2026-09-30-insights-phase1/BASELINE.md`.

## Gate records (launch set)

### 1. `/insights/google-generative-ai-performance-reports/`

| Field                  | Record                                                                                                                                                                                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1                     | Google Generative AI Performance Reports Are Global: What Site Owners Can Learn                                                                                                                                                                                                         |
| Search title           | Google AI Search Reports: What Site Owners Can Learn \| CrawlPact (63 chars)                                                                                                                                                                                                            |
| Primary intent         | Understand Search Console's generative AI performance report — what it measures, what it can't tell you, how to use it                                                                                                                                                                  |
| Entities               | Google Search Console, AI Overviews, AI Mode, generative AI performance report, Search generative AI control, Google-Extended, Googlebot                                                                                                                                                |
| Nearest CrawlPact URLs | `/guides/google-extended-vs-googlebot/` (crawler-token decision), `/crawlers/googlebot/`, `/crawlers/google-extended/` (identity), `/methodology/`                                                                                                                                      |
| Why they don't own it  | All describe what a site _declares to Google's crawlers_; none covers Google's _measurement_ of AI visibility or the new Search Console control                                                                                                                                         |
| Information gain       | Source reconciliation (announcement note vs help page), the three-lever table (Googlebot / Google-Extended / Search generative AI control) linked to the report as a before-and-after instrument, chart-vs-table aggregation pitfall, measurement workflow, explicit CrawlPact boundary |
| Decision               | **PUBLISH NEW URL**; also **UPDATE EXISTING URL** — the Google-Extended guide gained a short "third lever" section linking here (updatedDate 2026-09-30)                                                                                                                                |

### 2. `/insights/bing-ai-performance-intents-topics-citation-share/`

| Field                  | Record                                                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1                     | Bing AI Performance: Intents, Topics, Citation Share and Compare Explained                                                                                                                                    |
| Search title           | Bing AI Performance: Intents, Topics & Citation Share \| CrawlPact (64 chars)                                                                                                                                 |
| Primary intent         | Understand Bing Webmaster Tools AI Performance and its preview metrics without misreading them                                                                                                                |
| Entities               | Bing Webmaster Tools, Microsoft Copilot, citations, grounding queries, Intents, Topics, Citation Share, Compare, NOINDEX/NOSNIPPET/NOCACHE/NOARCHIVE                                                          |
| Nearest CrawlPact URLs | none on Bing measurement; `/guides/robots-txt-vs-meta-robots-vs-x-robots-tag/` for directives. **No `/crawlers/bingbot/` page exists**                                                                        |
| Why they don't own it  | No CrawlPact page covers Bing's AI reporting                                                                                                                                                                  |
| Information gain       | Interpretation table (signal → useful question → what not to conclude), sampling/filter-order caveat, directive effects on grounding stated precisely, workflow; no "authority score" claim Bing doesn't make |
| Decision               | **PUBLISH NEW URL**                                                                                                                                                                                           |

### 3. `/insights/google-vs-bing-ai-search-visibility/`

| Field                  | Record                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| H1                     | Google vs Bing AI Search Visibility: Same SEO Foundation, Different Measurement                                                                        |
| Search title           | Google vs Bing AI Search Visibility: What Differs \| CrawlPact (61 chars)                                                                              |
| Primary intent         | Compare the two first-party AI-visibility systems without treating their metrics as equivalent                                                         |
| Entities               | Google Search Console, Bing Webmaster Tools, impressions, citations, IndexNow, Indexing API                                                            |
| Nearest CrawlPact URLs | Articles 1 and 2 (single-engine explanations)                                                                                                          |
| Why they don't own it  | 1 and 2 each explain one system; neither answers "how do I track both, and why can't I merge them"                                                     |
| Information gain       | Verified side-by-side table (as of 2026-09-30), three-layer measurement model (eligibility / visibility / business impact), monthly dual-engine review |
| Decision               | **PUBLISH NEW URL** — links to 1 and 2 rather than repeating them; no duplicated introductions                                                         |

### 4. `/insights/indexnow-vs-xml-sitemaps/`

| Field                  | Record                                                                                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1                     | IndexNow vs XML Sitemaps: What Each One Does for Search Discovery                                                                                                                                   |
| Search title           | IndexNow vs XML Sitemaps: What Each One Does \| CrawlPact (56 chars)                                                                                                                                |
| Primary intent         | Understand inventory (sitemap) vs notification (IndexNow), which engines use each, and where Google's Indexing API fits                                                                             |
| Entities               | XML sitemap, `lastmod`, IndexNow, Bing, Yandex, Seznam, Naver, Yep, Google Indexing API, Cloudflare Crawler Hints                                                                                   |
| Nearest CrawlPact URLs | `/guides/robots-txt-syntax-basics/` (covers the `Sitemap:` directive only); no page mentions IndexNow or Crawler Hints                                                                              |
| Why they don't own it  | No existing page covers discovery notification or sitemap freshness                                                                                                                                 |
| Information gain       | Participant list from `searchengines.json` (Google absent), Google-vs-Bing `lastmod` format nuance, decision table, publish/update/delete workflow, CrawlPact's own verified Crawler Hints decision |
| Decision               | **PUBLISH NEW URL**                                                                                                                                                                                 |

### 5. `/insights/robots-txt-noindex-bing-site-scan-case-study/`

| Field                  | Record                                                                                                                                                                                                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1                     | robots.txt and noindex in Practice: A CrawlPact Bing Site Scan Case Study                                                                                                                                                                                               |
| Search title           | robots.txt and noindex: A Bing Site Scan Case Study \| CrawlPact (63 chars)                                                                                                                                                                                             |
| Primary intent         | A real, first-party example of a robots.txt/noindex conflict: symptoms, root cause, fix, regression guard                                                                                                                                                               |
| Entities               | robots.txt prefix matching, noindex, X-Robots-Tag, sitemap, Bing Site Scan, Googlebot, bingbot                                                                                                                                                                          |
| Nearest CrawlPact URLs | `/guides/robots-txt-vs-meta-robots-vs-x-robots-tag/` — **real overlap risk**: it owns the evergreen "which mechanism" decision intent                                                                                                                                   |
| Why it doesn't own it  | The guide is a generic decision aid; it has no incident, timeline, rejected alternative (`Allow: /audit/$`) or regression-test design                                                                                                                                   |
| Information gain       | Original first-party evidence (Bing before/after counts, owner-verified), the second copy of the bug in application code, the rejected narrower-block alternative, the two-class test design                                                                            |
| Decision               | **PUBLISH NEW URL, re-framed** — the brief's "robots.txt vs noindex: …" headline and slug were changed to lead with the case study so the page doesn't compete for the guide's comparison intent; the guide links here as a real-world example (updatedDate 2026-09-30) |

Sanitisation: no audit IDs, customer domains, tokens, Worker IDs, account data or internal URLs;
first-party sources are the public, current `robots.txt` and `sitemap.xml`.

## Rejected or deferred

| Proposal                                                    | Decision | Reason                                                                                        |
| ----------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------- |
| A `/crawlers/bingbot/` reference to support Article 2       | DEFER    | Registry-governed content (source-verification process); out of this phase's scope            |
| Crawler comparisons, "block AI training", robots.txt syntax | REJECT   | Owned by existing guides (`docs/content/INSIGHTS_CONTENT_STANDARD.md`, "Rejected by default") |

## Claim register (material, time-sensitive claims)

| #   | Claim                                                                                                        | Article(s) | Source (all fetched 2026-09-30)                                                       |
| --- | ------------------------------------------------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------- |
| G1  | Gen-AI performance reports announced 3 June 2026, subset of sites; rolled out worldwide as of 31 August 2026 | 1, 3       | Search Central Blog post (dated 3 June 2026, with note); Search Console Help 16984139 |
| G2  | Search report covers AI Overviews and AI Mode; Discover separate; Search Labs excluded                       | 1, 3       | Search Console Help 16984139                                                          |
| G3  | Metric = impressions; dimensions page/country/device/date; search-type filter; export; no query dimension    | 1, 3       | Search Console Help 16984139                                                          |
| G4  | Chart aggregated by property, table by page; newest data preliminary; data from Web search type              | 1, 3       | Search Console Help 16984139                                                          |
| G5  | Search generative AI control: include/exclude AI Overviews, AI Mode, Discover gen-AI; not a ranking signal   | 1, guide   | Search Console Help 16908024                                                          |
| G6  | Google-Extended governs Gemini training and grounding in Gemini Apps / Vertex AI; not Search inclusion       | 1, guide   | Google common crawlers documentation                                                  |
| G7  | SEO remains relevant; no special schema; no need to write specially or "chunk"; llms.txt ignored by Search   | 1          | Google AI optimization guide (updated 2026-07-10)                                     |
| G8  | Per-variation/fan-out content "primarily to manipulate rankings or generative AI responses" = scaled abuse   | 1, 3       | Google AI optimization guide                                                          |
| G9  | Query fan-out definition                                                                                     | 1, 3       | Google AI optimization guide                                                          |
| G10 | Indexing API only for JobPosting / BroadcastEvent in a VideoObject                                           | 3, 4       | Indexing API quickstart                                                               |
| G11 | `lastmod` used if consistently, verifiably accurate; significant-update rule; priority/changefreq ignored    | 4          | Build and submit a sitemap                                                            |
| G12 | robots.txt not a mechanism to keep a page out of Google; blocked page's noindex never seen                   | 5          | Introduction to robots.txt; Block Search indexing with noindex                        |
| G13 | `nosnippet` also prevents use as direct input for AI Overviews and AI Mode                                   | 5          | Robots meta tag specification                                                         |
| B1  | AI Performance public preview 10 February 2026; four preview capabilities 16 June 2026, global               | 2, 3       | Bing Webmaster Blog (2026-02-10); Bing Search Blog (2026-06-16)                       |
| B2  | Surfaces: Copilot, AI-generated summaries in Bing, partner integrations; metric definitions                  | 2, 3       | Bing AI Performance help                                                              |
| B3  | Grounding queries grouped, not prompts; sampled; totals differ between views; sparse data ≠ penalty          | 2          | Bing AI Performance help                                                              |
| B4  | Intent list and classifier caveat; Topics clustering; Citation Share definition and what it is not; Compare  | 2, 3       | Bing AI Performance help (FAQ); Bing Search Blog (2026-06-16)                         |
| B5  | Report reflects index-eligible content; Bing respects robots.txt and other controls                          | 2          | Bing AI Performance help                                                              |
| B6  | robots.txt controls crawl not indexing; NOINDEX/NOSNIPPET/NOCACHE/NOARCHIVE effects on Copilot/grounding     | 2, 5       | Bing Webmaster Guidelines §10                                                         |
| B7  | Same crawling/indexing/ranking foundation for Bing and Copilot; discovery via IndexNow, sitemaps, links      | 3          | Bing Webmaster Guidelines §1–2                                                        |
| B8  | Bing ignores changefreq/priority; `lastmod` a key signal; recommends ISO 8601 date and time                  | 4          | Bing Webmaster Blog (2025-07-31)                                                      |
| I1  | 200 = received only; 202 = key validation pending; each engine decides; counts toward crawl quota            | 4          | IndexNow documentation and FAQ                                                        |
| I2  | Participants: Bing, Yandex, Seznam, Naver, Yep, Internet Archive, Amazonbot — not Google                     | 4          | `indexnow.org/searchengines.json`                                                     |
| C1  | Crawler Hints reports cache MISS to IndexNow; not "status code greater than 4xx"; enabled on crawlpact.com   | 4          | Cloudflare Crawler Hints docs (updated 2026-08-14); zone flag read via Cloudflare API |
| F1  | Bing Site Scan 81 / 1 / 97 → 81 / 0 / 81; robots tester Allowed; URL Inspection indexable; fix 29 Sep 2026   | 5          | `docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md` (owner-reported results)      |
