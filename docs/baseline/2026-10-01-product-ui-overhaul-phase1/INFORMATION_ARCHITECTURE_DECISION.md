# Information architecture decision (2026-10-01)

The earlier Evidence Observatory spec froze IA. This phase re-evaluated it against the routes that
exist today. Sources of truth after this change: `apps/web/src/config/public-nav.ts`,
`app-nav.ts`, `admin-nav.ts` (each consumed by both desktop and mobile navigation, and guarded by
`config/navigation.test.ts`).

## Public site

| Top level   | Kind       | Contents                                                                                    |
| ----------- | ---------- | ------------------------------------------------------------------------------------------- |
| Product     | disclosure | Domain audit, Sample report, Policy Health Score, Scanner information · four audience pages |
| AI crawlers | link       | `/crawlers/`                                                                                |
| Free tools  | link       | `/tools/`                                                                                   |
| Resources   | disclosure | Guides, Platform guides, Insights · Methodology, Observatory, Research, Limitations         |
| Pricing     | link       | `/pricing/`                                                                                 |

Plus Sign in and the dominant **Audit a domain** CTA.

**Why this shape.** The directive's suggested Product / Resources / Research / Pricing grouping
was tested against the content: "Research" alone would hold Insights, Observatory, Research and
Methodology — four related evidence destinations that read better as one "Resources" group split
into Learn and Evidence columns. AI crawlers (the highest-impression page family in Search
Console) and Free tools (the product's utility layer) stay one click from every page instead of
being buried in a menu.

**SRS §9.6 conformance.** The SRS lists Product, Free tools, AI crawlers, Guides, Pricing,
Methodology and Sign in as primary navigation. All remain in the primary navigation; Guides and
Methodology are one disclosure deep. This is a presentation change, not removal — recorded here as
an interpretation, and asserted by `navigation.test.ts` ("keeps every SRS §9.6 primary
destination").

**Crawlability.** Menus are native `<details>`/`<summary>` disclosures. Every link is a real
`<a href>` in server HTML whether a menu is open or not, and works without JavaScript. The small
enhancement script only closes other menus, handles Escape (returning focus) and closes on outside
click or focus leaving.

**Mobile.** The drawer renders the same config: direct links, then each group's columns as
labelled sections (no nested accordions), then the CTA and Sign in. Current-page state uses
`aria-current` plus a visible treatment, not colour alone.

**Footer.** A navy site map (Product, Solutions, Resources, Company and legal) with the approved
boundary statement; it carries every destination the header nests.

## Customer application

| Group    | Items                                                  |
| -------- | ------------------------------------------------------ |
| Monitor  | Overview, Domains, Notifications (unread badge)        |
| Organise | Agency workspace, Groups, Agency branding              |
| Account  | Plan and billing, Account and security                 |
| Help     | Methodology, Limitations, Service status (public site) |

Plan-gated destinations stay visible; each page explains what the plan includes and links to
plans. SRS §10.16 lists Monitoring, Reports, Crawler registry, Imports, Exports, Security and Feed
as separate items; in the current product those are sections of Domains, Workspace, Notifications
and Account rather than routes, so no empty routes were created to mirror the list.

## Super Admin

Seven groups: Overview (dashboard, growth, product analytics), Operations (health, operations,
scans, jobs, incidents, webhooks), Customers (users, domains, pilots, shared reports), Billing
(subscriptions, transactions, entitlements, plans), Crawler intelligence (operators, crawlers,
registry and ruleset releases, finding analytics, research), Security (events, blocked targets,
audit logs), Configuration (runtime settings, notices). Product analytics was previously
unreachable from navigation.

## URLs

No public URL, slug, canonical or H1 intent changed. No redirects were needed.
