import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { ensureRealPage } from "./helpers/navigation";
import { registerNewAccount } from "./helpers/auth";
import { clearAnonymousAuditRateLimit, expireContinuation, setPlan } from "./helpers/admin-db";
import { retryUntilSettled, waitForIslandHydrated } from "./helpers/hydration";

// Same CrawlPact-controlled fixture site auth-and-account.spec.ts uses for its real-scan test —
// see that file's comment for why (a stable, version-controlled origin instead of a third party).
const SCAN_FIXTURE_DOMAIN = "e2e-fixture.crawlpact.com";
// The saved canonicalOrigin always carries a scheme ("https://e2e-fixture.crawlpact.com") — these
// headings/links render that full origin, not the bare hostname used to fill the audit form.
const FIXTURE_ORIGIN_PATTERN = new RegExp(`https://${SCAN_FIXTURE_DOMAIN.replace(/\./g, "\\.")}`);

/**
 * The Phase 5 "new user" conversion journey, end to end through a real browser: an anonymous
 * visitor runs a real scan, clicks "Save and monitor this domain" on the public report, signs up
 * for a new account from the continuation-aware sign-in page, lands on the authenticated handoff
 * screen, confirms, and reaches a saved domain — without the report ever having required an
 * account to be useful in the first place. See docs/product/AUDIT_CONVERSION_FLOW.md.
 */
test.describe("Anonymous audit to saved-domain conversion", () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "WebAuthn virtual authenticator is Chromium-only.");
    await addVirtualAuthenticator(page);
  });

  test("new visitor: audits anonymously, saves via the CTA, signs up, and confirms the save", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await runAnonymousAudit(page);

    // The report is fully usable without an account — the CTA is additive, not a paywall.
    await expect(page.getByRole("heading", { name: "AI crawler policy report" })).toBeVisible();
    const saveButton = page.getByRole("button", { name: "Save and monitor this domain" });
    await expect(saveButton).toBeVisible();

    await waitForIslandHydrated(saveButton);
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes("/continuation") && res.request().method() === "POST",
        ),
        saveButton.click(),
      ]);
    });
    await page.waitForURL("**/sign-in?continuation=*");
    await ensureRealPage(page);

    // sign-in.astro defaults to the sign-up tab and names the domain when a valid continuation is
    // present — no extra tab click needed, unlike a plain /sign-in visit.
    await expect(page.getByRole("heading", { level: 1 })).toContainText(SCAN_FIXTURE_DOMAIN);
    await expect(page.getByLabel("Display name")).toBeVisible();

    const displayName = `E2E Conversion User ${Date.now()}`;
    await waitForIslandHydrated(page.getByLabel("Display name"));
    await page.getByLabel("Display name").fill(displayName);
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/auth/register/finish")),
      page.getByRole("button", { name: "Create account with a passkey" }).click(),
    ]);
    await page.getByText("Save your recovery codes now").waitFor();
    await page.getByLabel("I have saved these recovery codes somewhere safe.").check();
    await page.getByRole("button", { name: "Continue to dashboard" }).click();

    // PasskeyAuth's redirectTo carries the continuation through to the authenticated handoff,
    // not the plain /app dashboard a passkey sign-up would otherwise land on.
    await page.waitForURL("**/app/continue?continuation=*");
    await ensureRealPage(page);

    await expect(
      page.getByRole("heading", { name: new RegExp(`^Save ${FIXTURE_ORIGIN_PATTERN.source}\\?$`) }),
    ).toBeVisible();
    await waitForIslandHydrated(page.getByRole("button", { name: "Confirm and save" }));
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes("/api/audit/continuation/") && res.request().method() === "POST",
        ),
        page.getByRole("button", { name: "Confirm and save" }).click(),
      ]);
    });

    await expect(
      page.getByRole("heading", {
        name: new RegExp(`^${FIXTURE_ORIGIN_PATTERN.source} is saved$`),
      }),
    ).toBeVisible();
    // The free plan (this brand-new account's default) has no monitoring entitlement — the UI
    // must say so honestly rather than silently omitting the option or falsely offering it.
    await expect(page.getByText("Monitoring isn't included on your plan")).toBeVisible();

    await page
      .getByRole("link", { name: new RegExp(`^Go to ${FIXTURE_ORIGIN_PATTERN.source}$`) })
      .click();
    await page.waitForURL("**/app/domains/*");
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(SCAN_FIXTURE_DOMAIN);
  });

  test("replaying a continuation link after it has already been used lands on a clear, safe error state", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await runAnonymousAudit(page);

    const saveButton = page.getByRole("button", { name: "Save without monitoring" });
    await waitForIslandHydrated(saveButton);
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes("/continuation") && res.request().method() === "POST",
        ),
        saveButton.click(),
      ]);
    });
    await page.waitForURL("**/sign-in?continuation=*");
    const continuationUrl = page.url();

    await waitForIslandHydrated(page.getByLabel("Display name"));
    await page.getByLabel("Display name").fill(`E2E Replay User ${Date.now()}`);
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/auth/register/finish")),
      page.getByRole("button", { name: "Create account with a passkey" }).click(),
    ]);
    await page.getByText("Save your recovery codes now").waitFor();
    await page.getByLabel("I have saved these recovery codes somewhere safe.").check();
    await page.getByRole("button", { name: "Continue to dashboard" }).click();
    await page.waitForURL("**/app/continue?continuation=*");
    await ensureRealPage(page);
    await waitForIslandHydrated(page.getByRole("button", { name: "Confirm and save" }));
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes("/api/audit/continuation/") && res.request().method() === "POST",
        ),
        page.getByRole("button", { name: "Confirm and save" }).click(),
      ]);
    });
    await expect(
      page.getByRole("heading", {
        name: new RegExp(`^${FIXTURE_ORIGIN_PATTERN.source} is saved$`),
      }),
    ).toBeVisible();

    // Re-visiting the original sign-in link a second time, already signed in, follows the same
    // continuation straight back to /app/continue — which must show the already-used error state
    // server-side (no "Confirm and save" button at all), never silently repeat the save.
    await page.goto(continuationUrl);
    await page.waitForURL("**/app/continue?continuation=*");
    await ensureRealPage(page);
    // Phase 3: a link the signed-in owner already used says so and points at the saved domain,
    // instead of the generic dead end it used to be (the domain WAS saved).
    await expect(
      page.getByRole("heading", {
        name: new RegExp(`^${FIXTURE_ORIGIN_PATTERN.source} is already saved$`),
      }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm and save" })).toHaveCount(0);

    // Independently, the completion endpoint itself also rejects a second attempt at the API
    // layer — proving the server-side protection doesn't rely solely on the page hiding the
    // button (defence in depth, matching PHASE_05_AUDIT_CONVERSION_THREAT_REVIEW.md).
    const continuationId = new URL(continuationUrl).searchParams.get("continuation");
    const replayResponse = await page.request.post(`/api/audit/continuation/${continuationId}`, {
      headers: { Origin: new URL(page.url()).origin },
    });
    expect(replayResponse.status()).toBe(410);
    const replayBody = (await replayResponse.json()) as { error?: { message: string } };
    expect(replayBody.error?.message ?? "").toMatch(/already been used/i);
  });
});

