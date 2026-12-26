import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";
import { INSIGHT_CATEGORIES, INSIGHT_CTA_VARIANTS } from "./lib/insights";
import {
  CAPABILITY_KEYS,
  CAPABILITY_VALUES,
  COMPARISON_SOURCE_TYPES,
  COMPARISON_TYPES,
  COMPETITOR_CATEGORIES,
} from "./lib/compare";

/**
 * Content collections back the crawler directory and guides index (SRS
 * §11, Step 10: "Content may initially be sourced from structured Markdown
 * or content collections. Do not create a complex CMS."). Super Admin
 * registry management (SRS §28.11) operates on the database, not these
 * files — these collections are the public-facing reference content, kept
 * in sync with the registry manually until that admin tooling exists.
 */
const crawlers = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/crawlers" }),
  schema: z.object({
    name: z.string(),
    operator: z.string(),
    userAgentToken: z.string(),
    purpose: z.enum([
      "search",
      "training",
      "user_triggered",
      "agent",
      "advertising_validation",
      "research",
      "mixed",
      "unknown",
    ]),
    lifecycleStatus: z.enum(["active", "deprecated", "replaced", "unverified", "retired"]),
    officialSourceUrl: z.string().url(),
    lastVerified: z.string(),
    summary: z.string(),
    /**
     * Optional search snippet (the `<meta name="description">`), only for entries whose
     * registry-governed `summary` exceeds Bing's 160-character guidance (RISK-045). The summary
     * itself is registry content and is never shortened outside the registry process.
     */
    metaDescription: z.string().min(25).max(160).optional(),
    /**
     * Operator-documented details added 2026-10-15 (CP-07). Every value must be quoted or
     * paraphrased from the operator's own documentation, cited in `verification.sourceUrl` or the
     * entry's `officialSourceUrl`, and re-read on `detailsVerified`. Never invent a user-agent
     * string or a verification method: leave a field out when the operator does not document it.
     */
    detailsVerified: z.string().optional(),
    /** True for a robots.txt control token that has no HTTP user agent of its own
     * (Google-Extended, Applebot-Extended). */
    robotsTokenOnly: z.boolean().optional(),
    /** A full user-agent string exactly as the operator documents it. */
    userAgentExample: z.string().optional(),
    verification: z.object({ summary: z.string(), sourceUrl: z.string().url() }).optional(),
    faqs: z.array(z.object({ question: z.string(), answer: z.string() })).optional(),
  }),
});

const guides = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/guides" }),
  schema: z.object({
    /** Editorial headline: the H1, breadcrumb, Article JSON-LD `headline`, and `og:title`. */
    title: z.string(),
    /**
     * Optional, hand-written search title (the `<title>` element, before the ` | CrawlPact`
     * suffix) for a guide whose editorial headline would render above the 70-character ceiling
     * — see apps/web/src/lib/seo-title.ts. Never a truncation of `title`.
     */
    seoTitle: z.string().min(1).optional(),
    description: z.string(),
    category: z.enum(["decision", "implementation", "troubleshooting"]),
    publishedDate: z.string(),
    updatedDate: z.string().optional(),
    // Explicit, source-of-truth link to the crawler-reference pages this
    // guide discusses by name — lets a crawler page show "related guides"
    // without fragile keyword-matching against guide body text.
    relatedCrawlerSlugs: z.array(z.string()).optional(),
  }),
});

/**
 * Phase 7 (Vertical Landing Pages and Platform SEO Architecture). Audience-specific landing
 * pages served at /for/<slug> — see docs/seo/SEARCH_INTENT_AND_PAGE_MAP.md for the search-intent
 * rationale behind each entry and docs/content/VERTICAL_PAGE_CONTENT_STANDARD.md for the
 * content requirements each entry must meet before publication.
 */
