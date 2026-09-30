# CrawlPact Insights, Phase 1: completion report (2026-09-30)

## 1. Verdict

**CONDITIONAL PASS — LIVE / OWNER ACTIONS REMAIN.** Insights Phase 1 is live in production and
every automated gate passed. What remains is external and owner-only: Google Search Console and
Bing Webmaster Tools inspection (§16–17). Search and AI-visibility outcomes cannot be claimed
until those systems report data.

## 2. Git

| Item          | Value                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------- |
| PR #241       | Insights Phase 1 — squash-merged 2026-09-30T08:00:35Z as `a74112aba10fb4c5c8b6af5381e3f992b36e4df8` |
| PR #242       | hub LCP fix — squash-merged 2026-09-30T09:59:53Z as `dae55a9ae1f47e8aee26930e8a3bb647bb9ae712`      |
| Branches      | `feat/insights-phase1` and `fix/insights-hub-lcp` deleted (remote and local)                        |
| Released main | `dae55a9`, local == `origin/main`, clean                                                            |

## 3. CI

| Commit            | Run           | Result                                                                                                 |
| ----------------- | ------------- | ------------------------------------------------------------------------------------------------------ |
| PR #241 `5f3048b` | `36681619274` | attempt 1 failed (authenticated a11y, RISK-038); attempt 2 **success**                                 |
| main `a74112a`    | `36687058850` | attempt 1 failed (authenticated a11y, RISK-038); attempt 2 **success**                                 |
| PR #242 `9199ad3` | `36693237459` | attempts 1–3 failed (authenticated a11y/e2e, RISK-038; different set each time); attempt 4 **success** |
| main `dae55a9`    | `36699657937` | attempt 1 **success**                                                                                  |

The deterministic quality job (format, lint, typecheck, 1128 unit, 465 integration, 45 security,
validators, build, rendered SEO) passed on every attempt. Every failure was an authenticated-route
browser test; no test was changed to get a green run. The recurrence is recorded under RISK-038.

## 4. Preview

- **`a74112a`** — Preview run `36689860666`: deploy, smoke and Lighthouse budget passed. It
  surfaced the only release finding: `/insights/` LCP median **2.42 s** (runs 2.35/2.45/2.42 s)
  against ~1.45 s for every other archetype. Lighthouse identified the first card's 55 KB thumbnail
  as the LCP element, downloading in parallel with two other eager thumbnails. Fixed by PR #242.
- **`dae55a9`** — Preview run `36700600074`, Worker `07993fad-c8ae-44f4-af1a-4940dc2f103d`:
  deploy, bindings, smoke and Lighthouse all passed; hub LCP **1.69 s**.
- Six URLs: 200, one H1, unique titles/descriptions, one `BlogPosting` per article, 3 image
  variants each (200, `image/webp`), `og:image` 200, breadcrumbs "Insights > title", 19/19 bare and
  Static Assets alias requests → single 301 to the canonical.
- **Search isolation intact**: `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` on every
  Insights response, robots.txt `Disallow: /`. Preview canonicals and sitemap use the Preview
  origin, exactly as every pre-existing Preview page does (protected by the two signals above).
