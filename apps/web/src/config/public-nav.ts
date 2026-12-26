/**
 * Public-site information architecture (Phase 1 UI overhaul, 2026-10-01). The single source for
 * the desktop header (`SiteHeader.astro`), the mobile drawer (`MobileNav.tsx`) and their tests, so
 * desktop and mobile always express the same conceptual IA.
 *
 * Five top-level entries replace the previous seven flat links (which no longer scaled once
 * Platforms, Insights, Research and the Observatory existed). Every SRS §9.6 primary-navigation
 * destination is still in the primary navigation: "Product", "Free tools", "AI crawlers" and
 * "Pricing" at the top level, "Guides" and "Methodology" one disclosure deep under "Resources".
 * Rationale: docs/baseline/2026-10-01-product-ui-overhaul-phase1/INFORMATION_ARCHITECTURE_DECISION.md.
 *
 * Every href is a canonical, trailing-slash, crawlable URL (see lib/route-registry.ts) rendered as
 * a real `<a href>` in server HTML — group panels are native `<details>` disclosures, so nothing
 * here depends on client-side JavaScript to be discoverable.
 */

export type PublicNavLink = {
  label: string;
  href: string;
  /** One-line explanation shown in desktop menus and the mobile drawer. */
  description?: string;
};

export type PublicNavColumn = { heading: string; links: PublicNavLink[] };

export type PublicNavEntry =
  | { kind: "link"; label: string; href: string }
  | { kind: "group"; id: string; label: string; columns: PublicNavColumn[] };

export const PUBLIC_NAV: PublicNavEntry[] = [
  {
    kind: "group",
    id: "product",
    label: "Product",
    columns: [
      {
        heading: "Audit and monitor",
        links: [
          {
            label: "Domain audit",
            href: "/audit/",
            description: "Free public-policy audit — no account or installation",
          },
          {
            label: "Demo",
            href: "/demo/",
            description: "A 90-second video and real screens with example data",
          },
          {
            label: "Sample report",
            href: "/sample-report/",
            description: "Every section of a report, on a synthetic domain",
          },
          {
            label: "Sample account",
            href: "/sample-dashboard/",
            description: "Readiness, performance and a comparison, with example data",
          },
          {
            label: "How we score",
            href: "/scoring/",
            description: "Both scores — and what they do not show",
          },
          {
            label: "Scanner information",
            href: "/scanner/",
            description: "Exactly what CrawlPact requests, and its limits",
          },
        ],
      },
      {
        heading: "Who it is for",
        links: [
          { label: "Agencies", href: "/for/agencies/" },
          { label: "Publishers", href: "/for/publishers/" },
          { label: "SaaS and documentation", href: "/for/saas-and-documentation/" },
          { label: "Web developers", href: "/for/web-developers/" },
        ],
      },
    ],
  },
  { kind: "link", label: "AI crawlers", href: "/crawlers/" },
  { kind: "link", label: "Free tools", href: "/tools/" },
  {
    kind: "group",
    id: "resources",
    label: "Resources",
    columns: [
      {
        heading: "Learn",
        links: [
          {
            label: "Guides",
            href: "/guides/",
            description: "Decision, implementation and troubleshooting guides",
          },
          {
            label: "Platform guides",
            href: "/platforms/",
            description: "WordPress, Shopify, Cloudflare, Next.js, Astro and more",
          },
          {
            label: "Insights",
            href: "/insights/",
            description: "Source-backed analysis of crawler and search changes",
          },
          {
            label: "Compare",
            href: "/compare/",
            description: "How CrawlPact differs from bot, analytics and licensing tools",
          },
        ],
      },
      {
        heading: "Evidence",
        links: [
          {
            label: "Methodology",
            href: "/methodology/",
            description: "How signals are retrieved, parsed and evaluated",
          },
          {
            label: "Observatory",
            href: "/observatory/",
            description: "The public, versioned crawler registry",
          },
          {
            label: "Research",
            href: "/research/",
            description: "Reproducible publications from registry data",
          },
          {
            label: "Limitations",
            href: "/limitations/",
            description: "What a public policy audit cannot prove",
          },
        ],
      },
    ],
  },
  { kind: "link", label: "Pricing", href: "/pricing/" },
];

/** True when `currentPath` is inside `href`'s section. The homepage never marks a section. */
export function isCurrentPublicSection(href: string, currentPath: string): boolean {
  const path = href.split("#")[0] ?? "";
  if (path === "" || path === "/") return false;
  const bare = path.endsWith("/") ? path.slice(0, -1) : path;
  return currentPath === bare || currentPath.startsWith(`${bare}/`);
}

/** True when any link in a group is the current section (marks the group trigger). */
export function isCurrentPublicGroup(entry: PublicNavEntry, currentPath: string): boolean {
  if (entry.kind === "link") return isCurrentPublicSection(entry.href, currentPath);
  return entry.columns.some((column) =>
    column.links.some((link) => isCurrentPublicSection(link.href, currentPath)),
  );
}
