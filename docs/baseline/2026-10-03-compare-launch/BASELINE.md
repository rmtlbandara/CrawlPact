# `/compare/` decision-support layer — launch baseline (2026-10-03)

Captured before any code or content change, so the release can be shown not to regress CrawlPact.
Scope: a new `/compare/` hub, `/compare/methodology/`, and five head-to-head comparisons
(Cloudflare AI Crawl Control, Known Agents, Vercel AI Bot Management, MaxAEO, TollBit).

## Repository and tooling

| Item               | Value                                                                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Default branch     | `main`                                                                                                                                                                                         |
| Local / origin SHA | `23df838` / `23df838` (PR #250, docs-only release record) — clean tree, no divergence                                                                                                          |
| Working branch     | `feat/compare-decision-layer`                                                                                                                                                                  |
| Package manager    | pnpm 9.15.0 (workspace)                                                                                                                                                                        |
| Node               | v22.23.1 (engines `>=22.12 <23`)                                                                                                                                                               |
| Astro              | 7.2.10, `@astrojs/cloudflare` 14.2.1, content layer `glob()` loaders in `src/content.config.ts`                                                                                                |
| Gates              | `pnpm quality` (format, lint, typecheck, unit, integration, security, validators, build, `seo:rendered:validate`), `pnpm test:e2e`, `pnpm test:a11y`, `scripts/lighthouse-check.mjs` (Preview) |
| Deploy             | PR → `main` (CI `ci.yml`) → Preview (`deploy-preview.yml`) → manual `deploy-production.yml` dispatch with SHA + typed confirmation; CI for the exact SHA must be green                         |
| Branch protection  | API not available on this plan (HTTP 403); flow is enforced by the workflows above                                                                                                             |

## Production (live, read 2026-10-03)

| Item            | Value                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| Deployed commit | `bfee8d8` (PR #249), Worker `6b3f86b0`, run 36999808996 (2026-10-02); `23df838` is docs-only           |
| Rollback target | `6b3f86b0` (current) → previous `e8dc5885` (`8e370d2`)                                                 |
| Sitemap         | single `/sitemap.xml`, **92** URLs; static routes carry no `lastmod` except `/insights/`               |
| robots.txt      | `Allow: /`; `Disallow: /api/`, `/app`, `/sign-in`, `/dev/`; one `Sitemap:` line                        |
| Canonicals      | absolute, self-referencing, trailing slash (Phase 20 contract)                                         |
| `/compare/*`    | 404 (does not exist yet)                                                                               |
| Representative  | `/`, `/insights/`, `/guides/`, `/tools/`, `/pricing/`, `/sample-report/`, `/platforms/vercel/` all 200 |

## SEO, analytics and discovery architecture (unchanged unless listed in the completion report)

- Route registry `apps/web/src/lib/route-registry.ts` feeds the sitemap, middleware, Worker
  trailing-slash redirects and `public/_redirects`.
- Navigation: `config/public-nav.ts` (desktop + mobile from one source) — a **Resources** group
  already exists (Learn / Evidence columns). Footer `SiteFooter.astro` has a Resources column.
- Structured data: one sitewide `@graph` in `BaseLayout.astro` (Organization, WebSite, optional
  single Article/BlogPosting, BreadcrumbList, `extraJsonLd`).
- Analytics: first-party `product_events` via `/api/analytics/track` (event-name allowlist in
  `lib/analytics.ts`); GA4 + Microsoft Clarity only in production, only with granted current-version
  consent, only on allowlisted routes (`lib/consent.ts`).
- IndexNow: **no direct client and no key**; participating engines are notified passively by
  Cloudflare Crawler Hints (`crawlhints_enabled`). Google Indexing API not used.
- Search Console / Bing Webmaster: verified properties, accessed by the owner through the
  dashboards; **no API credentials exist in this environment**.
- Lighthouse gate thresholds (`scripts/lighthouse-check.mjs`): performance 85, accessibility 95,
  best practices 85, SEO 90 (SEO skipped on noindexed Preview), LCP ≤ 3000 ms.

## Research log (all read 2026-10-03)

First-party competitor sources (details and claim mapping:
`docs/seo/COMPARE_SEARCH_INTENT_AND_SOURCE_REGISTER.md`):

- Cloudflare: AI Crawl Control overview (formerly AI Audit; all plans; Pay Per Crawl private beta),
  Get started (proxied domain prerequisite; user-agent detection on Free, Bot Management detection
  on paid plans), AI Crawl Control with WAF (one WAF custom rule), Track robots.txt (violations
  table), Select crawlers to charge (Allow/Charge/Block; SEO warning).
- Known Agents: "Dark Visitors Is Now Known Agents", homepage, Automatic Robots.txt (declarative,
  category rules, auto-updated), Analytics docs (server-side integrations), Agent Identification
  REST API (verified / verification_failed / not_verifiable / not_identified).
- Vercel: Bot Management docs and WAF Managed Rulesets (both updated 2026-09-10; AI Bots ruleset on
  all plans, Log or Deny, off by default, Vercel-maintained list covering training, search and
  user-triggered fetchers), changelog "New one-click AI bot managed ruleset" (2025-05-13).
- MaxAEO: official facts page (`/ai-instructions/`), docs, homepage (eight platforms, daily runs, no
  tracking code installed).
- TollBit: homepage, Integrations (server-side logs; redirect bots to paywall), Agent Site, Setting
  rates (Summarization / Full Display / Custom licences; bot/page/directory/keyword rates), Open
  Access (align paths with robots.txt allow rules).

Search-engine guidance: Google "Write high-quality reviews" and Search spam policies (scaled content
abuse, doorway abuse); Bing Webmaster Guidelines (canonical-only sitemaps, true `lastmod`,
IndexNow, grounding/citation clarity); IndexNow protocol documentation (key file, bulk POST,
response codes, submit only changed URLs). Third-party comparison sites were not used as evidence.

## Decisions taken from this baseline

- **Sitemap:** CrawlPact runs a single sitemap, not an index. Introducing a sitemap index for seven
  URLs adds risk for no benefit, so the existing generator is extended (no `sitemap-compare.xml`).
- **Navigation:** Compare joins the existing Resources → Learn column (desktop and mobile share the
  config) and the footer Resources column. No other navigation change.
- **No first-hand testing claim:** no competitor account is available, so every page is an
  evidence-based documented-capability comparison and says so. Google's reviews guidance prefers
  first-hand evidence; that gap is disclosed rather than simulated (see the risk register).
- **IndexNow:** a standards-compliant, manual, explicit-URL submission script plus a public key file
  can be built without external credentials, so it is added (Crawler Hints stays as is).
