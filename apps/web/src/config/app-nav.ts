/**
 * Customer application navigation (Phase 1 UI overhaul, 2026-10-01). One source for the desktop
 * sidebar (`AppNav.astro`) and the mobile drawer (`AppMobileNav.tsx`).
 *
 * Grouped by task rather than as the previous seven-item horizontal bar (which had no room to grow
 * and no SRS §10.15 left-sidebar shell). Group names follow SRS §10.16's intent — primary work,
 * organisation, account — using the routes that actually exist. Plan-gated destinations (Groups,
 * Agency branding, Import) stay visible: each page explains plainly what the plan includes and
 * links to plans, so nothing is ever presented as mysteriously disabled.
 */
export type AppNavItem = {
  label: string;
  href: string;
  /** Exact-match only (the overview route is a prefix of every other route). */
  exact?: boolean;
  /** Extra path prefixes that should mark this item current. */
  alsoMatches?: string[];
  badge?: "notifications";
};

export type AppNavGroup = { heading: string; items: AppNavItem[] };

export const APP_NAV: AppNavGroup[] = [
  {
    heading: "Your sites",
    items: [
      { label: "Overview", href: "/app", exact: true },
      { label: "Domains", href: "/app/domains" },
      { label: "Performance", href: "/app/performance" },
      { label: "Compare", href: "/app/compare" },
      { label: "Crawler traffic", href: "/app/logs" },
      { label: "Scenario Lab", href: "/app/scenario-lab" },
    ],
  },
  {
    heading: "Clients",
    items: [
      { label: "Prospects", href: "/app/prospects" },
      { label: "Reports", href: "/app/reports" },
      { label: "Agency workspace", href: "/app/workspace" },
      { label: "Groups", href: "/app/groups" },
      { label: "Agency branding", href: "/app/agency-branding" },
    ],
  },
  {
    heading: "Monitoring",
    items: [
      { label: "Notifications", href: "/app/notifications", badge: "notifications" },
      { label: "Baseline review", href: "/app/baselines" },
    ],
  },
  {
    heading: "Settings",
    items: [
      { label: "Integrations", href: "/app/settings/integrations" },
      { label: "Plan and billing", href: "/app/billing" },
      { label: "Account and security", href: "/app/account" },
    ],
  },
];

export function isAppNavItemActive(item: AppNavItem, currentPath: string): boolean {
  const path = currentPath.length > 1 ? currentPath.replace(/\/$/, "") : currentPath;
  if (item.exact) return path === item.href;
  return [item.href, ...(item.alsoMatches ?? [])].some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}
