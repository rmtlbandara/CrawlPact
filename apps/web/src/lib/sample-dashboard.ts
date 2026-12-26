import {
  assessReadiness,
  compareToPeer,
  extractPageSignals,
  pagesAtRisk,
} from "@crawlpact/readiness";
import type { PageObservation, PerformanceRow, ReadinessCrawler } from "@crawlpact/readiness";
import { summarizeImports } from "./readiness/summary";
import type { StoredImport } from "./readiness/summary";

/**
 * Data for the public sample dashboard. Every site and number is invented. The results come from
 * the same engine that customers use, so the sample cannot show something the product does not do.
 * Nothing here touches the database, an allowance or a customer metric.
 */
const CRAWLERS: ReadinessCrawler[] = [
  { token: "OAI-SearchBot", name: "OAI-SearchBot", operator: "OpenAI", purpose: "search" },
  { token: "Googlebot", name: "Googlebot", operator: "Google", purpose: "search" },
  { token: "Bingbot", name: "Bingbot", operator: "Microsoft", purpose: "search" },
  { token: "PerplexityBot", name: "PerplexityBot", operator: "Perplexity", purpose: "search" },
  { token: "GPTBot", name: "GPTBot", operator: "OpenAI", purpose: "training" },
  { token: "CCBot", name: "CCBot", operator: "Common Crawl", purpose: "training" },
];
const OBSERVED = "2026-12-20T09:00:00.000Z";
const words = "Clear text about our garden design service for homes and small offices. ".repeat(12);

function page(origin: string, path: string, kind: PageObservation["kind"], head = "") {
  const url = `${origin}${path}`;
  return {
    url,
    kind,
    source: path === "/" ? "homepage" : "nominated",
    fetch: {
      kind: "response",
      status: 200,
      finalUrl: url,
      redirects: 0,
      contentType: "text/html",
    },
    signals: extractPageSignals(
      `<html lang="en"><head><title>Sample</title>${head}</head><body><h1>Sample</h1><p>${words}</p>
       <a href="${origin}/pricing">Pricing</a><a href="/services">Services</a><a href="/guide">Guide</a></body></html>`,
      null,
    ),
  } satisfies PageObservation;
}

const BEFORE = "User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n";
const ROBOTS = `${BEFORE}\nUser-agent: Googlebot\nDisallow: /pricing\n`;

function assess(origin: string, robots: string, noindexGuide: boolean) {
  return assessReadiness({
    origin,
    observedAt: OBSERVED,
    robots: { availability: "found", status: 200, text: robots },
    crawlers: CRAWLERS,
    pages: [
      page(origin, "/", "homepage"),
      page(origin, "/pricing", "pricing"),
      page(origin, "/services", "service"),
      page(
        origin,
        "/guide",
        "documentation",
        noindexGuide ? '<meta name="robots" content="noindex">' : "",
      ),
    ],
    skipped: [],
    sitemap: { declared: false, outcome: "found", valid: true },
    intent: { search: "allow", training: "restrict" },
    versions: { registry: "sample", ruleset: "sample" },
  });
}

const row = (path: string, impressions: number, clicks: number): PerformanceRow => ({
  page: `https://garden-studio.example${path}`,
  date: null,
  country: null,
  device: null,
  clicks,
  impressions,
  citations: null,
  sessions: null,
});
const imported = (
  id: string,
  periodStart: string,
  periodEnd: string,
  rows: PerformanceRow[],
): StoredImport => ({
  id,
  source: "gsc_ai",
  periodStart,
  periodEnd,
  createdAt: OBSERVED,
  rowCount: rows.length,
  rows,
});
const IMPORTS = [
  imported("b", "2026-11-20", "2026-12-17", [
    row("/pricing", 1840, 46),
    row("/", 1210, 38),
    row("/services", 960, 21),
    row("/guide", 410, 6),
  ]),
  imported("a", "2026-10-23", "2026-11-19", [
    row("/pricing", 1710, 44),
    row("/", 1150, 33),
    row("/services", 990, 24),
    row("/guide", 380, 5),
  ]),
];

export const SAMPLE = {
  site: "garden-studio.example",
  peer: "other-studio.example",
  observedAt: OBSERVED,
  assessment: assess("https://garden-studio.example", ROBOTS, true),
  history: [
    { label: "2026-09-20", value: 71 },
    { label: "2026-10-20", value: 78 },
    { label: "2026-11-20", value: 90 },
  ],
  sources: summarizeImports(IMPORTS),
  risks: pagesAtRisk({
    robotsNow: ROBOTS,
    robotsBefore: BEFORE,
    crawlers: CRAWLERS,
    data: IMPORTS.slice(0, 1),
  }),
};
export const SAMPLE_COMPARISON = compareToPeer(
  SAMPLE.assessment,
  assess("https://other-studio.example", BEFORE, false),
);
