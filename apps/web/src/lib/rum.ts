import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";

/**
 * Phase 1 Workstream 3: first-party Real User Monitoring for Core Web
 * Vitals — the interim field-performance source while CrUX reports
 * NO_DATA (this origin is below its eligibility threshold, per
 * `../lib/google/crux.ts`'s own doc comment). Deliberately separate from
 * `product_events`/GA4: this is anonymous, high-frequency, non-authoritative
 * telemetry, never product/commercial truth.
 *
 * Privacy: never accepts or stores a raw pathname, IP address, user id, or
 * session id. `normalizeRumRoute` collapses every route into one of a small,
 * fixed set of buckets so cardinality stays bounded and no dynamic
 * slug/query value (which could carry a token, email fragment, or other
 * sensitive value pasted into a URL) ever reaches storage.
 */

export const RUM_METRIC_NAMES = ["LCP", "INP", "CLS", "FCP", "TTFB"] as const;
export type RumMetricName = (typeof RUM_METRIC_NAMES)[number];

export const RUM_RATINGS = ["good", "needs-improvement", "poor"] as const;
export type RumRating = (typeof RUM_RATINGS)[number];

export type RumDeviceCategory = "mobile" | "desktop";
export type RumSurface = "public" | "app";
export type RumSampleSource = "real" | "synthetic";

/**
 * Header an approved synthetic test harness (currently only
 * `scripts/lighthouse-check.mjs`, via Lighthouse's `extraHeaders`, which
 * Chrome applies to requests in the tab while Lighthouse is driving it —
 * but not to the page-hide beacons flushed at teardown, see the user-agent
 * signal below) sets to mark its own beacons `synthetic` rather than `real`. Deliberately not secret-gated: forging this header only
 * self-excludes that beacon from the real-user cohort, which grants no
 * privilege and creates no trust problem (see migration 0041's comment for
 * the full reasoning) — so a plain, documented header is sufficient and
 * avoids provisioning a new secret for a presentation-only classification.
 */
export const RUM_SYNTHETIC_HEADER = "x-crawlpact-rum-sample-source";
export const RUM_SYNTHETIC_HEADER_VALUE = "synthetic";

/**
 * Automated-browser user agents. The header above is *not* enough on its
 * own: found live on 2026-09-21, a Production Lighthouse run left 51 beacons
 * classified `real`. Reproduced locally — Lighthouse restores the browser's
 * original identity (dropping its extra headers and its emulated user agent)
 * during teardown, *before* the page-hide beacons that `web-vitals` only
 * emits then (every CLS, and the final LCP) are flushed. Those late beacons
 * arrive with no header and a plain `HeadlessChrome/<v>` user agent; the
 * beacons sent during load keep both the header and the emulated agent
 * (3 runs: 15 with header, 9 without, and the two sets were disjoint and
 * exactly matched by user agent). A real visitor's browser never identifies
 * as headless, so this is a safe second signal. The user agent is only
 * inspected to classify — it is never stored.
 */
const AUTOMATED_BROWSER_USER_AGENT = /HeadlessChrome|Chrome-Lighthouse/i;

/**
 * Classifies a beacon from its request headers alone (never from the client
 * body): `synthetic` if the harness header is present or the user agent is an
 * automated browser, otherwise `real`. Forging either signal only
 * self-excludes a beacon from the real-user cohort.
 *
 * Shared beyond RUM: `POST /api/analytics/track` (product_events,
 * migration 0043) uses this too — any endpoint that fires directly off a
 * real page load, not just this one, needs the same classification, and
 * one shared function means "synthetic" can't drift into two different
 * definitions across tables.
 */
export function classifyRumSampleSource(headers: Pick<Headers, "get">): RumSampleSource {
  if (headers.get(RUM_SYNTHETIC_HEADER) === RUM_SYNTHETIC_HEADER_VALUE) return "synthetic";
  if (AUTOMATED_BROWSER_USER_AGENT.test(headers.get("user-agent") ?? "")) return "synthetic";
  return "real";
}

/** Sane upper bounds per metric, in the metric's own unit (ms, or a unitless
 * ratio for CLS). Anything beyond this is treated as an impossible/malformed
 * value and dropped rather than stored — never trust a browser-supplied
 * number blindly (directive §11). Generous on purpose: this rejects garbage,
 * not merely "slow" real experiences. */
