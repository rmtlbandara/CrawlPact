import { evaluateRobots, parseRobotsTxt } from "@crawlpact/robots";
import type { ReadinessCrawler } from "./types";

/**
 * First-party performance data that the customer exports and imports. Each source keeps its own
 * metric names: a Google impression, a Bing citation and a GA4 session are never added together.
 */
export const PERFORMANCE_SOURCES = {
  gsc_ai: {
    label: "Google Search Console, generative AI",
    metrics: ["clicks", "impressions"],
    timezone: "America/Los_Angeles",
    note: "Google reports clicks, impressions and CTR for AI features. It gives no position or query data for them.",
  },
  bing_ai: {
    label: "Bing Webmaster Tools, AI Performance",
    metrics: ["citations"],
    timezone: "UTC",
    note: "Bing counts citations. A citation is not a click or an impression.",
  },
  ga4_ai: {
    label: "GA4, AI referrals",
    metrics: ["sessions"],
    timezone: "Property time zone",
    note: "GA4 counts only visits that arrive with an identifiable AI referrer. Many do not.",
  },
} as const;

export type PerformanceSource = keyof typeof PERFORMANCE_SOURCES;
export type PerformanceMetric = "clicks" | "impressions" | "citations" | "sessions";
export type PerformanceField = "page" | "date" | "country" | "device" | PerformanceMetric;

export const IMPORT_LIMITS = { bytes: 2_000_000, rows: 5_000 } as const;

export type PerformanceRow = {
  page: string;
  date: string | null;
  country: string | null;
  device: string | null;
  clicks: number | null;
  impressions: number | null;
  citations: number | null;
  sessions: number | null;
};

export type ImportProblem = { line: number; reason: string };
export type ImportPreview = {
  headers: string[];
  mapping: Partial<Record<PerformanceField, number>>;
  rows: PerformanceRow[];
  problems: ImportProblem[];
  duplicateRows: number;
  /** Set when the file cannot be imported at all. */
  error: string | null;
};

const ALIASES: Record<PerformanceField, RegExp> = {
  page: /^(top pages?|pages?|urls?|cited pages?|page url|landing page.*|page path.*|address)$/i,
  date: /^(date|day)$/i,
  country: /^(country|region)$/i,
  device: /^(device|device category)$/i,
  clicks: /^clicks?$/i,
  impressions: /^impressions?$/i,
  citations: /^(citations?|total citations|citation count)$/i,
  sessions: /^sessions?$/i,
};

/** RFC 4180 parser with a hard row cap. */
export function parseCsv(text: string, maxRows: number = IMPORT_LIMITS.rows + 1): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\ufeff/, "");
  const endRow = () => {
    row.push(cell);
    cell = "";
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length && rows.length < maxRows; i += 1) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") endRow();
    else if (ch !== "\r") cell += ch;
  }
  if (rows.length < maxRows && (cell !== "" || row.length)) endRow();
  return rows;
}

/** Whole, non-negative counts. Thousands separators are accepted; anything else is rejected. */
function count(raw: string | undefined): number | null | "invalid" {
  const text = (raw ?? "").trim();
  if (text === "" || text === "-" || text === "–") return null;
  if (!/^\d{1,3}(,\d{3})+$|^\d+(\.0+)?$/.test(text)) return "invalid";
  const n = Number(text.replaceAll(",", ""));
  return Number.isSafeInteger(n) ? n : "invalid";
}

function isoDate(raw: string): string | null {
  const text = raw.trim();
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  const iso = compact ? `${compact[1]}-${compact[2]}-${compact[3]}` : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : null;
}

export function detectMapping(headers: readonly string[]): ImportPreview["mapping"] {
  const mapping: ImportPreview["mapping"] = {};
  headers.forEach((header, index) => {
    for (const field of Object.keys(ALIASES) as PerformanceField[]) {
      if (mapping[field] === undefined && ALIASES[field].test(header.trim())) {
        mapping[field] = index;
        return;
      }
    }
  });
  return mapping;
}

