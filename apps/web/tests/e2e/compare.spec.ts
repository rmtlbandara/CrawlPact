import { expect, test, type Page, type Request } from "@playwright/test";

/**
 * CrawlPact /compare/ (2026-10-03) — hub, methodology page, five comparisons, canonical redirects,
 * sitemap membership, discovery entry points and first-party analytics. Metadata rules shared with
 * every sitemap URL (canonical, robots, title, JSON-LD) live in seo-metadata.spec.ts, which walks
 * the served sitemap and so covers every comparison automatically.
 */

const COMPARISONS = [
  "cloudflare-ai-crawl-control",
  "known-agents",
  "vercel-ai-bot-management",
  "maxaeo",
  "tollbit",
];

/**
 * Counts main-frame document loads, so "one view per page load" can be asserted even when the Astro
 * dev server reloads a page once after optimizing a new dependency (dev-only; never in production).
 */
function countLoads(page: Page): { value: number } {
  const loads = { value: 0 };
  page.on("load", () => {
    loads.value += 1;
  });
  return loads;
}

/**
 * Waits for the first view beacon, then a short window in which a duplicate would arrive. Not
 * `networkidle`: the CI dev server keeps a connection open, so the network never goes idle.
 */
async function settleViews(page: Page, views: Request[]): Promise<void> {
  await expect.poll(() => views.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(1_500);
}

function trackBody(request: Request): { eventName: string; properties?: Record<string, string> } {
  return request.postDataJSON() as { eventName: string; properties?: Record<string, string> };
}

test.describe("Compare canonical URLs", () => {
  test("bare hub, methodology and comparison paths 301 to their trailing-slash canonical", async ({
    request,
  }) => {
    for (const [from, to] of [
      ["/compare", "/compare/"],
      ["/compare/methodology", "/compare/methodology/"],
      ["/compare/tollbit", "/compare/tollbit/"],
    ]) {
      const response = await request.get(from!, { maxRedirects: 0 });
      expect(response.status(), from).toBe(301);
      expect(new URL(response.headers()["location"]!, "http://x").pathname).toBe(to);
      const target = await request.get(to!, { maxRedirects: 0 });
      expect(target.status(), to).toBe(200);
      expect(target.headers()["x-robots-tag"] ?? "").not.toMatch(/noindex|nosnippet|noarchive/i);
    }
  });

  test("the sitemap lists the hub, methodology and every comparison once, with content dates", async ({
    request,
  }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    const entries = [
      ...sitemap.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?<\/url>/g),
    ].map((match) => [new URL(match[1]!).pathname, match[2] ?? null] as const);
    const compare = entries.filter(([path]) => path.startsWith("/compare/"));
    expect(compare.map(([path]) => path).sort()).toEqual(
      [
        "/compare/",
        "/compare/methodology/",
        ...COMPARISONS.map((slug) => `/compare/${slug}/`),
      ].sort(),
    );
    for (const [path, lastmod] of compare) expect(lastmod, path).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(sitemap).not.toMatch(/<priority>|<changefreq>|<loc>[^<]*\?/);
  });
});

test.describe("Compare hub", () => {
  test("links every comparison and the methodology, renders the matrix, records one hub view", async ({
    page,
  }) => {
    const views: Request[] = [];
    const loads = countLoads(page);
    page.on("request", (request) => {
      if (
        request.url().endsWith("/api/analytics/track") &&
        trackBody(request).eventName === "compare_hub_viewed"
      ) {
        views.push(request);
      }
    });
    await page.goto("/compare/");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Compare AI crawler policy, monitoring and control tools",
      }),
    ).toBeVisible();
    for (const slug of COMPARISONS) {
      await expect(page.locator(`main h3 a[href="/compare/${slug}/"]`)).toHaveCount(1);
    }
    await expect(page.locator('main a[href="/compare/methodology/"]').first()).toBeVisible();
    const matrix = page.getByRole("region", { name: /Capabilities of CrawlPact/ });
    await expect(matrix.locator("tbody tr")).toHaveCount(8);
    await expect(matrix.locator("thead th")).toHaveCount(7);
    await expect(page.getByText("does not mean the product lacks it")).toBeVisible();
    await settleViews(page, views);
    expect(views).toHaveLength(loads.value);
    expect(trackBody(views[0]!).properties).toEqual({ page_type: "hub" });
  });
});

