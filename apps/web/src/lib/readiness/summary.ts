import { sumMetrics } from "@crawlpact/readiness";
import type { PerformanceRow, PerformanceSource } from "@crawlpact/readiness";

export type StoredImport = {
  id: string;
  source: PerformanceSource;
  periodStart: string;
  periodEnd: string;
  createdAt: string;
  rowCount: number;
  rows: PerformanceRow[];
};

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
