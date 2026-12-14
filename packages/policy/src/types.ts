import type { CrawlerPurpose, LifecycleStatus } from "@crawlpact/registry";
import type { CrawlerResultValue, PolicyPreset } from "./presets";
import type {
  ContentSignalsResult,
  HtmlSignals,
  RobotsContentSignals,
  RslDeclaration,
  RslDiscovery,
  RslValidation,
  SitemapValidation,
} from "@crawlpact/scanner";

export type CrawlerEvaluation = {
  crawlerId: string;
  crawlerName: string;
  operatorName: string;
  userAgentToken: string;
  purpose: CrawlerPurpose;
  lifecycleStatus: LifecycleStatus;
  replacementCrawlerId: string | null;
  result: CrawlerResultValue;
  matchedRule: string | null;
  matchedLineNumber: number | null;
};

export type RobotsSignalStatus = {
  fetched: boolean;
  statusCode: number | null;
  issueCodes: string[];
  hasDuplicateGroups: boolean;
  hasBroadWildcardBlock: boolean;
  /** Issue severities (ruleset 2026.10.1+): only warning/error issues are
   * treated as syntax problems. Optional so older callers still compile. */
  issues?: Array<{ code: string; severity: "info" | "warning" | "error" }>;
};

export type SignalBundle = {
  robots: RobotsSignalStatus;
  /** Legacy homepage `Content-Signal` response header (undocumented transport). */
  contentSignals: ContentSignalsResult | null;
  /** robots.txt `Content-Signal` declarations (ruleset 2026.10.1+). */
  robotsContentSignals?: RobotsContentSignals | null;
  rsl: RslDeclaration | null;
  /** RSL 1.0 discovery and validation (ruleset 2026.10.1+). `retrieved` is
   * false when a selected association could not be fetched. */
  rsl10?: { discovery: RslDiscovery; validation: RslValidation | null; retrieved: boolean } | null;
  html: HtmlSignals | null;
  sitemap: SitemapValidation | null;
  /** Where the sitemap came from and how its fetch ended (ruleset 2026.12.2+
   * scoring, `sitemapAbsenceNeutral`). `declared`: a valid `Sitemap:` line in
   * the effective robots.txt named it; otherwise the default `/sitemap.xml`
   * was tried. Optional so older callers still compile; without it the
   * 2026.12.1 sitemap rule applies. */
  sitemapResolution?: SitemapResolution | null;
  xRobotsTag: string[];
};

export type SitemapResolution = {
  declared: boolean;
  /** `found_2xx`: a 2xx response; `non_2xx`: a completed non-2xx response;
   * `failed`: the request did not complete; `not_attempted`: never sent. */
  outcome: "found_2xx" | "non_2xx" | "failed" | "not_attempted";
};

export type PolicyEvaluationInput = {
  preset: PolicyPreset;
  crawlerEvaluations: CrawlerEvaluation[];
  signals: SignalBundle;
  rulesetVersion: string;
};
