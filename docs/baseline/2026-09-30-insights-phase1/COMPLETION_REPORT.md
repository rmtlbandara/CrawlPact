# CrawlPact Insights, Phase 1: completion report (2026-09-30)

## 1. Verdict

**PASS — CRAWLPACT INSIGHTS PHASE 1 LIVE.** Updated 2026-09-30 after the owner completed the
external actions (§16–18). The original verdict was "CONDITIONAL PASS — LIVE / OWNER ACTIONS
REMAIN", issued while those actions were outstanding.

- **Completed**: every automated release gate; Google Search Console inspection and indexing
  requests; Bing Webmaster Tools inspection, indexing requests, sitemap resubmission and a fresh
  Site Scan.
- **Accepted warning**: Bing Site Scan's "Alt attribute for images is missing" on 87/87 pages — the
  intentional decorative `alt=""` BrandMark (RISK-039). Unchanged by design.
- **Follow-up**: Bing Live URL inspection flagged every Insights meta description as too long.
  They were remediated in PR #244 (§21), which is deployed to production (Worker `18be8620`).
- **Pending external observation (not a defect)**: Google Search Console last read the sitemap on
  2026-09-25, before the release, so it still reports 81 discovered URLs; production serves 87.
  Bing's IndexNow page showed onboarding only, so there is no submission-history evidence (§18).
  Search and AI-visibility outcomes cannot be claimed until those systems report data.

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

## 16. Google Search Console — owner actions (completed by the owner, 2026-09-30)

Reported by the owner from their own account; this session has no Search Console access.

| URL                                                                                 | Live test                  | Indexable | Enhancements     | Indexing requested |
| ----------------------------------------------------------------------------------- | -------------------------- | --------- | ---------------- | ------------------ |
| `https://crawlpact.com/insights/`                                                   | URL is available to Google | Yes       | —                | Yes                |
| `https://crawlpact.com/insights/google-generative-ai-performance-reports/`          | Passed                     | Yes       | Breadcrumb valid | Yes                |
| `https://crawlpact.com/insights/bing-ai-performance-intents-topics-citation-share/` | Passed                     | Yes       | Breadcrumb valid | Yes                |
| `https://crawlpact.com/insights/robots-txt-noindex-bing-site-scan-case-study/`      | Passed                     | Yes       | Breadcrumb valid | Yes                |

- **Sitemap**: `sitemap.xml` status Success. Search Console still shows 81 discovered URLs, with
  the last read on 2026-09-25, before this release. The live sitemap serves 87, verified in
  production (§7). That count is stale, not a defect, and needs no action: no separate Insights
  sitemap and no resubmission for its own sake. Check that the count reaches 87 after Google's
  next read.
- **Ongoing**: Pages report (indexing), Performance (impressions, clicks, CTR, queries per
  Insight) and, once data exists, the generative AI performance report. No success claim from early
  data.

## 17. Bing Webmaster Tools — owner actions (completed by the owner, 2026-09-30)

Reported by the owner from their own account; this session has no Bing Webmaster Tools access.

| URL                                                            | Live URL                   | Indexing requested |
| -------------------------------------------------------------- | -------------------------- | ------------------ |
| `/insights/`                                                   | URL can be indexed by Bing | Yes                |
| `/insights/bing-ai-performance-intents-topics-citation-share/` | Passed                     | Yes                |
| `/insights/indexnow-vs-xml-sitemaps/`                          | Passed                     | Yes (successful)   |
| `/insights/robots-txt-noindex-bing-site-scan-case-study/`      | Passed                     | Yes                |

- **Sitemap**: the existing `sitemap.xml` was resubmitted. No separate Insights sitemap exists.
- **Site Scan** "CrawlPact SEO Audit - Insights Phase 1 - Sep 2026" (scope: `sitemap.xml`,
  completed): **87 pages, 0 errors, 87 warnings**. The only category is "Alt attribute for images
  is missing", on 87/87 pages. That is the same accepted scanner reading of the intentional
  decorative `alt=""` (RISK-039). This release's rendered validation found 0 images with the `alt`
  attribute actually missing. No change was made, and none should be made to silence it.

| Bing Site Scan | 2026-09-29 (before remediation) | 2026-09-30 (Bing/Clarity release) | 2026-09-30 (Insights Phase 1) |
| -------------- | ------------------------------- | --------------------------------- | ----------------------------- |
| Pages          | 81                              | 81                                | **87**                        |
| Errors         | 1                               | 0                                 | **0**                         |
| Warnings       | 97                              | 81 (decorative alt only)          | **87** (decorative alt only)  |

