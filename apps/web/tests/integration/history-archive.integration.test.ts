import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { compareScans } from "../../src/lib/domain-comparison";
import { runDataRetentionPurge } from "../../src/lib/data-retention";
import { getScanReport } from "../../src/lib/get-scan-report";
import {
  HistoryUnavailableError,
  archiveBatch,
  restoreArchive,
  runHistoryArchive,
  sweepHistoryArchive,
} from "../../src/lib/history-archive";
import { loadReportViewData } from "../../src/lib/report-view-data";
import { scanResourcesOf } from "../../src/lib/scan-resources";
import { createD1TestHarness } from "./d1-harness";

const NOW = new Date("2027-12-15T12:00:00.000Z");
const day = (offset: number) => new Date(NOW.getTime() + offset * 864e5).toISOString();

let harness: Awaited<ReturnType<typeof createD1TestHarness>>;
let db: Database;
let history: R2Bucket;
let n = 0;

beforeAll(async () => {
  harness = await createD1TestHarness();
  db = createDb(harness.db as never);
  history = harness.history as never;
});
afterAll(() => harness.dispose());
beforeEach(async () => {
  await db.run(sql`DELETE FROM scan_resources`);
  await db.run(sql`DELETE FROM baseline_verifications`);
  await db.run(sql`DELETE FROM domains`);
  await db.run(sql`DELETE FROM scans`);
  await db.run(sql`DELETE FROM snapshot_blobs`);
  await db.run(sql`DELETE FROM history_archive_orphans`);
  const { objects } = await history.list();
  for (const { key } of objects) await history.delete(key);
  await mode("archive");
});

const mode = (value: string) =>
  db.run(sql`UPDATE runtime_configuration SET value=${value} WHERE key='history_archive_mode'`);
const total = async (table: string) =>
  (await db.get<{ n: number }>(sql`SELECT count(*) AS n FROM ${sql.identifier(table)}`))!.n;
const keys = async () => (await history.list()).objects.map((object) => object.key);

const hash = (i: number) => String(i).repeat(64);

