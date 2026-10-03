/**
 * Shared, dependency-free vocabulary for CrawlPact's `/compare/` decision-support layer
 * (2026-10-03) — read by `content.config.ts`, the /compare/ templates, the validators and their
 * tests. Kept out of `content.config.ts` so templates and unit tests can import it without
 * `astro:content`. See docs/content/COMPARISON_CONTENT_STANDARD.md.
 */
import searchIntentRegistry from "../config/search-intent-registry.json";

/** The adjacent product category a comparison's competitor belongs to — one per launch page. */
export const COMPETITOR_CATEGORIES = [
  "edge-control",
  "agent-analytics",
  "platform-enforcement",
  "ai-visibility",
  "licensing-monetization",
] as const;
export type CompetitorCategory = (typeof COMPETITOR_CATEGORIES)[number];

export const COMPETITOR_CATEGORY_LABEL: Record<CompetitorCategory, string> = {
  "edge-control": "Edge traffic control",
  "agent-analytics": "Agent and bot analytics",
  "platform-enforcement": "Platform firewall enforcement",
  "ai-visibility": "AI-answer visibility monitoring",
  "licensing-monetization": "Content licensing and monetization",
};

/** Launch pages are all `head-to-head`; the other types are reserved for evidence-led later phases. */
export const COMPARISON_TYPES = ["head-to-head", "approach", "workflow", "category"] as const;

export const COMPARISON_SOURCE_TYPES = ["official", "first-party", "supporting"] as const;
export const COMPARISON_SOURCE_TYPE_LABEL = {
  official: "Vendor documentation",
  "first-party": "CrawlPact documentation",
  supporting: "Supporting reference",
} as const;

/**
 * Capability-matrix vocabulary. Deliberately not a green-check scale: every value has a stated
 * meaning, and `not-verified` means the documentation reviewed did not establish the capability —
 * never that the product lacks it. `no` is used for a competitor only when its own documentation
 * establishes the boundary (for example a platform-only requirement).
 */
export const CAPABILITY_VALUES = [
  "yes",
  "partial",
  "plan-dependent",
  "no",
  "not-verified",
] as const;
export type CapabilityValue = (typeof CAPABILITY_VALUES)[number];

export const CAPABILITY_VALUE_LABEL: Record<CapabilityValue, string> = {
  yes: "Yes",
  partial: "Partial",
  "plan-dependent": "Plan dependent",
  no: "No",
  "not-verified": "Not verified",
};

/** The hub's decision framework rows. Order is the rendered order. */
export const CAPABILITY_KEYS = [
  "declaredPolicyAudit",
  "liveTrafficVisibility",
  "requestEnforcement",
  "hostingNeutral",
  "aiReferralAnalytics",
  "aiAnswerVisibility",
  "licensingMonetization",
  "requestIdentification",
] as const;
export type CapabilityKey = (typeof CAPABILITY_KEYS)[number];

export const CAPABILITY_LABEL: Record<CapabilityKey, string> = {
  declaredPolicyAudit: "Multi-signal audit of declared public crawler policy",
  liveTrafficVisibility: "Visibility into live AI crawler or bot traffic",
  requestEnforcement: "Blocks or gates requests",
  hostingNeutral: "Independent of hosting or CDN provider",
  aiReferralAnalytics: "Measures human visits referred by AI chat",
  aiAnswerVisibility: "Monitors brand mentions and citations in AI answers",
  licensingMonetization: "Content licensing or paid access",
  requestIdentification: "Identifies the agent behind an incoming request",
};

/**
 * CrawlPact's own column — first-party knowledge of its own scope (see /limitations/ and
 * /methodology/). The competitor columns live in each comparison's frontmatter, beside its sources.
 */
export const CRAWLPACT_CAPABILITIES: Record<
  CapabilityKey,
  { value: CapabilityValue; note: string }
> = {
  declaredPolicyAudit: {
    value: "yes",
    note: "robots.txt, robots meta, X-Robots-Tag, llms.txt, RSL and the homepage Content-Signal header, evaluated against a source-backed crawler registry.",
  },
  liveTrafficVisibility: {
    value: "no",
    note: "No server-log, CDN or analytics data — CrawlPact cannot see who visited.",
  },
  requestEnforcement: { value: "no", note: "Not in the request path; it reports, never blocks." },
  hostingNeutral: {
    value: "yes",
    note: "Audits any publicly reachable site; no installation, DNS change or log access.",
  },
  aiReferralAnalytics: { value: "no", note: "Out of scope." },
  aiAnswerVisibility: { value: "no", note: "Not an AI-search ranking or brand-mention tracker." },
  licensingMonetization: {
    value: "no",
    note: "Reads RSL declarations; processes no licences or payments.",
  },
  requestIdentification: {
    value: "no",
    note: "Interprets declared tokens; does not inspect or verify incoming requests.",
  },
};

/**
 * Intents already owned by an existing CrawlPact page — config/search-intent-registry.json, the
 * one registry shared with scripts/content-validate.mjs. A comparison may never claim one as its
 * primary or secondary intent; it may list it as excluded (pointing at the owner). Owners are
 * canonical paths.
 */
export const PROTECTED_INTENT_OWNERS: { intent: string; owner: string }[] =
  searchIntentRegistry.protectedIntents;

/**
 * The closing call to action. The primary path is evaluation first: understand the distinction,
 * then audit a domain — never a plan upsell.
 */
export const COMPARISON_CTA = {
  heading: "Check what your website declares before you change enforcement",
  text: "A CrawlPact audit reads the public crawler-policy signals your site serves and reports what they declare to each documented AI crawler, with the evidence behind every finding. It does not block traffic, measure visits or guarantee crawler compliance.",
  label: "Audit your domain",
  href: "/audit/",
} as const;

/** The date `/compare/methodology/` last changed substantively — its sitemap `lastmod`. */
export const COMPARE_METHODOLOGY_UPDATED = "2026-10-03";

/** Public paths of a comparison's generated diagram card (scripts/generate-insight-images.mjs --family=compare). */
export function comparisonImagePaths(slug: string) {
  const base = `/og/compare/crawlpact-vs-${slug}`;
  return {
    og: `${base}.png`,
    wide: `${base}-16x9.webp`,
    wideSmall: `${base}-16x9-640.webp`,
    standard: `${base}-4x3.webp`,
    square: `${base}-1x1.webp`,
  };
}

/** The `<title>` of a comparison. Every head-to-head title already leads with the brand, so no suffix. */
export function comparisonDocumentTitle(entry: { title: string; seoTitle?: string | undefined }) {
  return entry.seoTitle ?? entry.title;
}

/** Normalised form used for intent-collision checks: case, punctuation and spacing ignored. */
export function normalizeIntent(intent: string): string {
  return intent
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, " ")
    .trim();
}

/** Newest content date across comparisons — the hub's `lastmod`, never a build timestamp. */
export function newestComparisonDate(
  entries: readonly { data: { publishedDate: string; updatedDate?: string | undefined } }[],
): string | undefined {
  return entries
    .map((entry) => entry.data.updatedDate ?? entry.data.publishedDate)
    .sort()
    .at(-1);
}
