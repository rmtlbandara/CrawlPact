import { expect, test } from "@playwright/test";
import { ADMIN_STORAGE_STATE, CUSTOMER_STORAGE_STATE } from "./helpers/fixture-accounts";
import { retryUntilSettled } from "./helpers/hydration";

/**
 * Phase 1 UI overhaul (2026-10-01): behavioural coverage for the rebuilt navigation — the public
 * header's native <details> menus, the grouped mobile drawer, the customer app's left sidebar and
 * drawer, and the Super Admin sidebar and environment indicator. Structural assertions only (no
 * pixels): each fails on a real broken interaction, not on rendering differences.
 */

test.describe("Public header (desktop)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("group links are real crawlable anchors in the HTML even while menus are closed", async ({
    page,
  }) => {
    await page.goto("/");
    const header = page.locator("header").first();
    for (const href of [
      "/guides/",
      "/methodology/",
      "/insights/",
      "/compare/",
      "/sample-report/",
      "/for/agencies/",
    ]) {
      await expect(header.locator(`a[href="${href}"]`).first()).toHaveCount(1);
    }
    await expect(header.getByRole("link", { name: "AI crawlers" })).toHaveAttribute(
      "href",
      "/crawlers/",
    );
  });

  test("a menu opens on click, closes on Escape and returns focus to its trigger", async ({
    page,
  }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Primary" });
    const product = nav.locator("summary", { hasText: "Product" });
    await product.click();
    await expect(nav.getByRole("link", { name: /Domain audit/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(nav.getByRole("link", { name: /Domain audit/ })).toBeHidden();
    await expect(product).toBeFocused();
  });

  test("opening one menu closes the other", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await nav.locator("summary", { hasText: "Product" }).click();
    await nav.locator("summary", { hasText: "Resources" }).click();
    await expect(nav.getByRole("link", { name: /Methodology/ })).toBeVisible();
    await expect(nav.getByRole("link", { name: /Domain audit/ })).toBeHidden();
  });

  test("marks the current section on a nested page", async ({ page }) => {
    await page.goto("/crawlers/gptbot/");
    await expect(
      page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "AI crawlers" }),
    ).toHaveAttribute("aria-current", "page");
  });
});

test.describe("Sticky header stacking", () => {
  // Regression (2026-10-01): z-* utilities compiled to nothing (tokens declared in the wrong
  // Tailwind namespace), so positioned page content — card links with a stretched ::after,
  // relative list items — scrolled over the sticky header.
  for (const width of [390, 1280]) {
    test(`page content never paints over the sticky header at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const path of ["/crawlers/", "/insights/", "/"]) {
        await page.goto(path);
        for (const y of [400, 1200]) {
          await page.evaluate((top) => window.scrollTo(0, top), y);
          const covered = await page.evaluate(() => {
            const header = document.querySelector("header")!;
            const rect = header.getBoundingClientRect();
            return [rect.left + 8, rect.left + rect.width / 2, rect.right - 8].some(
              (x) => !header.contains(document.elementFromPoint(x, rect.bottom - 3)),
            );
          });
          expect(covered, `${path} scrolled to ${y}`).toBe(false);
        }
      }
    });
  }
});

test.describe("Public mobile drawer", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("lists every group's links, Sign in and the audit CTA", async ({ page }) => {
    await page.goto("/");
    const dialog = page.getByRole("dialog");
    await retryUntilSettled(async () => {
      await page.getByRole("button", { name: "Open menu" }).click();
      await expect(dialog).toBeVisible({ timeout: 1_000 });
    });
    for (const name of [
      "AI crawlers",
      "Free tools",
      "Pricing",
      "Guides",
      "Methodology",
      "Insights",
      "Compare",
    ]) {
      await expect(dialog.getByRole("link", { name, exact: true })).toBeVisible();
    }
    await expect(dialog.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Audit a domain" })).toHaveAttribute(
      "href",
      "/audit/",
    );
  });
});

test.describe("Authenticated shells", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "WebAuthn is Chromium-only.");

  test.describe("customer app", () => {
    test.use({ storageState: CUSTOMER_STORAGE_STATE });

    test("desktop shows the grouped left sidebar with the current page marked", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/app/domains");
      const nav = page.getByRole("navigation", { name: "Dashboard navigation" });
      await expect(nav).toBeVisible();
      await expect(nav.getByRole("link", { name: "Domains" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(nav.getByRole("link", { name: "Overview" })).not.toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(page.getByRole("button", { name: "Open menu" })).toBeHidden();
    });

    test("mobile replaces the sidebar with a drawer", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/app");
      await expect(page.getByRole("complementary", { name: "Dashboard" })).toBeHidden();
      await retryUntilSettled(async () => {
        await page.getByRole("button", { name: "Open menu" }).click();
        await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1_000 });
      });
      await expect(
        page.getByRole("dialog").getByRole("link", { name: "Plan and billing" }),
      ).toHaveAttribute("href", "/app/billing");
    });

    test("an account with no saved domains gets a first-use state, not an all-clear", async ({
      page,
    }) => {
      await page.goto("/app");
      await expect(
        page.getByRole("heading", { name: "What do you want to do first?" }),
      ).toBeVisible();
      await expect(page.getByText("Nothing needs attention right now")).toHaveCount(0);
    });
  });

  test.describe("Super Admin", () => {
    test.use({ storageState: ADMIN_STORAGE_STATE });

    test("sidebar links every group, including Product analytics, and states the environment", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/admin");
      const nav = page.getByRole("navigation", { name: "Super Admin navigation" });
      await expect(nav.getByRole("link", { name: "Product analytics" })).toHaveAttribute(
        "href",
        "/admin/analytics",
      );
      await expect(nav.getByRole("link", { name: "Global dashboard" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      // Local/CI runs are never Production — the indicator must say so in text, not colour.
      await expect(page.locator("header").getByText("Development", { exact: false })).toBeVisible();
    });
  });
});
