import { eq, inArray } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { getRobotsComplianceCaveat } from "@crawlpact/registry";
import { getRegistryVersionSnapshotMap, type CanonicalCrawlerSnapshot } from "./registry-snapshot";
import type {
  AuditReportResponse,
  AuditStateResponse,
  ContentSignalsSignal,
  CrawlerMatrixRow,
  LlmsTxtSignal,
  RobotsMetaSignal,
  RslSignal,
} from "@crawlpact/core";
import {
  isHtmlMetaEvidence,
  parseContentSignals,
  parseHtmlSignals,
  parseLlmsTxt,
  parseRsl,
} from "@crawlpact/scanner";
import {
  SCORE_CATEGORY_LABELS,
  SCORE_CATEGORY_ORDER,
  scoreLabelFor,
  type ScoreCategory,
} from "@crawlpact/policy";

type ScanResourceRow = typeof schema.scanResources.$inferSelect;

function isFoundStatus(statusCode: number | null): boolean {
  return statusCode !== null && statusCode >= 200 && statusCode < 300;
}

const EMPTY_LLMS_TXT_SIGNAL: LlmsTxtSignal = {
  checked: false,
  found: false,
  hasH1Heading: false,
  linkedResources: [],
  sizeBytes: 0,
  issues: [],
};

function buildLlmsTxtSignal(row: ScanResourceRow | undefined): LlmsTxtSignal {
  if (!row || row.snapshotText === null) return EMPTY_LLMS_TXT_SIGNAL;
  return { checked: true, found: isFoundStatus(row.statusCode), ...parseLlmsTxt(row.snapshotText) };
}

const EMPTY_RSL_SIGNAL: RslSignal = {
  checked: false,
  discovered: false,
  permits: [],
  prohibits: [],
  paymentTerms: [],
  unsupportedElements: [],
  issues: [],
};

function buildRslSignal(row: ScanResourceRow | undefined): RslSignal {
  if (!row || row.snapshotText === null) return EMPTY_RSL_SIGNAL;
  return { checked: true, ...parseRsl(row.snapshotText) };
}

function buildContentSignalsSignal(row: ScanResourceRow | undefined): ContentSignalsSignal {
  if (!row || row.snapshotText === null) {
    return { checked: false, present: false, recognised: {}, unknownFields: {}, raw: null };
  }
  if (row.snapshotText.length === 0) {
    return { checked: true, present: false, recognised: {}, unknownFields: {}, raw: null };
  }
  const parsed = parseContentSignals(row.snapshotText);
  return { checked: true, present: true, ...parsed };
}

export type CrawlerMatrixSourceRow = {
  crawlerId: string;
  result: CrawlerMatrixRow["result"];
  matchedRule: string | null;
  matchedLineNumber: number | null;
  crawlerName: string;
  operatorName: string;
  purpose: CrawlerMatrixRow["purpose"];
  lastVerifiedAt: string | null;
};

/** Extracted so the `robotsComplianceCaveat` wiring is unit-testable without
 * a full scan pipeline/D1 harness — see build-crawler-matrix-row.test.ts. */
export function buildCrawlerMatrixRow(row: CrawlerMatrixSourceRow) {
  return {
    crawlerId: row.crawlerId,
    crawlerName: row.crawlerName,
    operator: row.operatorName,
    purpose: row.purpose,
    result: row.result,
    matchedRule: row.matchedRule,
    matchedLineNumber: row.matchedLineNumber,
    source: "robots.txt",
    lastVerified: row.lastVerifiedAt,
    robotsComplianceCaveat: getRobotsComplianceCaveat(row.crawlerName),
  };
}

