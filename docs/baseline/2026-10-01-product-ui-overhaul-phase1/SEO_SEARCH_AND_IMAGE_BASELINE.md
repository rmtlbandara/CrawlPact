# SEO, search and image baseline and decisions (2026-10-01)

## Guidance re-read (primary sources)

Google Search Essentials, SEO Starter Guide, helpful-content guidance, link best practices, Image
SEO best practices, structured-data general guidelines, sitemap guidance and the AI-features
guidance for site owners; Bing Webmaster Guidelines and IndexNow documentation. The principles
applied are the ones already encoded in this repository's SEO governance (canonical-only sitemap,
truthful `lastmod`, crawlable `<a href>` links, unique titles and descriptions within Bing's
25–160 characters, alt text for meaningful images and empty alt for decorative ones, image near
its explanatory text, no GEO/"AEO" tricks). No new structured-data type was introduced:
`SoftwareApplication` was evaluated and not added, because Google's eligibility for it centres on
review/rating or offer data the site does not (and must not invent) have.

## Search evidence used

GSC: 103 impressions / 3 clicks in 16 settled days — too small to justify any slug, title or
intent change. Decision: **no URL, slug, canonical or H1-intent change** in this phase. Bing: no
programmatic access in this environment; latest repository evidence used (Site Scan 87/0/87,
accepted decorative-alt only).

## Metadata

- 15 of the 16 over-length descriptions rewritten naturally into 136–157 characters (homepage,
  sample report, pricing, registry observatory, 3 guides, 4 platforms, 2 audience pages, 2 crawler
  pages). Crawler pages use a new optional `metaDescription` field so the registry-governed
  `summary` is not edited outside the registry process.
- **Exception**: `/research/ai-crawler-registry-landscape-september-2026/` (216). Its description
  is the publication's own summary, part of an immutable checksummed publication; changing it
  requires the research correction process (`docs/research/RESEARCH_CORRECTION_AND_RETRACTION_POLICY.md`).
- `seo:rendered:validate` now **errors** (not warns) on any prerendered page outside 25–160 and on
  any missing `og:image` file; `config/navigation.test.ts` checks every literal `ogImage` in page
  sources (covers SSR pages the build validator cannot see).

## Images

| Image                                  | Before                            | After                                                              |
| -------------------------------------- | --------------------------------- | ------------------------------------------------------------------ |
| `/og/default.png`                      | text on dark                      | outcome-vocabulary card (paper/navy)                               |
| `/og/policy-signal-map*.png/.webp`     | —                                 | **new signature**: 1200×630 png, 1200×675/900/1200 webp, 640 thumb |
| `/og/crawlers.png`                     | text on dark                      | purpose lanes with real tokens                                     |
| `/og/guides.png`                       | text on dark                      | objective → per-purpose decision + robots.txt snippet              |
| `/og/tools.png`                        | text on dark                      | five tools with their signals                                      |
| `/og/platforms.png`                    | **404**                           | intended policy → platform/CDN layer → deployed response           |
| `/og/for.png`                          | **404**                           | four audiences                                                     |
| `/og/observatory.png`                  | — (pages used default)            | registry release + research publication anatomy                    |
| `/og/insights.png` + 25 Insight images | dark theme                        | same diagrams, re-themed into the shared paper/navy family         |
| `/branding/artwork1.png` (608 KB)      | homepage hero, mobile paid for it | removed; inline Policy Signal Map (0 image bytes)                  |

All sources are editable, versioned HTML/CSS (`scripts/og-image-sources/`,
`scripts/insight-image-sources/`), rendered deterministically by Playwright; a render that
overflows its canvas fails. The signature image is also a visible, lazily loaded figure with a
descriptive alt and caption on `/methodology/`, beside the text it illustrates, so image search
can associate it with real content. Every diagram is an outcome vocabulary or a process, never a
fake result for a real website.

## Indexability

Unchanged by design: no new public route, no route removed, sitemap still 87 URLs, all private
surfaces still `noindex` and robots-disallowed, Preview still fully isolated. IndexNow coverage
stays Cloudflare Crawler Hints (`crawlhints_enabled = true`); no second mechanism added.
