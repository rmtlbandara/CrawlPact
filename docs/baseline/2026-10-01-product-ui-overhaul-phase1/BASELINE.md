# Product-wide UI/UX overhaul, Phase 1: baseline (2026-10-01)

Recorded before application changes, from fresh inspection on 2026-10-01 (not copied forward from
earlier baselines). Relevance check first: the directive references RISK-041/042/045, which were
opened 2026-09-30, so it describes the current repository, not a stale plan.

## Repository and deployment state

| Item                   | Value                                                                                                                      |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Branch at start        | `main`, clean, identical to `origin/main`                                                                                  |
| `origin/main` HEAD     | `d5c700e3fc95b98693101525573073af1d0baa85` (PR #246, docs-only)                                                            |
| Live production commit | `f14059667440e9067aea1ed2ef7a16df3f703135` (`Deploy production` run 36747031980, 2026-09-30); `main` is ahead by docs only |
| Production Worker      | `18be8620-27c0-4e81-b050-eb5f7ead527d`, deployment `f0f2315f-233d-4422-ba49-b44e3533f6c5`                                  |
| Rollback target        | `18be8620-27c0-4e81-b050-eb5f7ead527d` (the version running before this phase's release)                                   |
| Live Preview commit    | `f140596` (`Deploy preview` run 36743920770, 2026-09-30); later docs-only pushes skipped Preview                           |
| Migrations             | 44/44 applied in production, latest `0044_users_internal_test_classification.sql` (read-only D1 query, 2026-10-01)         |
| Crawler registry       | active release `2026.09.1` (24 crawlers, 9 operators); public crawler collection: 23 reference pages                       |
| Working branch         | `feat/product-wide-ui-ux-overhaul`                                                                                         |

## Live search and indexability surface

- `sitemap.xml`: **87** canonical URLs. Every one returned exactly **one H1** (checked by fetching
  all 87 pages).
- `robots.txt`: `Allow: /` with `Disallow` for `/api/`, `/app`, `/sign-in`, `/dev/`; sitemap
  declared. Preview: `Disallow: /` plus `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet`
  (verified live).
- **og:image**: 12 distinct images referenced; **`/og/for.png` (4 pages) and `/og/platforms.png`
  (6 pages) returned 404** (RISK-042 confirmed still open).
- **Meta descriptions over 160 characters**: 16 pages, exactly the RISK-045 list (`/` 183,
  `/sample-report/` 176, `/pricing/` 161, `/observatory/registry/` 175, `/crawlers/amzn-user/`
  256, `/crawlers/perplexitybot/` 179, three guides 173–185, four platforms 161–217, two `/for/*`
  pages 168–169, the research publication 216).
- IndexNow: Cloudflare Crawler Hints zone flag `cache.crawlhints_enabled = true` (re-read via the
  Cloudflare API 2026-10-01). Google is not an IndexNow participant.

## Search and analytics evidence (production D1, read-only)

- **Google Search Console** (`gsc_daily_metrics`): 16 settled days (2026-09-13 → 09-28), **103
  impressions, 3 clicks** sitewide. Top pages by impressions: `/crawlers/amazonbot/` 14,
  `/guides/` 13, `/crawlers/amzn-searchbot/` 8, the research publication 7, `/` 6. Top queries:
  "amazonbot" 5, "crawler registration system" 4. **Too small to infer demand** — no page intent,
  slug or title was changed because of it.
- **First-party `product_events`** (real samples, since 2026-09-01): `landing_viewed` 192,
  `pricing_viewed` 62, `account_started` 46, `platform_guide_viewed` 40, `plan_selected` 18,
  `checkout_started` 14, `crawler_reference_page_opened` 10, `result_viewed` 7, `audit_started`
  **6**, `audit_completed` 5, `account_created` 4. The clearest signal: very few homepage visits
  become audits — the reason the hero, audit path and sample report were treated as the priority.
- **RUM** (`rum_vitals`, real public samples since 2026-09-01, desktop-dominated): LCP 163
  samples, 100% good, mean 399 ms; CLS 70 samples, 98% good, mean 0.003; INP 126 samples, 96%
  good, mean 34 ms. Mobile samples are too few (1–4) to characterise.
- **Bing Webmaster / AI Performance**: no authenticated programmatic access exists in this
  environment (no API key or connector). Latest repository evidence: Site Scan 87 pages, 0
  errors, 87 warnings, all the accepted decorative-alt mismatch (RISK-039, 2026-09-30).

## Lab performance baseline (production, Lighthouse devtools throttling, median of 3)

| Page                                         | Perf | A11y | BP  | SEO | LCP (ms) | CLS    |
| -------------------------------------------- | ---- | ---- | --- | --- | -------- | ------ |
| `/`                                          | 98   | 100  | 96  | 100 | 2006     | 0.0001 |
| `/pricing/`                                  | 97   | 100  | 100 | 100 | 2196     | 0.0001 |
| `/sample-report/`                            | 96   | 100  | 96  | 100 | 2226     | 0.0001 |
| `/crawlers/amazonbot/`                       | 98   | 100  | 100 | 100 | 2032     | 0.0001 |
| `/for/agencies/`                             | 98   | 100  | 100 | 100 | 1962     | 0.0001 |
| `/platforms/cloudflare/`                     | 99   | 100  | 100 | 100 | 1632     | 0.0001 |
| `/insights/`                                 | 98   | 100  | 100 | 100 | 2115     | 0.0001 |
| `/insights/robots-txt-noindex-…-case-study/` | 94   | 100  | 100 | 100 | 2379     | 0.0001 |

## Existing UI system (before)

- Tokens: navy/teal/neutral system in `packages/ui/src/tokens/tokens.css`, contrast-tested.
  **Defects found**: `text-caption`, `text-h4` and `brand-200/300/400` were referenced by 12
  files but never defined (the classes generated nothing); no desktop type steps existed, so H1s
  never reached the SRS §10.7 desktop range.
- Public header: seven flat links + Sign in + CTA (`SiteHeader.astro`), mobile drawer from 1024px.
- Customer app: a horizontal seven-link bar (`AppNav.astro`), not the SRS §10.15 left sidebar.
- Super Admin: dark grouped sidebar, six groups; **`/admin/analytics` had no navigation entry**.
- Editorial: Markdown bodies wrapped in inert `prose` classes (RISK-041); only Insights had
  reading styles.
- Homepage hero artwork: `/branding/artwork1.png`, **608 KB**, a generic generated illustration,
  hidden with CSS below 1024px — but still downloaded on mobile (`display:none` does not stop an
  `<img>` request).
- Homepage `ReportPreview` showed Google-Extended "Allowed" while the sample fixture it previews
  has it "Blocked".
- Pricing used a "Most Popular" badge with zero external paying customers.

Full inventories: `ROUTE_AND_SURFACE_INVENTORY.md`, `CURRENT_UX_FINDINGS.md`,
`SEO_SEARCH_AND_IMAGE_BASELINE.md`.
