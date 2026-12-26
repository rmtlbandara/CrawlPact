import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { becomeAdmin, seedGrowthAccount } from "../e2e/helpers/growth";

/** Every page of the 2026-12 growth release with real content: WCAG 2.2 AA, no sideways scrolling at
 * the three supported widths, and no script error. */
async function check(page: Page, paths: string[]) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${page.url()} ${e.message}`));
  for (const path of paths) {
    const response = await page.goto(path);
    expect(response!.status(), path).toBe(200);
    for (const width of [360, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect.soft(over, `${path} at ${width}px`).toBeLessThanOrEqual(0);
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
        .analyze();
      expect
        .soft(violations, `${path} at ${width}px ${JSON.stringify(violations, null, 1)}`)
        .toEqual([]);
    }
    if (process.env.SCREENSHOTS)
      for (const width of [360, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(400);
        const name = path.replace(/[^a-z]+/gi, "-").slice(0, 60);
        await page.screenshot({
          path: `${process.env.SCREENSHOTS}/${name}-${width}.png`,
          fullPage: true,
        });
      }
  }
  expect(errors).toEqual([]);
}

test("public growth pages", async ({ page }) => {
  test.setTimeout(180_000);
  await check(page, [
    "/",
    "/check/",
    "/sample-dashboard/",
    "/sample-prospect-report/",
    "/demo/",
    "/platforms/nextjs/",
    "/platforms/astro/",
    "/guides/website-missing-from-chatgpt-search/",
    "/guides/selling-ai-search-checks-to-clients/",
    "/tools/robots-txt-editor/",
    "/tools/ai-training-preference-checker/",
    "/tools/ai-search-readiness-checker/",
    "/guides/website-change-guard/",
    "/scoring/",
    "/privacy/",
    "/for/agencies/",
  ]);
});

test("signed-in and shared growth pages", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "WebAuthn is Chromium-only.");
  test.setTimeout(300_000);
  const made = await seedGrowthAccount(page);
  await becomeAdmin(page);
  await check(page, [
    "/app",
    `/app/domains/${made.domainId}/readiness`,
    `/app/domains/${made.domainId}/performance`,
    "/app/performance",
    "/app/compare",
    `/app/compare/${made.comparisonId}`,
    "/app/prospects",
    `/app/prospects/${made.prospectId}`,
    "/app/prospects/pages",
    "/app/reports",
    `/app/reports/${made.reportId}`,
    "/app/logs",
    "/app/settings/integrations",
    "/app/billing",
    "/admin/deliveries",
    made.reportPath,
    made.hostedPath,
    made.widgetPath,
  ]);
});
