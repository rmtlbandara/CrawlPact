import { expect, test, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { registerNewAccount } from "./helpers/auth";
import { setPlan } from "./helpers/admin-db";
import { ensureRealPage } from "./helpers/navigation";
import { retryUntilSettled, waitForIslandHydrated } from "./helpers/hydration";

/**
 * Closure release (SRS §41.6, RISK-059, share hardening). The tests run in a real browser with
 * real passkey accounts on each tier. They cover:
 * - the grouped baseline review gates (Free and Solo refused, Pro allowed);
 * - Agency client links: create, open anonymously, revoke and get 404;
 * - share-page 404s and headers;
 * - self-service export.
 */

const UNKNOWN_TOKEN = "A".repeat(43);

async function scrollWidthOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

function origin(page: Page): string {
  return page.url() ? new URL(page.url()).origin : "http://localhost:4321";
}

async function saveDomain(page: Page, target: string): Promise<string> {
  const response = await page.request.post("/api/domains", {
    headers: { Origin: origin(page) },
    data: { target },
  });
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as { data: { domainId: string } };
  return body.data.domainId;
}

async function createGroupWithDomain(page: Page, name: string, target: string) {
  const group = await page.request.post("/api/groups", {
    headers: { Origin: origin(page) },
    data: { name },
  });
  expect(group.status()).toBe(201);
  const groupId = ((await group.json()) as { data: { groupId: string } }).data.groupId;
  const domainId = await saveDomain(page, target);
  const assign = await page.request.patch(`/api/domains/${domainId}`, {
    headers: { Origin: origin(page) },
    data: { groupId },
  });
  expect(assign.ok()).toBe(true);
  return { groupId, domainId };
}

test.describe("share pages: real 404s and strict headers", () => {
  for (const path of [
    `/shared/scenario/${UNKNOWN_TOKEN}`,
    `/shared/group/${UNKNOWN_TOKEN}`,
    `/shared/${UNKNOWN_TOKEN}`,
  ]) {
    test(`unknown token on ${path.replace(UNKNOWN_TOKEN, ":token")} returns 404 for GET and HEAD`, async ({
      request,
    }) => {
      const get = await request.get(path);
      expect(get.status()).toBe(404);
      expect(get.headers()["referrer-policy"]).toBe("no-referrer");
      expect(get.headers()["cache-control"]).toContain("no-store");
      expect(get.headers()["x-robots-tag"]).toContain("noindex");
      // The token is never repeated in markup that unfurlers, caches or crawlers record.
      const body = await get.text();
      expect(body).not.toMatch(/rel="canonical"/);
      expect(body).not.toMatch(/property="og:url"/);
      const head = await request.head(path);
      expect(head.status()).toBe(404);
    });
  }
});

test.describe("grouped baseline review and Agency client views", () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "WebAuthn virtual authenticator is Chromium-only.");
    await addVirtualAuthenticator(page);
  });

  test("Free and Solo: grouped review is refused server-side and explained in the UI", async ({
    page,
  }) => {
    await registerNewAccount(page, `E2E Free review ${Date.now()}`);
    for (const plan of ["free", "solo"] as const) {
      await setPlan(page, plan);
      const api = await page.request.get("/api/workspace/baseline-review");
      expect(api.status()).toBe(403);
      await page.goto("/app/baselines");
      await ensureRealPage(page);
      await expect(
        page.getByRole("heading", {
          name: "Grouped baseline review is included in Pro and Agency",
        }),
      ).toBeVisible();
    }
  });

  test("Pro: reviews its own group; Agency-only client links are refused", async ({ page }) => {
    await registerNewAccount(page, `E2E Pro review ${Date.now()}`);
    await setPlan(page, "pro");
    const { groupId } = await createGroupWithDomain(page, "Pro review group", "pro-review-e2e.com");

    await page.goto("/app/baselines");
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { name: "Baseline review", level: 1 })).toBeVisible();
    await expect(page.getByTestId("baseline-review-row")).toHaveCount(1, { timeout: 10_000 });
    await expect(page.getByText("No approved baseline").first()).toBeVisible();

    await page.goto(`/app/groups/${groupId}`);
    await ensureRealPage(page);
    await expect(page.getByText("Client views are included in Agency")).toBeVisible({
      timeout: 10_000,
    });
    const refused = await page.request.post(`/api/groups/${groupId}/client-shares`, {
      headers: { Origin: origin(page) },
      data: { title: "x", domainIds: ["anything"], days: 7 },
    });
    expect(refused.status()).toBe(403);
  });

  test("Agency: creates a client link, a stranger sees only the client view, revoke makes it 404", async ({
    page,
    browser,
  }) => {
    await registerNewAccount(page, `E2E Agency client ${Date.now()}`);
    await setPlan(page, "agency");
    const { groupId } = await createGroupWithDomain(
      page,
      "Internal group name do not leak",
      "agency-client-e2e.com",
    );

    await page.goto(`/app/groups/${groupId}`);
    await ensureRealPage(page);
    await page
      .getByLabel("Client-facing title (shown instead of the group's internal name)")
      .fill("Quarterly robots.txt review");
    await waitForIslandHydrated(page.getByRole("button", { name: "Create client link" }));
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().endsWith(`/api/groups/${groupId}/client-shares`) && res.status() === 201,
        ),
        page.getByRole("button", { name: "Create client link" }).click(),
      ]);
    });
    const url = (await page.locator("p.font-mono").first().textContent())!.trim();
    expect(url).toMatch(/\/shared\/group\/[A-Za-z0-9_-]{43}$/);
    const path = new URL(url).pathname;

    const stranger = await browser.newContext();
    const anon = await stranger.newPage();
    const response = await anon.goto(path);
    expect(response?.status()).toBe(200);
    expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
    expect(response?.headers()["cache-control"]).toContain("no-store");
    await expect(anon.getByRole("heading", { name: "Quarterly robots.txt review" })).toBeVisible();
    await expect(anon.getByText("agency-client-e2e.com").first()).toBeVisible();
    await expect(anon.getByText("Internal group name do not leak")).toHaveCount(0);
    await expect(anon.getByText("What this shows, and what it does not")).toBeVisible();
    for (const width of [360, 768, 1280]) {
      await anon.setViewportSize({ width, height: 900 });
      expect(
        await scrollWidthOverflow(anon),
        `client view overflows at ${width}px`,
      ).toBeLessThanOrEqual(1);
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/app/baselines");
      await expect(page.getByTestId("baseline-review-row")).toHaveCount(1, { timeout: 10_000 });
      expect(
        await scrollWidthOverflow(page),
        `baseline review overflows at ${width}px`,
      ).toBeLessThanOrEqual(1);
    }
    await page.goto(`/app/groups/${groupId}`);
    await ensureRealPage(page);

    await waitForIslandHydrated(page.getByRole("button", { name: "Revoke" }).first());
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse((res) => res.request().method() === "DELETE" && res.ok()),
        page.getByRole("button", { name: "Revoke" }).first().click(),
      ]);
    });
    const after = await anon.goto(path);
    expect(after?.status()).toBe(404);
    await stranger.close();
  });

  test("every plan can download its own policy data export", async ({ page }) => {
    await registerNewAccount(page, `E2E Export ${Date.now()}`);
    const res = await page.request.get("/api/account/policy-export?format=json");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-disposition"]).toMatch(
      /attachment; filename="crawlpact-policy-export-/,
    );
    expect(res.headers()["cache-control"]).toContain("no-store");
    const body = (await res.json()) as { schema: string };
    expect(body.schema).toBe("crawlpact.policy-export.v1");

    await page.goto("/app/account");
    await ensureRealPage(page);
    await expect(page.getByText("Export your policy workflow data")).toBeVisible();
  });
});