/**
 * Runs a real anonymous audit of the controlled fixture and lands on its public report.
 *
 * Logs how long the audit took (`[fixture-latency]`), on every run, pass or fail. These specs have
 * a 60 s budget that must cover a real network scan *and* a passkey sign-up, and they have failed
 * intermittently in CI on generic timeouts that land on whichever step was running when the budget
 * ran out. The working hypothesis is that the scan of the external fixture domain is sometimes
 * slow from the CI runner — unproven, because nothing recorded it. This records it (it asserts
 * nothing and weakens nothing), so the next failure comes with evidence.
 */
async function runAnonymousAudit(page: Page): Promise<void> {
  await clearAnonymousAuditRateLimit(page);
  await page.goto("/");
  const auditButton = page.getByRole("button", { name: "Audit a domain" }).first();
  const startedAt = Date.now();
  try {
    await retryUntilSettled(async () => {
      await page.getByLabel("Domain or URL to audit").first().fill(SCAN_FIXTURE_DOMAIN);
      await auditButton.click();
      await expect(auditButton).toBeDisabled({ timeout: 1_000 });
    });
    await page.waitForURL("**/audit/*", { timeout: 45_000 });
    await ensureRealPage(page);
  } finally {
    console.warn(
      `[fixture-latency] anonymous audit of ${SCAN_FIXTURE_DOMAIN} → report: ${Date.now() - startedAt} ms`,
    );
  }
}

