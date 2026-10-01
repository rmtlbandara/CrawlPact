# Insights content standard

**Level 2 document.** Introduced by CrawlPact Insights Phase 1 (2026-09-30). The requirements every
entry in `apps/web/src/content/insights/` must meet before it is committed to `main`. It applies
the sitewide `docs/seo/EDITORIAL_SOURCE_AND_CONTENT_POLICY.md` and
`docs/seo/AI_ASSISTED_CONTENT_GOVERNANCE.md` to this content family and does not restate them;
where this document is stricter, it governs Insights.

Intent ownership and the per-article gate records live in
`docs/seo/INSIGHTS_SEARCH_INTENT_AND_SOURCE_REGISTER.md`. Links, sitemap, freshness and
structured data are recorded in the existing SEO documents (`INTERNAL_LINK_ARCHITECTURE.md`,
`SITEMAP_AND_INDEXABILITY_POLICY.md`, `CONTENT_FRESHNESS_AND_REVIEW_POLICY.md`,
`STRUCTURED_DATA_AND_METADATA_POLICY.md`), each under an "Insights" heading.

## What Insights is for

`/insights/` is a small, governed publication layer for **timely interpretation, meaningful
change, analysis and first-party CrawlPact case studies** about AI crawlers, search crawlers,
Google and Bing AI search reporting, crawler policy, indexing and discovery, publisher controls
and CDN/platform behaviour. It is not a blog, a news feed or a keyword programme, and it is
optimised for authority per URL, not article count.

Every other family keeps its intent:

| Family                     | Owns                                                                        |
| -------------------------- | --------------------------------------------------------------------------- |
| `/crawlers/*`              | verified crawler identity and reference ("what is GPTBot")                  |
| `/guides/*`                | evergreen decision, implementation and troubleshooting                      |
| `/platforms/*`             | platform implementation                                                     |
| `/research/*`, Observatory | original, governed CrawlPact research and methodology                       |
| `/insights/*`              | timely interpretation, change analysis, first-party case study, consequence |

An Insight that would only rewrite an existing crawler, guide or platform page is not published;
the canonical owner is updated instead.

## Publication gate (all required)

1. **Intent gate**: a record in the intent register with slug, H1, primary intent, entities,
   nearest existing URLs, why they don't satisfy the intent, information gain and a decision
   (`PUBLISH NEW URL`, `UPDATE EXISTING URL`, `MERGE`, `DEFER`, `REJECT`). Judged on user intent,
   not keyword similarity.
2. **Information gain**: at least one of — original CrawlPact observation, source reconciliation,
   change timeline, original comparison or decision framework, operator-documentation analysis,
   corrected misconception, original table or diagram, consequences not obvious from the
   announcement itself. Paraphrase of a vendor announcement, a summary of someone else's article,
   or filler around one fact is rejected.
3. **Source discipline**: every material factual claim traces to a source fetched and read in the
   verification session, and is listed in the register's claim table with its source.
4. **`pnpm content:validate`** passes (frontmatter, dates, slugs, related slugs, sources,
   placeholders, canonical links, cross-collection title/description uniqueness).
5. **Rendered gate**: `pnpm build && pnpm seo:rendered:validate` passes for the page.
6. **Owner approval**: publication to production is the product owner's decision, taken at the
   production go-ahead, not by an agent.

There is **no word-count, paragraph-count or keyword-density requirement**. Completeness is the
bar; padding is a defect.

## Frontmatter (enforced by `content.config.ts` and `content:validate`)

| Field                | Rule                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| `title`              | The editorial headline: H1, breadcrumb, `og:title`, `BlogPosting.headline`                           |
| `seoTitle?`          | Hand-written `<title>` text when `title + " \| CrawlPact"` would exceed 70 chars. Never a slice      |
| `description`        | Meta description and card summary; 25–160 characters (Bing Webmaster Tools range); unique sitewide   |
| `category`           | `ai-crawler-ecosystem`, `search-ai-discovery`, `publisher-policy` or `web-infrastructure`            |
| `publishedDate`      | `YYYY-MM-DD`, not in the future. The editorial publication date, never a deploy timestamp            |
| `updatedDate?`       | Only for a substantive content change; `>= publishedDate`                                            |
| `sourceVerifiedDate` | The date every cited source was last actually re-read; `>= publishedDate`, not in the future         |
| `sources[]`          | `{ title, publisher, url, sourceType }`, `sourceType` one of `official`, `first-party`, `supporting` |
| `image`              | `{ alt }` — the article's diagram card (see images); files are keyed by slug                         |
| `cta?`               | `audit` (default), `content-signals-checker`, `robots-txt-validator`                                 |
| `related*Slugs?`     | Curated `relatedInsightSlugs`, `relatedGuideSlugs`, `relatedCrawlerSlugs`, `relatedPlatformSlugs`    |

