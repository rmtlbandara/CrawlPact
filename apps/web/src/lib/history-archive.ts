import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { eq, inArray, like, lt, sql } from "drizzle-orm";
import { EXPORT_MAX_VERIFICATIONS_PER_BASELINE } from "./policy/export";
import { getIntConfig, getStringConfig } from "./runtime-config";

/**
 * Storage expansion (migration 0058, docs/operations/STORAGE_EXPANSION_RUNBOOK.md). Old scan
 * evidence never changes and is rarely read, but it is most of what the database holds. This
 * module moves it to a private R2 bucket, one object per domain, kind and calendar month, and
 * brings it back.
 *
 * Order matters. The object is written, read back and checked before one D1 transaction records
 * the manifest and removes the rows. If anything fails before that transaction, D1 still holds
 * everything and the stray object is swept later. If anything fails after it, the manifest is
 * already there.
 *
 * What never moves: evidence from the last 120 days or so, a domain's newest 30 scans, and every
 * verification the policy export can still return. So monitoring, comparisons with the previous
 * scan, baseline checks and exports read D1 only.
 */

/** Whole months only: a month moves once it ended at least this long ago. */
const HOT_DAYS = 120;
const HOT_SCANS = 30;
/** D1 Time Travel can restore 30 days back, so an unreferenced object is kept that long. */
const ORPHAN_DAYS = 30;
/** D1 binds at most 100 values in one statement. */
const DELETE_CHUNK = 100;
const PREFIX = "history/";

type ResourceRow = typeof schema.scanResources.$inferSelect;
type VerificationRow = typeof schema.baselineVerifications.$inferSelect;
type Payload = {
  version: 1;
  resources: ResourceRow[];
  verifications: VerificationRow[];
  /** Snapshot text by SHA-256, so a file that did not change is stored once per object. */
  snapshots: Record<string, string>;
};
type Archive = typeof schema.historyArchives.$inferSelect;
type Batch = Pick<Archive, "domainId" | "period" | "kind">;

export const HISTORY_UNAVAILABLE =
  "This older report cannot be opened right now. Try again in a few minutes.";

