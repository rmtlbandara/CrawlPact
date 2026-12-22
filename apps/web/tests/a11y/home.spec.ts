import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { addVirtualAuthenticator } from "../e2e/helpers/webauthn";
import { registerNewAccount, signInWithPasskey } from "../e2e/helpers/auth";
import {
  clearAnonymousAuditRateLimit,
  grantSuperAdminToCurrentUser,
  setPlan,
} from "../e2e/helpers/admin-db";
import { retryUntilSettled, waitForIslandHydrated } from "../e2e/helpers/hydration";
import { ensureRealPage } from "../e2e/helpers/navigation";

// Same CrawlPact-controlled fixture site tests/e2e/auth-and-account.spec.ts and
// tests/e2e/audit-conversion.spec.ts use for their real-scan tests.
const SCAN_FIXTURE_DOMAIN = "e2e-fixture.crawlpact.com";

/**
 * Accessibility smoke tests (SRS §35.5, Step 14; expanded Part 3 Step 17).
 * This is intentionally a fast set of automated axe-core scans covering
 * one representative page per distinct template/archetype in the public
 * site — not a substitute for manual keyboard/screen-reader review, which
 * remains tracked in docs/design/ACCESSIBILITY_REQUIREMENTS.md's "Known
 * gaps" section.
 */
const ROUTES = [
  "/",
  "/about",
  "/contact",
  "/audit",
  "/sample-report",
  "/pricing",
  "/crawlers",
  "/crawlers/amazonbot",
  "/tools",
  "/tools/ai-crawler-checker",
  "/tools/policy-scenario-lab",
  "/observatory",
  // Its release-history table is always wider than its container, so it scrolls
  // — the scroll region must be keyboard-focusable (axe scrollable-region-focusable).
  "/observatory/registry",
  "/research",
  "/guides",
  "/guides/applebot-vs-applebot-extended",
  // Insights Phase 1: the hub, and articles with scrollable comparison tables (each wrapped in a
  // focusable, labelled region — axe scrollable-region-focusable) and a long sources list.
  "/insights",
  "/insights/robots-txt-noindex-bing-site-scan-case-study",
  "/insights/google-vs-bing-ai-search-visibility",
  // A four-column lever table and a timeline table, both in labelled scroll regions.
  "/insights/google-preferred-sources-ai-mode-ai-overviews",
  // Five-column comparison table; code blocks (focusable scrolling <pre>) with long header lines.
  "/insights/google-multimodal-search-performance-reporting",
  "/insights/cloudflare-disallow-ai-training-search-discovery",
  "/insights/cloudflare-content-signals-use-reference",
  "/insights/web-bot-auth-ai-agent-verification",
  // /compare/ (2026-10-03): the hub's eight-row capability matrix (sticky first column, labelled
  // scroll region), the methodology page, and every comparison (at-a-glance table, sources).
  "/compare",
  "/compare/methodology",
  "/compare/cloudflare-ai-crawl-control",
  "/compare/known-agents",
  "/compare/vercel-ai-bot-management",
  "/compare/maxaeo",
  "/compare/tollbit",
  "/for/agencies",
  "/for/publishers",
  "/for/saas-and-documentation",
  "/for/web-developers",
  "/platforms",
  "/platforms/cloudflare",
  "/platforms/wordpress",
  "/platforms/shopify",
  "/platforms/vercel",
  "/platforms/netlify",
  "/methodology",
  "/scoring",
  "/scanner",
  "/changelog",
  "/status",
  "/security",
  "/privacy",
  "/terms",
  "/acceptable-use",
  "/limitations",
  "/app/appsumo?recovery=1",
  "/sign-in",
  "/this-page-does-not-exist", // renders 404.astro
  "/dev/components", // dev-only component showcase; excluded from prod build/sitemap
];