/** Clicks one of the report's save CTAs and waits for the continuation to be issued. */
async function clickSaveCta(page: Page, name: string): Promise<void> {
  const button = page.getByRole("button", { name });
  await expect(button).toBeVisible();
  await waitForIslandHydrated(button);
  await retryUntilSettled(async () => {
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/continuation") && res.request().method() === "POST",
      ),
      button.click(),
    ]);
  });
}

/** Every new state this work adds must stay WCAG 2.2 AA clean (the same tags the a11y suite uses). */
async function expectNoAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
    .analyze();
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
}

async function signOut(page: Page): Promise<void> {
  await waitForIslandHydrated(page.getByRole("button", { name: "Sign out" }));
  await retryUntilSettled(async () => {
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/auth/logout"), { timeout: 1_000 }),
      page.getByRole("button", { name: "Sign out" }).click(),
    ]);
  });
  await page.waitForURL("**/");
}

async function confirmSave(page: Page): Promise<void> {
  await waitForIslandHydrated(page.getByRole("button", { name: "Confirm and save" }));
  await retryUntilSettled(async () => {
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/api/audit/continuation/") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Confirm and save" }).click(),
    ]);
  });
}

/**
 * Phase 3 (Activation Continuity & First Monitored Domain): the journeys the Phase 5 spec above
 * doesn't reach — an EXISTING user signing in (not up) through a continuation, monitoring that is
 * only ever shown as on once the server has really turned it on, and a visitor who abandons
 * sign-up and comes back later. Each starts from a real scan of the controlled fixture.
 */
