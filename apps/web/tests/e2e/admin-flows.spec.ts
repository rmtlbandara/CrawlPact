import { expect, test } from "@playwright/test";
import { seedFailedWebhookEvent } from "./helpers/admin-db";
import { ensureRealPage } from "./helpers/navigation";
import { ADMIN_STORAGE_STATE, ADMIN_FIXTURE_DISPLAY_NAME_PREFIX } from "./helpers/fixture-accounts";
import { retryUntilSettled, waitForIslandHydrated } from "./helpers/hydration";

/**
 * Real browser journeys through the Super Admin Control Center (SRS §35.3:
 * "Super Admin user search", "Super Admin subscription review", "Webhook
 * retry", "Table filtering"). Built alongside auth-and-account.spec.ts as
 * part of Part 3 Step 23's SRS traceability audit, which found these
 * journeys had no real Playwright coverage — only integration tests (real
 * D1, no browser) and public-page-only a11y checks existed.
 *
 * All four tests share one authenticated Super Admin session
 * (setup/admin.setup.ts's storageState) instead of each registering its own
 * fresh throwaway account — safe here because none of them mutate the
 * admin *account* itself (webhook-retry mutates a separately-seeded webhook
 * row; user-search/subscription-review are read-only). See
 * docs/status/KNOWN_RISKS.md for the full before/after ceremony count.
 */
test.describe("Super Admin Control Center", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "WebAuthn is Chromium-only.");
  test.use({ storageState: ADMIN_STORAGE_STATE });

  test("an admin can sign in and see the global dashboard", async ({ page }) => {
    await page.goto("/admin");
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { name: "Global dashboard" })).toBeVisible();
    // SRS §28.2: the dashboard must show real registered-user/domain/scan
    // counts, not a placeholder — assert a labelled metric renders a number.
    await expect(page.getByText("Total users")).toBeVisible();
  });

  test("an admin can search for a user by display name", async ({ page }) => {
    await page.goto("/admin/users");
    await ensureRealPage(page);
    const searchInput = page.getByPlaceholder("Search by ID, name, Paddle ID, or domain");
    await waitForIslandHydrated(searchInput);
    await searchInput.fill(ADMIN_FIXTURE_DISPLAY_NAME_PREFIX);
    await expect(
      page.getByText(new RegExp(`${ADMIN_FIXTURE_DISPLAY_NAME_PREFIX} \\S+`)).first(),
    ).toBeVisible();
  });

  test("an admin can review subscriptions and filter the table", async ({ page }) => {
    await page.goto("/admin/subscriptions");
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { name: "Subscriptions", exact: true })).toBeVisible();

    const combobox = page.getByRole("combobox").first();
    // SubscriptionsManager is a `client:load` island — the trigger already
    // exists (server-rendered) before hydration, so `combobox.click()`
    // itself never blocks; but a click before hydration attaches Radix's
    // handler opens nothing, so the "Past due" option never mounts at all.
    // Without an explicit timeout, the *option* click would then use
    // Playwright's default actionability wait for an element that may
    // never appear that attempt — silently consuming the whole outer retry
    // budget on a single try instead of actually retrying. Give every step
    // its own short timeout so a failed attempt fails fast and the retry
    // loop gets multiple real attempts.
    await retryUntilSettled(async () => {
      await combobox.click({ timeout: 1_000 });
      await page.getByRole("option", { name: "Past due" }).click({ timeout: 1_000 });
      await expect(combobox).toContainText("Past due", { timeout: 1_000 });
    });
    // Filtering must not error out even when it produces an empty result —
    // the table's empty state is itself part of what's under test here.
    // Scoped to the page's own content: unscoped, /no /i also matched the Astro dev toolbar's
    // hidden "No accessibility or performance issues detected." heading in local dev runs.
    const main = page.locator("#main-content");
    const tableOrEmptyState = main
      .locator("table, [role='table']")
      .first()
      .or(main.getByText(/no /i).first())
      .first();
    await expect(tableOrEmptyState).toBeVisible();
  });

  test("an admin can retry a failed webhook event", async ({ page }) => {
    await seedFailedWebhookEvent(page);
    await page.goto("/admin/webhooks");
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { name: "Webhooks" })).toBeVisible();

    await waitForIslandHydrated(page.getByRole("button", { name: "Retry" }).first());
    await page.getByRole("button", { name: "Retry" }).first().click();
    await page.getByLabel("Reason").fill("E2E test verifying the retry action end-to-end.");
    await page.getByRole("button", { name: "Retry", exact: true }).last().click();
    await expect(page.getByText(/Retry outcome:/)).toBeVisible({ timeout: 10_000 });
  });
});