const METRIC_MAX_VALUE: Record<RumMetricName, number> = {
  LCP: 60_000,
  INP: 60_000,
  FCP: 60_000,
  TTFB: 60_000,
  CLS: 100,
};

export function isValidMetricValue(name: RumMetricName, value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= METRIC_MAX_VALUE[name];
}

/** Route templates this function recognizes, checked longest-prefix-first
 * implicitly by iteration order. A dynamic segment (crawler/guide/platform/
 * vertical slug) collapses to its template, e.g. `/crawlers/gptbot/` ->
 * `/crawlers/:slug/` — enough to distinguish page *kinds* for a performance
 * baseline without an unbounded number of distinct route values. */
const ROUTE_BUCKETS: Array<{ prefix: string; bucket: string }> = [
  { prefix: "/crawlers/", bucket: "/crawlers/:slug/" },
  { prefix: "/guides/", bucket: "/guides/:slug/" },
  { prefix: "/platforms/", bucket: "/platforms/:slug/" },
  { prefix: "/insights/", bucket: "/insights/:slug/" },
  { prefix: "/compare/", bucket: "/compare/:slug/" },
  { prefix: "/for/", bucket: "/for/:slug/" },
  { prefix: "/tools/", bucket: "/tools/:slug/" },
  { prefix: "/observatory/", bucket: "/observatory/:slug/" },
  { prefix: "/audit/", bucket: "/audit/:id/" },
  { prefix: "/shared/", bucket: "/shared/:token/" },
];

const EXACT_ROUTES = new Set([
  "/",
  "/pricing/",
  "/sample-report/",
  "/crawlers/",
  "/tools/",
  "/guides/",
  "/platforms/",
  "/insights/",
  "/compare/",
  "/compare/methodology/",
  "/observatory/",
  "/methodology/",
  "/scoring/",
  "/security/",
  "/status/",
  "/changelog/",
  "/about/",
  "/contact/",
  "/sign-in",
  "/app",
  "/app-shell",
  "/admin",
  "/admin/growth",
]);

/**
 * Normalizes a client-reported pathname into a bounded route bucket. Strips
 * any query string/fragment first (defence in depth — the client is never
 * supposed to send one), and falls back to `"other"` for anything not
 * explicitly recognized, rather than ever storing an arbitrary raw value.
 */
export function normalizeRumRoute(rawPath: string): string {
  const path = rawPath.split("?")[0]?.split("#")[0] ?? "";
  if (EXACT_ROUTES.has(path)) return path;
  for (const { prefix, bucket } of ROUTE_BUCKETS) {
    if (path.startsWith(prefix)) return bucket;
  }
  if (path.startsWith("/app/")) return "/app/:section/";
  if (path.startsWith("/admin/")) return "/admin/:section/";
  return "other";
}

export type RumMetricInput = {
  name: RumMetricName;
  value: number;
  rating?: RumRating;
};

export type RecordRumMetricsParams = {
  route: string;
  surface: RumSurface;
  deviceCategory: RumDeviceCategory;
  metrics: RumMetricInput[];
  sampleSource: RumSampleSource;
};

/** Inserts one row per valid metric; an individual malformed metric in a
 * batch is silently dropped rather than failing the whole request (a
 * partially-useful beacon is still useful). Returns the count actually
 * written, for the endpoint to report back. */
export async function recordRumMetrics(
  db: Database,
  params: RecordRumMetricsParams,
): Promise<number> {
  const route = normalizeRumRoute(params.route);
  const now = new Date().toISOString();

  const rows = params.metrics
    .filter((m) => RUM_METRIC_NAMES.includes(m.name) && isValidMetricValue(m.name, m.value))
    .slice(0, RUM_METRIC_NAMES.length) // never more than one of each kind's worth of rows per beacon
    .map((m) => ({
      metricName: m.name,
      metricValue: m.value,
      rating: m.rating && RUM_RATINGS.includes(m.rating) ? m.rating : null,
      route,
      surface: params.surface,
      deviceCategory: params.deviceCategory,
      recordedAt: now,
      sampleSource: params.sampleSource,
    }));

  if (rows.length === 0) return 0;
  await db.insert(schema.rumVitals).values(rows);
  return rows.length;
}
