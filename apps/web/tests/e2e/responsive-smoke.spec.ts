import { expect, test, type Page } from "@playwright/test";
import { CUSTOMER_STORAGE_STATE, ADMIN_STORAGE_STATE } from "./helpers/fixture-accounts";
import { retryUntilSettled } from "./helpers/hydration";

/**
 * Replaces the deleted pixel-by-pixel visual regression suite (see
 * docs/architecture/adr/ADR-0008-remove-pixel-visual-regression.md). Asserts
 * real responsive behaviour — no horizontal overflow, key content reachable,
 * mobile nav usable — at the three SRS breakpoints, instead of screenshot
 * equality. These assertions fail only on actual broken layout, not on font
 * rendering or anti-aliasing differences between platforms.
 */

const VIEWPORTS = [
  { name: "360", width: 360, height: 800 },
  { name: "768", width: 768, height: 1024 },
  { name: "1280", width: 1280, height: 900 },
  // 1440/1920 added Phase 4 (Homepage Information Architecture and Conversion Redesign) — its
  // own required-viewport list includes desktop widths beyond the pre-existing 1280 check.
  { name: "1440", width: 1440, height: 960 },
  { name: "1920", width: 1920, height: 1080 },
];

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const { overflow, culprits } = await page.evaluate(() => {
    const doc = document.documentElement;
    const viewport = doc.clientWidth;
    // Name the widest element that is not inside its own scroll/clip container, so a CI failure
    // says what overflowed rather than only by how much.
    const culprits: string[] = [];
    for (const el of document.querySelectorAll("body *")) {
      const rect = el.getBoundingClientRect();
      if (rect.right <= viewport + 1) continue;
      let ancestor = el.parentElement;
      let contained = false;
      while (ancestor) {
        if (["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(ancestor).overflowX)) {
          contained = true;
          break;
        }
        ancestor = ancestor.parentElement;
      }
      if (!contained) {
        culprits.push(
          `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} (right ${Math.round(rect.right)}px)`,
        );
      }
    }
    return { overflow: doc.scrollWidth - viewport, culprits: culprits.slice(0, 3) };
  });
  // Allow 1px of rounding slop from subpixel layout; a real overflow bug
  // shows up as tens/hundreds of pixels, not a rounding error.
  expect(overflow, `${page.url()} overflows: ${culprits.join(" | ")}`).toBeLessThanOrEqual(1);
}

