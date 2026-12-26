/**
 * Super Admin information architecture (Phase 1 UI overhaul, 2026-10-01). One source for the
 * desktop sidebar (`AdminNav.astro`) and the drawer (`AdminMobileNav.tsx`).
 *
 * Changes from the previous six groups: Product analytics (`/admin/analytics`) existed but had no
 * navigation entry at all; billing objects (subscriptions, transactions, entitlements, plans) get
 * their own group instead of being split across "Customers" and "Configuration"; runtime health
 * surfaces (health, operations, scans, jobs, incidents, webhooks) sit together under Operations.
 * Every route here is a real page under apps/web/src/pages/admin — admin-nav.test.ts checks that.
 */
export type AdminNavLink = { label: string; href: string };
export type AdminNavGroup = { heading: string; links: AdminNavLink[] };

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    heading: "Overview",
    links: [
      { label: "Global dashboard", href: "/admin" },
      { label: "Growth", href: "/admin/growth" },
      { label: "Product analytics", href: "/admin/analytics" },
      { label: "Policy workflows", href: "/admin/policy-workflows" },
    ],
  },
  {
    heading: "Operations",
    links: [
      { label: "System health", href: "/admin/health" },
      { label: "Operations", href: "/admin/operations" },
      { label: "Scans", href: "/admin/scans" },
      { label: "Scheduled jobs", href: "/admin/jobs" },
      { label: "Incidents", href: "/admin/incidents" },
      { label: "Webhooks", href: "/admin/webhooks" },
      { label: "Deliveries and usage", href: "/admin/deliveries" },
    ],
  },
  {
    heading: "Customers",
    links: [
      { label: "Users", href: "/admin/users" },
      { label: "Domains", href: "/admin/domains" },
      { label: "Pilots", href: "/admin/pilots" },
      { label: "Shared reports", href: "/admin/shared-reports" },
    ],
  },
  {
    heading: "Billing",
    links: [
      { label: "Subscriptions", href: "/admin/subscriptions" },
      { label: "Transactions", href: "/admin/transactions" },
      { label: "Entitlements", href: "/admin/entitlements" },
      { label: "AppSumo licenses", href: "/admin/appsumo" },
      { label: "Plans", href: "/admin/plans" },
    ],
  },
  {
    heading: "Crawler intelligence",
    links: [
      { label: "Operators", href: "/admin/registry/operators" },
      { label: "Crawlers", href: "/admin/registry/crawlers" },
      { label: "Registry releases", href: "/admin/registry/releases" },
      { label: "Ruleset releases", href: "/admin/registry/rulesets" },
      { label: "Finding analytics", href: "/admin/findings" },
      { label: "Research", href: "/admin/research" },
    ],
  },
  {
    heading: "Security",
    links: [
      { label: "Security events", href: "/admin/security" },
      { label: "Blocked targets", href: "/admin/blocked-targets" },
      { label: "Audit logs", href: "/admin/audit-logs" },
    ],
  },
  {
    heading: "Configuration",
    links: [
      { label: "Runtime settings", href: "/admin/settings" },
      { label: "System notices", href: "/admin/notices" },
    ],
  },
];

export function isAdminNavActive(href: string, currentPath: string): boolean {
  const path = currentPath.length > 1 ? currentPath.replace(/\/$/, "") : currentPath;
  return href === "/admin" ? path === "/admin" : path === href || path.startsWith(`${href}/`);
}

/** The group containing the current page, for the top-bar breadcrumb. */
export function currentAdminGroup(currentPath: string): AdminNavGroup | undefined {
  return ADMIN_NAV.find((group) =>
    group.links.some((link) => isAdminNavActive(link.href, currentPath)),
  );
}
