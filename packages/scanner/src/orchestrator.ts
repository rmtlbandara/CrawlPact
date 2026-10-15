import { safeFetch } from "./safe-fetch";
import type { SafeFetchOptions, SafeFetchResult } from "./safe-fetch";
import { parseRobotsTxt } from "@crawlpact/robots";
import type { ParsedRobots } from "@crawlpact/robots";
import { parseLlmsTxt } from "./signals/llms-txt";
import type { LlmsTxtResult } from "./signals/llms-txt";
import { validateSitemap } from "./signals/sitemap";
import type { SitemapValidation } from "./signals/sitemap";
import { parseHtmlSignals, parseXRobotsTag } from "./signals/html-signals";
import type { HtmlSignals } from "./signals/html-signals";
import { RSL_LEGACY_WELL_KNOWN_PATH, discoverRsl, parseRsl, validateRsl } from "./signals/rsl";
import type { RslDeclaration, RslDiscovery, RslValidation } from "./signals/rsl";
import { evaluateRobotsContentSignals, parseContentSignals } from "./signals/content-signals";
import type { ContentSignalsResult, RobotsContentSignals } from "./signals/content-signals";

export type ResourceOutcome<T> = {
  attempted: boolean;
  fetch: SafeFetchResult | null;
  parsed: T | null;
};

export type ScanSignals = {
  canonicalOrigin: string;
  robotsTxt: ResourceOutcome<ParsedRobots>;
  llmsTxt: ResourceOutcome<LlmsTxtResult>;
  llmsFullTxt: ResourceOutcome<LlmsTxtResult>;
  sitemap: ResourceOutcome<SitemapValidation>;
  homepage: ResourceOutcome<HtmlSignals>;
  rsl: ResourceOutcome<RslDeclaration>;
  /** RSL 1.0 associations found (robots.txt License, homepage Link header,
   * HTML link/inline script) and which one was evaluated. */
  rslDiscovery: RslDiscovery;
  /** RSL 1.0 validation of the evaluated document (fetched or inline). */
  rslValidation: RslValidation | null;
  /** Legacy: the homepage `Content-Signal` *response header* (undocumented transport). */
  contentSignals: ContentSignalsResult | null;
  /** Documented form: `Content-Signal` lines in robots.txt, per User-agent group. */
  robotsContentSignals: RobotsContentSignals | null;
  xRobotsTag: string[];
  externalRequestCount: number;
};

const MAX_EXTERNAL_REQUESTS = 12;

/** FR-FET-007's "total-scan timeout" — bounds the whole sequence of resource
 * fetches, not just each one individually. Without this, five sequential
 * per-resource timeouts (20s default each) can compound to ~100s for a scan
 * against a slow target, which is both a poor synchronous-request experience
 * and defeats the purpose of a bounded scan. */
const DEFAULT_TOTAL_SCAN_TIMEOUT_MS = 30_000;

export type RunScanOptions = SafeFetchOptions & {
  totalTimeoutMs?: number;
};

/**
 * The scan orchestrator (SRS §14, FR-AUD-002): fetches and parses every
 * bounded resource type for a domain, via the safe-fetch chokepoint only.
 * This module has no knowledge of crawler purposes, presets, or scoring —
 * that evaluation happens in the caller (apps/web) using
 * @crawlpact/robots + @crawlpact/registry + @crawlpact/policy, keeping this
 * package's only job "fetch and parse," per ADR-0005's single-chokepoint
 * design and the project's modularity rule.
 */
