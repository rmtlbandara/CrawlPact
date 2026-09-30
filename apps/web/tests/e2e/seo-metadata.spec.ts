import { expect, test } from "@playwright/test";
import { evaluateRobots, parseRobotsTxt } from "@crawlpact/robots";
import { assessRenderedTitle } from "../../src/lib/seo-title";
import {
  auditImages,
  auditJsonLd,
  extractH1Text,
  extractJsonLdNodes,
  extractTitle,
} from "../../src/lib/rendered-html-audit";

/**
 * Automated technical SEO validation (SRS §30.3, Part 3 Step 16). Drives
 * the route list from the site's own live `/sitemap.xml` rather than a
 * hand-maintained list in the test — the sitemap is the actual source of
 * truth for "what CrawlPact says is a reviewed public page," so this test
 * always covers exactly what's really indexable, including every guide and
 * crawler page as the content collections grow.
 */

function extractLocs(sitemapXml: string): string[] {
  return [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]!);
}

function extractTag(html: string, pattern: RegExp): string | null {
  return pattern.exec(html)?.[1] ?? null;
}

function countH1(html: string): number {
  return (html.match(/<h1[\s>]/g) ?? []).length;
}

test.describe("Sitemap-listed pages carry correct, unique SEO metadata", () => {
  test("every indexable page has exactly one H1, a canonical tag, unique title/description, and Open Graph tags — none are noindex", async ({
    request,
  }) => {
    const sitemapResponse = await request.get("/sitemap.xml");
    expect(sitemapResponse.ok()).toBe(true);
    const locs = extractLocs(await sitemapResponse.text());
    expect(locs.length).toBeGreaterThan(40); // sanity check the sitemap itself isn't empty/broken

    // 2026-09-29 (Bing Site Scan): the sitemap listed /audit/ while robots.txt
    // blocked it. Evaluate the robots.txt this same server actually serves,
    // with CrawlPact's own RFC 9309 parser, for every listed URL.
    const robots = parseRobotsTxt(await (await request.get("/robots.txt")).text());
    const reviewWarnings: string[] = [];

    const seenTitles = new Map<string, string>();
    const seenDescriptions = new Map<string, string>();
    const failures: string[] = [];

    for (const loc of locs) {
      const path = new URL(loc).pathname;
      const response = await request.get(path);
      if (!response.ok()) {
        failures.push(`${path}: HTTP ${response.status()}`);
        continue;
      }
      const html = await response.text();

      const title = extractTitle(html);
      const description = extractTag(html, /<meta name="description" content="([^"]*)"/);
      const canonical = extractTag(html, /<link rel="canonical" href="([^"]*)"/);
      const ogTitle = extractTag(html, /<meta property="og:title" content="([^"]*)"/);
      const ogImage = extractTag(html, /<meta property="og:image" content="([^"]*)"/);
      const isNoindex = /<meta name="robots" content="noindex/.test(html);
      const h1Count = countH1(html);

      if (!title) failures.push(`${path}: missing <title>`);
      if (!description) failures.push(`${path}: missing meta description`);
      if (!canonical) failures.push(`${path}: missing canonical link`);
      if (!ogTitle) failures.push(`${path}: missing og:title`);
      if (!ogImage) failures.push(`${path}: missing og:image`);
      if (isNoindex) failures.push(`${path}: is noindex but listed in the public sitemap`);
      if (h1Count !== 1) failures.push(`${path}: has ${h1Count} <h1> elements, expected exactly 1`);

      const robotsHeader = response.headers()["x-robots-tag"] ?? "";
      if (/noindex|none/i.test(robotsHeader)) {
        failures.push(`${path}: X-Robots-Tag "${robotsHeader}" but listed in the public sitemap`);
      }
      if (/nocache|noarchive|nosnippet/i.test(robotsHeader)) {
        failures.push(
          `${path}: X-Robots-Tag "${robotsHeader}" restricts caching/snippets on a public page (Bing/Copilot grounding)`,
        );
      }
      if (/nocache|noarchive|nosnippet/i.test(html.match(/<meta name="robots"[^>]*>/)?.[0] ?? "")) {
        failures.push(
          `${path}: robots meta restricts caching/snippets on a public page (Bing/Copilot grounding)`,
        );
      }
      for (const token of ["*", "Googlebot", "bingbot"]) {
        const trace = evaluateRobots(robots, token, path);
        if (trace.result !== "allowed") {
          failures.push(`${path}: robots.txt ${trace.result} for ${token} — ${trace.explanation}`);
        }
      }

      if (title) {
        const assessment = assessRenderedTitle(title);
        failures.push(...assessment.errors.map((error) => `${path}: ${error} — "${title}"`));
        reviewWarnings.push(...assessment.warnings.map((warning) => `${path}: ${warning}`));
      }

      const images = auditImages(html);
      failures.push(...images.issues.map((issue) => `${path}: ${issue}`));
      failures.push(...auditJsonLd(html, canonical).map((issue) => `${path}: ${issue}`));

      if (path.startsWith("/insights/") && path !== "/insights/") {
        const posts = extractJsonLdNodes(html).filter(
          (node) => node["@type"] === "BlogPosting" || node["@type"] === "Article",
        );
        const h1 = extractH1Text(html);
        const ogTitleText = ogTitle?.replace(/&#39;/g, "'").replace(/&amp;/g, "&");
        if (posts.length !== 1 || posts[0]!["@type"] !== "BlogPosting") {
          failures.push(`${path}: expected exactly one BlogPosting node`);
        } else if (posts[0]!.headline !== h1) {
          failures.push(`${path}: BlogPosting headline is not the H1 "${h1}"`);
        }
        if (ogTitleText !== h1)
          failures.push(`${path}: og:title "${ogTitle}" is not the H1 "${h1}"`);
        if (!/<section[^>]*aria-labelledby="sources"/.test(html)) {
          failures.push(`${path}: no rendered Sources section`);
        }
      }

      if (path.startsWith("/guides/") && path !== "/guides/") {
        const article = extractJsonLdNodes(html).find((node) => node["@type"] === "Article");
        const h1 = extractH1Text(html);
        if (article?.headline !== h1) {
          failures.push(
            `${path}: Article headline "${String(article?.headline)}" is not the H1 "${h1}"`,
          );
        }
        const ogTitleText = ogTitle?.replace(/&#39;/g, "'").replace(/&amp;/g, "&");
        if (ogTitleText !== h1)
          failures.push(`${path}: og:title "${ogTitle}" is not the H1 "${h1}"`);
      }

      if (canonical) {
        // Phase 20 canonical URL contract: every sitemap-listed URL IS the
        // canonical URL (trailing slash, "/" excepted) and must be served
        // directly at 200 with no redirect — so the canonical tag must match
        // both the originally requested sitemap path and the final served
        // URL exactly. No normalization: a mismatch here is a real defect,
        // not a cosmetic one (see docs/baseline/2026-09-07-phase20/CANONICAL_URL_CONTRACT.md).
        const canonicalPath = new URL(canonical).pathname;
        const finalPath = new URL(response.url()).pathname;
        if (canonicalPath !== path) {
          failures.push(`${path}: canonical is "${canonicalPath}", expected exactly "${path}"`);
        }
        if (finalPath !== path) {
          failures.push(
            `${path}: served at "${finalPath}" without a redirect, expected "${path}" (sitemap URL was not canonical — it redirected)`,
          );
        }
      }

      if (title) {
        const existing = seenTitles.get(title);
        if (existing) failures.push(`Duplicate <title> "${title}": ${existing} and ${path}`);
        seenTitles.set(title, path);
      }
      if (description) {
        const existing = seenDescriptions.get(description);
        if (existing) {
          failures.push(`Duplicate meta description on ${path} (also used by ${existing})`);
        }
        seenDescriptions.set(description, path);
      }
    }

    if (reviewWarnings.length > 0)
      console.warn(`Title length review:\n${reviewWarnings.join("\n")}`);
    expect(failures, `${failures.length} SEO issue(s) found:\n${failures.join("\n")}`).toEqual([]);
  });

  test("/audit/ is the indexable landing page; /audit/<id> results are crawlable, noindex, and never listed", async ({
    request,
  }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    const paths = extractLocs(sitemap).map((loc) => new URL(loc).pathname);
    expect(paths).toContain("/audit/");
    expect(paths.filter((path) => /^\/audit\/.+/.test(path))).toEqual([]);

    const bare = await request.get("/audit", { maxRedirects: 0 });
    expect(bare.status()).toBe(301);
    expect(new URL(bare.headers()["location"]!, "http://x").pathname).toBe("/audit/");

    const landing = await request.get("/audit/", { maxRedirects: 0 });
    expect(landing.status()).toBe(200);
    expect(landing.headers()["x-robots-tag"]).toBeUndefined();
    const landingHtml = await landing.text();
    expect(landingHtml).not.toMatch(/<meta name="robots"/);
    expect(new URL(/<link rel="canonical" href="([^"]*)"/.exec(landingHtml)![1]!).pathname).toBe(
      "/audit/",
    );

    const robots = parseRobotsTxt(await (await request.get("/robots.txt")).text());
    for (const token of ["*", "Googlebot", "bingbot"]) {
      expect(evaluateRobots(robots, token, "/audit/").result).toBe("allowed");
      expect(evaluateRobots(robots, token, "/audit/some-result-id").result).toBe("allowed");
    }

    const result = await request.get("/audit/nonexistent-id-for-seo-test");
    expect(result.headers()["x-robots-tag"]).toBe("noindex, nofollow, noarchive");
    expect(await result.text()).toContain('<meta name="robots" content="noindex, nofollow"');
  });
});

