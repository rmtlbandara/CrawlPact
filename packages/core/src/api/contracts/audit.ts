import { z } from "zod";

/**
 * Typed contract for POST /api/audit — SRS §14 (Public Audit Requirements),
 * §13 (Domain Input and Normalisation). This is the only contract in Part 1
 * that is actually wired to a live endpoint; see
 * apps/web/src/pages/api/audit/index.ts. Until Part 2 ships the scanner,
 * the handler returns AUDIT_ENGINE_DISABLED for every request rather than a
 * fabricated result (see docs/status/KNOWN_RISKS.md).
 */
export const createAuditRequestSchema = z.object({
  target: z
    .string()
    .trim()
    .min(1, "Enter a domain, such as example.com")
    .max(253, "This does not look like a valid domain or URL."),
  /**
   * Which `AuditForm` instance submitted this request (its `idPrefix`, e.g.
   * "hero", "final-cta", "audit-page", or a free-tool page) — recorded as
   * an analytics property so "Hero audit started" and "Final CTA audit
   * started" (SRS §9.20) can be distinguished from the same event stream.
   * Never validated against a fixed enum: an unrecognised or missing value
   * must never block a real audit, since this is purely observational.
   */
  source: z.string().min(1).max(64).optional(),
});
export type CreateAuditRequest = z.infer<typeof createAuditRequestSchema>;

export const AUDIT_STATUSES = [
  "queued",
  "running",
  "completed",
  "completed_with_warnings",
  "incomplete",
  "target_unavailable",
  "blocked_for_safety",
  "rate_limited",
  "internal_failure",
  "engine_disabled",
] as const;
export type AuditStatus = (typeof AUDIT_STATUSES)[number];

export const AUDIT_STAGES = [
  "validating_target",
  "checking_reachability",
  "retrieving_policy_resources",
  "parsing_directives",
  "evaluating_crawlers",
  "checking_additional_signals",
  "generating_findings",
  "preparing_report",
] as const;
export type AuditStage = (typeof AUDIT_STAGES)[number];

export const createAuditResponseSchema = z.object({
  auditId: z.string(),
  status: z.enum(AUDIT_STATUSES),
  originalInput: z.string(),
  normalizedOrigin: z.string().nullable(),
});
export type CreateAuditResponse = z.infer<typeof createAuditResponseSchema>;

/** GET /api/audit/:auditId — audit progress/state (SRS FR-AUD-002). */
export const auditStateResponseSchema = z.object({
  auditId: z.string(),
  status: z.enum(AUDIT_STATUSES),
  currentStage: z.enum(AUDIT_STAGES).nullable(),
  completedStages: z.array(z.enum(AUDIT_STAGES)),
  startedAt: z.string().datetime(),
  completedAt: z.string().datetime().nullable(),
  message: z.string().nullable(),
});
export type AuditStateResponse = z.infer<typeof auditStateResponseSchema>;

/**
 * GET /api/audit/:auditId/report — full report contract (SRS §23). The
 * shape is intentionally defined now so the landing-page report preview and
 * the future real report renderer share one type, even though Part 1 has no
 * populated data to return through this contract.
 */
export const crawlerResultValueSchema = z.enum([
  "allowed",
  "blocked",
  "no_explicit_rule",
  "mixed",
  "unknown",
  "resource_unavailable",
  "not_evaluated",
]);

export const crawlerPurposeSchema = z.enum([
  "search",
  "training",
  "user_triggered",
  "agent",
  "advertising_validation",
  "research",
  "mixed",
  "unknown",
]);

export const findingSeveritySchema = z.enum(["critical", "high", "medium", "low", "information"]);

export const findingSchema = z.object({
  code: z.string(),
  severity: findingSeveritySchema,
  category: z.string(),
  title: z.string(),
  summary: z.string(),
  whatHappened: z.string(),
  whyItMatters: z.string(),
  evidenceSummary: z.string(),
  recommendedAction: z.string(),
  limitation: z.string().nullable(),
  confidence: z.enum(["high", "medium", "low"]),
  sourceUrl: z.string().url().nullable(),
  rulesetVersion: z.string(),
});
export type Finding = z.infer<typeof findingSchema>;

