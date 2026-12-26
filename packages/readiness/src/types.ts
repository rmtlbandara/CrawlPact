/**
 * Shared observation model for the AI Search Readiness assessment (ADR-0014).
 * Every consumer — web report, comparison, client report, CLI, MCP — reads this one shape, so a
 * result means the same thing wherever it is shown.
 */

/** Bump when a check, weight, threshold or outcome rule changes. Scores from different model
 * versions are never compared without re-evaluating both sides. */
export const READINESS_MODEL_VERSION = "readiness/2026.12.1";

/** Below this share of evaluated weight no overall number is shown. */
export const MIN_COVERAGE_PERCENT = 80;

export type ReadinessCrawler = {
  token: string;
  name: string;
  operator: string;
  purpose: string;
};

/** What the site owner says they want. `undeclared` is never scored. */
export type TrainingPreference = "restrict" | "allow" | "undeclared";
export type SearchPreference = "allow" | "restrict" | "undeclared";
export type SiteIntent = { search: SearchPreference; training: TrainingPreference };

export type PageKind =
  "homepage" | "pricing" | "product" | "service" | "documentation" | "conversion" | "other";

export type PageSource = "homepage" | "nominated" | "sitemap" | "internal_link";

/** Signals read from one HTML response. Never contains page text beyond short excerpts. */
export type PageSignals = {
  title: string | null;
  h1: string | null;
  metaRobots: string[];
  /** Crawler-specific meta tags, e.g. `googlebot`. Keys are lower-case. */
  metaByAgent: Record<string, string[]>;
  xRobots: string[];
  xRobotsByAgent: Record<string, string[]>;
  canonical: string | null;
  canonicalCount: number;
  textLength: number;
  jsonLdBlocks: number;
  jsonLdInvalid: number;
  jsonLdTypes: string[];
  links: string[];
};

export type FetchOutcome =
  | {
      kind: "response";
      status: number;
      finalUrl: string;
      redirects: number;
      contentType: string | null;
    }
  | { kind: "error"; category: string }
  | { kind: "not_attempted"; reason: string };

export type PageObservation = {
  url: string;
  kind: PageKind;
  source: PageSource;
  fetch: FetchOutcome;
  signals: PageSignals | null;
};

export type SkippedPage = {
  url: string;
  reason: "limit" | "other_origin" | "invalid" | "not_html";
};

export type SitemapObservation = {
  /** Named by a valid `Sitemap:` line. An undeclared, absent sitemap is optional, not a failure. */
  declared: boolean;
  outcome: "found" | "non_2xx" | "failed" | "not_attempted";
  valid: boolean | null;
};

export type ReadinessInput = {
  origin: string;
  observedAt: string;
  robots: {
    /** `found` = 2xx, `absent` = 4xx other than 429, `unreachable` = everything else. */
    availability: "found" | "absent" | "unreachable";
    status: number | null;
    text: string | null;
  };
  crawlers: ReadinessCrawler[];
  pages: PageObservation[];
  skipped: SkippedPage[];
  sitemap: SitemapObservation;
  intent: SiteIntent;
  versions: { registry: string | null; ruleset: string | null };
};

export type DimensionId =
  | "search_access"
  | "indexability"
  | "important_pages"
  | "consistency"
  | "discoverability"
  | "intent";

export type CheckOutcome = "pass" | "partial" | "fail" | "unknown" | "not_applicable";

export type CheckEvidence = {
  /** Where the evidence was read, e.g. `robots.txt line 4` or `X-Robots-Tag`. */
  source: string;
  /** Short verbatim excerpt or measured value. Untrusted page content: render as text only. */
  excerpt: string;
  url?: string;
};

export type CheckResult = {
  id: CheckId;
  dimension: DimensionId;
  label: string;
  weight: number;
  outcome: CheckOutcome;
  /** Share of the weight earned: 1 pass, 0 fail, in between for a partial result. */
  earnedShare: number;
  /** True when missing evidence for this check withholds the overall score. */
  critical: boolean;
  /** True when a failure is serious enough to show separately, whatever the total. */
  blocker: boolean;
  summary: string;
  affectedUrls: string[];
  evidence: CheckEvidence[];
  confidence: "high" | "medium" | "low";
};

export type CheckId =
  | "robots_reachable"
  | "search_crawler_access"
  | "homepage_reachable"
  | "homepage_indexable"
  | "pages_indexable"
  | "snippets_available"
  | "pages_respond"
  | "pages_crawlable"
  | "pages_stable"
  | "noindex_is_readable"
  | "canonicals_agree"
  | "directives_agree"
  | "sitemap_usable"
  | "pages_linked"
  | "content_readable"
  | "training_matches_intent"
  | "search_matches_intent";

export type ReadinessScore =
  | {
      state: "scored";
      value: number;
      earned: number;
      evaluated: number;
      applicable: number;
      coveragePercent: number;
    }
  | {
      state: "withheld";
      reasons: string[];
      earned: number;
      evaluated: number;
      applicable: number;
      coveragePercent: number;
    };

export type DimensionSummary = {
  id: DimensionId;
  label: string;
  weight: number;
  applicable: number;
  evaluated: number;
  earned: number;
};

export type PageSummary = {
  url: string;
  kind: PageKind;
  source: PageSource;
  status: number | null;
  finalUrl: string | null;
  problem: string | null;
  /** Search crawlers whose robots.txt rules block this path. */
  blockedFor: string[];
  indexable: boolean | null;
};

/** Outcome per crawler purpose at the site root. Descriptive; not itself scored. */
export type PurposeView = {
  purpose: string;
  crawlers: {
    token: string;
    name: string;
    operator: string;
    access: "allowed" | "blocked" | "unknown";
    rule: string | null;
    line: number | null;
  }[];
};

export type ReadinessAssessment = {
  modelVersion: string;
  origin: string;
  versions: { registry: string | null; ruleset: string | null };
  intent: SiteIntent;
  score: ReadinessScore;
  dimensions: DimensionSummary[];
  checks: CheckResult[];
  blockers: CheckId[];
  purposes: PurposeView[];
  sample: { pages: PageSummary[]; skipped: SkippedPage[]; failed: number };
  limitations: string[];
};
