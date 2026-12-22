import { expect, test } from "@playwright/test";
import { registerNewAccount } from "./helpers/auth";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { waitForIslandHydrated } from "./helpers/hydration";

// The AppSumo reviewer journey from the submission 231510 revision request: an ordinary new account
// (not an internal test account) links a signed portal test order, sees its review window, and keeps
// the Agency tier after signing out and back in with its passkey.
test("an ordinary reviewer account links an AppSumo test order and keeps it after sign-in", async ({
  page,
  context,
  browserName,
  baseURL,
}) => {
  test.skip(browserName !== "chromium", "Requires the Chromium virtual passkey authenticator");
  const removeAuthenticator = await addVirtualAuthenticator(page);
  try {
    await registerNewAccount(page, "AppSumo reviewer fixture");
    const fixture = await page.request.post("/api/test-only/stale-appsumo-buyer?reviewer=1", {
      headers: { Origin: baseURL!, "X-Test-Fixture-Secret": "e2e-test-fixture-only-not-a-secret" },
    });
    expect(fixture.ok()).toBe(true);
    await page.goto("/app/appsumo");
    await expect(page.getByText("AppSumo reviewer fixture", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Link license to this account" }).click();
    await expect(page.getByRole("status").filter({ hasText: "AppSumo Agency" })).toBeVisible();
    await expect(page.getByText("This is an AppSumo test license for review.")).toBeVisible();
    await expect(page.getByText("You can save 20 domains")).toBeVisible();

    await context.clearCookies();
    await page.goto("/sign-in");
    const button = page.getByRole("button", { name: "Sign in with passkey" });
    await waitForIslandHydrated(button);
    await button.click();
    await expect(page).toHaveURL(/\/app/);
    await page.goto("/app/appsumo");
    await expect(page.getByRole("status").filter({ hasText: "AppSumo Agency" })).toBeVisible();
  } finally {
    await removeAuthenticator();
  }
});