export const crawlerMatrixRowSchema = z.object({
  crawlerId: z.string(),
  crawlerName: z.string(),
  operator: z.string(),
  purpose: crawlerPurposeSchema,
  result: crawlerResultValueSchema,
  matchedRule: z.string().nullable(),
  matchedLineNumber: z.number().int().positive().nullable(),
  source: z.string(),
  lastVerified: z.string().datetime().nullable(),
  /**
   * Governed robots.txt-compliance caveat for this crawler (see
   * @crawlpact/registry's ROBOTS_COMPLIANCE_CAVEATS), present only for
   * crawlers whose own vendor documentation says a robots.txt rule may not
   * reliably control them. Optional so existing internal pipeline stages and
   * fixtures that predate this field remain valid without every call site
   * needing an update — it is a presentation-only annotation, not scan data.
   */
  robotsComplianceCaveat: z.string().nullable().optional(),
});
export type CrawlerMatrixRow = z.infer<typeof crawlerMatrixRowSchema>;

export const scoreCategoryBreakdownEntrySchema = z.object({
  label: z.string(),
  value: z.number().min(0).max(100),
});
export type ScoreCategoryBreakdownEntry = z.infer<typeof scoreCategoryBreakdownEntrySchema>;

export const policyHealthScoreSchema = z.union([
  z.object({
    state: z.literal("scored"),
    value: z.number().min(0).max(100),
    label: z.string(),
    categoryBreakdown: z.array(scoreCategoryBreakdownEntrySchema),
  }),
  z.object({ state: z.literal("incomplete") }),
]);

/**
 * Structured per-signal results (SRS §19, §30 free tools). `checked` is
 * true only when CrawlPact actually fetched and read the resource this
 * scan — distinct from `found`/`discovered`/`present`, which describe what
 * was in it. A tool page must never claim a result for a signal it never
 * checked.
 */
export const llmsTxtSignalSchema = z.object({
  checked: z.boolean(),
  found: z.boolean(),
  hasH1Heading: z.boolean(),
  linkedResources: z.array(z.string()),
  sizeBytes: z.number().int().min(0),
  issues: z.array(z.string()),
});
export type LlmsTxtSignal = z.infer<typeof llmsTxtSignalSchema>;

const rslDiagnosticSchema = z.object({
  severity: z.enum(["error", "warning", "info"]),
  code: z.string(),
  message: z.string(),
  line: z.number().int().nullable(),
});

const rslUsageStatusSchema = z.enum(["permitted", "prohibited", "not_permitted", "unspecified"]);
const rslTermsSchema = z.object({
  usage: z.array(z.string()),
  user: z.array(z.string()),
  geo: z.array(z.string()),
});

export const rslDiscoveryMethodSchema = z.enum([
  "robots_license",
  "http_link",
  "html_link",
  "html_inline",
  "legacy_well_known",
]);

/**
 * RSL 1.0 evaluation (ruleset 2026.10.1+). Absent on reports built by older
 * code; `evaluated: false` with a reason on scans recorded under an older
 * ruleset, which are never re-interpreted with the RSL 1.0 validator.
 */