test.describe("Responsive layout smoke", () => {
  for (const viewport of VIEWPORTS) {
    test.describe(`at ${viewport.width}px`, () => {
      test.use({ viewport: { width: viewport.width, height: viewport.height } });

      test("home page renders the audit form without horizontal overflow", async ({ page }) => {
        await page.goto("/");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.getByRole("button", { name: "Audit a domain" }).first()).toBeVisible();
        await assertNoHorizontalOverflow(page);
      });

      test("pricing page renders its plans without horizontal overflow", async ({ page }) => {
        await page.goto("/pricing");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await assertNoHorizontalOverflow(page);
      });

      test("a crawler detail page renders without horizontal overflow", async ({ page }) => {
        await page.goto("/crawlers/gptbot");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await assertNoHorizontalOverflow(page);
      });

      test("the sample report renders without horizontal overflow (Phase 4)", async ({ page }) => {
        await page.goto("/sample-report");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await assertNoHorizontalOverflow(page);
      });

      test("the contact page renders its addresses without horizontal overflow", async ({
        page,
      }) => {
        await page.goto("/contact");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await assertNoHorizontalOverflow(page);
      });

      test("a vertical landing page renders its pricing guidance without horizontal overflow (Phase 7)", async ({
        page,
      }) => {
        await page.goto("/for/agencies");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await assertNoHorizontalOverflow(page);
      });

      test("a platform guide renders its official references without horizontal overflow (Phase 7)", async ({
        page,
      }) => {
        await page.goto("/platforms/cloudflare");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await assertNoHorizontalOverflow(page);
      });

      test("company, legal, method, tool and sign-in pages render without horizontal overflow (Phase 1 UI overhaul)", async ({
        page,
      }) => {
        for (const path of [
          "/about/",
          "/contact/",
          "/security/",
          "/privacy/",
          "/terms/",
          "/methodology/",
          "/scoring/",
          "/scanner/",
          "/changelog/",
          "/tools/rsl-validator/",
          "/tools/policy-scenario-lab",
          "/observatory/",
          "/sign-in",
        ]) {
          await page.goto(path);
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await assertNoHorizontalOverflow(page);
        }
      });

      test("the Insights hub renders its cards without horizontal overflow (Insights Phase 1)", async ({
        page,
      }) => {
        await page.goto("/insights/");
        await expect(
          page.getByRole("heading", { level: 1, name: "CrawlPact Insights" }),
        ).toBeVisible();
        await assertNoHorizontalOverflow(page);
      });

      test("an Insight with comparison tables, long source titles and breadcrumbs renders without horizontal overflow (Insights Phase 1)", async ({
        page,
      }) => {
        for (const path of [
          "/insights/robots-txt-noindex-bing-site-scan-case-study/",
          "/insights/google-vs-bing-ai-search-visibility/",
          "/insights/indexnow-vs-xml-sitemaps/",
          "/insights/google-preferred-sources-ai-mode-ai-overviews/",
          "/insights/google-multimodal-search-performance-reporting/",
          "/insights/cloudflare-disallow-ai-training-search-discovery/",
          "/insights/cloudflare-content-signals-use-reference/",
          "/insights/web-bot-auth-ai-agent-verification/",
        ]) {
          await page.goto(path);
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await expect(
            page.getByRole("heading", { level: 2, name: "Sources", exact: true }),
          ).toBeVisible();
          await assertNoHorizontalOverflow(page);
        }
      });

      test("the /compare/ hub, methodology page and every comparison render without horizontal overflow", async ({
        page,
      }) => {
        for (const path of [
          "/compare/",
          "/compare/methodology/",
          "/compare/cloudflare-ai-crawl-control/",
          "/compare/known-agents/",
          "/compare/vercel-ai-bot-management/",
          "/compare/maxaeo/",
          "/compare/tollbit/",
        ]) {
          await page.goto(path);
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await assertNoHorizontalOverflow(page);
        }
      });

      // MobileNav.tsx is `xl:hidden` — this project's remapped `xl:`
      // breakpoint is 1024px (see SiteHeader.astro), so the "Open menu"
      // button is present at both 360 and 768, hidden only at 1280.
      if (viewport.width < 1024) {
        test("mobile navigation opens and closes without leaving stray horizontal overflow", async ({
          page,
        }) => {
          await page.goto("/");
          const dialog = page.getByRole("dialog");
          // MobileNav is a hydrating island — a click before it attaches
          // its handler has no effect, so retry against the concrete
          // effect (the dialog opening) instead of an indirect
          // `networkidle` wait.
          await retryUntilSettled(async () => {
            await page.getByRole("button", { name: "Open menu" }).click();
            await expect(dialog).toBeVisible({ timeout: 1_000 });
          });
          await assertNoHorizontalOverflow(page);
          await page.getByRole("button", { name: "Close panel" }).click();
          await expect(dialog).toBeHidden();
        });
      }
    });
  }

  // Both tests below reuse the shared customer/admin fixtures (see
  // setup/customer.setup.ts, setup/admin.setup.ts) instead of registering a
  // fresh passkey — safe here since both are read-only render checks.
  test.describe("authenticated shells", () => {
    test.skip(({ browserName }) => browserName !== "chromium", "WebAuthn is Chromium-only.");

    test.describe("customer dashboard", () => {
      test.use({ storageState: CUSTOMER_STORAGE_STATE });

      test("renders without horizontal overflow", async ({ page }) => {
        for (const viewport of VIEWPORTS) {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.goto("/app");
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await assertNoHorizontalOverflow(page);
        }
      });

      test("billing page (Phase 6 plan cards and comparison) renders without horizontal overflow", async ({
        page,
      }) => {
        for (const viewport of VIEWPORTS) {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.goto("/app/billing");
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await assertNoHorizontalOverflow(page);
        }
      });

      test("Scenario Lab (December 2026 policy workflows) renders without horizontal overflow", async ({
        page,
      }) => {
        for (const viewport of VIEWPORTS) {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.goto("/app/scenario-lab");
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await assertNoHorizontalOverflow(page);
        }
      });
    });

    test.describe("Super Admin shell", () => {
      test.use({ storageState: ADMIN_STORAGE_STATE });

      test("renders without horizontal overflow", async ({ page }) => {
        for (const viewport of VIEWPORTS) {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.goto("/admin/settings");
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await assertNoHorizontalOverflow(page);
        }
      });

      // Phase 21: found live at 768px — the runtime-settings table's long,
      // unbroken snake_case keys (e.g. "account_deletion_grace_period_days")
      // had no room to wrap, so the browser instead squeezed the sentence-length
      // Description column down to a handful of characters wide, wrapping it
      // across ~9 lines and inflating every row to 216.5px (a table meant to
      // be scannable at a glance). Horizontal-overflow checks alone never catch
      // this class of bug — it degrades vertically, not horizontally. Fixed by
      // making the key wrap within its own column (`break-all`) and pushing the
      // Description column's reveal breakpoint from `lg` (768px, exactly where
      // this broke) to `xl` (1024px, see packages/ui/src/components/DataTable.tsx).
      test("the runtime settings table stays a reasonable row height at 768px", async ({
        page,
      }) => {
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.goto("/admin/settings");
        const firstRow = page.locator("table tbody tr").first();
        await expect(firstRow).toBeVisible();
        const rowHeight = await firstRow.evaluate((el) => el.getBoundingClientRect().height);
        expect(rowHeight, `first data row was ${rowHeight}px tall`).toBeLessThan(100);
      });
    });
  });

  test("keyboard focus is visible when tabbing from the top of the home page", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.keyboard.press("Tab");
    const focusIsVisible = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return false;
      const style = window.getComputedStyle(el);
      return style.outlineStyle !== "none" || style.boxShadow !== "none";
    });
    expect(focusIsVisible).toBe(true);
  });
});