const verticals = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/verticals" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    audience: z.string(),
    primaryProblem: z.string(),
    // Entitlement-model plan this audience most commonly needs — never a forced upsell; see
    // docs/billing/APPROVED_PRICING_AND_ENTITLEMENT_MATRIX.md for the entitlement source this
    // must stay consistent with (read at page-render time via getPlanCatalog, never duplicated).
    recommendedPlan: z.enum(["solo", "pro", "agency"]),
    // Landing-page structure (2026-10-04 audience-page redesign). Short, audience-specific copy
    // only — never a price or entitlement number, which /for/[slug].astro reads live from
    // getPlanCatalog(). scripts/content-validate.mjs enforces the same rules on the raw files.
    planFit: z.string(),
    alternativePlan: z.object({
      plan: z.enum(["solo", "pro", "agency"]),
      when: z.string(),
    }),
    risks: z
      .array(z.object({ title: z.string(), body: z.string() }))
      .min(3)
      .max(6),
    workflow: z
      .array(z.object({ title: z.string(), body: z.string() }))
      .min(3)
      .max(6),
    boundary: z.object({
      does: z.array(z.string()).min(2),
      doesNot: z.array(z.string()).min(2),
      note: z.string().optional(),
    }),
    faqs: z.array(z.object({ question: z.string(), answer: z.string() })).min(2),
    relatedPlatformSlugs: z.array(z.string()).optional(),
    relatedGuideSlugs: z.array(z.string()).optional(),
    relatedCrawlerSlugs: z.array(z.string()).optional(),
    publishedDate: z.string(),
    updatedDate: z.string().optional(),
  }),
});

/**
 * Phase 7. Verified, source-cited platform implementation guides served at /platforms/<slug> —
 * see docs/seo/PLATFORM_CLAIM_SOURCE_REGISTER.md for the per-claim source evidence behind every
 * published entry and docs/content/PLATFORM_GUIDE_CONTENT_STANDARD.md for the content
 * requirements (official sources, verification date, limitations section are all mandatory,
 * enforced by scripts/content-validate.mjs).
 */
const platforms = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/platforms" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    platformName: z.string(),
    platformCategory: z.enum([
      "managed_cdn",
      "hosted_application",
      "deployment_platform",
      "framework",
      "web_server",
    ]),
    summary: z.string(),
    officialSources: z
      .array(z.object({ title: z.string(), url: z.string().url() }))
      .min(1, "Every platform guide must cite at least one official source."),
    // The date this guide's technical claims were last actually rechecked against the official
    // sources above — distinct from publishedDate/updatedDate, and never bumped without a real
    // recheck (see docs/seo/CONTENT_FRESHNESS_AND_REVIEW_POLICY.md).
    platformDocsVerifiedDate: z.string(),
    publishedDate: z.string(),
    updatedDate: z.string().optional(),
    relatedGuideSlugs: z.array(z.string()).optional(),
    relatedCrawlerSlugs: z.array(z.string()).optional(),
    relatedPlatformSlugs: z.array(z.string()).optional(),
  }),
});

/**
 * CrawlPact Insights (Phase 1, 2026-09-30). Timely, source-backed analysis and first-party case
 * studies served at /insights/<slug>/ — see docs/content/INSIGHTS_CONTENT_STANDARD.md for the
 * publication gate and docs/seo/INSIGHTS_SEARCH_INTENT_AND_SOURCE_REGISTER.md for each entry's
 * intent-ownership record. Dates are editorial `YYYY-MM-DD` values, never deploy timestamps;
 * `scripts/content-validate.mjs` enforces the rules zod can't (future dates, ordering, slugs,
 * related-slug existence, source primacy, image files).
 */
const insights = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/insights" }),
  schema: z.object({
    /** Editorial headline: the H1, breadcrumb, BlogPosting `headline`, and `og:title`. */
    title: z.string(),
    /** Same contract as guides' `seoTitle` — see apps/web/src/lib/seo-title.ts. */
    seoTitle: z.string().min(1).optional(),
    description: z.string(),
    category: z.enum(INSIGHT_CATEGORIES),
    publishedDate: z.string(),
    updatedDate: z.string().optional(),
    // When every cited source was last actually re-read — distinct from publishedDate/updatedDate
    // and never bumped without a real recheck (docs/seo/CONTENT_FRESHNESS_AND_REVIEW_POLICY.md).
    sourceVerifiedDate: z.string(),
    sources: z
      .array(
        z.object({
          title: z.string(),
          publisher: z.string(),
          url: z.string().url(),
          sourceType: z.enum(["official", "first-party", "supporting"]),
        }),
      )
      .min(1, "Every Insight must cite at least one source."),
    // The article's diagram card (scripts/generate-insight-images.mjs); files are keyed by slug.
    image: z.object({ alt: z.string().min(20) }),
    cta: z.enum(INSIGHT_CTA_VARIANTS).default("audit"),
    relatedInsightSlugs: z.array(z.string()).optional(),
    relatedGuideSlugs: z.array(z.string()).optional(),
    relatedCrawlerSlugs: z.array(z.string()).optional(),
    relatedPlatformSlugs: z.array(z.string()).optional(),
  }),
});