export const rsl10SignalSchema = z.object({
  evaluated: z.boolean(),
  notEvaluatedReason: z.string().nullable(),
  /** How the evaluated document was found; null when none was found. */
  discovery: z
    .object({
      method: rslDiscoveryMethodSchema,
      url: z.string().nullable(),
      lineNumber: z.number().int().nullable(),
    })
    .nullable(),
  candidates: z.array(
    z.object({
      method: rslDiscoveryMethodSchema,
      url: z.string().nullable(),
      lineNumber: z.number().int().nullable(),
      appliesTo: z.enum(["all_crawlers", "named_crawlers"]),
      userAgents: z.array(z.string()),
    }),
  ),
  retrieved: z.boolean(),
  conformant: z.boolean().nullable(),
  namespace: z.string().nullable(),
  maxAgeDays: z.number().int().nullable(),
  contents: z.array(
    z.object({
      url: z.string(),
      licenseServer: z.string().nullable(),
      encrypted: z.boolean(),
      terms: z.string().nullable(),
      licenses: z.array(
        z.object({
          permits: rslTermsSchema,
          prohibits: rslTermsSchema,
          usage: z.object({
            search: rslUsageStatusSchema,
            "ai-index": rslUsageStatusSchema,
            "ai-input": rslUsageStatusSchema,
            "ai-train": rslUsageStatusSchema,
          }),
          payment: z.array(
            z.object({
              type: z.string(),
              standard: z.string().nullable(),
              custom: z.string().nullable(),
              amount: z.string().nullable(),
              currency: z.string().nullable(),
            }),
          ),
        }),
      ),
    }),
  ),
  diagnostics: z.array(rslDiagnosticSchema),
});
export type Rsl10Signal = z.infer<typeof rsl10SignalSchema>;

export const rslSignalSchema = z.object({
  checked: z.boolean(),
  discovered: z.boolean(),
  permits: z.array(z.string()),
  prohibits: z.array(z.string()),
  paymentTerms: z.array(z.string()),
  unsupportedElements: z.array(z.string()),
  issues: z.array(z.string()),
  rsl10: rsl10SignalSchema.optional(),
});
export type RslSignal = z.infer<typeof rslSignalSchema>;

export const contentSignalValueSchema = z.enum(["yes", "no", "unknown"]);

/**
 * robots.txt `Content-Signal` declarations (ruleset 2026.10.1+), the form
 * Cloudflare documents. `evaluated: false` (with a reason) on scans recorded
 * under an older ruleset, which only read the response header.
 */
export const robotsContentSignalsSchema = z.object({
  evaluated: z.boolean(),
  notEvaluatedReason: z.string().nullable(),
  declarationCount: z.number().int().nonnegative(),
  groups: z.array(
    z.object({
      userAgents: z.array(z.string()),
      groupStartLine: z.number().int(),
      isWildcard: z.boolean(),
      signals: z.record(z.string(), z.enum(["yes", "no", "conflicting"])),
      evidenceLines: z.record(z.string(), z.array(z.number().int())),
      useExtension: z
        .object({ value: z.string(), recognised: z.boolean(), lineNumber: z.number().int() })
        .nullable(),
      unknownKeys: z.record(z.string(), z.string()),
    }),
  ),
  issues: z.array(
    z.object({
      code: z.string(),
      severity: z.enum(["info", "warning", "error"]),
      lineNumber: z.number().int().nullable(),
      message: z.string(),
    }),
  ),
});
export type RobotsContentSignalsSignal = z.infer<typeof robotsContentSignalsSchema>;

/** `checked`/`present`/`recognised`/`unknownFields`/`raw` describe the
 * homepage `Content-Signal` *response header* — a transport Cloudflare does
 * not document, kept because CrawlPact has always reported it. */
export const contentSignalsSignalSchema = z.object({
  checked: z.boolean(),
  present: z.boolean(),
  recognised: z.record(z.string(), contentSignalValueSchema),
  unknownFields: z.record(z.string(), z.string()),
  raw: z.string().nullable(),
  robotsTxt: robotsContentSignalsSchema.optional(),
});
export type ContentSignalsSignal = z.infer<typeof contentSignalsSignalSchema>;

/**
 * robots.txt as parsed (RFC 9309 grouping): groups, sitemap lines and the
 * parser's own syntax issues, each with its line number. Read from the
 * persisted robots.txt snapshot. Optional on reports built by older code.
 */
