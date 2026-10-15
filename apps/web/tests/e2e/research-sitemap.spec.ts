import { expect, test } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { registerNewAccount } from "./helpers/auth";
import { seedPublishedResearchPublication } from "./helpers/admin-db";

/**
 * The first research publication went live in Production on 2026-09-20 while
 * the sitemap, then prerendered at build time with no D1 access, listed
 * nothing under /research — a gap only post-deploy verification caught,
 * because no test ever had a *published* publication and a sitemap in the
 * same run. This one does: it publishes through the real
 * generate -> review -> publish library functions (seed-research-publication.ts)
 * and then reads the live `/sitemap.xml`.
 *
 * WebAuthn (needed only to obtain a session for the fixture route) is
 * Chromium-only, matching the other authenticated specs.
 */
test.describe("published research in the public sitemap", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "WebAuthn is Chromium-only.");

  test("lists a published publication exactly once, at its canonical indexable URL", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await addVirtualAuthenticator(page);
    await registerNewAccount(
      page,
      `Research Sitemap ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
    );
    const slug = await seedPublishedResearchPublication(page);

    const sitemapResponse = await page.request.get("/sitemap.xml");
    expect(sitemapResponse.ok()).toBe(true);
    expect(sitemapResponse.headers()["content-type"]).toContain("application/xml");
    const locs = [...(await sitemapResponse.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      (match) => new URL(match[1]!).pathname,
    );

    const articlePath = `/research/${slug}/`;
    expect(locs.filter((path) => path === articlePath)).toHaveLength(1);
    // CP-14 (2026-10-15): the hub is listed exactly when it is indexable, i.e. once a
    // publication exists — it had been left out while indexable and linked from every page.
    expect(locs.filter((path) => path === "/research/")).toHaveLength(1);
    const hubResponse = await page.request.get("/research/", { maxRedirects: 0 });
    expect(hubResponse.status()).toBe(200);
    expect(await hubResponse.text()).not.toMatch(/<meta name="robots"[^>]*noindex/i);
    // Whatever else changed, the sitemap must still be duplicate-free.
    expect(new Set(locs).size).toBe(locs.length);

    // ...and what it lists must really be indexable at exactly that URL.
    const articleResponse = await page.request.get(articlePath, { maxRedirects: 0 });
    expect(articleResponse.status()).toBe(200);
    expect(articleResponse.headers()["x-robots-tag"] ?? "").not.toMatch(/noindex/i);
    const html = await articleResponse.text();
    expect(html).not.toMatch(/<meta[^>]+name="robots"[^>]+noindex/i);
    expect(html).toMatch(
      new RegExp(`<link rel="canonical" href="https?://[^"]+${articlePath.replace(/\//g, "\\/")}"`),
    );
  });
});