/** A domain scanned every four days for `scans` scans, with one policy change half way. */
async function site(options: { scans?: number; plan?: string } = {}) {
  const id = `${(n += 1)}`;
  const count = options.scans ?? 80;
  const owner = `owner_${id}`;
  // A UUID, as in production: the sweep splits its work by the first character.
  const domainId = crypto.randomUUID();
  await db.run(sql`INSERT INTO users(id,display_name,status,plan_id,is_admin,created_at,updated_at)
    VALUES(${owner},'Test','active',${options.plan ?? "agency"},0,${day(-900)},${day(-900)})`);
  await db.run(sql`INSERT INTO domains(id,owner_user_id,original_input,canonical_origin,display_name,created_at,updated_at)
    VALUES(${domainId},${owner},${`site-${id}.example`},${`https://site-${id}.example`},'Site',${day(-900)},${day(-900)})`);
  const texts = ["User-agent: *\nAllow: /\n", "User-agent: GPTBot\nDisallow: /\n"];
  for (const [i, text] of texts.entries())
    await db.run(
      sql`INSERT INTO snapshot_blobs(hash,text,byte_length,created_at) VALUES(${hash(i)},${text},${text.length},${day(-900)}) ON CONFLICT DO NOTHING`,
    );
  // One statement per table, so a busy CI runner does not spend the test's time on round trips.
  const rows = Array.from({ length: count }, (_, i) => ({
    id: `scan_${id}_${i}`,
    at: day(-4 * (count - i)),
    hash: hash(i >= count / 2 ? 1 : 0),
  }));
  const data = sql`json_each(${JSON.stringify(rows)}) r`;
  const field = (name: string) => sql`json_extract(r.value,${`$.${name}`})`;
  await db.run(sql`INSERT INTO scans(id,target_input,canonical_origin,preset,registry_version_id,ruleset_version_id,status,domain_id,triggered_by,started_at,completed_at)
    SELECT ${field("id")},'x',d.canonical_origin,d.preset,'reg_test',(SELECT id FROM ruleset_versions LIMIT 1),'completed',d.id,'scheduled',${field("at")},${field("at")}
    FROM ${data} JOIN domains d ON d.id=${domainId}`);
  await db.run(sql`INSERT INTO scan_resources(id,scan_id,resource_type,requested_url,status_code,resource_hash,snapshot_hash,fetched_at)
    SELECT ${field("id")}||'-robots',${field("id")},'robots_txt','https://x.example/robots.txt',200,${field("hash")},${field("hash")},${field("at")} FROM ${data}`);
  // The inline shape used before migration 0054.
  await db.run(sql`INSERT INTO scan_resources(id,scan_id,resource_type,requested_url,status_code,resource_hash,snapshot_text,fetched_at)
    SELECT ${field("id")}||'-llms',${field("id")},'llms_txt','https://x.example/llms.txt',200,'inline','# Site',${field("at")} FROM ${data}`);
  const scans = rows.map((row) => row.id);
  return { owner, domainId, scans };
}

const drain = async (now = NOW) => {
  let rows = 0;
  for (let i = 0; i < 40; i += 1) {
    const step = await runHistoryArchive(db, history, now);
    if (!step || step.batches === 0) return rows;
    expect(step.failed).toBe(0);
    rows += step.rows;
  }
  throw new Error("The archive never finished.");
};
const sweep = (at: Date) => sweepHistoryArchive(db, history, at);

describe("history archive", () => {
  it("does nothing while it is switched off", async () => {
    await site();
    await mode("off");
    expect(await runHistoryArchive(db, history, NOW)).toBeNull();
    expect(await total("history_archives")).toBe(0);
  });

  it("moves only old months, and every report and comparison stays identical", async () => {
    const { domainId, scans } = await site();
    const before = {
      report: await getScanReport(db, scans[0]!),
      view: await loadReportViewData(db, scans[5]!),
      compare: await compareScans(db, domainId, scans[0]!, scans[79]!),
    };
    expect(before.compare.compatible).toBe(true);
    const rows = await drain();
    expect(rows).toBeGreaterThan(60);
    expect(await total("scan_resources")).toBe(160 - rows);

    // The newest 30 scans, and all from the last 120 days, are still in D1.
    const hot = await db
      .select({ id: schema.scans.id })
      .from(schema.scans)
      .where(sql`${schema.scans.archiveId} IS NULL`);
    expect(hot.map((row) => row.id)).toEqual(expect.arrayContaining(scans.slice(-30)));

    expect(await getScanReport(db, scans[0]!, history)).toEqual(before.report);
    expect(await loadReportViewData(db, scans[5]!, history)).toEqual(before.view);
    expect(await compareScans(db, domainId, scans[0]!, scans[79]!, history)).toEqual(
      before.compare,
    );
    // Scans themselves stay, so counts, scores, trends and monthly usage do not change.
    expect(await total("scans")).toBe(80);
    expect(await drain()).toBe(0);
  });

  it("keeps a rarely scanned site entirely in D1", async () => {
    await site({ scans: 30 });
    expect(await drain(new Date(NOW.getTime() + 400 * 864e5))).toBe(0);
  });

  it("brings everything back, byte for byte", async () => {
    await site();
    const dump = async () => ({
      resources: await db.all(sql`SELECT * FROM scan_resources ORDER BY id`),
      scans: await db.all(sql`SELECT * FROM scans ORDER BY id`),
      blobs: await db.all(sql`SELECT hash, text, byte_length FROM snapshot_blobs ORDER BY hash`),
    });
    const before = await dump();
    await drain();
    // With the rows gone, retention removes the text only they used. The archive still has it.
    await runDataRetentionPurge(db, NOW);
    expect(await total("snapshot_blobs")).toBe(1);
    await mode("restore");
    await drain();
    expect(await dump()).toEqual(before);
    expect(await total("history_archives")).toBe(0);
  });

  it("moves D1 rows only after the stored file was read back intact", async () => {
    const { domainId } = await site();
    const batch = { domainId, period: day(-300).slice(0, 7), kind: "resources" as const };
    const broken = (over: Partial<R2Bucket>) =>
      new Proxy(history, {
        get: (target, key) => {
          const value = over[key as keyof R2Bucket] ?? target[key as keyof R2Bucket];
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    const failures: Array<Partial<R2Bucket>> = [
      // The write is refused.
      { put: (() => Promise.reject(new Error("write refused"))) as never },
      // Only part of the file is stored.
      {
        put: ((key: string, bytes: Uint8Array) => history.put(key, bytes.slice(0, 40))) as never,
      },
      // The write appears to work and the file is not there.
      { get: (() => Promise.resolve(null)) as never },
    ];
    for (const failure of failures)
      await expect(archiveBatch(db, broken(failure), batch, NOW)).rejects.toThrow();
    expect(await total("scan_resources")).toBe(160);
    expect(await total("history_archives")).toBe(0);
    // A retry then works.
    expect(await archiveBatch(db, history, batch, NOW)).toBeGreaterThan(0);
  });

  it("lets only one of two overlapping runs move a month", async () => {
    const { domainId } = await site();
    const batch = { domainId, period: day(-300).slice(0, 7), kind: "resources" as const };
    const runs = await Promise.allSettled([
      archiveBatch(db, history, batch, NOW),
      archiveBatch(db, history, batch, NOW),
    ]);
    expect(runs.filter((run) => run.status === "fulfilled")).toHaveLength(1);
    expect(await total("history_archives")).toBe(1);
    const [archive] = await db.select().from(schema.historyArchives);
    expect(await total("scan_resources")).toBe(160 - archive!.rowCount);
  });

  it("says evidence is unavailable instead of reporting a missing robots.txt", async () => {
    const { domainId, scans } = await site();
    await drain();
    await expect(getScanReport(db, scans[0]!)).rejects.toThrow(HistoryUnavailableError);

    const [archive] = await db.select().from(schema.historyArchives);
    const [scan] = await db
      .select()
      .from(schema.scans)
      .where(eq(schema.scans.archiveId, archive!.id));
    const good = await (await history.get(archive!.objectKey))!.arrayBuffer();
    // Damaged content fails its checksum.
    await history.put(archive!.objectKey, new Uint8Array(good).slice(1));
    await expect(getScanReport(db, scan!.id, history)).rejects.toThrow(HistoryUnavailableError);
    expect(await loadReportViewData(db, scan!.id, history)).toMatchObject({
      report: null,
      unavailable: expect.stringContaining("cannot be opened right now"),
    });
    // Repair: put the good bytes back. Nothing in D1 had to change.
    await history.put(archive!.objectKey, good);
    expect((await getScanReport(db, scan!.id, history))?.auditId).toBe(scan!.id);

    await history.delete(archive!.objectKey);
    expect(await sweep(NOW)).toMatchObject({ missing: 1 });
    await expect(restoreArchive(db, history, archive!)).rejects.toThrow(HistoryUnavailableError);
    expect(domainId).toBe(archive!.domainId);
  });

  it("shows evidence that a restore brings back while a report is being read", async () => {
    const { scans } = await site();
    await drain();
    const before = await scanResourcesOf(db, scans[0]!, history);
    // The restore finishes after the reader saw the pointer and before it opened the file.
    const racing = {
      get: async () => {
        await mode("restore");
        for (let i = 0; i < 20 && (await total("history_archives")); i += 1)
          await runHistoryArchive(db, history, NOW);
        return null;
      },
    } as unknown as R2Bucket;
    const during = await scanResourcesOf(db, scans[0]!, racing);
    expect(await total("history_archives")).toBe(0);
    expect(during.map((r) => [r.id, r.snapshotText]).sort()).toEqual(
      before.map((r) => [r.id, r.snapshotText]).sort(),
    );
  });

  it("keeps tenants apart", async () => {
    const a = await site();
    const b = await site();
    await drain();
    for (const archive of await db.select().from(schema.historyArchives)) {
      expect(archive.objectKey).toContain(`history/${archive.domainId}/`);
      const text = await new Response(
        (await history.get(archive.objectKey))!.body.pipeThrough(
          new DecompressionStream("gzip") as never,
        ) as never,
      ).text();
      const other = archive.domainId === a.domainId ? b : a;
      expect(text).not.toContain(other.scans[0]!.replace(/_0$/, "_"));
    }
    const denied = await compareScans(db, a.domainId, a.scans[0]!, b.scans[79]!, history);
    expect(denied).toMatchObject({ compatible: false });
  });

  it("deletes stored files after an account is gone, and not before 30 days", async () => {
    const { domainId } = await site();
    const kept = await site();
    await drain();
    const all = await keys();
    await db.run(sql`DELETE FROM scans WHERE domain_id=${domainId}`);
    await db.run(sql`DELETE FROM domains WHERE id=${domainId}`);
    expect(await sweep(NOW)).toMatchObject({ missing: 0, deleted: 0 });
    expect(await keys()).toEqual(all);
    const later = new Date(NOW.getTime() + 31 * 864e5);
    expect((await sweep(later)).deleted).toBeGreaterThan(0);
    const left = await keys();
    expect(left.length).toBeGreaterThan(0);
    expect(left.every((key) => key.includes(kept.domainId))).toBe(true);
    expect(await total("history_archive_orphans")).toBe(0);
  });

  it("keeps a file whose record came back with a database restore", async () => {
    await site({ scans: 60 });
    await drain();
    const records = await db.select().from(schema.historyArchives);
    await db.run(sql`UPDATE scans SET archive_id=NULL`);
    await db.run(sql`DELETE FROM history_archives`);
    await sweep(NOW);
    expect(await total("history_archive_orphans")).toBe(records.length);
    // Time Travel puts the records back within the 30-day window.
    await db.insert(schema.historyArchives).values(records);
    const later = await sweep(new Date(NOW.getTime() + 31 * 864e5));
    expect(later).toMatchObject({ missing: 0, deleted: 0 });
    expect(await total("history_archive_orphans")).toBe(0);
  });

  it("follows the plan's history period", async () => {
    await site({ plan: "agency", scans: 60 });
    await drain();
    const records = await total("history_archives");
    expect(records).toBeGreaterThan(0);
    await runDataRetentionPurge(db, new Date(NOW.getTime() + 600 * 864e5));
    expect(await total("history_archives")).toBe(records);
    await runDataRetentionPurge(db, new Date(NOW.getTime() + 1400 * 864e5));
    expect(await total("history_archives")).toBe(0);
  });

  it("archives verifications only beyond what the export returns, and restores them", async () => {
    const { domainId, owner, scans } = await site({ scans: 5 });
    const baseline = `baseline_${owner}`;
    await db.run(sql`INSERT INTO policy_baselines(id,domain_id,user_id,version,status,preset,paths_json,
      expectations_json,reference_kind,registry_version_id,ruleset_version_id,approved_at,created_at)
      SELECT ${baseline},${domainId},${owner},1,'active','balanced','[]','{}','observed_scan',r.id,s.id,
        ${day(-900)},${day(-900)} FROM registry_versions r, ruleset_versions s LIMIT 1`);
    const rows = Array.from({ length: 300 }, (_, i) => ({
      id: `v_${owner}_${i}`,
      scan: i === 0 ? scans[0] : null,
      at: day(-3 * (300 - i)),
    }));
    await db.run(sql`INSERT INTO baseline_verifications(id,baseline_id,domain_id,scan_id,trigger,outcome,details_json,created_at)
      SELECT json_extract(value,'$.id'),${baseline},${domainId},json_extract(value,'$.scan'),'scheduled','match','{}',json_extract(value,'$.at')
      FROM json_each(${JSON.stringify(rows)})`);
    const before = await db.all(sql`SELECT * FROM baseline_verifications ORDER BY id`);
    const moved = await drain();
    expect(moved).toBeGreaterThan(50);
    expect(await total("baseline_verifications")).toBeGreaterThanOrEqual(201);
    await mode("restore");
    await drain();
    expect(await db.all(sql`SELECT * FROM baseline_verifications ORDER BY id`)).toEqual(before);
  });

  it("reports a missing binding as a failure", async () => {
    await expect(runHistoryArchive(db, undefined, NOW)).rejects.toThrow("not bound");
    vi.restoreAllMocks();
  });
});
