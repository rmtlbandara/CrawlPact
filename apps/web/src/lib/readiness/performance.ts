import { and, desc, eq } from "drizzle-orm";
import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { pagesAtRisk, previewImport, sumMetrics } from "@crawlpact/readiness";
import type {
  ImportPreview,
  PageAtRisk,
  PerformanceRow,
  PerformanceSource,
} from "@crawlpact/readiness";
import { createNotificationOnce } from "../notifications";
import { sha256Hex } from "../persist-scan";
import { getActiveRegistry } from "../registry-data";
import { selectScanResources } from "../scan-resources";
import { enqueueEvent } from "./webhooks";

const MAX_IMPORTS_PER_SITE = 60;

export async function saveImport(
  db: Database,
  input: {
    userId: string;
    domainId: string;
    origin: string;
    source: PerformanceSource;
    text: string;
    mapping?: ImportPreview["mapping"];
    periodStart: string;
    periodEnd: string;
  },
): Promise<{ id: string; duplicate: boolean; rows: number; preview: Omit<ImportPreview, "rows"> }> {
  if (input.periodEnd < input.periodStart)
    throw new ApiError("VALIDATION_FAILED", "The end date is before the start date.");
  const { rows, ...preview } = previewImport(input);
  if (preview.error) throw new ApiError("VALIDATION_FAILED", preview.error, { preview });
  if (rows.some((r) => r.date && (r.date < input.periodStart || r.date > input.periodEnd)))
    throw new ApiError("VALIDATION_FAILED", "Some rows are outside the dates you chose.");
  const rowsJson = JSON.stringify(rows);
  if (rowsJson.length > 1_500_000)
    throw new ApiError("VALIDATION_FAILED", "The file is too large. Export a shorter period.");
  const t = schema.performanceImports;
  const contentHash = await sha256Hex(
    JSON.stringify([input.periodStart, input.periodEnd, rowsJson]),
  );
  const mine = and(eq(t.domainId, input.domainId), eq(t.source, input.source));
  const existing = await db
    .select({ id: t.id, contentHash: t.contentHash, start: t.periodStart, end: t.periodEnd })
    .from(t)
    .where(mine);
  const same = existing.find((e) => e.contentHash === contentHash);
  if (same) return { id: same.id, duplicate: true, rows: rows.length, preview };
  // Overlapping periods would count the same days twice.
  const overlap = existing.find((e) => e.start <= input.periodEnd && e.end >= input.periodStart);
  if (overlap)
    throw new ApiError(
      "VALIDATION_FAILED",
      `You already imported ${overlap.start} to ${overlap.end} for this source. Delete that import first to replace it.`,
    );
  if (existing.length >= MAX_IMPORTS_PER_SITE)
    throw new ApiError("VALIDATION_FAILED", "Delete an older import first. A site keeps up to 60.");
  const id = crypto.randomUUID();
  await db
    .insert(t)
    .values({
      id,
      userId: input.userId,
      domainId: input.domainId,
      source: input.source,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      contentHash,
      rowCount: rows.length,
      rowsJson,
      createdAt: new Date().toISOString(),
    })
    .onConflictDoNothing();
  return { id, duplicate: false, rows: rows.length, preview };
}

export async function deleteImport(db: Database, userId: string, id: string): Promise<boolean> {
  const t = schema.performanceImports;
  const rows = await db
    .delete(t)
    .where(and(eq(t.id, id), eq(t.userId, userId)))
    .returning({ id: t.id });
  return rows.length > 0;
}

const parse = (row: typeof schema.performanceImports.$inferSelect) => ({
  id: row.id,
  source: row.source,
  periodStart: row.periodStart,
  periodEnd: row.periodEnd,
  createdAt: row.createdAt,
  rowCount: row.rowCount,
  rows: JSON.parse(row.rowsJson) as PerformanceRow[],
});
export type StoredImport = ReturnType<typeof parse>;

export async function loadImports(db: Database, domainId: string): Promise<StoredImport[]> {
  const t = schema.performanceImports;
  const rows = await db
    .select()
    .from(t)
    .where(eq(t.domainId, domainId))
    .orderBy(desc(t.periodEnd))
    .limit(12);
  return rows.map(parse);
}

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000 + 1;

/** Latest period per source, with the one before it only when both cover the same number of days
 * and touch each other. Anything else is not a fair comparison and is left out. */
