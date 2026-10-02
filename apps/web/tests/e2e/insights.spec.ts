import { expect, test, type Request } from "@playwright/test";

/**
 * CrawlPact Insights Phase 1 (2026-09-30) — the hub, article template, canonical redirects,
 * sitemap membership, discovery entry points and first-party analytics. Metadata rules shared with
 * every sitemap URL (canonical, robots, title, JSON-LD) live in seo-metadata.spec.ts, which walks
 * the served sitemap and so covers every Insight automatically.
 */

const ARTICLES = [
  "google-generative-ai-performance-reports",
  "bing-ai-performance-intents-topics-citation-share",
  "google-vs-bing-ai-search-visibility",
  "indexnow-vs-xml-sitemaps",
  "robots-txt-noindex-bing-site-scan-case-study",
  "google-preferred-sources-ai-mode-ai-overviews",
  "google-multimodal-search-performance-reporting",
  "cloudflare-disallow-ai-training-search-discovery",
  "cloudflare-content-signals-use-reference",
  "web-bot-auth-ai-agent-verification",
];

function trackBody(request: Request): { eventName: string; properties?: Record<string, string> } {
  return request.postDataJSON() as { eventName: string; properties?: Record<string, string> };
}

test.describe("Insights canonical URLs", () => {
  test("the bare hub and article paths 301 to their trailing-slash canonical in one hop", async ({
    request,
  }) => {
    for (const [from, to] of [
      ["/insights", "/insights/"],
      [`/insights/${ARTICLES[3]}`, `/insights/${ARTICLES[3]}/`],
    ]) {
      const response = await request.get(from!, { maxRedirects: 0 });
      expect(response.status(), from).toBe(301);
      expect(new URL(response.headers()["location"]!, "http://x").pathname).toBe(to);
      const target = await request.get(to!, { maxRedirects: 0 });
      expect(target.status(), to).toBe(200);
    }
  });

  test("the sitemap lists the hub and every Insight with truthful lastmod values", async ({
    request,
  }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    const entries = new Map(
      [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?<\/url>/g)].map(
        (match) => [new URL(match[1]!).pathname, match[2] ?? null],
      ),
    );
    // The hub's lastmod is the newest Insight's publishedDate (SITEMAP_AND_INDEXABILITY_POLICY.md).
    expect(entries.get("/insights/")).toBe("2026-10-02");
    for (const slug of ARTICLES) {
      expect(entries.get(`/insights/${slug}/`), slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(sitemap).not.toMatch(/<priority>|<changefreq>/);
    expect([...entries.keys()].filter((path) => path.startsWith("/insights/")).length).toBe(
      ARTICLES.length + 1,
    );
  });
});

test.describe("Insights hub", () => {
  test("lists every Insight as a crawlable link with category and date, and records a hub view", async ({
    page,
  }) => {
    const hubView = page.waitForRequest(
      (request) =>
        request.url().endsWith("/api/analytics/track") &&
        trackBody(request).eventName === "insights_hub_viewed",
    );
    await page.goto("/insights/");
    await expect(page.getByRole("heading", { level: 1, name: "CrawlPact Insights" })).toBeVisible();
    for (const slug of ARTICLES) {
      await expect(page.locator(`main a[href="/insights/${slug}/"]`)).toHaveCount(1);
    }
    await expect(page.locator("main article time[datetime]")).toHaveCount(ARTICLES.length);
    // LCP: only the first thumbnail is eager/high priority; the rest are lazy.
    const thumbnails = page.locator("main article img");
    await expect(thumbnails.first()).toHaveAttribute("fetchpriority", "high");
    await expect(thumbnails.first()).toHaveAttribute("loading", "eager");
    for (let index = 1; index < ARTICLES.length; index++) {
      await expect(thumbnails.nth(index)).toHaveAttribute("loading", "lazy");
    }
    const view = trackBody(await hubView);
    expect(view.properties).toBeUndefined();
  });
});

test.describe("Insight article", () => {
  const slug = "robots-txt-noindex-bing-site-scan-case-study";

  test("renders dates, attribution, the lead figure, sources, related resources, CTA and corrections link", async ({
    page,
  }) => {
    await page.goto(`/insights/${slug}/`);
    const article = page.locator("main article");
    await expect(article.getByRole("heading", { level: 1 })).toHaveText(
      "robots.txt and noindex in Practice: A CrawlPact Bing Site Scan Case Study",
    );
    await expect(article.getByText("By CrawlPact")).toBeVisible();
    await expect(article.locator('time[datetime="2026-09-30"]').first()).toBeVisible();
    const figure = article.locator("figure img");
    await expect(figure).toHaveAttribute("width", "1200");
    await expect(figure).toHaveAttribute("height", "675");
    expect((await figure.getAttribute("alt"))?.length).toBeGreaterThan(40);
    await expect(
      article.getByRole("heading", { level: 2, name: "Sources", exact: true }),
    ).toBeVisible();
    await expect(article.locator('section[aria-labelledby="sources"] a')).toHaveCount(6);
    await expect(
      article.getByRole("heading", { level: 2, name: "Related CrawlPact resources" }),
    ).toBeVisible();
    await expect(article.getByRole("link", { name: "Validate a robots.txt file" })).toHaveAttribute(
      "href",
      "/tools/robots-txt-ai-validator/",
    );
    await expect(article.getByRole("link", { name: "corrections process" })).toHaveAttribute(
      "href",
      "/methodology/#corrections",
    );
    // Wide tables sit in focusable, labelled scroll regions, never bare.
    const regions = article.locator('.table-scroll[role="region"][tabindex="0"][aria-label]');
    expect(await regions.count()).toBeGreaterThanOrEqual(2);
    expect(await article.locator("table").count()).toBe(await regions.count());
  });

  test("sends only controlled analytics dimensions for the view and a related-content click", async ({
    page,
  }) => {
    const viewed = page.waitForRequest(
      (request) =>
        request.url().endsWith("/api/analytics/track") &&
        trackBody(request).eventName === "insight_viewed",
    );
    await page.goto(`/insights/${slug}/`);
    expect(trackBody(await viewed).properties).toEqual({
      insight_id: slug,
      category: "publisher-policy",
    });

    const clicked = page.waitForRequest(
      (request) =>
        request.url().endsWith("/api/analytics/track") &&
        trackBody(request).eventName === "insight_related_content_clicked",
    );
    await page
      .locator('section[aria-labelledby="related"] a[href="/guides/robots-txt-syntax-basics/"]')
      .click();
    expect(trackBody(await clicked).properties).toEqual({
      insight_id: slug,
      destination_family: "guide",
    });
  });

  test("a source click records the source type, never the external URL", async ({ page }) => {
    await page.route("https://developers.google.com/**", (route) => route.abort());
    await page.goto(`/insights/${slug}/`);
    const clicked = page.waitForRequest(
      (request) =>
        request.url().endsWith("/api/analytics/track") &&
        trackBody(request).eventName === "insight_source_clicked",
    );
    await page
      .locator('section[aria-labelledby="sources"] a')
      .first()
      .dispatchEvent("click", { bubbles: true });
    const body = trackBody(await clicked);
    expect(body.properties).toEqual({ insight_id: slug, source_type: "official" });
    expect(JSON.stringify(body)).not.toContain("http");
  });
});

test.describe("Insights discovery entry points", () => {
  test("the homepage shows the three newest Insights and links to the hub", async ({ page }) => {
    await page.goto("/");
    const section = page.locator("section", {
      has: page.getByRole("heading", { level: 2, name: "Latest Insights" }),
    });
    await expect(section.getByRole("link", { name: "View all Insights" })).toHaveAttribute(
      "href",
      "/insights/",
    );
    await expect(section.locator('h3 a[href^="/insights/"]')).toHaveCount(3);
  });

  test("the footer Resources column links to the hub", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.locator("footer").getByRole("link", { name: "Insights", exact: true }),
    ).toHaveAttribute("href", "/insights/");
  });
});
