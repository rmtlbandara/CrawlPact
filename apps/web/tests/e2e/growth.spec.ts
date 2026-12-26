import { expect, test } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { registerNewAccount } from "./helpers/auth";
import { waitForIslandHydrated } from "./helpers/hydration";
import { becomeAdmin, ORIGIN, seedGrowthAccount, send } from "./helpers/growth";

test.describe("AI search readiness and client work", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "WebAuthn is Chromium-only.");

  test("a new person picks a goal, or skips it", async ({ page }) => {
    await addVirtualAuthenticator(page);
    await registerNewAccount(page, `Goal ${Date.now()}`);
    await page.goto("/app");
    await expect(
      page.getByRole("heading", { name: "What do you want to do first?" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Skip and add a site" })).toBeVisible();
    await page.getByRole("link", { name: /Check a client's site/ }).click();
    await expect(page).toHaveURL(/\/app\/prospects\//);
    // The Free plan has no prospect checks. The server says so too, not only the page.
    const refused = await page.request.post("/api/growth/prospects", {
      headers: { Origin: ORIGIN },
      data: { target: "example.com", idempotencyKey: crypto.randomUUID() },
    });
    expect(refused.status()).toBeGreaterThanOrEqual(400);
  });

  test("an agency checks a prospect, shares a report and collects a lead", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const made = await seedGrowthAccount(page);
    const visitor = await (await browser.newContext()).newPage();

    const report = await visitor.goto(`${ORIGIN}${made.reportPath}`);
    expect(report!.status()).toBe(200);
    expect(report!.headers()["x-robots-tag"]).toContain("noindex");
    expect(report!.headers()["cache-control"]).toContain("no-store");
    expect(report!.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(visitor.getByRole("link", { name: "Start free" })).toHaveCount(0);

    await visitor.goto(`${ORIGIN}${made.hostedPath}`);
    await waitForIslandHydrated(visitor.getByLabel(/Your website/));
    await visitor.getByLabel(/Your website/).fill("e2e-fixture.crawlpact.com");
    await visitor.getByRole("button", { name: "Check my website" }).click();
    await visitor.waitForURL("**/shared/prospect/**", { timeout: 60_000 });
    // The result comes first. Contact details are optional.
    await expect(visitor.getByRole("heading", { level: 1 })).toBeVisible();
    await visitor.getByLabel(/^Email/).scrollIntoViewIfNeeded();
    await waitForIslandHydrated(visitor.getByLabel(/^Email/));
    await visitor.getByLabel(/^Email/).fill("visitor@example.com");
    await visitor.getByRole("checkbox").first().check();
    await visitor.getByRole("button", { name: /Send/ }).click();
    const withdraw = visitor.getByRole("link", { name: "this link" });
    await expect(withdraw).toBeVisible();
    const withdrawUrl = await withdraw.getAttribute("href");
    const csv = () => page.request.get("/api/growth/leads/export.csv").then((r) => r.text());
    expect(await csv()).toContain("visitor@example.com");
    await visitor.goto(`${ORIGIN}${withdrawUrl}`);
    await visitor.getByRole("button", { name: /Delete/ }).click();
    await expect.poll(csv).not.toContain("visitor@example.com");

    await send(page, "POST", `/api/growth/reports/${made.reportId}`, { action: "revoke" });
    expect((await visitor.goto(`${ORIGIN}${made.reportPath}`))!.status()).toBe(404);
  });

  test("only the listed sites can frame a widget, and nothing else can be framed", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const made = await seedGrowthAccount(page);
    const widget = (await page.goto(made.widgetPath))!.headers();
    expect(widget["content-security-policy"]).toContain("frame-ancestors https://agency.example");
    expect(widget["x-frame-options"]).toBeUndefined();
    const hosted = (await page.goto(made.hostedPath))!.headers();
    expect(hosted["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(hosted["x-frame-options"]).toBe("DENY");
    expect((await page.goto("/embed/missing"))!.status()).toBe(404);
  });

  test("staff can see deliveries, and a customer cannot", async ({ page }) => {
    await addVirtualAuthenticator(page);
    await registerNewAccount(page, `Deliveries ${Date.now()}`);
    await page.goto("/admin/deliveries/");
    await expect(page.getByRole("heading", { name: "Deliveries" })).toHaveCount(0);
    await becomeAdmin(page);
    await page.goto("/admin/deliveries/");
    await expect(page.getByRole("heading", { name: "Deliveries", level: 1 })).toBeVisible();
  });
});
