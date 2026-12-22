import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { eq, getTableColumns, sql } from "drizzle-orm";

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

/** For a caller that selects its own columns: join this, then use `snapshotTextColumn`. */
export const snapshotBlobJoin = [
  schema.snapshotBlobs,
  eq(schema.snapshotBlobs.hash, schema.scanResources.snapshotHash),
] as const;