function buildRobotsMetaSignal(
  htmlMetaRow: ScanResourceRow | undefined,
  httpHeadersRow: ScanResourceRow | undefined,
): RobotsMetaSignal {
  const xRobotsTag: string[] = httpHeadersRow?.snapshotText
    ? (JSON.parse(httpHeadersRow.snapshotText) as string[])
    : [];
  if (!htmlMetaRow || htmlMetaRow.snapshotText === null) {
    return {
      checked: false,
      metaRobots: null,
      canonicalUrl: null,
      policyReferenceLinks: [],
      xRobotsTag,
    };
  }
  // Phase 11 (RISK-007): rows written after this phase store a minimised
  // JSON evidence blob (buildHtmlMetaEvidence) rather than raw HTML — parse
  // it directly rather than re-running signal extraction on it. Rows written
  // before this phase still hold raw HTML and are read exactly as before, so
  // old scans remain fully readable without any migration/backfill.
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(htmlMetaRow.snapshotText);
  } catch {
    parsedJson = null;
  }
  const parsed = isHtmlMetaEvidence(parsedJson)
    ? parsedJson
    : parseHtmlSignals(htmlMetaRow.snapshotText);
  return {
    checked: true,
    metaRobots: parsed.metaRobots,
    canonicalUrl: parsed.canonicalUrl,
    policyReferenceLinks: parsed.policyReferenceLinks,
    xRobotsTag,
  };
}

/**
 * Reads a persisted scan back out of D1 and assembles it into the
 * `auditReportResponseSchema` / `auditStateResponseSchema` shapes defined in
 * Part 1 (`packages/core`). This is the only place that shape is built from
 * stored rows, so the API route and the report page can never drift from
 * each other.
 */
export async function getScanState(
  db: Database,
  scanId: string,
): Promise<AuditStateResponse | null> {
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId)).limit(1);
  if (!scan) return null;

  return {
    auditId: scan.id,
    status: scan.status,
    currentStage: null,
    completedStages: [
      "validating_target",
      "checking_reachability",
      "retrieving_policy_resources",
      "parsing_directives",
      "evaluating_crawlers",
      "checking_additional_signals",
      "generating_findings",
      "preparing_report",
    ],
    startedAt: scan.startedAt,
    completedAt: scan.completedAt,
    message: null,
  };
}

