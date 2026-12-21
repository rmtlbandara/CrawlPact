import { expect, test } from "@playwright/test";
import { registerNewAccount } from "./helpers/auth";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { waitForIslandHydrated } from "./helpers/hydration";

test("a returning AppSumo buyer reauthenticates and confirms the pending license", async ({
  page,
  browserName,
  baseURL,
}) => {
  test.skip(browserName !== "chromium", "Requires the Chromium virtual passkey authenticator");
  const removeAuthenticator = await addVirtualAuthenticator(page);
  try {
    await registerNewAccount(page, "Returning AppSumo buyer");
    const fixture = await page.request.post("/api/test-only/stale-appsumo-buyer", {
      headers: { Origin: baseURL!, "X-Test-Fixture-Secret": "e2e-test-fixture-only-not-a-secret" },
    });
    expect(fixture.ok()).toBe(true);
    await page.goto("/app/appsumo");
    await page.getByRole("link", { name: "Sign in again to confirm your account" }).click();
    const button = page.getByRole("button", { name: "Sign in with passkey" });
    await waitForIslandHydrated(button);
    await button.click();
    await expect(page).toHaveURL(/\/app\/appsumo$/);
    await expect(page.getByText("Returning AppSumo buyer", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Link license to this account" }).click();
    await expect(page.getByRole("status").filter({ hasText: "AppSumo Portfolio" })).toBeVisible();
  } finally {
    await removeAuthenticator();
  }
});