export const robotsTxtSignalSchema = z.object({
  checked: z.boolean(),
  found: z.boolean(),
  statusCode: z.number().int().nullable(),
  sizeBytes: z.number().int().nonnegative(),
  lineCount: z.number().int().nonnegative(),
  groups: z.array(
    z.object({
      userAgents: z.array(z.string()),
      startLine: z.number().int(),
      endLine: z.number().int(),
      allowCount: z.number().int().nonnegative(),
      disallowCount: z.number().int().nonnegative(),
    }),
  ),
  sitemaps: z.array(
    z.object({ value: z.string(), lineNumber: z.number().int(), valid: z.boolean() }),
  ),
  issues: z.array(
    z.object({
      code: z.string(),
      severity: z.enum(["info", "warning", "error"]),
      lineNumber: z.number().int().nullable(),
      message: z.string(),
    }),
  ),
});
export type RobotsTxtSignal = z.infer<typeof robotsTxtSignalSchema>;

export const robotsMetaSignalSchema = z.object({
  checked: z.boolean(),
  metaRobots: z.string().nullable(),
  canonicalUrl: z.string().nullable(),
  policyReferenceLinks: z.array(z.string()),
  xRobotsTag: z.array(z.string()),
});
export type RobotsMetaSignal = z.infer<typeof robotsMetaSignalSchema>;

export const auditReportResponseSchema = z.object({
  auditId: z.string(),
  domain: z.string(),
  scanDate: z.string().datetime(),
  status: z.enum(AUDIT_STATUSES),
  preset: z.string().nullable(),
  score: policyHealthScoreSchema,
  crawlerMatrix: z.array(crawlerMatrixRowSchema),
  findings: z.array(findingSchema),
  // Phase 11: > 0 means this scan's real finding count exceeded
  // MAX_PERSISTED_FINDINGS and some were left out (highest-severity and
  // most-diverse-by-code kept, per selectFindingsForPersistence) — the
  // report UI must disclose this, never silently show a truncated list as
  // if it were complete.
  findingsOmittedCount: z.number().int().nonnegative(),
  registryVersion: z.string().nullable(),
  rulesetVersion: z.string().nullable(),
  limitations: z.array(z.string()),
  llmsTxt: llmsTxtSignalSchema,
  llmsFullTxt: llmsTxtSignalSchema,
  rsl: rslSignalSchema,
  contentSignals: contentSignalsSignalSchema,
  robotsMeta: robotsMetaSignalSchema,
  robotsTxt: robotsTxtSignalSchema.optional(),
});
export type AuditReportResponse = z.infer<typeof auditReportResponseSchema>;

/**
 * POST /api/audit/:auditId/continuation — Phase 5 (Anonymous Audit Result and
 * Account-Conversion Flow). Created when a viewer clicks a "Save and monitor"
 * / "Save without monitoring" CTA on an anonymous report, before they've
 * signed in. Carries only an opaque id and the account's stated intent — no
 * report content — see docs/security/PHASE_05_AUDIT_CONVERSION_THREAT_REVIEW.md.
 */
export const auditContinuationIntentSchema = z.enum(["save_and_monitor", "save_only"]);
export type AuditContinuationIntent = z.infer<typeof auditContinuationIntentSchema>;

export const createAuditContinuationRequestSchema = z.object({
  intendedAction: auditContinuationIntentSchema,
});
export type CreateAuditContinuationRequest = z.infer<typeof createAuditContinuationRequestSchema>;

export const createAuditContinuationResponseSchema = z.object({
  continuationId: z.string(),
  expiresAt: z.string().datetime(),
});
export type CreateAuditContinuationResponse = z.infer<typeof createAuditContinuationResponseSchema>;

/**
 * POST /api/audit/continuation/:continuationId — the authenticated handoff step. Consumes the
 * continuation exactly once and either adopts the anonymous scan or reruns it under the new
 * owner, then saves the domain (with monitoring left paused — enabling it is always a separate,
 * explicit PATCH /api/domains/:domainId step, never implied here).
 */
export const completeAuditContinuationResponseSchema = z.object({
  domainId: z.string(),
  canonicalOrigin: z.string(),
  baselineEstablished: z.boolean(),
  baselineStrategy: z.enum(["adopted", "rerun"]).nullable(),
  scoreValue: z.number().min(0).max(100).nullable(),
  monitoringEligible: z.boolean(),
  warning: z.string().nullable(),
});
export type CompleteAuditContinuationResponse = z.infer<
  typeof completeAuditContinuationResponseSchema
>;