export async function getScanReport(
  db: Database,
  scanId: string,
): Promise<AuditReportResponse | null> {
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId)).limit(1);
  if (!scan) return null;

  const crawlerResultRows = await db
    .select({
      crawlerId: schema.scanCrawlerResults.crawlerId,
      result: schema.scanCrawlerResults.result,
      matchedRule: schema.scanCrawlerResults.matchedRule,
      matchedLineNumber: schema.scanCrawlerResults.matchedLineNumber,
    })
    .from(schema.scanCrawlerResults)
    .where(eq(schema.scanCrawlerResults.scanId, scanId));

  // Phase 15 fix: a historical scan must display the crawler identity
  // (name/operator/purpose/last-verified) exactly as it existed in the
  // registry release the scan actually recorded (`scan.registryVersionId`),
  // not whatever the live, mutable `crawlers` row says today — otherwise
  // correcting a crawler's classification retroactively rewrites every past
  // report that ever mentioned it. Scans recorded before `registryVersionId`
  // existed (pre-Phase-6) have no frozen release to resolve against; those
  // fall back to a live join, a disclosed pre-existing compatibility gap
  // rather than a new one.
  const snapshotMap: Map<string, CanonicalCrawlerSnapshot> = scan.registryVersionId
    ? await getRegistryVersionSnapshotMap(db, scan.registryVersionId)
    : new Map();

  const unresolvedCrawlerIds = crawlerResultRows
    .filter((row) => !snapshotMap.has(row.crawlerId))
    .map((row) => row.crawlerId);
  const liveFallback = new Map<
    string,
    {
      name: string;
      operatorName: string;
      purpose: CanonicalCrawlerSnapshot["purpose"];
      lastVerifiedAt: string | null;
    }
  >();
  if (unresolvedCrawlerIds.length > 0) {
    const liveRows = await db
      .select({
        crawlerId: schema.crawlers.id,
        crawlerName: schema.crawlers.name,
        operatorName: schema.crawlerOperators.name,
        purpose: schema.crawlers.purpose,
        lastVerifiedAt: schema.crawlers.lastVerifiedAt,
      })
      .from(schema.crawlers)
      .innerJoin(
        schema.crawlerOperators,
        eq(schema.crawlers.operatorId, schema.crawlerOperators.id),
      )
      .where(inArray(schema.crawlers.id, unresolvedCrawlerIds));
    for (const row of liveRows) {
      liveFallback.set(row.crawlerId, {
        name: row.crawlerName,
        operatorName: row.operatorName,
        purpose: row.purpose,
        lastVerifiedAt: row.lastVerifiedAt,
      });
    }
  }

  const crawlerResults = crawlerResultRows.map((row) => {
    const snapshot = snapshotMap.get(row.crawlerId);
    const fallback = liveFallback.get(row.crawlerId);
    return {
      crawlerId: row.crawlerId,
      result: row.result,
      matchedRule: row.matchedRule,
      matchedLineNumber: row.matchedLineNumber,
      crawlerName: snapshot?.name ?? fallback?.name ?? "Unknown crawler",
      operatorName: snapshot?.operatorName ?? fallback?.operatorName ?? "Unknown operator",
      purpose: snapshot?.purpose ?? fallback?.purpose ?? "unknown",
      lastVerifiedAt: snapshot?.lastVerifiedAt ?? fallback?.lastVerifiedAt ?? null,
    };
  });

  const findingRows = await db
    .select()
    .from(schema.findings)
    .where(eq(schema.findings.scanId, scanId));

  const resourceRows = await db
    .select()
    .from(schema.scanResources)
    .where(eq(schema.scanResources.scanId, scanId));
  const resourceByType = (type: ScanResourceRow["resourceType"]) =>
    resourceRows.find((r) => r.resourceType === type);

  const [registryVersion] = scan.registryVersionId
    ? await db
        .select({ versionLabel: schema.registryVersions.versionLabel })
        .from(schema.registryVersions)
        .where(eq(schema.registryVersions.id, scan.registryVersionId))
        .limit(1)
    : [];

  const [rulesetVersion] = scan.rulesetVersionId
    ? await db
        .select({ versionLabel: schema.rulesetVersions.versionLabel })
        .from(schema.rulesetVersions)
        .where(eq(schema.rulesetVersions.id, scan.rulesetVersionId))
        .limit(1)
    : [];

  return {
    auditId: scan.id,
    domain: scan.canonicalOrigin,
    scanDate: scan.startedAt,
    status: scan.status,
    preset: scan.preset,
    score:
      scan.scoreState === "scored" && scan.score !== null
        ? {
            state: "scored",
            value: scan.score,
            label: scoreLabelFor(scan.score),
            categoryBreakdown: buildCategoryBreakdown(scan.scoreBreakdown),
          }
        : { state: "incomplete" },
    crawlerMatrix: crawlerResults.map(buildCrawlerMatrixRow),
    findings: findingRows.map((finding) => {
      const evidence = JSON.parse(finding.evidence) as { evidenceSummary?: string };
      return {
        code: finding.findingCode,
        severity: finding.severity,
        category: finding.category,
        title: finding.title,
        summary: finding.summary,
        whatHappened: finding.summary,
        whyItMatters: finding.businessImpact,
        evidenceSummary: evidence.evidenceSummary ?? finding.summary,
        recommendedAction: finding.recommendedAction,
        limitation: finding.confidence !== "high" ? "This finding's confidence is not high." : null,
        confidence: finding.confidence,
        sourceUrl: finding.sourceUrl,
        rulesetVersion: rulesetVersion?.versionLabel ?? finding.rulesetVersionId,
      };
    }),
    findingsOmittedCount: scan.findingsOmittedCount,
    registryVersion: registryVersion?.versionLabel ?? null,
    rulesetVersion: rulesetVersion?.versionLabel ?? null,
    limitations: [
      "This result reflects the website's declared crawler instructions. It does not prove that every crawler will obey them.",
      "Only the homepage and a bounded set of policy resources were inspected — not the entire website.",
    ],
    llmsTxt: buildLlmsTxtSignal(resourceByType("llms_txt")),
    llmsFullTxt: buildLlmsTxtSignal(resourceByType("llms_full_txt")),
    rsl: buildRslSignal(resourceByType("rsl")),
    contentSignals: buildContentSignalsSignal(resourceByType("content_signals")),
    robotsMeta: buildRobotsMetaSignal(resourceByType("html_meta"), resourceByType("http_headers")),
  };
}

function buildCategoryBreakdown(raw: string | null): { label: string; value: number }[] {
  if (!raw) return [];
  const parsed = JSON.parse(raw) as Partial<Record<ScoreCategory, number>>;
  return SCORE_CATEGORY_ORDER.filter((category) => typeof parsed[category] === "number").map(
    (category) => ({ label: SCORE_CATEGORY_LABELS[category], value: parsed[category] as number }),
  );
}
