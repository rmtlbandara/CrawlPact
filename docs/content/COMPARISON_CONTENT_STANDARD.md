# Comparison content standard (`/compare/`)

Applies to every page under `/compare/` from 2026-10-03. Public methodology:
<https://crawlpact.com/compare/methodology/>. Intent ownership and claim-to-source map:
`docs/seo/COMPARE_SEARCH_INTENT_AND_SOURCE_REGISTER.md`.

## Purpose

`/compare/` is CrawlPact's **decision-support layer**: it helps a reader decide which product or
approach suits a problem. It is not a blog archive (Insights), a how-to (Guides), a bounded check
(Tools), a crawler lookup (crawler directory) or platform setup (Platform guides).

Every comparison keeps five layers apart — declared policy, observed traffic, enforcement,
AI-answer visibility, licensing/monetization — and, within declared policy, CrawlPact's own
distinction between declared policy, observed response and actual crawler behaviour.

## Positioning guard

CrawlPact is described only as an evidence-based, vendor-neutral system for auditing and monitoring
declared public AI crawler-policy signals. A comparison must never imply CrawlPact is a WAF, proxy,
live blocker, log-analytics service, SEO suite, GEO/AEO or AI-rank tracker, licensing marketplace,
or a compliance guarantee. Claims about CrawlPact must match `/methodology/` and `/limitations/`
(including RISK-046: Content Signals are read only from the homepage `Content-Signal` header).

## Publication gate (enforced)

`scripts/lib/compare-validate.mjs` (run by `pnpm content:validate`, unit-tested by
`scripts/compare-validate.test.mjs`) fails publication when any of these is missing or wrong:

| Rule       | Detail                                                                                                                                                                                                                                                                                                                 |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity   | lowercase hyphenated slug; `methodology` reserved; title starts `CrawlPact vs ` and names the competitor; rendered title ≤ 70 characters (use `seoTitle`)                                                                                                                                                              |
| Uniqueness | title (H1), rendered `<title>`, description, summary, opening paragraph, slug (case-insensitive)                                                                                                                                                                                                                       |
| Hype       | no best/top/ultimate/winner/#1/year in title, seoTitle or description; no winner, numeric rating or star in the body                                                                                                                                                                                                   |
| Honesty    | no wording implying first-hand testing; no literal prices                                                                                                                                                                                                                                                              |
| Intent     | `primaryIntent` names the competitor and is unique; no primary/secondary intent collides with another comparison or with `apps/web/src/config/search-intent-registry.json`; `excludedIntents` (≥1) point at existing owner pages                                                                                       |
| Dates      | ISO dates, never in the future; `updatedDate ≥ publishedDate`; `factsVerifiedDate ≥ publishedDate` and **equal to the oldest official source's `verifiedDate`**; warning after 90 days                                                                                                                                 |
| Sources    | ≥ 3 `official` vendor sources + ≥ 1 `first-party` crawlpact.com source; https; unique; title, publisher, `verifiedDate`, `supportsClaims` on each; CrawlPact pages never labelled official                                                                                                                             |
| Sections   | first H2 `Short answer`; then `What CrawlPact solves`, `What <competitor> solves`, `Where they overlap`, `Key differences`, `What <…> does that CrawlPact does not`, `Choose CrawlPact when…`, `Choose <…> when…`, `Use both when…`, `Important limitations`; no hand-written Sources / At a glance / Related sections |
| Templating | no ≥12-word sentence shared between two comparisons; body distinct-word overlap > 55% fails (> 45% warns)                                                                                                                                                                                                              |
| Links      | internal links root-relative, trailing slash, existing, no UTM, no Preview/app/localhost hosts                                                                                                                                                                                                                         |
| Images     | all five generated card files exist; `image.alt` describes the diagram (≥ 40 characters)                                                                                                                                                                                                                               |

Zod (`apps/web/src/content.config.ts`) additionally enforces field types, the capability-matrix
vocabulary (`yes`, `partial`, `plan-dependent`, `no`, `not-verified`) with a note on every cell,
and at least four at-a-glance rows. `scripts/seo-rendered-validate.ts` checks the built HTML (one
Article, headline = H1 = og:title, dates, visible "Facts verified", disclosure, sources order,
breadcrumbs `Compare / <competitor>`, one canonical, one H1, no snippet restrictions or rating/FAQ
markup).

## Template-owned content

`apps/web/src/pages/compare/[slug].astro` renders, from frontmatter, everything that must be
consistent: the evidence disclosure ("evidence-based comparison of documented capabilities … not
tested hands-on … CrawlPact publishes this page and is one of the products compared"), the
at-a-glance table, "Methodology and sources" (with per-source verification date and supported
claims), related resources, the audit CTA and the corrections link. Writers own only the body.

## Capability matrix (`/compare/`)

Each comparison's `capabilities` frontmatter supplies its column; CrawlPact's column is
`CRAWLPACT_CAPABILITIES` in `apps/web/src/lib/compare.ts`. `no` is allowed for a competitor only
where its own documentation sets the boundary; anything the reviewed documentation does not
establish is `not-verified`, which the hub explains never means "lacks".

## Writing rules

- Answer first. Conditional guidance only (choose X when…, use both when…). No winner.
- Describe only what a current first-party source establishes; otherwise omit or say "not verified".
- Former product names (Dark Visitors, AI Audit) appear only as entity context; never a second URL.
- Do not quote prices or volatile marketing statistics. Mark beta or plan-limited features.
- Never imply a CrawlPact finding causes ranking, citation or AI visibility, or that another tool
  proves crawler compliance.

## Images

`node scripts/generate-insight-images.mjs --family=compare [slug]` renders
`scripts/compare-image-sources/<slug>.html` (shared `_card.css` + `_family.css`) to
`apps/web/public/og/compare/crawlpact-vs-<slug>{.png,-16x9.webp,-16x9-640.webp,-4x3.webp,-1x1.webp}`
and `_hub.html` to `og/compare.png`. Two labelled lanes, no "VS" motif, logos, robots or fake UI.
The 4:3 stacked variant is served to phones. Inspect every render before committing.

## Maintenance

- Re-read every source at least every 90 days (`factsVerifiedDate` warning) and on vendor
  announcements. A re-check without content change updates only `verifiedDate`/`factsVerifiedDate`.
- A substantive content change sets `updatedDate` (→ `dateModified`, sitemap `lastmod`).
- After a deploy that adds or substantively changes a comparison, submit only those URLs with
  `pnpm indexnow:submit --submit <urls>`.
- `pnpm content:links:check` (network, not in CI) checks every cited source URL is reachable.
- New comparisons need search or product evidence first (no programmatic "alternatives" pages).