for (const route of ROUTES) {
  test(`${route} has no automatically detectable WCAG 2.2 AA violations`, async ({ page }) => {
    await page.goto(route);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
}

test("a real anonymous audit report, including the Phase 5 conversion CTA, has no automatically detectable WCAG 2.2 AA violations", async ({
  page,
  browserName,
}) => {
  test.setTimeout(60_000);
  await clearAnonymousAuditRateLimit(page);
  await page.goto("/");
  const auditButton = page.getByRole("button", { name: "Audit a domain" }).first();
  await retryUntilSettled(async () => {
    await page.getByLabel("Domain or URL to audit").first().fill(SCAN_FIXTURE_DOMAIN);
    await auditButton.click();
    await expect(auditButton).toBeDisabled({ timeout: 1_000 });
  });
  await page.waitForURL("**/audit/*", { timeout: 45_000 });
  await ensureRealPage(page);
  await expect(page.getByRole("button", { name: "Save and monitor this domain" })).toBeVisible();
  const groups = page.getByRole("region", { name: "robots.txt User-agent groups" });
  await waitForIslandHydrated(groups);
  await expect(groups.getByRole("table", { name: "robots.txt User-agent groups" })).toBeVisible();
  if (await groups.evaluate((el) => el.scrollWidth > el.clientWidth)) {
    await groups.focus();
    await expect(groups).toBeFocused();
    await page.keyboard.press("ArrowRight", { delay: 100 });
    await expect.poll(() => groups.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await page.keyboard.press(navigationKey(browserName));
    await expect(groups).not.toBeFocused();
  }
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
    .analyze();
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
});

/**
 * The routes above cover the public site only — the customer dashboard and
 * Super Admin surface (the bulk of the platform's actual UI) previously had
 * zero automated a11y coverage, a real gap distinct from the already-tracked
 * "no manual screen-reader review" risk in ACCESSIBILITY_REQUIREMENTS.md.
 * WebAuthn (needed to reach an authenticated session at all) only works in
 * Chromium, matching the same constraint documented in
 * tests/e2e/admin-flows.spec.ts.
 */
test.describe("authenticated routes", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "WebAuthn is Chromium-only.");

  test("AppSumo account confirmation is accessible and submits with the same origin", async ({
    page,
    context,
  }) => {
    await addVirtualAuthenticator(page);
    await registerNewAccount(page, `A11y AppSumo ${crypto.randomUUID()}`);
    const origin = new URL(page.url()).origin;
    await context.addCookies([
      { name: "crawlpact_appsumo_claim", value: crypto.randomUUID(), url: origin, httpOnly: true },
    ]);
    await page.goto("/app/appsumo");
    const confirm = page.getByRole("button", { name: "Link license to this account" });
    await expect(confirm).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    await confirm.click();
    // This synthetic proof is unknown. Reaching the ledger's recovery message requires
    // the native form POST to pass same-origin and recent-account-authentication checks.
    await expect(page.getByRole("alert")).toContainText(
      "This activation has expired or was already used",
    );
  });

  test("customer dashboard has no automatically detectable WCAG 2.2 AA violations", async ({
    page,
  }) => {
    await addVirtualAuthenticator(page);
    const displayName = `A11y Customer ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await registerNewAccount(page, displayName);
    await page.goto("/app");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("the billing page (Phase 6 plan cards, Free user) has no automatically detectable WCAG 2.2 AA violations", async ({
    page,
  }) => {
    await addVirtualAuthenticator(page);
    const displayName = `A11y Billing ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await registerNewAccount(page, displayName);
    await page.goto("/app/billing");
    await expect(page.getByRole("heading", { name: "Plans" })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("the invalid/expired continuation error state on /app/continue has no automatically detectable WCAG 2.2 AA violations", async ({
    page,
  }) => {
    // Phase 5: an authenticated visitor reaching /app/continue with no (or a stale) continuation
    // sees this real error state — the "ready to confirm" state needs a live continuation record
    // seeded from a real scan, which is exercised end to end by
    // tests/e2e/audit-conversion.spec.ts instead; this covers the always-reachable error state.
    await addVirtualAuthenticator(page);
    const displayName = `A11y Continue ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await registerNewAccount(page, displayName);
    await page.goto("/app/continue");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("the app Scenario Lab (December 2026 policy workflows) has no automatically detectable WCAG 2.2 AA violations", async ({
    page,
  }) => {
    await addVirtualAuthenticator(page);
    const displayName = `A11y Scenario ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await registerNewAccount(page, displayName);
    await page.goto("/app/scenario-lab");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("closure release: Agency baseline review, group client view and client link have no automatically detectable WCAG 2.2 AA violations", async ({
    page,
    browser,
  }) => {
    await addVirtualAuthenticator(page);
    const displayName = `A11y Baselines ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await registerNewAccount(page, displayName);
    await setPlan(page, "agency");
    const origin = new URL(page.url()).origin;
    const group = await page.request.post("/api/groups", {
      headers: { Origin: origin },
      data: { name: "A11y client group" },
    });
    const groupId = ((await group.json()) as { data: { groupId: string } }).data.groupId;
    const domain = await page.request.post("/api/domains", {
      headers: { Origin: origin },
      data: { target: "a11y-baselines.example.com" },
    });
    const domainId = ((await domain.json()) as { data: { domainId: string } }).data.domainId;
    await page.request.patch(`/api/domains/${domainId}`, {
      headers: { Origin: origin },
      data: { groupId },
    });

    const scan = async () => {
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
        .analyze();
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    };

    await page.goto("/app/baselines");
    await expect(page.getByTestId("baseline-review-row")).toHaveCount(1, { timeout: 10_000 });
    await scan();

    await page.goto(`/app/groups/${groupId}`);
    await expect(page.getByRole("button", { name: "Create client link" })).toBeVisible({
      timeout: 10_000,
    });
    await scan();

    await page.goto(`/app/groups/${groupId}/client-report?title=Preview&d=${domainId}`);
    await expect(page.getByTestId("client-review-report")).toBeVisible();
    await scan();

    const created = await page.request.post(`/api/groups/${groupId}/client-shares`, {
      headers: { Origin: origin },
      data: { title: "A11y client view", domainIds: [domainId], days: 7 },
    });
    const url = ((await created.json()) as { data: { url: string } }).data.url;
    const stranger = await browser.newContext();
    const anon = await stranger.newPage();
    await anon.goto(new URL(url).pathname);
    await expect(anon.getByTestId("client-review-report")).toBeVisible();
    const results = await new AxeBuilder({ page: anon })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    await stranger.close();
  });

  test("the empty saved-domain list (Phase 8) has no automatically detectable WCAG 2.2 AA violations", async ({
    page,
  }) => {
    await addVirtualAuthenticator(page);
    const displayName = `A11y Domains ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await registerNewAccount(page, displayName);
    await page.goto("/app/domains");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("a real saved-domain detail page, including the current-policy summary and change timeline (Phase 8), has no automatically detectable WCAG 2.2 AA violations", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await clearAnonymousAuditRateLimit(page);
    await addVirtualAuthenticator(page);
    await page.goto("/");
    const auditButton = page.getByRole("button", { name: "Audit a domain" }).first();
    await retryUntilSettled(async () => {
      await page.getByLabel("Domain or URL to audit").first().fill(SCAN_FIXTURE_DOMAIN);
      await auditButton.click();
      await expect(auditButton).toBeDisabled({ timeout: 1_000 });
    });
    await page.waitForURL("**/audit/*", { timeout: 45_000 });
    await ensureRealPage(page);
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes("/continuation") && res.request().method() === "POST",
        ),
        page.getByRole("button", { name: "Save and monitor this domain" }).click(),
      ]);
    });
    await page.waitForURL("**/sign-in?continuation=*");
    await ensureRealPage(page);
    await waitForIslandHydrated(page.getByLabel("Display name"));
    await page.getByLabel("Display name").fill(`A11y Domain Detail ${Date.now()}`);
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/auth/register/finish")),
      page.getByRole("button", { name: "Create account with a passkey" }).click(),
    ]);
    await page.getByText("Save your recovery codes now").waitFor();
    await page.getByLabel("I have saved these recovery codes somewhere safe.").check();
    await page.getByRole("button", { name: "Continue to dashboard" }).click();
    await page.waitForURL("**/app/continue?continuation=*");
    await ensureRealPage(page);
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes("/api/audit/continuation/") && res.request().method() === "POST",
        ),
        page.getByRole("button", { name: "Confirm and save" }).click(),
      ]);
    });
    await page.getByRole("link", { name: /^Go to/ }).click();
    await page.waitForURL("**/app/domains/*");
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { name: "Current policy summary" })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("Super Admin global dashboard has no automatically detectable WCAG 2.2 AA violations", async ({
    page,
  }) => {
    await addVirtualAuthenticator(page);
    const displayName = `A11y Admin ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await registerNewAccount(page, displayName);
    await grantSuperAdminToCurrentUser(page);
    // SignOutButton is a `client:load` island — a click before it hydrates
    // is a real click with no effect, so the resulting waitForURL would
    // hang until the test timeout. Retry against the real logout request
    // actually firing instead.
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse((res) => res.url().includes("/api/auth/logout"), {
          timeout: 1_000,
        }),
        page.getByRole("button", { name: "Sign out" }).click(),
      ]);
    });
    await page.waitForURL("**/");
    await signInWithPasskey(page);
    for (const route of ["/admin", "/admin/appsumo"]) {
      await page.goto(route);
      await ensureRealPage(page);
      if (route === "/admin/appsumo")
        await expect(page.getByLabel("License key", { exact: true })).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
        .analyze();
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    }
  });

  test("Phase 14: Super Admin operations dashboard has no automatically detectable WCAG 2.2 AA violations", async ({
    page,
  }) => {
    await addVirtualAuthenticator(page);
    const displayName = `A11y Ops ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await registerNewAccount(page, displayName);
    await grantSuperAdminToCurrentUser(page);
    // isAdminSession is set at sign-in time (require-admin.ts), not
    // recomputed live — the session created at registration predates the
    // admin grant above, so it must sign out and back in to actually
    // become an admin session before /admin/operations will render (same
    // dance the "Super Admin global dashboard" test above uses).
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse((res) => res.url().includes("/api/auth/logout"), {
          timeout: 1_000,
        }),
        page.getByRole("button", { name: "Sign out" }).click(),
      ]);
    });
    await page.waitForURL("**/");
    await signInWithPasskey(page);
    await page.goto("/admin/operations");
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { name: "Operations summary" })).toBeVisible({
      timeout: 10_000,
    });
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("Super Admin user detail with the internal-test classification control and its dialog has no automatically detectable WCAG 2.2 AA violations", async ({
    page,
    browser,
  }) => {
    // The target: an ordinary account named with the internal QA prefix, registered in its own
    // context so the admin below can open its detail page.
    const targetContext = await browser.newContext();
    const target = await targetContext.newPage();
    await addVirtualAuthenticator(target);
    await registerNewAccount(
      target,
      `CrawlPact Internal QA — A11y ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
    );
    const session = await target.request.get("/api/auth/session");
    const targetId = ((await session.json()) as { data: { id: string } }).data.id;
    await targetContext.close();

    await addVirtualAuthenticator(page);
    await registerNewAccount(page, `A11y Users ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`);
    await grantSuperAdminToCurrentUser(page);
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse((res) => res.url().includes("/api/auth/logout"), {
          timeout: 1_000,
        }),
        page.getByRole("button", { name: "Sign out" }).click(),
      ]);
    });
    await page.waitForURL("**/");
    await signInWithPasskey(page);
    await page.goto(`/admin/users/${targetId}`);
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { name: "Internal test classification" })).toBeVisible({
      timeout: 10_000,
    });
    for (const width of [360, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
        .analyze();
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    }
    await retryUntilSettled(async () => {
      await page.getByRole("button", { name: "Classify as internal test" }).click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1_000 });
    });
    const dialog = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(dialog.violations, JSON.stringify(dialog.violations, null, 2)).toEqual([]);
  });

  test("Phase 1: Super Admin growth dashboard has no automatically detectable WCAG 2.2 AA violations", async ({
    page,
  }) => {
    // Analytics dashboards commonly introduce inaccessible tables/charts
    // (directive §19) — this page's data tables and StatusChip freshness
    // indicators are exactly the kind of thing worth a dedicated check
    // rather than assuming the shared AdminLayout/MetricCard/table markup
    // is automatically fine on a new page.
    await addVirtualAuthenticator(page);
    const displayName = `A11y Growth ${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await registerNewAccount(page, displayName);
    await grantSuperAdminToCurrentUser(page);
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse((res) => res.url().includes("/api/auth/logout"), {
          timeout: 1_000,
        }),
        page.getByRole("button", { name: "Sign out" }).click(),
      ]);
    });
    await page.waitForURL("**/");
    await signInWithPasskey(page);
    await page.goto("/admin/growth");
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { name: "Growth", level: 1 })).toBeVisible({
      timeout: 10_000,
    });
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});

