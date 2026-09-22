import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { registerNewAccount } from "./helpers/auth";
import { seedSubscriptions } from "./helpers/admin-db";
import { ensureRealPage } from "./helpers/navigation";

/**
 * Found live in Production (Phase 3, Checkout & Paid Conversion Integrity, 2026-09-22): the
 * owner's own admin account — Agency, active, scheduled to cancel at period end — was shown a
 * *brand-new* checkout button for every plan, because the billing page's own unordered
 * `SELECT ... LIMIT 1` happened to select a different, malformed subscription row for the same
 * billing customer. This exercises the fix in a real browser: an active subscriber must see
 * `PlanChangeButton`, never `CheckoutButton`, and an account with a genuinely ambiguous billing
 * state (more than one simultaneously "active" row) must see an explicit diagnostic, with no
 * checkout or plan-change offered at all. See
 * docs/baseline/2026-09-21-activation-paid-growth-phase3/CHECKOUT_FUNNEL_INTEGRITY.md.
 */
async function expectNoAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
    .analyze();
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
}

test.describe("Billing page reflects the account's real subscription state", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "WebAuthn virtual authenticator is Chromium-only.",
  );

  test("an active subscriber sees plan-change controls, never a fresh checkout button", async ({
    page,
  }) => {
    await addVirtualAuthenticator(page);
    await registerNewAccount(page, `E2E Billing Active ${Date.now()}`);
    await seedSubscriptions(page, [
      { status: "active", planId: "agency", billingInterval: "month" },
    ]);

    await page.goto("/app/billing");
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { name: "Plans" })).toBeVisible();

    // The exact live symptom: this must never appear for an already-subscribed account.
    await expect(page.getByRole("button", { name: /^Choose /gi })).toHaveCount(0);
    await expect(page.getByText("This is your current plan.")).toBeVisible();
    // At least one other plan offers a real plan-change control instead.
    await expect(
      page.getByRole("button", { name: /^(Upgrade to|Downgrade to) /gi }).first(),
    ).toBeVisible();
    await expect(page.getByText("Your billing account needs attention")).toHaveCount(0);

    await expectNoAxeViolations(page);
  });

  test("a genuinely ambiguous billing state (two simultaneously active rows) shows a diagnostic, offers no checkout or plan-change at all", async ({
    page,
  }) => {
    await addVirtualAuthenticator(page);
    await registerNewAccount(page, `E2E Billing Ambiguous ${Date.now()}`);
    // Mirrors the exact shape found live: two separately-created Agency/monthly rows, one
    // scheduled to cancel and one not, both still status=active.
    await seedSubscriptions(page, [
      { status: "active", planId: "agency", billingInterval: "month", cancelAtPeriodEnd: false },
      { status: "active", planId: "agency", billingInterval: "month", cancelAtPeriodEnd: true },
    ]);

    await page.goto("/app/billing");
    await ensureRealPage(page);

    await expect(page.getByText("Your billing account needs attention")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Choose /gi })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^(Upgrade to|Downgrade to) /gi })).toHaveCount(
      0,
    );

    await expectNoAxeViolations(page);
  });
});
