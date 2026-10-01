# Route and surface inventory (2026-10-01)

Built from the repository tree (`apps/web/src/pages`, 90 page files outside `/api`), not from a
hand-kept list. "Shell" is the layout/navigation each route renders inside after this phase.

## Public / acquisition (MarketingLayout → SiteHeader + SiteFooter)

| Route(s)                                                                                                                                                    | Render            | Template / notes                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------- |
| `/`                                                                                                                                                         | prerender         | rebuilt homepage (Policy Signal Map, 14 sections)           |
| `/audit/`, `/audit/[auditId]`                                                                                                                               | SSR               | audit entry; real report via `AuditReportView`              |
| `/sample-report/`                                                                                                                                           | prerender         | `AuditReportView` on the synthetic fixture                  |
| `/shared/[token]`                                                                                                                                           | SSR               | valid / revoked / expired / invalid / agency-branded states |
| `/pricing/`                                                                                                                                                 | SSR (live D1)     | `PricingPlans`                                              |
| `/about/`, `/contact/`, `/security/`, `/limitations/`, `/methodology/`, `/scoring/`, `/scanner/`, `/changelog/`, `/privacy/`, `/terms/`, `/acceptable-use/` | mixed             | trust/legal pages                                           |
| `/status/`, `/status/feed.xml`                                                                                                                              | SSR               | live status, incident history, Atom feed                    |
| `/crawlers/`, `/crawlers/[slug]` (23)                                                                                                                       | prerender         | directory + `ArticleShell` reference pages                  |
| `/guides/`, `/guides/[slug]` (21)                                                                                                                           | prerender         | hub + `ArticleShell`                                        |
| `/platforms/`, `/platforms/[slug]` (5)                                                                                                                      | prerender         | hub + `ArticleShell`                                        |
| `/for/[slug]` (4)                                                                                                                                           | SSR (live prices) | `ArticleShell`                                              |
| `/tools/` + 5 tool pages                                                                                                                                    | prerender         | `FREE_TOOLS` catalogue                                      |
| `/insights/`, `/insights/[slug]` (5)                                                                                                                        | prerender         | hub + articles (`.cp-prose`)                                |
| `/observatory/`, `/observatory/registry/`, `/observatory/methodology/`                                                                                      | SSR               | registry observatory                                        |
| `/research/`, `/research/[slug]`                                                                                                                            | SSR               | DB-backed, immutable publications                           |
| `/pay`                                                                                                                                                      | SSR               | Paddle checkout handoff (noindex)                           |
| `/sign-in`, `/app-shell`                                                                                                                                    | SSR               | `AuthLayout` (app host)                                     |
| `/404`                                                                                                                                                      | static            | not-found                                                   |
| `/robots.txt`, `/sitemap.xml`, `/.well-known/security.txt`, `/feed/[token].xml`                                                                             | endpoints         | not UI                                                      |
| `/dev/components`                                                                                                                                           | dev only          | component showcase, excluded from prod/sitemap              |

## Customer application (AppLayout → AppNav, app host)

`/app` (Overview), `/app/domains`, `/app/domains/[domainId]`,
`/app/domains/[domainId]/compare/[previousScanId]/[currentScanId]`, `/app/workspace`,
`/app/workspace/domains`, `/app/workspace/import`, `/app/groups`, `/app/groups/[groupId]`,
`/app/notifications`, `/app/billing`, `/app/account`, `/app/agency-branding`, `/app/continue`.
States reviewed: empty account, populated, plan-gated (groups/import/branding/export), billing
with and without a Paddle customer.

## Super Admin (AdminLayout → AdminNav, app host)

`/admin`, `/admin/growth`, `/admin/analytics`, `/admin/health`, `/admin/operations`,
`/admin/scans`, `/admin/jobs`, `/admin/incidents`, `/admin/webhooks`, `/admin/users`,
`/admin/users/[userId]`, `/admin/domains`, `/admin/pilots`, `/admin/shared-reports`,
`/admin/subscriptions`, `/admin/transactions`, `/admin/entitlements`, `/admin/plans`,
`/admin/registry/operators`, `/admin/registry/crawlers`, `/admin/registry/releases`,
`/admin/registry/rulesets`, `/admin/findings`, `/admin/research`, `/admin/security`,
`/admin/blocked-targets`, `/admin/audit-logs`, `/admin/settings`, `/admin/notices` (29 routes).
`config/navigation.test.ts` now fails if any non-dynamic admin page lacks a navigation entry.