export async function runScan(
  canonicalOrigin: string,
  options: RunScanOptions = {},
): Promise<ScanSignals> {
  let externalRequestCount = 0;
  const budgetRemaining = () => externalRequestCount < MAX_EXTERNAL_REQUESTS;

  const totalTimeoutMs = options.totalTimeoutMs ?? DEFAULT_TOTAL_SCAN_TIMEOUT_MS;
  const deadline = Date.now() + totalTimeoutMs;

  async function attempt(url: string): Promise<SafeFetchResult | null> {
    if (!budgetRemaining()) return null;
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) return null;
    externalRequestCount += 1;
    const perFetchTimeoutMs = Math.min(options.timeoutMs ?? remainingMs, remainingMs);
    return safeFetch(url, { ...options, timeoutMs: perFetchTimeoutMs });
  }

  const robotsFetch = await attempt(new URL("/robots.txt", canonicalOrigin).toString());
  // A 5xx response means robots.txt is unreachable (RFC 9309 §2.3.1.4) — its body is an error
  // page, never robots.txt, so it is not parsed. 4xx handling is unchanged.
  const robotsParsed =
    robotsFetch?.ok && robotsFetch.statusCode < 500 ? parseRobotsTxt(robotsFetch.body) : null;

  const robotsTxt: ResourceOutcome<ParsedRobots> = {
    attempted: robotsFetch !== null,
    fetch: robotsFetch,
    parsed: robotsParsed,
  };

  const sitemapUrlFromRobots = robotsParsed?.sitemaps.find((s) => s.valid)?.value ?? null;
  const sitemapUrl = sitemapUrlFromRobots ?? new URL("/sitemap.xml", canonicalOrigin).toString();
  const sitemapFetch = await attempt(sitemapUrl);
  const sitemap: ResourceOutcome<SitemapValidation> = {
    attempted: sitemapFetch !== null,
    fetch: sitemapFetch,
    parsed: sitemapFetch?.ok ? validateSitemap(sitemapFetch.body) : null,
  };

  const llmsFetch = await attempt(new URL("/llms.txt", canonicalOrigin).toString());
  const llmsTxt: ResourceOutcome<LlmsTxtResult> = {
    attempted: llmsFetch !== null,
    fetch: llmsFetch,
    parsed: llmsFetch?.ok ? parseLlmsTxt(llmsFetch.body) : null,
  };

  const llmsFullFetch = await attempt(new URL("/llms-full.txt", canonicalOrigin).toString());
  const llmsFullTxt: ResourceOutcome<LlmsTxtResult> = {
    attempted: llmsFullFetch !== null,
    fetch: llmsFullFetch,
    parsed: llmsFullFetch?.ok ? parseLlmsTxt(llmsFullFetch.body) : null,
  };

  const homepageFetch = await attempt(canonicalOrigin);
  const homepage: ResourceOutcome<HtmlSignals> = {
    attempted: homepageFetch !== null,
    fetch: homepageFetch,
    parsed: homepageFetch?.ok ? parseHtmlSignals(homepageFetch.body) : null,
  };

  const xRobotsTag = homepageFetch?.ok
    ? parseXRobotsTag(homepageFetch.headers["x-robots-tag"] ?? null)
    : [];
  const contentSignalsHeader = homepageFetch?.ok
    ? (homepageFetch.headers["content-signal"] ?? null)
    : null;
  const contentSignals = contentSignalsHeader ? parseContentSignals(contentSignalsHeader) : null;

  const robotsContentSignals = robotsParsed ? evaluateRobotsContentSignals(robotsParsed) : null;

  // RSL 1.0 §4 discovery. Exactly one licence document is evaluated per scan
  // (the association that applies to crawlers in general), keeping the scan
  // bounded; every other association found is reported, not fetched. The
  // fetch goes through the same safe-fetch chokepoint as every other request.
  const rslDiscovery = discoverRsl({
    robots: robotsParsed,
    linkHeader: homepageFetch?.ok ? (homepageFetch.headers["link"] ?? null) : null,
    htmlLinks: homepage.parsed?.rslLinks ?? [],
    inlineRsl: homepage.parsed?.inlineRsl ?? null,
    baseUrl: homepageFetch?.ok ? (homepageFetch.finalUrl ?? canonicalOrigin) : canonicalOrigin,
  });
  const selected = rslDiscovery.selected;
  let rsl: ResourceOutcome<RslDeclaration>;
  let rslValidation: RslValidation | null = null;
  if (selected?.method === "html_inline") {
    rsl = { attempted: false, fetch: null, parsed: null };
    rslValidation = validateRsl(homepage.parsed?.inlineRsl ?? "", { allowEmptyContentUrl: true });
  } else {
    const rslUrl = selected?.url ?? new URL(RSL_LEGACY_WELL_KNOWN_PATH, canonicalOrigin).toString();
    const rslFetch = await attempt(rslUrl);
    rsl = {
      attempted: rslFetch !== null,
      fetch: rslFetch,
      parsed: rslFetch?.ok ? parseRsl(rslFetch.body) : null,
    };
    // `ok` means the request completed; only a 2xx body is a licence document. A 404 page is
    // "not retrieved", never "an invalid licence".
    const found = rslFetch?.ok === true && rslFetch.statusCode >= 200 && rslFetch.statusCode < 300;
    rslValidation = found ? validateRsl(rslFetch.body) : null;
  }

  return {
    canonicalOrigin,
    robotsTxt,
    llmsTxt,
    llmsFullTxt,
    sitemap,
    homepage,
    rsl,
    rslDiscovery,
    rslValidation,
    contentSignals,
    robotsContentSignals,
    xRobotsTag,
    externalRequestCount,
  };
}