Categories are editorial labels only. Phase 1 creates **no** category, tag, date, author or
pagination pages.

## Sources

- At least one `official` or `first-party` source per article. An article about Google cites Google
  as its primary authority; Microsoft/Bing for Bing; the operator's own documentation for an
  operator-specific crawler claim; IndexNow.org for the protocol.
- Third-party SEO blogs are never the primary authority when first-party documentation exists
  (`EDITORIAL_SOURCE_AND_CONTENT_POLICY.md`, "Acceptable sources").
- `first-party` means CrawlPact's own public evidence (for example the live `robots.txt` or
  `sitemap.xml`). Internal repository documents are never cited as public sources.
- The visible "Sources" section is rendered from `sources[]` by the template. A hand-written
  `## Sources` / `## References` section in the body is rejected by `content:validate`, so the two
  can never drift. Body copy may still link a claim directly to its source with descriptive text.
- Links open in the same tab (no `target="_blank"`), with descriptive anchor text — never "click
  here", "source" or a bare URL.

## Claim discipline

- Separate fact, interpretation, recommendation and inference in the prose.
- Date time-sensitive claims ("as of 30 September 2026") where the fact can change.
- Never write "Google rewards X" or "Bing ranks pages higher because of X" without first-party
  wording that says so. Observational metrics (Search Console impressions, Bing citations,
  Citation Share) are never described as ranking factors, authority scores or causal proof.
- No "GEO ranking", "AI authority score", "citation ranking factor" or "Copilot boost" claims.
- CrawlPact's own boundary is stated wherever the product is mentioned: CrawlPact audits declared
  public crawler-policy signals; it does not measure rankings, guarantee AI citation, guarantee
  crawler compliance, or measure actual crawler traffic.

## Authorship

Insights are attributed to the Organization **CrawlPact**, visibly ("By CrawlPact") and in
`BlogPosting.author`. No invented person, bio, credential or reviewer, and not "CrawlPact
Editorial Team" (stricter than the sitewide policy, which permits that label). A real, publicly
approved person can be added as a `Person` author later, as a separate change.

## Images

One informative diagram card per article, generated from source by
`scripts/generate-insight-images.mjs` (`scripts/insight-image-sources/<slug>.html`) — no AI image
generation, no stock art, no third-party image CDN. The card states the article's core
distinction in text and simple shapes, so it is information, not decoration. Outputs, committed
under `apps/web/public/og/insights/`:

- `<slug>.png`, 1200×630 — `og:image` / `twitter:image`;
- `<slug>-16x9.webp` (1200×675) and `<slug>-16x9-640.webp` (640×360) — the captioned lead
  figure and hub/homepage thumbnails, with explicit `width`/`height` (no layout shift);
- `<slug>-4x3.webp` (1200×900) and `<slug>-1x1.webp` (1200×1200) — with the 16×9 file, the
  `BlogPosting.image` array (Google's Article guidance recommends 16x9, 4x3 and 1x1).

`image.alt` must convey the card's information. `content:validate` fails if any of the five files
is missing. Article pages send `max-image-preview:large` (Google Discover's large-image
requirement); the hub uses the section card `/og/insights.png`.

Visual family (since 2026-10-01): cards use the Evidence Observatory 2.0 image style shared with
`scripts/og-image-sources/` — warm paper canvas with a faint grid, brand-900 ink, teal accent,
white panels (`scripts/insight-image-sources/_card.css`). Article bodies use the shared `.cp-prose`
reading style (`apps/web/src/styles/global.css`); the former scoped `.insight-body` rules were
generalised into it.

## Freshness

- **Event-driven analysis** (vendor features, reporting surfaces, protocols): re-verify when the
  vendor changes the feature or its documentation, or when a present-tense recommendation may have
  become false, and at least every 90 days (`content:validate` warns when `sourceVerifiedDate` is
  older). Bump `sourceVerifiedDate` only after actually re-reading every source; bump
  `updatedDate` (and therefore sitemap `lastmod`) only for a substantive content change.
- **First-party case studies**: historical observations stay historically true and are not
  re-dated. If current guidance changes the present-day recommendation, add a clearly labelled
  update note and set `updatedDate`.
- Never bump a date for SEO freshness.

## Corrections

Insights use the existing process at `/methodology/#corrections`; every article links to it. No
second corrections policy exists.

## Rejected by default

Another GPTBot/OAI-SearchBot, Google-Extended/Googlebot or Claude-crawler comparison; another
generic "block AI training" guide; another robots.txt syntax page; fan-out/query-variant pages;
AI-answer bait; fake quotes, statistics or expert review; decorative thumbnails; RSS/AMP/print
variants.
