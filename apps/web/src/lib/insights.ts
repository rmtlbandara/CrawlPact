/**
 * Shared, dependency-free Insights vocabulary (Phase 1, 2026-09-30) — read by
 * `content.config.ts`, the /insights/ templates, the homepage section, and their tests. Kept out
 * of `content.config.ts` so templates and unit tests can import it without `astro:content`.
 * See docs/content/INSIGHTS_CONTENT_STANDARD.md.
 */

/** Editorial classifications only — Phase 1 deliberately creates no category/tag archive pages. */
export const INSIGHT_CATEGORIES = [
  "ai-crawler-ecosystem",
  "search-ai-discovery",
  "publisher-policy",
  "web-infrastructure",
] as const;

export type InsightCategory = (typeof INSIGHT_CATEGORIES)[number];

export const INSIGHT_CATEGORY_LABEL: Record<InsightCategory, string> = {
  "ai-crawler-ecosystem": "AI crawler ecosystem",
  "search-ai-discovery": "Search & AI discovery",
  "publisher-policy": "Publisher policy",
  "web-infrastructure": "Web infrastructure",
};

export const INSIGHT_SOURCE_TYPE_LABEL = {
  official: "Official documentation",
  "first-party": "CrawlPact first-party evidence",
  supporting: "Supporting reference",
} as const;

/**
 * The closing call to action. Every variant states CrawlPact's product boundary — an Insight
 * satisfies its informational intent first and never implies ranking, citation, or crawler
 * compliance outcomes.
 */
export const INSIGHT_CTA_VARIANTS = ["audit", "robots-txt-validator"] as const;
export type InsightCtaVariant = (typeof INSIGHT_CTA_VARIANTS)[number];

export const INSIGHT_CTAS: Record<
  InsightCtaVariant,
  { heading: string; text: string; label: string; href: string; destinationFamily: string }
> = {
  audit: {
    heading: "Check what your website currently declares to crawlers",
    text: "CrawlPact audits the public crawler-policy signals a site exposes — robots.txt groups, robots meta and X-Robots-Tag directives, and related declarations — against a source-backed crawler registry. It does not guarantee crawler compliance, search ranking or AI citation, and it does not measure actual crawler traffic.",
    label: "Audit a domain",
    href: "/audit/",
    destinationFamily: "audit",
  },
  "robots-txt-validator": {
    heading: "See exactly which robots.txt rule matches each crawler",
    text: "The free robots.txt validator parses a domain's robots.txt with the same RFC 9309 matching logic CrawlPact's scanner uses and shows the matched rule and line number for each documented crawler token. It cannot confirm that any crawler honours those rules.",
    label: "Validate a robots.txt file",
    href: "/tools/robots-txt-ai-validator/",
    destinationFamily: "tool",
  },
};

/** Public paths of an Insight's generated diagram card (scripts/generate-insight-images.mjs). */
export function insightImagePaths(slug: string) {
  const base = `/og/insights/${slug}`;
  return {
    og: `${base}.png`,
    wide: `${base}-16x9.webp`,
    wideSmall: `${base}-16x9-640.webp`,
    standard: `${base}-4x3.webp`,
    square: `${base}-1x1.webp`,
  };
}

export type InsightSortable = { id: string; data: { publishedDate: string; title: string } };

/** Newest `publishedDate` first; same-day entries in title order so the listing is deterministic. */
export function sortInsightsNewestFirst<T extends InsightSortable>(entries: readonly T[]): T[] {
  return [...entries].sort(
    (a, b) =>
      b.data.publishedDate.localeCompare(a.data.publishedDate) ||
      a.data.title.localeCompare(b.data.title),
  );
}

/** `2026-09-30` → `30 September 2026`. Parsed as a calendar date, never shifted by a timezone. */
export function formatInsightDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 1, day!)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