- `insights.spec.ts` 8/8 against Preview; a11y 39/40 public routes (the one failure needs a
  test-only endpoint that Preview deliberately doesn't expose); 70 page-width checks from 320 to
  1920 px with 0 overflow, 0 broken images, 0 console errors; `verify-analytics-consent.mjs
--expect-disabled` 5/5; security headers identical across static, SSR, guide and Insights pages.

## 5. Production

| Item            | Value                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------ |
| Workflow        | `deploy-production.yml` run `36703144111`, dispatched 2026-09-30T10:33:24Z                 |
| Commit          | `dae55a9ae1f47e8aee26930e8a3bb647bb9ae712`                                                 |
| Worker version  | `1f70fee1-3a4b-401b-85e8-962e82cc6908` (deployment `ed5ab48a-f8c4-47da-8a72-a83d48cda35c`) |
| Gates           | commit-in-main, CI-for-commit, full quality re-run, env contract, bindings — all passed    |
| D1              | "No migrations to apply!" (production at 44/44)                                            |
| Smoke           | 43/43                                                                                      |
| Artifact        | checksum `143737ea10dc1ee90509ff9ef548fedce5795c16fc34ce6b24aa467d73a7484c`, 358 files     |
| Rollback target | Worker `da93ea29-7e68-4ae7-ab7b-21872f1fa845` (commit `2cb9098`, deployed 2026-09-29)      |

## 6. Live URLs

- https://crawlpact.com/insights/
- https://crawlpact.com/insights/google-generative-ai-performance-reports/
- https://crawlpact.com/insights/bing-ai-performance-intents-topics-citation-share/
- https://crawlpact.com/insights/google-vs-bing-ai-search-visibility/
- https://crawlpact.com/insights/indexnow-vs-xml-sitemaps/
- https://crawlpact.com/insights/robots-txt-noindex-bing-site-scan-case-study/

## 7. Sitemap

81 URLs before → **87** after (+6: the hub and five articles), every Insights `lastmod`
`2026-09-30` (the hub's = newest `publishedDate`). No duplicate `<loc>`, no `priority`/`changefreq`,
no Preview host, no private route; `/audit/` still listed, no `/audit/<id>`. The existing
sitemap-wide e2e walk (`seo-metadata.spec.ts`) passed against production: all 87 URLs 200 without
redirect, self-canonical, one H1, unique title/description, no noindex/nocache/noarchive/nosnippet
in meta or header, robots-allowed for `*`, Googlebot and bingbot; the `/audit/` landing-vs-result
test also passed.

## 8. Robots and indexability (production)

| URL                                                            | HTTP | Canonical | Meta robots               | X-Robots-Tag | `*`     | Googlebot | bingbot |
| -------------------------------------------------------------- | ---- | --------- | ------------------------- | ------------ | ------- | --------- | ------- |
| `/insights/`                                                   | 200  | self      | none                      | none         | allowed | allowed   | allowed |
| `/insights/google-generative-ai-performance-reports/`          | 200  | self      | `max-image-preview:large` | none         | allowed | allowed   | allowed |
| `/insights/bing-ai-performance-intents-topics-citation-share/` | 200  | self      | `max-image-preview:large` | none         | allowed | allowed   | allowed |
| `/insights/google-vs-bing-ai-search-visibility/`               | 200  | self      | `max-image-preview:large` | none         | allowed | allowed   | allowed |
| `/insights/indexnow-vs-xml-sitemaps/`                          | 200  | self      | `max-image-preview:large` | none         | allowed | allowed   | allowed |
| `/insights/robots-txt-noindex-bing-site-scan-case-study/`      | 200  | self      | `max-image-preview:large` | none         | allowed | allowed   | allowed |

Production robots.txt is unchanged (`Disallow: /api/`, `/app`, `/sign-in`, `/dev/`; no `/audit/`
rule).

## 9. Structured data (production, rendered)

Each article: exactly one `BlogPosting`; `headline` = H1 = `og:title`; `datePublished` and
`dateModified` `2026-09-30` (= frontmatter); `author` and `publisher` = Organization "CrawlPact"
(with `url`); `mainEntityOfPage` = canonical; `image` = 16x9, 4x3 and 1x1 cards (all 200);
`BreadcrumbList` Insights → title, matching the visible breadcrumb. An existing guide
(`/guides/google-extended-vs-googlebot/`) still carries a plain `Article` with its original
property set (only its `dateModified` moved, for the intended contextual update).

## 10. Performance (Lighthouse, devtools throttling, median of 3)

**Preview (CI runner, Preview SEO skipped by design — noindex):**

| Page                              | `a74112a` perf / LCP | `dae55a9` perf / LCP | A11y | BP     | CLS    |
| --------------------------------- | -------------------- | -------------------- | ---- | ------ | ------ |
| `/insights/`                      | 97 / 2.42 s          | 99 / **1.69 s**      | 100  | 100    | 0.0001 |
| `/insights/robots-txt-noindex-…/` | 99 / 1.67 s          | 99 / 1.66 s          | 100  | 100    | 0.0001 |
| six existing archetypes           | 99–100 / 1.38–1.62 s | 99–100 / 1.37–1.63 s | 100  | 96–100 | 0.0001 |

**Production (`lighthouse:check https://crawlpact.com`, run from the release workstation after the
deploy; all pages passed their budgets):**

| Page                                                      | Perf | A11y | BP  | SEO | LCP    | CLS    | Runs (perf·LCP)                   |
| --------------------------------------------------------- | ---- | ---- | --- | --- | ------ | ------ | --------------------------------- |
| `/`                                                       | 98   | 100  | 96  | 100 | 1.83 s | 0.0001 | 99·1618ms / 98·1825ms / 97·2090ms |
| `/pricing/`                                               | 99   | 100  | 100 | 100 | 1.72 s | 0.0001 | 99·1720ms / 99·1579ms / 98·1954ms |
| `/sample-report/`                                         | 99   | 100  | 96  | 100 | 1.81 s | 0.0001 | 99·1813ms / 94·2537ms / 99·1694ms |
| `/crawlers/amazonbot/`                                    | 98   | 100  | 100 | 100 | 2.05 s | 0.0001 | 98·2050ms / 99·1583ms / 94·2478ms |
| `/for/agencies/`                                          | 96   | 100  | 100 | 100 | 2.32 s | 0.0001 | 95·2370ms / 99·1772ms / 96·2325ms |
| `/platforms/cloudflare/`                                  | 99   | 100  | 100 | 100 | 1.69 s | 0.0001 | 99·1821ms / 98·1694ms / 99·1678ms |
| `/insights/`                                              | 98   | 100  | 100 | 100 | 1.90 s | 0.0001 | 96·2270ms / 98·1899ms / 99·1819ms |
| `/insights/robots-txt-noindex-bing-site-scan-case-study/` | 98   | 100  | 100 | 100 | 1.93 s | 0.0001 | 98·2020ms / 99·1724ms / 98·1926ms |

The production run's absolute LCPs are higher than the 2026-09-29 CI-runner baseline on _every_
page (e.g. `/` 1.83 s vs 1.54 s) because it ran from a workstation network, not a CI runner; the
comparison that matters is within the run, where both Insights templates sit inside the existing
pages' range. SEO 100 on both Insights pages in production.

## 11. Accessibility

CI a11y suite (axe, WCAG 2.2 AA) covers `/insights`, the case study and Google vs Bing article —
passing in every CI run and against Preview. Tables are real `<table>` elements inside focusable,
labelled scroll regions; one H1, H2/H3 order, `<time datetime>`, descriptive link text, no nested
card links (only the title is a link), informative `alt` on every Insights image.

## 12. Analytics and consent (production)

- `verify-analytics-consent.mjs https://crawlpact.com`: **27/27**.
- Insights-specific real-browser check on `/insights/google-generative-ai-performance-reports/`:
  **13/13** — no GA/Clarity request or cookie before consent; exactly one GA and one Clarity loader
  after Accept, collect requests sent; one of each on a second, server-rendered Insight; revoke
  reloads, clears `_ga`/`_clck`/`_clsk`, and loads nothing; **0 CSP violations**.
- First-party events: production D1 recorded `insight_viewed` with only `insight_id` and
  `category`, classified `synthetic` (the verification browsers were headless) — the Phase 3
  classifier applies to Insights beacons as designed.

## 13. Security regression

The header set (CSP, HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy,
X-Content-Type-Options) is byte-identical on `/`, `/pricing/`, a guide, a crawler page, `/audit/`,
`/insights/` and an Insight. App host: `/` and `/sign-in` 200; `app.crawlpact.com/insights/` → 308
to `https://crawlpact.com/insights/`; apex `/sign-in` → 308 to the app host. Production smoke 43/43.

## 14. Internal linking (production)

Hub → all five articles; homepage "Latest Insights" → three newest + "View all Insights"; footer
Resources → Insights; `/guides/google-extended-vs-googlebot/` → Article 1;
`/guides/robots-txt-vs-meta-robots-vs-x-robots-tag/` → Article 5; each article → curated related
Insights/guides/crawlers/platforms; primary header unchanged.

## 15. Risks

RISK-038 recurred (recorded). RISK-041 open (Insights themselves verified readable), RISK-042 open
(not referenced by Insights), RISK-043 monitoring (next re-read by 2026-12-29), RISK-044 open.
None closed by deploying.

## 16. Google Search Console — owner actions (not performed; no GSC access in this session)

1. URL Inspection → **Test live URL** → confirm "URL is available to Google" and indexable →
   **Request indexing**, for these four only:
   `https://crawlpact.com/insights/`,
   `https://crawlpact.com/insights/google-generative-ai-performance-reports/`,
   `https://crawlpact.com/insights/bing-ai-performance-intents-topics-citation-share/`,
   `https://crawlpact.com/insights/robots-txt-noindex-bing-site-scan-case-study/`.
   Let normal crawling discover the other two and the two updated guides.
2. Sitemaps → confirm `https://crawlpact.com/sitemap.xml` shows Success and, after its next read,
   87 discovered URLs. Do not submit a separate Insights sitemap.
3. Over the following weeks: Pages report (indexing), Performance (impressions, clicks, CTR,
   queries per Insight), and — once data exists — the generative AI performance report (pages,
   countries, devices). No success claim from the first days' data.

## 17. Bing Webmaster Tools — owner actions (not performed; no Bing access in this session)

1. URL Inspection on `/insights/`, the Bing AI Performance article, the IndexNow article and the
   case study: confirm crawlable, indexable and canonical; request indexing if offered.
2. Sitemaps → confirm `sitemap.xml` processed with the new count.
3. Re-run **Site Scan** on the sitemap. Expect 87 pages and no new error category; the
   decorative-`alt=""` warning (RISK-039, accepted) will now cover 87 pages.
4. IndexNow → check the submitted-URLs view for `/insights/` URLs from Cloudflare (Crawler Hints).
5. Later: AI Performance (citations, cited pages, grounding queries, and the preview Intents,
   Topics, Citation Share, Compare) — observational only.

## 18. IndexNow and Crawler Hints

Zone flag `crawlhints_enabled` = `true` (unchanged since 2026-09-29, re-read 2026-09-30 after the
deploy). No second IndexNow client, no key, no manual submission, no use of Google's Indexing API.
Whether Cloudflare has reported the new URLs is visible only in Bing Webmaster Tools (§17 step 4).

## 19. Rollback

Redeploy Worker version `da93ea29-7e68-4ae7-ab7b-21872f1fa845` (commit `2cb9098`) — e.g. Cloudflare
dashboard → Workers → crawlpact-web → Deployments → roll back to that version, or revert `dae55a9`
and `a74112a` on `main` and run `deploy-production.yml`. No data, schema or configuration change
needs undoing. If Insights URLs are later withdrawn after indexing, return 404/410 (or a 301 to the
canonical owner) and remove them from the sitemap.

## 20. Next recommended step

Complete §16–17, then leave the section alone for several weeks and read the data. Before any
Phase 2 content: fix RISK-041 (shared reading styles) and RISK-042 (missing OG images), and update
the Google-Extended registry record (RISK-044).