export function summarizeImports(imports: readonly StoredImport[]) {
  return (["gsc_ai", "bing_ai", "ga4_ai"] as const).flatMap((source) => {
    const [latest, previous] = imports.filter((i) => i.source === source);
    if (!latest) return [];
    const fair =
      previous &&
      days(previous.periodStart, previous.periodEnd) ===
        days(latest.periodStart, latest.periodEnd) &&
      days(previous.periodEnd, latest.periodStart) === 2;
    const byPage = new Map<string, PerformanceRow[]>();
    for (const row of latest.rows) byPage.set(row.page, [...(byPage.get(row.page) ?? []), row]);
    const weight = (m: ReturnType<typeof sumMetrics>) =>
      m.impressions ?? m.citations ?? m.sessions ?? 0;
    return [
      {
        source,
        importId: latest.id,
        importedAt: latest.createdAt,
        periodStart: latest.periodStart,
        periodEnd: latest.periodEnd,
        totals: sumMetrics(latest.rows),
        previous: fair
          ? {
              periodStart: previous.periodStart,
              periodEnd: previous.periodEnd,
              totals: sumMetrics(previous.rows),
            }
          : null,
        topPages: [...byPage]
          .map(([page, rows]) => ({ page, metrics: sumMetrics(rows) }))
          .sort((a, b) => weight(b.metrics) - weight(a.metrics))
          .slice(0, 50),
      },
    ];
  });
}
export type PerformanceSummary = ReturnType<typeof summarizeImports>[number];

async function robotsOf(db: Database, domainId: string) {
  const t = schema.scanResources;
  const rows = await selectScanResources(db)
    .innerJoin(schema.scans, eq(schema.scans.id, t.scanId))
    .where(and(eq(schema.scans.domainId, domainId), eq(t.resourceType, "robots_txt")))
    .orderBy(desc(schema.scans.startedAt))
    .limit(30);
  // A missing file (4xx) allows everything; any other failure is unknown, never a change.
  return rows.flatMap((row) => {
    const status = row.statusCode;
    if (status === null) return [];
    if (status >= 200 && status < 300)
      return [{ scanId: row.scanId, text: row.snapshotText ?? "" }];
    return status >= 400 && status < 500 && status !== 429
      ? [{ scanId: row.scanId, text: "" }]
      : [];
  });
}

export async function currentPagesAtRisk(
  db: Database,
  domainId: string,
  imports?: readonly StoredImport[],
): Promise<PageAtRisk[]> {
  const loaded = imports ?? (await loadImports(db, domainId));
  if (!loaded.length) return [];
  const [registry, robots] = await Promise.all([getActiveRegistry(db), robotsOf(db, domainId)]);
  const now = robots[0];
  if (!registry || !now) return [];
  const seen = new Set<string>();
  return pagesAtRisk({
    robotsNow: now.text,
    robotsBefore: robots.find((r) => r.text !== now.text)?.text ?? null,
    crawlers: registry.crawlers
      .filter((c) => c.lifecycleStatus === "active")
      .map((c) => ({
        token: c.userAgentToken,
        name: c.name,
        operator: c.operatorName,
        purpose: c.purpose,
      })),
    data: loaded.filter((i) => !seen.has(i.source) && seen.add(i.source)),
  });
}

/** One notice per real episode: the key is the blocked page set, so an unchanged state is silent. */
export async function notifyPagesAtRisk(
  db: Database,
  domain: { id: string; ownerUserId: string; displayName: string },
): Promise<void> {
  const risks = (await currentPagesAtRisk(db, domain.id)).filter((r) => r.state === "new");
  if (!risks.length) return;
  const pages = [...new Set(risks.map((r) => r.page))].sort();
  const key = `pages_at_risk:${domain.id}:${(await sha256Hex(pages.join("\n"))).slice(0, 24)}`;
  const { created } = await createNotificationOnce(db, {
    userId: domain.ownerUserId,
    domainId: domain.id,
    type: "high_severity_policy_change",
    category: "policy_changes",
    priority: "high",
    title: `${pages.length} page${pages.length === 1 ? "" : "s"} at risk on ${domain.displayName}`,
    body: `robots.txt now blocks a search crawler on ${pages.length} page${pages.length === 1 ? "" : "s"} that had AI search activity in your last import. This does not show that activity has changed.`,
    sourceType: "monitoring_state",
    sourceId: domain.id,
    dedupeKey: key,
    actionPath: `/app/domains/${domain.id}/performance/`,
  });
  if (created)
    await enqueueEvent(db, domain.ownerUserId, "pages_at_risk", key, {
      site: domain.displayName,
      summary: `${pages.length} page(s) with AI search activity are now blocked for a search crawler.`,
      path: `/app/domains/${domain.id}/performance/`,
    });
}
