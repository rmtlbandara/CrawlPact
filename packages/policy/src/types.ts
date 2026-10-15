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
  xRobotsTag: string[];
};

export type PolicyEvaluationInput = {
  preset: PolicyPreset;
  crawlerEvaluations: CrawlerEvaluation[];
  signals: SignalBundle;
  rulesetVersion: string;
};
