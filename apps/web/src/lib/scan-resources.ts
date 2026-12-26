import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { eq, getTableColumns, sql } from "drizzle-orm";
import { archivedResources } from "./history-archive";

/**
 * Migration 0054 (storage plan, 2026-12-22): a scan resource's snapshot is
 * either inline (`scan_resources.snapshot_text`, every row written before
 * 0054) or shared in `snapshot_blobs` through `snapshot_hash` (every row
 * written since). Every read of snapshot text goes through this module so
 * callers always see one `snapshotText` value, whichever place holds it.
 *
 * The join is always from an already-scoped `scan_resources` row, so access
 * control is unchanged: a blob is only ever reachable through a scan the
 * caller could already read.
 */
export const snapshotTextColumn = sql<
  string | null
>`coalesce(${schema.scanResources.snapshotText}, ${schema.snapshotBlobs.text})`;

const scanResourceColumns = {
  ...getTableColumns(schema.scanResources),
  snapshotText: snapshotTextColumn,
};

/** `SELECT scan_resources.* ` with `snapshotText` resolved. Add `.where(...)`. */
export function selectScanResources(db: Database) {
  return db
    .select(scanResourceColumns)
    .from(schema.scanResources)
    .leftJoin(
      schema.snapshotBlobs,
      eq(schema.snapshotBlobs.hash, schema.scanResources.snapshotHash),
    );
}

/**
 * Every resource of one scan, from D1 or from the history archive (migration 0058). Use this for
 * any scan a person can pick from history. Queries over a domain's newest scans can keep using
 * `selectScanResources`, because those never leave D1. Throws `HistoryUnavailableError` rather
 * than returning an empty list, so an unreadable archive never looks like a missing robots.txt.
 */
export async function scanResourcesOf(
  db: Database,
  scanId: string,
  history?: R2Bucket,
): Promise<Array<typeof schema.scanResources.$inferSelect>> {
  const inDatabase = () => selectScanResources(db).where(eq(schema.scanResources.scanId, scanId));
  const rows = await inDatabase();
  if (rows.length > 0) return rows;
  const [scan] = await db
    .select({ archiveId: schema.scans.archiveId })
    .from(schema.scans)
    .where(eq(schema.scans.id, scanId))
    .limit(1);
  // A restore can finish between these reads. The rows are back in the database then, so look there
  // once more before saying that there are none, or that the archive cannot be read.
  if (!scan?.archiveId) return inDatabase();
  try {
    return await archivedResources(db, history, scanId, scan.archiveId);
  } catch (error) {
    const restored = await inDatabase();
    if (restored.length > 0) return restored;
    throw error;
  }
}