const capabilityCell = z.object({
  value: z.enum(CAPABILITY_VALUES),
  // Every competitor cell explains itself — a bare "Yes"/"No" oversimplifies these products.
  note: z.string().min(10),
});

/**
 * CrawlPact `/compare/` decision-support layer (2026-10-03). Evidence-based, documented-capability
 * comparisons served at /compare/<slug>/ — see docs/content/COMPARISON_CONTENT_STANDARD.md for the
 * publication gate and docs/seo/COMPARE_SEARCH_INTENT_AND_SOURCE_REGISTER.md for each page's
 * intent ownership and claim-to-source map. `scripts/lib/compare-validate.mjs` enforces what zod
 * can't (mandatory sections, intent collisions, similarity, source coverage, image files).
 */
const comparisons = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/comparisons" }),
  schema: z.object({
    /** Editorial headline: the H1, Article `headline` and `og:title`. Always "CrawlPact vs …". */
    title: z.string().startsWith("CrawlPact vs "),
    /** Hand-written search title for a headline over the title ceiling (lib/seo-title.ts). */
    seoTitle: z.string().startsWith("CrawlPact vs ").optional(),
    description: z.string().min(25).max(160),
    /** One- or two-sentence decision summary — the hub card text. */
    summary: z.string().min(40),
    /** Current product name, as the vendor writes it; also the breadcrumb label. */
    competitor: z.string(),
    /** Former product names, mentioned only as entity context (never a second URL). */
    competitorFormerNames: z.array(z.string()).optional(),
    competitorVendor: z.string(),
    competitorCategory: z.enum(COMPETITOR_CATEGORIES),
    comparisonType: z.enum(COMPARISON_TYPES),
    primaryIntent: z.string().min(3),
    secondaryIntents: z.array(z.string().min(3)).default([]),
    excludedIntents: z
      .array(z.object({ intent: z.string().min(3), ownedBy: z.string().startsWith("/") }))
      .min(1, "Every comparison must declare the intents it does not own."),
    publishedDate: z.string(),
    updatedDate: z.string().optional(),
    // When every competitor claim was last re-read against its source — distinct from
    // publishedDate/updatedDate and never bumped without a real recheck.
    factsVerifiedDate: z.string(),
    image: z.object({ alt: z.string().min(40) }),
    atAGlance: z
      .array(z.object({ dimension: z.string(), crawlpact: z.string(), competitor: z.string() }))
      .min(4),
    capabilities: z.object(
      Object.fromEntries(CAPABILITY_KEYS.map((key) => [key, capabilityCell])) as Record<
        (typeof CAPABILITY_KEYS)[number],
        typeof capabilityCell
      >,
    ),
    sources: z
      .array(
        z.object({
          title: z.string(),
          publisher: z.string(),
          url: z.string().url(),
          sourceType: z.enum(COMPARISON_SOURCE_TYPES),
          verifiedDate: z.string(),
          supportsClaims: z.array(z.string()).min(1),
        }),
      )
      .min(3, "Every comparison must cite at least three sources."),
    relatedComparisonSlugs: z.array(z.string()).max(3).optional(),
    relatedGuideSlugs: z.array(z.string()).optional(),
    relatedInsightSlugs: z.array(z.string()).optional(),
    relatedPlatformSlugs: z.array(z.string()).optional(),
    relatedToolPaths: z.array(z.string().startsWith("/tools/")).optional(),
    draft: z.boolean().default(false),
    indexable: z.boolean().default(true),
  }),
});

export const collections = { crawlers, guides, verticals, platforms, insights, comparisons };