- **New finding**: Live URL inspection reported "Meta Description too long or too short". Bing's
  UI gives 25–160 characters as the range, and every Insights description was 177–219. The fix is
  in §21.
- **Later**: AI Performance (citations, cited pages, grounding queries; the preview Intents, Topics,
  Citation Share and Compare). Observational only.

## 18. IndexNow and Crawler Hints

Zone flag `crawlhints_enabled` = `true` (unchanged since 2026-09-29; re-read 2026-09-30 after the
deploy). Nothing else was added: no second IndexNow client, no key, no manual submission, and no use
of Google's Indexing API.

**Owner observation (2026-09-30):** Bing Webmaster Tools' IndexNow menu showed the generic "Get
Started" onboarding page, not a submission history. So there is **no evidence either way** that
Cloudflare's Crawler Hints notifications for the new URLs reached Bing; this report does not claim
they did. The mechanism stays as designed. Bing discovery is otherwise covered by the resubmitted
sitemap, crawlable internal links and the four manual indexing requests (§17).

## 19. Rollback

Redeploy Worker version `da93ea29-7e68-4ae7-ab7b-21872f1fa845` (commit `2cb9098`) — e.g. Cloudflare
dashboard → Workers → crawlpact-web → Deployments → roll back to that version, or revert `dae55a9`
and `a74112a` on `main` and run `deploy-production.yml`. No data, schema or configuration change
needs undoing. If Insights URLs are later withdrawn after indexing, return 404/410 (or a 301 to the
canonical owner) and remove them from the sitemap.

## 20. Next recommended step

Deploy the §21 follow-up, then leave the section alone for several weeks and read the data. Before
any Phase 2 content: fix RISK-041 (shared reading styles), RISK-042 (missing OG images) and
RISK-045 (16 other pages with over-long descriptions), and update the Google-Extended registry
record (RISK-044).

## 21. Follow-up: Insights meta descriptions (PR #244)

Found through Bing Live URL inspection ("Meta Description too long or too short"; Bing's UI range
is 25–160 characters). All six descriptions were rewritten to 146–155 characters. Intent and key
entities are kept. H1s, slugs, canonicals, bodies, dates and structured-data claims are unchanged.
The meta description, `og:description`, `twitter:description` and `BlogPosting.description` stay
identical, as before.

| Page                                                           | Before | After |
| -------------------------------------------------------------- | ------ | ----- |
| `/insights/`                                                   | 183    | 146   |
| `/insights/google-generative-ai-performance-reports/`          | 177    | 151   |
| `/insights/bing-ai-performance-intents-topics-citation-share/` | 196    | 153   |
| `/insights/google-vs-bing-ai-search-visibility/`               | 193    | 153   |
| `/insights/indexnow-vs-xml-sitemaps/`                          | 219    | 153   |
| `/insights/robots-txt-noindex-bing-site-scan-case-study/`      | 203    | 155   |

Regression guards:

- `content:validate` fails an Insight description outside 25–160 characters.
- `seo:rendered:validate` fails a rendered Insights description outside that range, and warns on
  every other page. That surfaced 11 prerendered pages over 160; a production check found 5 more
  server-rendered ones. They are tracked as RISK-045 and not changed here.

**Deployed** 2026-09-30T16:57:55Z: `f140596` via `deploy-production.yml` run `36747031980`, Worker
`18be8620-27c0-4e81-b050-eb5f7ead527d` (deployment `f0f2315f-233d-4422-ba49-b44e3533f6c5`), no
migrations, smoke 43/43; rollback target `1f70fee1-3a4b-401b-85e8-962e82cc6908` (`dae55a9`). Verified
live: all six descriptions at 146–155 characters with meta, `og:` and `twitter:` identical; the
Insights URL checks and the sitemap-wide SEO walk (87 URLs) passed; security headers unchanged.
**Owner check done (reported by the owner, 2026-10-01)**: a Bing Live URL re-check passed and the
"Meta Description too long or too short" warning is gone. The only remaining notice is the accepted
decorative-`alt=""` warning (RISK-039).

**Remaining external observation (no action needed)**: Google Search Console still shows 81
discovered URLs from its 2026-09-25 sitemap read; the live sitemap serves 87. Confirm the count
reaches 87 after Google's next read.