/** Joins a page cell to the site. GA4 exports paths, the search tools export full addresses. */
export function pageForOrigin(raw: string, origin: string): string | null {
  const text = raw.trim();
  if (!text || text === "(not set)") return null;
  try {
    const url = new URL(text, `${origin}/`);
    const host = (h: string) => h.replace(/^www\./, "");
    if (host(url.host) !== host(new URL(origin).host)) return null;
    url.hash = "";
    return `${origin}${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

export function previewImport(input: {
  text: string;
  source: PerformanceSource;
  origin: string;
  mapping?: ImportPreview["mapping"];
}): ImportPreview {
  const fail = (error: string, headers: string[] = []): ImportPreview => ({
    headers,
    mapping: input.mapping ?? {},
    rows: [],
    problems: [],
    duplicateRows: 0,
    error,
  });
  if (new TextEncoder().encode(input.text).length > IMPORT_LIMITS.bytes)
    return fail("The file is larger than 2 MB. Export a shorter period.");
  const table = parseCsv(input.text, IMPORT_LIMITS.rows + 2);
  if (table.length < 2) return fail("The file has no data rows.");
  const headers = table[0]!.map((h) => h.trim().slice(0, 80));
  const mapping = input.mapping ?? detectMapping(headers);
  const needed = PERFORMANCE_SOURCES[input.source].metrics;
  const missing = ["page", ...needed].filter(
    (field) => mapping[field as PerformanceField] === undefined,
  );
  if (missing.length)
    return { ...fail(`Choose a column for: ${missing.join(", ")}.`, headers), mapping };
  if (table.length - 1 > IMPORT_LIMITS.rows)
    return fail(
      `The file has more than ${IMPORT_LIMITS.rows.toLocaleString("en-US")} rows. Export a shorter period.`,
      headers,
    );

  const rows: PerformanceRow[] = [];
  const problems: ImportProblem[] = [];
  const seen = new Set<string>();
  let duplicateRows = 0;
  for (const [index, cells] of table.slice(1).entries()) {
    const line = index + 2;
    const cell = (field: PerformanceField) =>
      mapping[field] === undefined ? undefined : cells[mapping[field]!];
    const page = pageForOrigin(cell("page") ?? "", input.origin);
    if (!page) {
      problems.push({ line, reason: "The page is empty or belongs to another site." });
      continue;
    }
    const rawDate = cell("date");
    const date = rawDate?.trim() ? isoDate(rawDate) : null;
    if (rawDate?.trim() && !date) {
      problems.push({ line, reason: "The date is not in YYYY-MM-DD form." });
      continue;
    }
    const row: PerformanceRow = {
      page,
      date,
      country: cell("country")?.trim().slice(0, 40) || null,
      device: cell("device")?.trim().toLowerCase().slice(0, 20) || null,
      clicks: null,
      impressions: null,
      citations: null,
      sessions: null,
    };
    let bad = false;
    for (const metric of needed) {
      const value = count(cell(metric));
      if (value === "invalid") {
        problems.push({ line, reason: `${metric} is not a whole number.` });
        bad = true;
        break;
      }
      row[metric] = value;
    }
    if (bad) continue;
    if (row.clicks !== null && row.impressions !== null && row.clicks > row.impressions) {
      problems.push({ line, reason: "Clicks are higher than impressions." });
      continue;
    }
    const key = JSON.stringify([row.page, row.date, row.country, row.device]);
    if (seen.has(key)) {
      duplicateRows += 1;
      continue;
    }
    seen.add(key);
    rows.push(row);
  }
  return {
    headers,
    mapping,
    rows,
    problems: problems.slice(0, 50),
    duplicateRows,
    error: rows.length ? null : "No row could be imported. Check the site and the columns.",
  };
}

export type MetricTotals = Record<PerformanceMetric, number | null> & { ctr: number | null };

/** Sums a metric only when at least one row reports it, so "unavailable" never becomes zero.
 * CTR is summed clicks ÷ summed impressions, never an average of row rates. */
export function sumMetrics(rows: readonly Partial<PerformanceRow>[]): MetricTotals {
  const sum = (metric: PerformanceMetric) => {
    let total: number | null = null;
    for (const row of rows) {
      const value = row[metric];
      if (typeof value === "number") total = (total ?? 0) + value;
    }
    return total;
  };
  const clicks = sum("clicks");
  const impressions = sum("impressions");
  return {
    clicks,
    impressions,
    citations: sum("citations"),
    sessions: sum("sessions"),
    ctr: clicks !== null && impressions ? clicks / impressions : null,
  };
}

export type RiskCause = {
  crawler: string;
  rule: string | null;
  line: number | null;
};

export type PageAtRisk = {
  page: string;
  source: PerformanceSource;
  metrics: MetricTotals;
  periodStart: string | null;
  periodEnd: string | null;
  severity: "high" | "medium";
  causes: RiskCause[];
  /** `new` when the earlier robots.txt allowed the page, `existing` when it was already blocked. */
  state: "new" | "existing";
};

/**
 * Pages with observed AI performance that robots.txt now blocks for a search crawler. This is an
 * association between two dated observations. It does not show that the block caused a change.
 */
export function pagesAtRisk(input: {
  robotsNow: string | null;
  robotsBefore: string | null;
  crawlers: readonly ReadinessCrawler[];
  data: readonly {
    source: PerformanceSource;
    periodStart: string | null;
    periodEnd: string | null;
    rows: readonly PerformanceRow[];
  }[];
}): PageAtRisk[] {
  if (input.robotsNow === null) return [];
  const semantics = { semantics: "rfc9309_2026_12b" } as const;
  const now = parseRobotsTxt(input.robotsNow);
  const before = input.robotsBefore === null ? null : parseRobotsTxt(input.robotsBefore);
  // Each source is judged by its own operator's search crawler. GA4 rows can come from several.
  const operatorFor: Record<PerformanceSource, RegExp | null> = {
    gsc_ai: /google/i,
    bing_ai: /microsoft|bing/i,
    ga4_ai: null,
  };
  const search = input.crawlers.filter((c) => c.purpose === "search");
  const out: PageAtRisk[] = [];
  for (const set of input.data) {
    const operator = operatorFor[set.source];
    const crawlers = operator ? search.filter((c) => operator.test(c.operator)) : search;
    const byPage = new Map<string, PerformanceRow[]>();
    for (const row of set.rows) {
      const list = byPage.get(row.page) ?? [];
      list.push(row);
      byPage.set(row.page, list);
    }
    for (const [page, rows] of byPage) {
      const metrics = sumMetrics(rows);
      const value = metrics.impressions ?? metrics.citations ?? metrics.sessions ?? 0;
      if (value <= 0) continue;
      const url = new URL(page);
      const path = `${url.pathname}${url.search}`;
      const causes: RiskCause[] = [];
      let isNew = false;
      for (const crawler of crawlers) {
        const t = evaluateRobots(now, crawler.token, path, semantics);
        if (t.result !== "blocked") continue;
        causes.push({
          crawler: crawler.name,
          rule: t.matchedRule ? `${t.matchedRule.type} ${t.matchedRule.pattern}` : null,
          line: t.lineNumber,
        });
        if (before && evaluateRobots(before, crawler.token, path, semantics).result !== "blocked")
          isNew = true;
      }
      if (!causes.length) continue;
      out.push({
        page,
        source: set.source,
        metrics,
        periodStart: set.periodStart,
        periodEnd: set.periodEnd,
        severity: isNew ? "high" : "medium",
        causes,
        state: isNew ? "new" : "existing",
      });
    }
  }
  const weight = (r: PageAtRisk) =>
    r.metrics.impressions ?? r.metrics.citations ?? r.metrics.sessions ?? 0;
  return out.sort(
    (a, b) =>
      Number(b.state === "new") - Number(a.state === "new") ||
      weight(b) - weight(a) ||
      a.page.localeCompare(b.page),
  );
}
