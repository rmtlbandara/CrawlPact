import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { addVirtualAuthenticator } from "../e2e/helpers/webauthn";
import { registerNewAccount } from "../e2e/helpers/auth";
import { seedPublishedResearchPublication } from "../e2e/helpers/admin-db";
import { ensureRealPage } from "../e2e/helpers/navigation";

/**
 * A published research publication is CrawlPact's authority page. Its Key
 * findings table once shipped with no horizontal cell padding, so the
 * right-aligned Count column ran straight into the left-aligned Scope column
 * ("CountScope") — a defect the desktop-viewport axe sweep can't see, because
 * it's purely visual. This renders the *real* page (a publication generated
 * through the actual generate -> review -> publish library functions, see
 * seed-research-publication.ts) at desktop, tablet and mobile widths and
 * asserts what a reader would perceive, not what the markup happens to say.
 *
 * WebAuthn (needed only to obtain a session for the fixture route) is
 * Chromium-only, matching the other authenticated a11y specs.
 */
test.describe("published research publication", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "WebAuthn is Chromium-only.");

  const VIEWPORTS = [
    { name: "desktop", width: 1280, height: 900 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "mobile", width: 390, height: 844 },
  ] as const;

  test("Key findings table is legible, keyboard-reachable and accessible at every viewport", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await addVirtualAuthenticator(page);
    await registerNewAccount(
      page,
      `Research Layout ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
    );
    const slug = await seedPublishedResearchPublication(page);

    for (const viewport of VIEWPORTS) {
      await test.step(`${viewport.name} (${viewport.width}px)`, async () => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto(`/research/${slug}`);
        await ensureRealPage(page);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

        // Semantics: three named column headers, and every body row has one
        // cell per header — the table still reads as a table to assistive tech.
        const table = page.getByRole("table", { name: /Key findings/ });
        await expect(table).toBeVisible();
        await expect(table.getByRole("columnheader")).toHaveText(["Finding", "Count", "Scope"]);
        const rowCount = await table.getByRole("row").count();
        expect(rowCount, "expects a header row plus at least one finding").toBeGreaterThan(1);
        await expect(table.getByRole("cell")).toHaveCount((rowCount - 1) * 3);

        // Perceivable separation between columns. The regression was the Count
        // and Scope header text touching, so measure the rendered text boxes
        // rather than trusting any class name.
        const layout = await table.evaluate((tableEl) => {
          const textRect = (node: Element) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getBoundingClientRect();
          };
          const scroller = tableEl.parentElement as HTMLElement;
          const headers = Array.from(tableEl.querySelectorAll("thead th"));
          const [finding, count, scope] = headers.map(textRect);
          const cells = Array.from(tableEl.querySelectorAll("th, td")).map((cell) => {
            const style = getComputedStyle(cell);
            return {
              left: parseFloat(style.paddingLeft),
              right: parseFloat(style.paddingRight),
            };
          });
          return {
            countToScopeGap: (scope?.left ?? 0) - (count?.right ?? 0),
            findingToCountGap: (count?.left ?? 0) - (finding?.right ?? 0),
            minCellPadding: Math.min(...cells.flatMap((c) => [c.left, c.right])),
            scrolls: scroller.scrollWidth > scroller.clientWidth + 1,
          };
        });
        expect(
          layout.countToScopeGap,
          `Count and Scope header text must not touch at ${viewport.width}px`,
        ).toBeGreaterThanOrEqual(16);
        expect(layout.findingToCountGap).toBeGreaterThanOrEqual(8);
        expect(
          layout.minCellPadding,
          "every cell keeps horizontal breathing room",
        ).toBeGreaterThanOrEqual(12);

        // Never silently clipped: the table sits in a labeled, keyboard-focusable
        // region, so if it is wider than the viewport a keyboard user can still
        // scroll it (WCAG 2.1.1).
        const region = page.getByRole("region", { name: "Key findings table" });
        await expect(region).toBeVisible();
        if (layout.scrolls) {
          await region.focus();
          await expect(region).toBeFocused();
        }
        // At desktop width the table fits: no scrollbar, nothing hidden.
        if (viewport.name === "desktop") {
          expect(layout.scrolls, "the table fits without scrolling at desktop width").toBe(false);
        }

        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
          .analyze();
        expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
      });
    }
  });
});