test.describe("Activation continuity", () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "WebAuthn virtual authenticator is Chromium-only.");
    await addVirtualAuthenticator(page);
  });

  test("existing user signs in through the continuation on a paid plan, and monitoring is only shown as on once the server has turned it on", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // An account that already exists (and holds a monitoring plan), then signs out — the visitor
    // who runs a fresh anonymous audit and comes back to an account they already have.
    await registerNewAccount(page, `E2E Existing User ${Date.now()}`);
    await setPlan(page, "solo");
    await signOut(page);

    await runAnonymousAudit(page);
    await clickSaveCta(page, "Save and monitor this domain");
    await page.waitForURL("**/sign-in?continuation=*");
    await ensureRealPage(page);

    // Sign-up is the default tab here (the common case); an existing user switches to Sign in
    // without losing the continuation.
    await retryUntilSettled(async () => {
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("button", { name: "Sign in with passkey" })).toBeVisible({
        timeout: 1_000,
      });
    });
    await waitForIslandHydrated(page.getByRole("button", { name: "Sign in with passkey" }));
    await retryUntilSettled(async () => {
      await Promise.all([
        page.waitForResponse((res) => res.url().includes("/api/auth/login/begin"), {
          timeout: 1_000,
        }),
        page.getByRole("button", { name: "Sign in with passkey" }).click(),
      ]);
    });
    // Straight back into the save — not a blank dashboard, and no domain re-entered.
    await page.waitForURL("**/app/continue?continuation=*");
    await ensureRealPage(page);

    await expect(
      page.getByRole("heading", { name: new RegExp(`^Save ${FIXTURE_ORIGIN_PATTERN.source}\\?$`) }),
    ).toBeVisible();
    // A paid plan says monitoring is a choice made after saving — it does not promise to enable it.
    await expect(
      page.getByText(/you'll choose whether to turn on scheduled monitoring/i),
    ).toBeVisible();
    await confirmSave(page);

    await expect(
      page.getByRole("heading", {
        name: new RegExp(`^${FIXTURE_ORIGIN_PATTERN.source} is saved$`),
      }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Enable monitoring?" })).toBeVisible();
    // Off until the user says so.
    await expect(page.getByRole("button", { name: "Monitoring enabled" })).toHaveCount(0);

    // The button only changes once the server has actually answered the PATCH.
    const [patch] = await Promise.all([
      page.waitForResponse(
        (res) => /\/api\/domains\/[^/]+$/.test(res.url()) && res.request().method() === "PATCH",
      ),
      page.getByRole("button", { name: "Enable monitoring" }).click(),
    ]);
    expect(patch.status()).toBe(200);
    await expect(page.getByRole("button", { name: "Monitoring enabled" })).toBeVisible();

    await page
      .getByRole("link", { name: new RegExp(`^Go to ${FIXTURE_ORIGIN_PATTERN.source}$`) })
      .click();
    await page.waitForURL("**/app/domains/*");
    await ensureRealPage(page);
    await expect(page.getByRole("switch", { name: "Scheduled monitoring" })).toBeChecked();
  });

  test("abandoned sign-up: the link resumes within the hour, leads back to the audit once expired, says 'already saved' on a refresh after saving, and a tampered link is a safe dead end with a way out", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await runAnonymousAudit(page);
    const reportUrl = page.url();

    await clickSaveCta(page, "Save without monitoring");
    await page.waitForURL("**/sign-in?continuation=*");
    const savedLinkUrl = page.url();
    const firstContinuationId = new URL(savedLinkUrl).searchParams.get("continuation")!;

    // The visitor abandons sign-up and wanders off...
    await page.goto(reportUrl);
    await ensureRealPage(page);
    // ...and returns within the hour: the very same link still names the domain, and the heading
    // matches the action they chose (save only, so it must not say "and monitor").
    await page.goto(savedLinkUrl);
    await ensureRealPage(page);
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toContainText(SCAN_FIXTURE_DOMAIN);
    await expect(heading).not.toContainText(/monitor/i);

    // Then more than the hour passes.
    await expireContinuation(page, firstContinuationId);
    await page.goto(savedLinkUrl);
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your save link has expired");
    await expect(page.getByText(/is still available/i)).toBeVisible();
    await expectNoAxeViolations(page);

    // They sign up from the expired page and are taken to an honest next step, not a dead end.
    await waitForIslandHydrated(page.getByLabel("Display name"));
    await page.getByLabel("Display name").fill(`E2E Returning User ${Date.now()}`);
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/auth/register/finish")),
      page.getByRole("button", { name: "Create account with a passkey" }).click(),
    ]);
    await page.getByText("Save your recovery codes now").waitFor();
    await page.getByLabel("I have saved these recovery codes somewhere safe.").check();
    await page.getByRole("button", { name: "Continue to dashboard" }).click();
    await page.waitForURL("**/app/continue?continuation=*");
    await ensureRealPage(page);
    await expect(page.getByRole("heading", { name: "This save link has expired" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm and save" })).toHaveCount(0);
    await expectNoAxeViolations(page);

    // The audit is still there — no domain to re-type.
    await page
      .getByRole("link", {
        name: new RegExp(`^Open your audit of ${FIXTURE_ORIGIN_PATTERN.source}$`),
      })
      .click();
    await page.waitForURL("**/audit/*");
    await ensureRealPage(page);
    await clickSaveCta(page, "Save without monitoring");
    await page.waitForURL("**/app/continue?continuation=*");
    await ensureRealPage(page);
    const secondUrl = page.url();
    const secondContinuationId = new URL(secondUrl).searchParams.get("continuation")!;

    // A free account is told the truth before it confirms.
    await expect(page.getByText(/isn't included on your .* plan/i)).toBeVisible();
    await confirmSave(page);
    await expect(
      page.getByRole("heading", {
        name: new RegExp(`^${FIXTURE_ORIGIN_PATTERN.source} is saved$`),
      }),
    ).toBeVisible();

    // A refresh after saving says so and points at the domain, instead of "not available".
    await page.goto(secondUrl);
    await ensureRealPage(page);
    await expect(
      page.getByRole("heading", {
        name: new RegExp(`^${FIXTURE_ORIGIN_PATTERN.source} is already saved$`),
      }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /^Open https:\/\// })).toBeVisible();
    await expectNoAxeViolations(page);

    // The free-plan domain page tells the truth about monitoring: not monitored, switch can't be
    // turned on, and the way to change that is a plain link — never a green "Active".
    await page.getByRole("link", { name: /^Open https:\/\// }).click();
    await page.waitForURL("**/app/domains/*");
    await ensureRealPage(page);
    const monitoringSwitch = page.getByRole("switch", { name: "Scheduled monitoring" });
    await expect(monitoringSwitch).toBeDisabled();
    await expect(monitoringSwitch).not.toBeChecked();
    await expect(page.getByText(/Not included on your .* plan/i)).toBeVisible();
    await expect(page.getByRole("link", { name: "View plans" })).toBeVisible();
    await expectNoAxeViolations(page);

    // A tampered link is an ordinary invalid link with a way out — never an error page.
    const last = secondContinuationId.slice(-1);
    const tampered = `${secondContinuationId.slice(0, -1)}${last === "0" ? "1" : "0"}`;
    await page.goto(`/app/continue?continuation=${tampered}`);
    await ensureRealPage(page);
    await expect(
      page.getByRole("heading", { name: "This save link isn't available" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Run a new audit" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm and save" })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
});
