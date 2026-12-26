import type { sumMetrics } from "@crawlpact/readiness";

type Totals = ReturnType<typeof sumMetrics>;

/** Only the metrics the source reported. A missing metric is left out, and never shown as zero. */
export function metricList(totals: Totals): { label: string; value: string; raw: number | null }[] {
  const rows = (
    [
      ["Clicks", totals.clicks],
      ["Impressions", totals.impressions],
      ["Citations", totals.citations],
      ["Sessions", totals.sessions],
    ] as const
  ).flatMap(([label, value]) =>
    value === null ? [] : [{ label, value: value.toLocaleString("en-US"), raw: value }],
  );
  return totals.clicks === null
    ? rows
    : [
        ...rows,
        {
          label: "CTR",
          value: totals.ctr === null ? "Unavailable" : `${(totals.ctr * 100).toFixed(1)}%`,
          raw: totals.ctr,
        },
      ];
}
