# Structured data and metadata policy (Phase 7 addendum)

`docs/seo/STRUCTURED_DATA.md` remains the sitewide authoritative structured-data record; this
document only adds the Phase 7 rows and confirms no existing rule needed changing.

## New structured-data rows

| Type             | Where                                                       | Status                                                                                                                                                                                                       |
| ---------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `BreadcrumbList` | Every `/for/*` and `/platforms/*` page                      | Reuses the existing `BaseLayout.astro` mechanism — driven by the same `breadcrumbs` prop every guide/crawler page already uses, not a new implementation.                                                    |
| `Article`        | Every `/for/*` and `/platforms/*` page (`ogType="article"`) | Same existing `BaseLayout.astro` mechanism, `publishedDate`/`updatedDate` sourced from frontmatter — no fake author (per `docs/seo/EDITORIAL_SOURCE_AND_CONTENT_POLICY.md`, organizational authorship only). |

No `Product`, `Review`, `AggregateRating`, or `FAQPage` structured data was added to Phase 7 pages
— none of the new pages contain a visible FAQ block by default (per the phase prompt's "Do not add
FAQ schema by default" rule); a page that does add a visible FAQ section may add matching
`FAQPage` JSON-LD at that point, generated from the same array the visible accordion renders,
exactly like `index.astro`'s existing pattern — none do as of this phase's initial publication.

## Metadata rule (unchanged, re-confirmed)

Every Phase 7 page sets a unique `title`/`description` via the same `MarketingLayout` props every
other page uses — no shared default, no template-generated description that's identical across
multiple platform guides (this is the specific failure mode `pnpm content:validate`'s
title/description-uniqueness check exists to catch — see the Phase 7 addendum in
`docs/seo/SEO_CONTENT_GOVERNANCE.md`).

## Validation

`apps/web/tests/e2e/seo-metadata.spec.ts` (unchanged mechanism) fetches the live sitemap and checks
every listed page, including every Phase 7 page once published — so this isn't a separate,
unverified claim.

## Title length and the search-title / editorial-headline split (2026-09-29)

**Trigger.** The Bing Site Scan flagged 17 guides with "Title too long". Each rendered as the full
editorial H1 plus ` | CrawlPact Guides`, which is over 70 characters. The 17 were exactly the
guides above 70. `llms-txt-not-validating`, at exactly 70, was not flagged. Evidence:
`docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md`.

**Threshold.** Google prescribes no fixed title length: it truncates by pixel width and may rewrite
titles. Bing warns above 70 characters. CrawlPact therefore uses **70 rendered characters as a
compatibility ceiling** (fail) and **65 as a review line** (warning). This is not a claim about a
Google ranking rule.

**Architecture.** One page now has two distinct names:

| Surface                                                                 | Value                                                                    |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `<title>`                                                               | search title: `seoTitle ?? title` + ` \| CrawlPact` (`lib/seo-title.ts`) |
| H1, breadcrumb, Article JSON-LD `headline`, `og:title`, `twitter:title` | editorial headline: frontmatter `title`, no brand suffix                 |

- `BaseLayout.astro` takes an optional `headline` prop. Article JSON-LD `headline`, `og:title` and
  `twitter:title` use it, falling back to `title`, which is the old behaviour for pages that don't
  pass it. Before this change, every article page (guides, crawlers, platforms, `/for/*`,
  research; 53 live pages) put the brand-suffixed search title into its Article `headline`, and
  all five templates now pass their own editorial headline. `og:title` drops the brand because
  `og:site_name` carries it (Facebook sharing guidance).
- Guide frontmatter gains an optional, **hand-written** `seoTitle` (`content.config.ts`). It is used
  only where the editorial title would render above 65 characters, and it is never a truncation.
  16 guides have one. `should-you-block-ccbot` keeps its full editorial title at exactly 65.
- The guide suffix changed from ` | CrawlPact Guides` to ` | CrawlPact` for all guides. The
  section context is already in the breadcrumb, and the shorter suffix leaves room for crawler
  names. Crawler, platform and research pages keep their section suffixes: all are within limits.
- Slugs, canonicals, H1s and `publishedDate`/`updatedDate` are unchanged. A search-title edit is
  not a content update under `EDITORIAL_SOURCE_AND_CONTENT_POLICY.md`, so nothing was re-dated.
  Every crawler and entity name kept in each title was chosen against the persisted GSC query data
  (entity-name queries dominate).
- `/about/` rendered "About CrawlPact | CrawlPact". It is now "About CrawlPact", caught by the new
  double-branding rule.

**Guards.** `assessRenderedTitle` / `assessSeoTitleSource` (`apps/web/src/lib/seo-title.ts`) run on
the **final rendered** `<title>`:

- the title is non-empty and unique;
- it is 70 characters or fewer, with a warning above 65;
- the brand appears only once, with no stacked ` | CrawlPact Guides | CrawlPact`;
- it has no ellipsis or dangling-punctuation truncation artefacts;
- no meaningful word appears three or more times (keyword stuffing);
- a `seoTitle` never cuts the editorial title mid-token (e.g. `OAI-Sea…`).

They are enforced by `seo-title.test.ts` (every guide), `scripts/seo-rendered-validate.ts` (every
prerendered page) and `seo-metadata.spec.ts` (every served sitemap URL, SSR included).

## Image alt text (2026-09-29)

The same Bing scan reported "Alt attribute for images is missing" on 80 pages: every sitemap page
except the then robots-blocked `/audit/`. A rendered audit of all 81 live pages found **0 images
without an `alt` attribute**. The warning is Bing's heuristic treating the intentionally empty
`alt=""` on the decorative BrandMark as "missing". The BrandMark sits beside the visible
"CrawlPact" wordmark: inside the header home link (which also has `aria-label="CrawlPact home"`)
and in the footer. Under WCAG 2.2 SC 1.1.1 and the W3C WAI "Decorative Images" guidance, `alt=""`
is correct there, and adding text would make screen readers announce "CrawlPact" twice. It is kept.

Rule (`apps/web/src/lib/rendered-html-audit.ts`), enforced on every rendered sitemap page:

- a missing `alt` attribute → **fail**;
- `alt=""` → allowed only if marked decorative (`aria-hidden="true"` or `role="presentation"`/`"none"`)
  **and** the `src` is a reviewed entry in `DECORATIVE_IMAGE_SOURCES`, so any new image shipped
  with an empty alt fails until someone reviews it;
- informative alt text on an `aria-hidden` image → fail;
- a link wrapping an image must still have an accessible name.

The post-release Bing Site Scan (2026-09-30) reported 81 pages, 0 errors and 81 warnings, all of
them this alt warning (80 plus the now-crawlable `/audit/`). Remaining Bing ALT warnings for the
BrandMark are an **accepted, documented scanner mismatch**
(`docs/status/KNOWN_RISKS.md`), not an accessibility defect.

## Insights (`/insights/*`, 2026-09-30)

- **Type.** `BlogPosting`, only on Insight articles (`articleType` prop on `BaseLayout`); every
  other article page keeps `Article`, byte-for-byte unchanged. Exactly one article node per page —
  `auditJsonLd` fails a page carrying both.
- **Properties.** `headline` (= H1 = `og:title`), `description`, `url` and `mainEntityOfPage`
  (canonical), `datePublished`, `dateModified` (`updatedDate ?? publishedDate`), `author` and
  `publisher` = Organization "CrawlPact" (no invented people), `image` = the article's 16x9, 4x3
  and 1x1 diagram cards (Google's Article guidance). `BreadcrumbList` = Insights → title, matching
  the visible breadcrumb. No FAQPage, no AI-specific schema.
- **Titles.** Same model as guides via `editorialDocumentTitle` (`lib/seo-title.ts`): editorial
  `title` owns H1/`og:title`/`headline`; a hand-written `seoTitle` keeps the rendered title within
  70 characters. All five launch titles render at 56–64 characters.
- **Robots meta.** Articles send `max-image-preview:large` (permissive; Google Discover's
  large-image requirement). Never `noindex`, `nosnippet`, `nocache` or `noarchive`.
- **Images.** `og:image` is the article's own 1200×630 card (`/og/insights/<slug>.png`); the hub
  uses `/og/insights.png`. `seo-rendered-validate` fails an Insight whose `og:image` or any
  `BlogPosting.image` file is missing from the build, and warns for any other page — which surfaced
  the pre-existing missing `/og/platforms.png` (see `docs/status/KNOWN_RISKS.md`).

## Meta description length (2026-09-30)

Bing Webmaster Tools' Live URL inspection flags a meta description outside **25–160 characters**
("Meta Description too long or too short"); Bing Site Scan does not report it. Google sets no fixed
limit and may rewrite snippets, so, as with titles, 160 is a CrawlPact compatibility ceiling, not a
Google rule. Descriptions are hand-written to fit, never truncated. Insights are enforced
(`content:validate` for source files, `seo:rendered:validate` as an error on rendered pages).
`seo:rendered:validate` warns on every other prerendered page; the current exceptions are tracked
as RISK-045.

## Compare (`/compare/*`, 2026-10-03)

- **Articles.** One `Article` node (not `BlogPosting`, not `Review`) with `headline` = H1 = `og:title`,
  `datePublished`/`dateModified` from frontmatter (`dateModified` moves only on substantive change —
  the separate visible "Facts verified" date records re-checks), Organization author/publisher, and
  the 16x9/4x3/1x1 cards as `image`. `BreadcrumbList` = Compare → competitor, matching the visible
  breadcrumb.
- **Hub.** `CollectionPage` with an `ItemList` of the comparisons. **Methodology.** `WebPage` +
  `BreadcrumbList`.
- **Not used, deliberately.** No `AggregateRating`, `Review`/`ReviewRating`, star ratings, `FAQPage`
  or `SoftwareApplication` — the pages are documented-capability comparisons, not reviews, carry no
  ratings, and `SoftwareApplication` per competitor would describe products CrawlPact does not
  publish. `seo-rendered-validate.ts` fails a compare page carrying rating, review or FAQ markup.
- **Titles.** Comparison titles already lead with the brand ("CrawlPact vs …"), so they carry no
  `| CrawlPact` suffix (`comparisonDocumentTitle`); a hand-written `seoTitle` keeps the rendered
  title ≤ 70 characters. No years, "best", "top" or "winner".
- **Images.** `og:image` is the page's own 1200×630 card (`/og/compare/crawlpact-vs-<slug>.png`); the
  hub and methodology use `/og/compare.png`.

## 2026-10-15 addendum

- Google removed FAQ rich results for all sites on 2026-05-07. `FAQPage` JSON-LD is still valid
  Schema.org and is kept only where the same questions and answers are visible on the page
  (homepage, `/monitoring/`, `/pricing/`, tool pages, crawler pages with `faqs`). It is not a Google
  growth tactic and is never added without visible Q&A.
- `Organization.logo` points at the brand mark (`/favicon.png`, 155×155). No `sameAs` until real,
  owned profiles exist.
- Tool pages carry a `WebApplication` node (`isAccessibleForFree: true`, no ratings or offers).
- `/for/` carries `CollectionPage` + `ItemList`; `/for/*` breadcrumbs now point at `/for/`.
- Google states no special files or markup are needed for AI Overviews/AI Mode (page updated
  2025-12-10); `/llms.txt` is published for tools that read it, with no ranking claim.