test("reduced-motion preference is respected on the home page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

// On macOS, the WebKit automation profile uses Option-Tab to include links in
// sequential keyboard navigation. Plain Tab in that profile visits form fields.
function navigationKey(browserName: string, reverse = false): string {
  const includeLinks = browserName === "webkit" && process.platform === "darwin" ? "Alt+" : "";
  return `${includeLinks}${reverse ? "Shift+" : ""}Tab`;
}

test("skip link is the first focusable element and moves focus to main content", async ({
  page,
  browserName,
}) => {
  await page.goto("/");
  const tab = navigationKey(browserName);
  await page.keyboard.press(tab);
  const skipLink = page.getByRole("link", { name: "Skip to content" });
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toBeInViewport();
  await page.keyboard.press("Enter");
  const main = page.getByRole("main");
  await expect(main).toBeFocused();
  await page.keyboard.press(tab);
  await expect(main.locator(":focus")).toHaveCount(1);
});

test("the sample crawler matrix can be entered, scrolled and left with the keyboard", async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  const name = "Sample crawler access matrix (synthetic data)";
  const region = page.getByRole("region", { name, exact: true });
  await expect(region.getByRole("table", { name, exact: true })).toBeVisible();
  expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);

  const tab = navigationKey(browserName);
  await page.getByRole("link", { name: "How this score is calculated", exact: true }).focus();
  await page.keyboard.press(tab);
  await expect(region).toBeFocused();
  // WebKit scrolls while the arrow is held. A zero-duration synthetic tap can move zero pixels.
  await page.keyboard.press("ArrowRight", { delay: 100 });
  await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await page.keyboard.press(tab);
  await expect(region).not.toBeFocused();
  await page.keyboard.press(navigationKey(browserName, true));
  await expect(region).toBeFocused();
});

test("homepage content reflows at 200% text size on a narrow viewport", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  await page.evaluate(() => document.fonts.ready);
  const widths = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(widths.content).toBeLessThanOrEqual(widths.viewport);
  await expect(page.getByRole("button", { name: "Open menu" })).toBeInViewport();
});

test("breadcrumb navigation on a guide page is a labelled landmark with correct current-page state", async ({
  page,
}) => {
  await page.goto("/guides/applebot-vs-applebot-extended");
  const breadcrumb = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(breadcrumb).toBeVisible();
  await expect(breadcrumb.getByText("Guides")).toHaveAttribute("href", "/guides/");
  await expect(breadcrumb.locator('[aria-current="page"]')).toBeVisible();
});
