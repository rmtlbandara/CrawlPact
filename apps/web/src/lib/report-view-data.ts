import { eq } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { buildRobotsDiff, fullProposedText } from "@crawlpact/policy";
import type { DiffLine } from "@crawlpact/policy";
import { getScanReport } from "./get-scan-report";
import { HistoryUnavailableError } from "./history-archive";
import { scanResourcesOf } from "./scan-resources";

export type ReportViewData = {
  report: Awaited<ReturnType<typeof getScanReport>>;
  diffLines: DiffLine[] | null;
  proposedRobotsText: string | null;
  /** Why an existing report cannot be shown now (its archived evidence did not load). */
  unavailable?: string;
};

/** Shared between the direct report page and the public shared-report page — same rendering, different access rules. */
export async function loadReportViewData(
  db: Database,
  scanId: string,
  history?: R2Bucket,
): Promise<ReportViewData> {
  let report: ReportViewData["report"];
  try {
    report = await getScanReport(db, scanId, history);
  } catch (error) {
    if (!(error instanceof HistoryUnavailableError)) throw error;
    return { report: null, diffLines: null, proposedRobotsText: null, unavailable: error.message };
  }
  if (!report) return { report: null, diffLines: null, proposedRobotsText: null };

  const [scanRow] = await db
    .select({ recommendedAdditions: schema.scans.recommendedAdditions })
    .from(schema.scans)
    .where(eq(schema.scans.id, scanId))
    .limit(1);
  const resources = await scanResourcesOf(db, scanId, history);
  const resource = resources.find((row) => row.resourceType === "robots_txt");

  // Only a 2xx snapshot is a robots.txt file. A 4xx/5xx row stores the error body as evidence,
  // and the report already shows it as "not found" (get-scan-report.ts `isFoundStatus`), so the
  // diff and the proposed file start from an empty file rather than from an error page. This is
  // a rendering rule for every ruleset: it changes no persisted score, finding or addition.
  const found =
    resource?.statusCode !== null &&
    resource?.statusCode !== undefined &&
    resource.statusCode >= 200 &&
    resource.statusCode < 300;
  const originalText = found ? (resource.snapshotText ?? "") : "";
  const proposedAdditions: string[] = scanRow?.recommendedAdditions
    ? (JSON.parse(scanRow.recommendedAdditions) as string[])
    : [];

  return {
    report,
    diffLines: buildRobotsDiff(originalText, proposedAdditions),
    proposedRobotsText: fullProposedText(originalText, proposedAdditions),
  };
}
