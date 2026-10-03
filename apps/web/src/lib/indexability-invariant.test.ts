import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { evaluateRobots, parseRobotsTxt } from "@crawlpact/robots";
import {
  ALL_STATIC_INDEXABLE_ROUTES,
  canonicalStaticPath,
  isAuditResultPath,
  isNonIndexablePath,
} from "./route-registry";

vi.mock("./env", () => ({ getEnv: () => ({ PUBLIC_APP_ENV: "production" }) }));
const { PRODUCTION_ROBOTS_TXT } = await import("../pages/robots.txt");

/**
 * Sitemap ⇔ robots.txt ⇔ noindex invariant (Bing Site Scan, 2026-09-29 —
 * docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md). Bing reported the
 * sitemap-listed `/audit/` landing page as "Blocked by robots.txt": three
 * separately-correct-looking lists had quietly contradicted each other. This
 * rebuilds the sitemap's route set from the same sources `sitemap.xml.ts`
 * reads (route-registry + content-collection directories), and evaluates the
 * real production robots.txt with CrawlPact's own RFC 9309 parser
 * (`@crawlpact/robots`, the same one the product audits customer sites
 * with) — not a regex approximation. The rendered-page counterpart (canonical,
 * meta/header noindex, JSON-LD, titles, alt) is
 * `apps/web/tests/e2e/seo-metadata.spec.ts`, which walks the served
 * `/sitemap.xml` itself.
 */

const CONTENT_ROOT = fileURLToPath(new URL("../content/", import.meta.url));

function collectionSlugs(collection: string): string[] {
  return readdirSync(`${CONTENT_ROOT}${collection}`)
    .filter((file) => file.endsWith(".md"))
    .map((file) => file.slice(0, -3));
}

const SITEMAP_PATHS = [
  ...ALL_STATIC_INDEXABLE_ROUTES.map(canonicalStaticPath),
  ...collectionSlugs("crawlers").map((slug) => `/crawlers/${slug}/`),
  ...collectionSlugs("guides").map((slug) => `/guides/${slug}/`),
  ...collectionSlugs("verticals").map((slug) => `/for/${slug}/`),
  ...collectionSlugs("platforms").map((slug) => `/platforms/${slug}/`),
  ...collectionSlugs("insights").map((slug) => `/insights/${slug}/`),
  ...collectionSlugs("comparisons").map((slug) => `/compare/${slug}/`),
  // Research slugs live in D1; the prefix rule is what matters here.
  "/research/example-publication/",
];

// Googlebot, Bingbot (Bing/Copilot grounding), and the wildcard group every
// other compliant crawler falls back to.
const SEARCH_CRAWLER_TOKENS = ["*", "Googlebot", "bingbot"];

const PRIVATE_SAMPLE_PATHS = [
  "/audit/8b0e1c3a-5a55-4c1e-9f55-1a2b3c4d5e6f",
  "/audit/abc/",
  "/shared/3f9a0c",
  "/app",
  "/app/domains",
  "/app-shell",
  "/admin",
  "/admin/operations",
  "/api/audit",
  "/api/auth/session",
  "/dev/components",
  "/sign-in",
];

describe("every sitemap route is crawlable and indexable", () => {
  const robots = parseRobotsTxt(PRODUCTION_ROBOTS_TXT);

  it("covers a realistically-sized route set (sanity check the derivation itself)", () => {
    expect(SITEMAP_PATHS.length).toBeGreaterThan(70);
    expect(SITEMAP_PATHS).toContain("/audit/");
  });

  it("includes the Insights hub and every Insight (Insights Phase 1)", () => {
    expect(SITEMAP_PATHS).toContain("/insights/");
    expect(collectionSlugs("insights").length).toBeGreaterThan(0);
    for (const slug of collectionSlugs("insights")) {
      expect(SITEMAP_PATHS).toContain(`/insights/${slug}/`);
    }
  });

  it("includes /compare/, its methodology page and every comparison", () => {
    expect(SITEMAP_PATHS).toContain("/compare/");
    expect(SITEMAP_PATHS).toContain("/compare/methodology/");
    expect(collectionSlugs("comparisons")).toHaveLength(5);
    for (const slug of collectionSlugs("comparisons")) {
      expect(SITEMAP_PATHS).toContain(`/compare/${slug}/`);
    }
  });

  for (const path of SITEMAP_PATHS) {
    it(`${path} is robots-allowed and never noindex-classified`, () => {
      for (const token of SEARCH_CRAWLER_TOKENS) {
        const trace = evaluateRobots(robots, token, path);
        expect(trace.result, `${token} on ${path}: ${trace.explanation}`).toBe("allowed");
      }
      expect(isNonIndexablePath(path)).toBe(false);
    });
  }
});

describe("private and non-indexable route families stay excluded", () => {
  for (const path of PRIVATE_SAMPLE_PATHS) {
    it(`${path} is noindex-classified and absent from the sitemap route set`, () => {
      expect(isNonIndexablePath(path)).toBe(true);
      expect(SITEMAP_PATHS).not.toContain(path);
    });
  }

  it("no sitemap route falls under a private prefix", () => {
    const privatePrefixes = ["/api/", "/app", "/admin", "/shared/", "/dev/", "/sign-in", "/pay"];
    const leaked = SITEMAP_PATHS.filter((path) =>
      privatePrefixes.some((prefix) => path.startsWith(prefix)),
    );
    expect(leaked).toEqual([]);
  });

  it("no sitemap route is an audit result page", () => {
    expect(SITEMAP_PATHS.filter(isAuditResultPath)).toEqual([]);
  });
});

/**
 * Page-view product events (Insights `insight_viewed`, `landing_viewed`, ...) are written by
 * `POST /api/analytics/track`. A search crawler that renders JavaScript would fire them too, so
 * the endpoint must stay robots-disallowed for the crawlers that render pages — the reason
 * Googlebot/bingbot article views can't inflate product metrics (Insights Phase 1,
 * docs/analytics/PRODUCT_EVENT_REGISTRY.md "Insights").
 */
describe("the analytics beacon endpoint is closed to compliant crawlers", () => {
  const robots = parseRobotsTxt(PRODUCTION_ROBOTS_TXT);
  for (const token of SEARCH_CRAWLER_TOKENS) {
    it(`${token} may not fetch /api/analytics/track`, () => {
      expect(evaluateRobots(robots, token, "/api/analytics/track").result).toBe("blocked");
    });
  }
});

describe("isAuditResultPath — landing page vs. result page", () => {
  it("treats the landing page and its static-asset aliases as not-a-result", () => {
    for (const path of ["/audit", "/audit/", "/audit/index.html", "/audit/index"]) {
      expect(isAuditResultPath(path), path).toBe(false);
    }
  });

  it("treats any id under /audit/ as a result", () => {
    for (const path of [
      "/audit/abc",
      "/audit/abc/",
      "/audit/8b0e1c3a-5a55-4c1e-9f55-1a2b3c4d5e6f",
    ]) {
      expect(isAuditResultPath(path), path).toBe(true);
    }
  });

  it("does not match lookalike paths outside /audit/", () => {
    for (const path of ["/auditor", "/api/audit", "/audits/abc"]) {
      expect(isAuditResultPath(path), path).toBe(false);
    }
  });
});