test.describe("Phase 7 pages: valid JSON-LD and matching visible breadcrumbs", () => {
  const PHASE_7_PAGES = [
    { path: "/for/agencies", breadcrumbTail: "Agencies" },
    { path: "/for/publishers", breadcrumbTail: "Publishers" },
    { path: "/platforms", breadcrumbTail: null },
    { path: "/platforms/cloudflare", breadcrumbTail: "Cloudflare" },
    { path: "/platforms/wordpress", breadcrumbTail: "WordPress" },
  ];

  for (const { path, breadcrumbTail } of PHASE_7_PAGES) {
    test(`${path} has valid JSON-LD${breadcrumbTail ? " with a matching BreadcrumbList" : ""}`, async ({
      request,
    }) => {
      const response = await request.get(path);
      expect(response.ok()).toBe(true);
      const html = await response.text();

      const jsonLdMatch = /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/.exec(
        html,
      );
      expect(jsonLdMatch, `${path}: no JSON-LD script found`).not.toBeNull();
      const jsonLd = JSON.parse(jsonLdMatch![1]!) as { "@graph": Record<string, unknown>[] };
      expect(Array.isArray(jsonLd["@graph"])).toBe(true);

      // Organization and WebSite are present on every page (BaseLayout.astro) — a basic sanity
      // check that the graph wasn't accidentally emptied.
      const types = jsonLd["@graph"].map((node) => node["@type"]);
      expect(types).toContain("Organization");
      expect(types).toContain("WebSite");

      if (breadcrumbTail) {
        const breadcrumbNode = jsonLd["@graph"].find((node) => node["@type"] === "BreadcrumbList");
        expect(breadcrumbNode, `${path}: no BreadcrumbList node`).toBeDefined();
        const itemList = breadcrumbNode!.itemListElement as { name: string }[];
        expect(itemList.at(-1)?.name).toBe(breadcrumbTail);

        // The visible breadcrumb nav (MarketingLayout.astro) must show the same final crumb.
        // Scope the aria-current match to inside the breadcrumb <nav> itself — the header nav's
        // own links can also carry aria-current="page" (e.g. "Platforms" for any /platforms/*
        // path), so a page-wide search can match the wrong element.
        const breadcrumbNavMatch = /<nav[^>]*aria-label="Breadcrumb"[^>]*>([\s\S]*?)<\/nav>/.exec(
          html,
        );
        expect(
          breadcrumbNavMatch,
          `${path}: no <nav aria-label="Breadcrumb"> found`,
        ).not.toBeNull();
        const visibleBreadcrumbMatch = /aria-current="page"[^>]*>([^<]+)</.exec(
          breadcrumbNavMatch![1]!,
        );
        expect(visibleBreadcrumbMatch?.[1]?.trim()).toBe(breadcrumbTail);
      }
    });
  }
});