/** The evidence exists but cannot be read now. Never report it as "no file found". */
export class HistoryUnavailableError extends ApiError {
  constructor(readonly reason: string) {
    super("EVIDENCE_UNAVAILABLE", HISTORY_UNAVAILABLE);
    this.name = "HistoryUnavailableError";
    console.error("history archive read failed", { reason });
  }
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: GenericTransformStream) {
  const body = new Response(bytes).body!.pipeThrough(stream as TransformStream);
  return new Uint8Array(await new Response(body).arrayBuffer());
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function readObject(bucket: R2Bucket, key: string, expected: string): Promise<Payload> {
  let object: R2ObjectBody | null;
  try {
    object = await bucket.get(key);
  } catch {
    throw new HistoryUnavailableError("storage did not respond");
  }
  if (!object) throw new HistoryUnavailableError("the stored file is missing");
  const bytes = new Uint8Array(await object.arrayBuffer());
  if ((await sha256(bytes)) !== expected)
    throw new HistoryUnavailableError("the stored file does not match its checksum");
  const json = await pipe(bytes, new DecompressionStream("gzip"));
  return JSON.parse(new TextDecoder().decode(json)) as Payload;
}

/** The start of the month that contains `now - HOT_DAYS`. */
function cutoff(now: Date): string {
  return `${new Date(now.getTime() - HOT_DAYS * 864e5).toISOString().slice(0, 7)}-01`;
}

/** Oldest months that are wholly out of the hot range. */
async function dueBatches(db: Database, now: Date, limit: number): Promise<Batch[]> {
  const before = cutoff(now);
  const resources = await db.all<Batch>(sql`
    SELECT domain_id AS domainId, substr(started_at, 1, 7) AS period, 'resources' AS kind FROM (
      SELECT domain_id, started_at, archive_id,
        ROW_NUMBER() OVER (PARTITION BY domain_id ORDER BY started_at DESC, id DESC) AS newer
      FROM scans WHERE domain_id IS NOT NULL
    ) GROUP BY domain_id, period
    HAVING min(newer) > ${HOT_SCANS} AND max(started_at) < ${before} AND count(archive_id) = 0
    ORDER BY period LIMIT ${limit}`);
  if (resources.length >= limit) return resources;
  const verifications = await db.all<Batch>(sql`
    SELECT domain_id AS domainId, substr(created_at, 1, 7) AS period, 'verifications' AS kind FROM (
      SELECT domain_id, created_at,
        ROW_NUMBER() OVER (PARTITION BY baseline_id ORDER BY created_at DESC, id DESC) AS newer
      FROM baseline_verifications
    ) GROUP BY domain_id, period
    HAVING min(newer) > ${EXPORT_MAX_VERIFICATIONS_PER_BASELINE + 1} AND max(created_at) < ${before}
    ORDER BY period LIMIT ${limit - resources.length}`);
  return [...resources, ...verifications];
}

async function collect(db: Database, batch: Batch): Promise<Payload & { scanIds: string[] }> {
  const payload: Payload = { version: 1, resources: [], verifications: [], snapshots: {} };
  const inPeriod = `${batch.period}-%`;
  if (batch.kind === "verifications") {
    const v = schema.baselineVerifications;
    payload.verifications = await db
      .select()
      .from(v)
      .where(sql`${v.domainId} = ${batch.domainId} AND ${like(v.createdAt, inPeriod)}`);
    return { ...payload, scanIds: [] };
  }
  const s = schema.scans;
  const r = schema.scanResources;
  const scope = sql`${s.domainId} = ${batch.domainId} AND ${like(s.startedAt, inPeriod)}`;
  const scans = await db.select({ id: s.id }).from(s).where(scope);
  const rows = await db
    .select({ row: r, text: schema.snapshotBlobs.text })
    .from(r)
    .innerJoin(s, eq(s.id, r.scanId))
    .leftJoin(schema.snapshotBlobs, eq(schema.snapshotBlobs.hash, r.snapshotHash))
    .where(scope);
  for (const { row, text } of rows) {
    payload.resources.push(row);
    if (row.snapshotHash && text !== null) payload.snapshots[row.snapshotHash] = text;
  }
  return { ...payload, scanIds: scans.map((scan) => scan.id) };
}

/** Moves one domain-month. Returns how many rows left D1. */
export async function archiveBatch(
  db: Database,
  bucket: R2Bucket,
  batch: Batch,
  now: Date = new Date(),
): Promise<number> {
  const { scanIds, ...payload } = await collect(db, batch);
  const rows = payload.resources.length + payload.verifications.length;
  if (rows === 0 && scanIds.length === 0) return 0;

  const id = crypto.randomUUID();
  const objectKey = `${PREFIX}${batch.domainId}/${batch.period}-${batch.kind}-${id}.json.gz`;
  const bytes = await pipe(
    new TextEncoder().encode(JSON.stringify(payload)),
    new CompressionStream("gzip"),
  );
  const checksum = await sha256(bytes);
  await bucket.put(objectKey, bytes, { httpMetadata: { contentType: "application/gzip" } });
  const stored = await readObject(bucket, objectKey, checksum);
  if (stored.resources.length + stored.verifications.length !== rows)
    throw new Error("The stored archive does not hold every row.");

  const dates = [
    ...payload.resources.map((row) => row.fetchedAt),
    ...payload.verifications.map((row) => row.createdAt),
  ];
  const manifest = db.insert(schema.historyArchives).values({
    id,
    domainId: batch.domainId,
    kind: batch.kind,
    period: batch.period,
    objectKey,
    sha256: checksum,
    byteLength: bytes.byteLength,
    rowCount: rows,
    lastAt: dates.sort().at(-1) ?? `${batch.period}-01T00:00:00.000Z`,
    createdAt: now.toISOString(),
  });
  // The unique manifest key makes a second run on the same month fail as a whole. Rows are named
  // by the ids that were stored, so a row the object does not hold is never removed.
  if (batch.kind === "verifications") {
    const ids = JSON.stringify(payload.verifications.map((row) => row.id));
    await db.batch([
      manifest,
      db
        .delete(schema.baselineVerifications)
        .where(sql`${schema.baselineVerifications.id} IN (SELECT value FROM json_each(${ids}))`),
    ]);
    return rows;
  }
  const resourceIds = JSON.stringify(payload.resources.map((row) => row.id));
  const scans = JSON.stringify(scanIds);
  await db.batch([
    manifest,
    db
      .update(schema.scans)
      .set({ archiveId: id })
      .where(sql`${schema.scans.id} IN (SELECT value FROM json_each(${scans}))`),
    // Rows written before migration 0055 point at the robots.txt resource; nothing reads it.
    db
      .update(schema.scanCrawlerResults)
      .set({ sourceResourceId: null })
      .where(
        sql`${schema.scanCrawlerResults.scanId} IN (SELECT value FROM json_each(${scans}))
          AND ${schema.scanCrawlerResults.sourceResourceId} IS NOT NULL`,
      ),
    db
      .delete(schema.scanResources)
      .where(sql`${schema.scanResources.id} IN (SELECT value FROM json_each(${resourceIds}))`),
  ]);
  return rows;
}

/** Puts one archive back in D1. Rows of a scan that has since been deleted are left out. */
export async function restoreArchive(
  db: Database,
  bucket: R2Bucket,
  archive: Archive,
): Promise<number> {
  const payload = await readObject(bucket, archive.objectKey, archive.sha256);
  const scanIds = new Set(
    (
      await db
        .select({ id: schema.scans.id })
        .from(schema.scans)
        .where(eq(schema.scans.archiveId, archive.id))
    ).map((row) => row.id),
  );
  const resources = payload.resources.filter((row) => scanIds.has(row.scanId));
  const wanted = new Set(resources.map((row) => row.snapshotHash));
  const createdAt = archive.createdAt;
  const blobs = Object.entries(payload.snapshots)
    .filter(([hash]) => wanted.has(hash))
    .map(([hash, text]) => ({
      hash,
      text,
      byteLength: new TextEncoder().encode(text).byteLength,
      createdAt,
    }));

  // A verification needs its baseline, and its scan if that is still retained.
  const existing = async (ids: Array<string | null>, table: "scans" | "policy_baselines") => {
    const list = JSON.stringify([...new Set(ids.filter((id) => id !== null))]);
    const rows = await db.all<{ id: string }>(
      sql`SELECT id FROM ${sql.identifier(table)} WHERE id IN (SELECT value FROM json_each(${list}))`,
    );
    return new Set(rows.map((row) => row.id));
  };
  const v = payload.verifications;
  const [baselines, scans] = v.length
    ? await Promise.all([
        existing(
          v.map((row) => row.baselineId),
          "policy_baselines",
        ),
        existing(
          v.map((row) => row.scanId),
          "scans",
        ),
      ])
    : [new Set<string>(), new Set<string>()];
  const verifications = v
    .filter((row) => baselines.has(row.baselineId))
    .map((row) => ({ ...row, scanId: row.scanId && scans.has(row.scanId) ? row.scanId : null }));

  // These row counts stay within D1's 100 bound values per statement.
  const chunks = <T>(rows: T[], size: number) =>
    Array.from({ length: Math.ceil(rows.length / size) }, (_, i) =>
      rows.slice(i * size, (i + 1) * size),
    );
  await db.batch([
    db.update(schema.scans).set({ archiveId: null }).where(eq(schema.scans.archiveId, archive.id)),
    ...chunks(blobs, 20).map((part) =>
      db.insert(schema.snapshotBlobs).values(part).onConflictDoNothing(),
    ),
    ...chunks(resources, 5).map((part) => db.insert(schema.scanResources).values(part)),
    ...chunks(verifications, 8).map((part) => db.insert(schema.baselineVerifications).values(part)),
    db.delete(schema.historyArchives).where(eq(schema.historyArchives.id, archive.id)),
  ]);
  return resources.length + verifications.length;
}

export type HistoryJobResult = { mode: string; batches: number; rows: number; failed: number };

/** One bounded hourly step in the direction `history_archive_mode` names. */
export async function runHistoryArchive(
  db: Database,
  bucket: R2Bucket | undefined,
  now: Date = new Date(),
): Promise<HistoryJobResult | null> {
  const mode = await getStringConfig(db, "history_archive_mode", "off");
  if (mode !== "archive" && mode !== "restore") return null;
  if (!bucket) throw new Error("The history archive bucket is not bound.");
  const limit = Math.max(1, Math.min(200, await getIntConfig(db, "history_archive_batch", 40)));
  const result: HistoryJobResult = { mode, batches: 0, rows: 0, failed: 0 };
  const step = async (work: () => Promise<number>) => {
    try {
      result.rows += await work();
      result.batches += 1;
    } catch (error) {
      result.failed += 1;
      console.error("history archive step failed", { mode, error });
    }
  };
  if (mode === "archive") {
    for (const batch of await dueBatches(db, now, limit))
      await step(() => archiveBatch(db, bucket, batch, now));
  } else {
    // Newest first: recent months are the ones people open.
    const rows = await db
      .select()
      .from(schema.historyArchives)
      .orderBy(sql`${schema.historyArchives.period} DESC`)
      .limit(limit);
    for (const archive of rows) await step(() => restoreArchive(db, bucket, archive));
  }
  return result;
}

const cache = new WeakMap<R2Bucket, { id: string; payload: Promise<Payload> }>();

/** One archived scan's resources, with snapshot text resolved. */
export async function archivedResources(
  db: Database,
  bucket: R2Bucket | undefined,
  scanId: string,
  archiveId: string,
): Promise<ResourceRow[]> {
  if (!bucket) throw new HistoryUnavailableError("storage is not connected");
  // A comparison reads the same object several times in one request.
  let hit = cache.get(bucket);
  if (hit?.id !== archiveId) {
    const [archive] = await db
      .select()
      .from(schema.historyArchives)
      .where(eq(schema.historyArchives.id, archiveId))
      .limit(1);
    if (!archive) throw new HistoryUnavailableError("its record was removed");
    hit = { id: archiveId, payload: readObject(bucket, archive.objectKey, archive.sha256) };
    cache.set(bucket, hit);
  }
  const { resources, snapshots } = await hit.payload.catch((error: unknown) => {
    cache.delete(bucket);
    throw error;
  });
  return resources
    .filter((row) => row.scanId === scanId)
    .map((row) => ({
      ...row,
      snapshotText:
        row.snapshotText ?? (row.snapshotHash ? (snapshots[row.snapshotHash] ?? null) : null),
    }));
}

export type HistorySweepResult = { checked: number; missing: number; deleted: number };

/**
 * Daily check of the bucket: every record has its file, and a file no record names (a failed run, a
 * deleted domain, an expired archive) is deleted 30 days after it was first seen. A missing file is
 * reported, never repaired by guessing. Keys start with a random UUID, so its first character
 * splits the work into sixteen parts that fit in memory.
 */
export async function sweepHistoryArchive(
  db: Database,
  bucket: R2Bucket,
  now: Date = new Date(),
): Promise<HistorySweepResult> {
  const o = schema.historyArchiveOrphans;
  const result: HistorySweepResult = { checked: 0, missing: 0, deleted: 0 };
  for (const part of "0123456789abcdef") {
    const prefix = `${PREFIX}${part}`;
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await bucket.list({ prefix, cursor });
      for (const { key } of page.objects) seen.add(key);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    // Records are read after the files, so a file written meanwhile is never seen as unreferenced.
    const records = await db
      .select({ key: schema.historyArchives.objectKey })
      .from(schema.historyArchives)
      .where(like(schema.historyArchives.objectKey, `${prefix}%`));
    const known = new Set(records.map((row) => row.key));
    result.checked += seen.size;
    for (const { key } of records) {
      // A record can be newer than the listing, so look for its file once more before reporting.
      if (!seen.has(key) && !(await bucket.head(key))) result.missing += 1;
    }
    const list = JSON.stringify([...seen].filter((key) => !known.has(key)));
    await db
      .delete(o)
      .where(
        sql`${like(o.objectKey, `${prefix}%`)} AND ${o.objectKey} NOT IN (SELECT value FROM json_each(${list}))`,
      );
    await db.run(
      sql`INSERT OR IGNORE INTO history_archive_orphans (object_key, found_at)
        SELECT value, ${now.toISOString()} FROM json_each(${list})`,
    );
  }
  const due = await db
    .select({ key: o.objectKey })
    .from(o)
    .where(lt(o.foundAt, new Date(now.getTime() - ORPHAN_DAYS * 864e5).toISOString()))
    .limit(DELETE_CHUNK * 100);
  for (let i = 0; i < due.length; i += DELETE_CHUNK) {
    const keys = due.slice(i, i + DELETE_CHUNK).map((row) => row.key);
    await bucket.delete(keys);
    await db.delete(o).where(inArray(o.objectKey, keys));
  }
  result.deleted = due.length;
  return result;
}