test.describe("Comparison article", () => {
  const slug = "cloudflare-ai-crawl-control";

  test("answers first, discloses its evidence basis, and carries sources, related links and CTA", async ({
    page,
  }) => {
    await page.goto(`/compare/${slug}/`);
    const article = page.locator("main article");
    await expect(article.getByRole("heading", { level: 1 })).toHaveText(
      "CrawlPact vs Cloudflare AI Crawl Control: Policy Audit vs Edge Control",
    );
    await expect(page.locator("main h1")).toHaveCount(1);
    await expect(
      article.getByText("Evidence-based comparison of documented capabilities."),
    ).toBeVisible();
    await expect(article.locator('time[datetime="2026-10-03"]').first()).toBeVisible();
    // The answer is the first body section, ahead of the at-a-glance table.
    const h2s = await article.locator("h2").allTextContents();
    expect(h2s.indexOf("Short answer")).toBeLessThan(h2s.indexOf("At a glance"));
    expect(h2s).toContain("What Cloudflare does that CrawlPact does not");
    const glance = article.getByRole("region", {
      name: /CrawlPact and Cloudflare AI Crawl Control/,
    });
    await expect(glance.locator("tbody th[scope=row]")).toHaveCount(6);
    await expect(article.locator('section[aria-labelledby="sources"] li')).toHaveCount(7);
    await expect(page.locator('nav[aria-label="Breadcrumb"] [aria-current="page"]')).toHaveText(
      "Cloudflare AI Crawl Control",
    );
    await expect(article.getByRole("link", { name: "Audit your domain" })).toHaveAttribute(
      "href",
      "/audit/",
    );
    await expect(article.locator('a[href="/compare/"]').first()).toBeVisible();
    await expect(article.locator('a[href="/compare/vercel-ai-bot-management/"]')).toHaveCount(1);
    // No ratings or declared winners (the disclosure itself says "No scores, ratings or winners").
    await expect(
      article.getByText(/\b\d+(\.\d+)?\s*(\/|out of)\s*(5|10)\b|★|is the winner/i),
    ).toHaveCount(0);
  });

  test("records one view and controlled click dimensions only — never a URL", async ({ page }) => {
    const views: Request[] = [];
    const loads = countLoads(page);
    page.on("request", (request) => {
      if (
        request.url().endsWith("/api/analytics/track") &&
        trackBody(request).eventName === "comparison_viewed"
      ) {
        views.push(request);
      }
    });
    await page.goto(`/compare/${slug}/`);
    await settleViews(page, views);
    expect(views).toHaveLength(loads.value);
    expect(trackBody(views[0]!).properties).toEqual({
      page_type: "comparison",
      comparison_key: slug,
      competitor_category: "edge-control",
    });

    // Keep the page in place: cancel link navigation after the page's own delegated listener runs.
    await page.evaluate(() =>
      document.addEventListener("click", (event) => event.preventDefault()),
    );
    const sourceClick = page.waitForRequest(
      (request) =>
        request.url().endsWith("/api/analytics/track") &&
        trackBody(request).eventName === "comparison_source_clicked",
    );
    await page
      .locator('section[aria-labelledby="sources"] li a')
      .first()
      .dispatchEvent("click", { bubbles: true });
    const body = trackBody(await sourceClick);
    expect(body.properties).toEqual({
      page_type: "comparison",
      comparison_key: slug,
      competitor_category: "edge-control",
      source_type: "official",
    });
    expect(JSON.stringify(body)).not.toContain("http");

    const ctaClick = page.waitForRequest(
      (request) =>
        request.url().endsWith("/api/analytics/track") &&
        trackBody(request).eventName === "comparison_audit_cta_clicked",
    );
    await page
      .getByRole("link", { name: "Audit your domain" })
      .dispatchEvent("click", { bubbles: true });
    expect(trackBody(await ctaClick).properties).toMatchObject({
      cta_location: "closing",
      destination_type: "audit",
    });
  });
});

test.describe("Compare discovery", () => {
  test("footer links the hub; every comparison and the methodology page link back to it", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator('footer a[href="/compare/"]')).toHaveCount(1);
    for (const path of [
      ...COMPARISONS.map((slug) => `/compare/${slug}/`),
      "/compare/methodology/",
    ]) {
      await page.goto(path);
      await expect(page.locator('main a[href="/compare/"]').first(), path).toBeAttached();
    }
  });

  test("the methodology page explains sources, dates and corrections without rating markup", async ({
    page,
  }) => {
    await page.goto("/compare/methodology/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "How CrawlPact researches and maintains product comparisons",
    );
    await expect(page.getByRole("heading", { level: 2, name: "Corrections" })).toBeVisible();
    await expect(page.locator('main a[href="/methodology/#corrections"]')).toHaveCount(1);
    expect(await page.content()).not.toMatch(/AggregateRating|ReviewRating|FAQPage/);
  });
});
