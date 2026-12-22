/**
 * Migration 0055 (storage plan, 2026-12-22): one stored copy of each distinct
 * scan evaluation.
 *
 * A scan's crawler results and findings used to be written as per-scan rows
 * (~24 crawler rows with three indexes, plus findings): about 13 of the ~19 KB
 * each scan added to D1 after migration 0054. Most scans of a saved domain
 * evaluate to exactly the same output as the one before (130 production scans
 * held 30 distinct evaluations on 2026-12-22), so the output is now stored once
 * in `evaluation_blobs` and each scan references it by hash.
 *
 * Every scan still runs a full evaluation. Only identical stored output is
 * shared, and the key also covers the ruleset version, registry version and
 * preset, so a changed ruleset always produces its own record even when the
 * website files are identical. Per-scan values (scan id, row ids, timestamps,
 * status, score) stay on the scan; the `scan_crawler_results_all` and
 * `findings_all` views rebuild the exact per-scan rows the two tables held.
 */
import { sha256Hex } from "./persist-scan";

export const EVALUATION_BLOB_FORMAT_VERSION = 1;

/** Largest evaluation (UTF-8 bytes of both JSON columns) stored as one shared row. D1 limits a
 * string or row to 2,000,000 bytes; half that leaves room for the other columns and encoding.
 * Larger evaluations keep the per-scan rows. */
export const EVALUATION_BLOB_MAX_BYTES = 1_000_000;

type CrawlerEvaluation = {
  crawlerId: string;
  result: string;
  matchedRule: string | null;
  matchedLineNumber: number | null;
};

type PersistedFinding = {
  code: string;
  severity: string;
  category: string;
  title: string;
  summary: string;
  evidenceSummary: string;
  fingerprint: string;
  affectedCrawlerId: string | null;
  whyItMatters: string;
  recommendedAction: string;
  confidence: string;
  sourceUrl: string | null;
};

export type EvaluationBlob = {
  hash: string;
  robotsSource: boolean;
  crawlerResults: string;
  findings: string;
  byteLength: number;
};

/**
 * Builds the stored record for one scan's evaluation. Field values match what
 * persist-scan.ts wrote to `scan_crawler_results` and `findings` before
 * migration 0055, column for column.
 */
export async function buildEvaluationBlob(input: {
  rulesetVersionId: string;
  registryVersionId: string;
  preset: string;
  robotsSource: boolean;
  crawlerEvaluations: readonly CrawlerEvaluation[];
  findings: readonly PersistedFinding[];
}): Promise<EvaluationBlob> {
  const crawlerResults = JSON.stringify(
    input.crawlerEvaluations.map((e) => [
      e.crawlerId,
      e.result,
      e.matchedRule ?? null,
      e.matchedLineNumber ?? null,
    ]),
  );
  const findings = JSON.stringify(
    input.findings.map((f) => ({
      code: f.code,
      severity: f.severity,
      category: f.category,
      title: f.title,
      summary: f.summary,
      evidence: JSON.stringify({ evidenceSummary: f.evidenceSummary, fingerprint: f.fingerprint }),
      affectedCrawlerId: f.affectedCrawlerId ?? null,
      businessImpact: f.whyItMatters,
      recommendedAction: f.recommendedAction,
      confidence: f.confidence,
      sourceUrl: f.sourceUrl ?? null,
      rulesetVersionId: input.rulesetVersionId,
      fingerprint: f.fingerprint,
    })),
  );
  const hash = await sha256Hex(
    JSON.stringify({
      v: EVALUATION_BLOB_FORMAT_VERSION,
      rulesetVersionId: input.rulesetVersionId,
      registryVersionId: input.registryVersionId,
      preset: input.preset,
      robotsSource: input.robotsSource,
      crawlerResults,
      findings,
    }),
  );
  const encoder = new TextEncoder();
  return {
    hash,
    robotsSource: input.robotsSource,
    crawlerResults,
    findings,
    byteLength: encoder.encode(crawlerResults).length + encoder.encode(findings).length,
  };
}