test.describe("Non-indexable routes are genuinely excluded", () => {
  test("sign-in, an audit report, and admin routes are all noindex — via meta tag or X-Robots-Tag header", async ({
    request,
  }) => {
    const signIn = await request.get("/sign-in");
    expect(await signIn.text()).toContain('content="noindex');

    // /pay is Paddle's public default-payment-link/_ptxn recovery route —
    // deliberately never indexed, since it only ever makes sense reached via
    // a direct link Paddle itself generates.
    const pay = await request.get("/pay");
    expect(await pay.text()).toContain('content="noindex');

    // /admin has no session in this test (redirects to sign-in) — the
    // X-Robots-Tag header must still be present on that response, since
    // it's a content-type-independent guarantee applied to every response
    // under the path, authenticated or not (see middleware.ts).
    const admin = await request.get("/admin", { maxRedirects: 0 });
    expect(admin.headers()["x-robots-tag"] ?? "").toContain("noindex");

    // A nonexistent audit id 404s at the data layer but the page itself
    // still renders noindex (see pages/audit/[auditId].astro) — and the
    // X-Robots-Tag header applies regardless, from the middleware path
    // match on /audit/*.
    const report = await request.get("/audit/nonexistent-id-for-seo-test");
    expect(report.headers()["x-robots-tag"] ?? "").toContain("noindex");
  });

  test("the 404 page itself is noindex and returns real content", async ({ request }) => {
    const response = await request.get("/this-route-does-not-exist");
    const html = await response.text();
    expect(html).toContain("Page not found");
    expect(html).toContain('content="noindex');
  });
});
