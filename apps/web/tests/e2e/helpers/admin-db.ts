import type { Page } from "@playwright/test";

/**
 * Test-fixture setup for e2e tests that need to grant an admin role or
 * seed an otherwise-unreachable state (a failed webhook event, a
 * rate-limit reset) before a browser journey exercises it. These call the
 * env-gated apps/web/src/pages/api/test-only/* routes through the page's
 * own request context (which shares cookies with the browser, so a call
 * made while signed in carries that session) rather than shelling out to a
 * second `wrangler d1 execute --local` process — a second process writing
 * to the same local D1 sqlite file while the live dev/preview server holds
 * its own connection to it reliably crashed `wrangler dev --local` (see
 * docs/status/KNOWN_RISKS.md), which is exactly the concurrency conflict
 * this fetch-through-the-running-server approach eliminates.
 *
 * The shared secret here is intentionally not a real secret — see
 * apps/web/src/lib/test-only.ts for why a fixed, committed value is fine
 * (it's a second gate behind PUBLIC_APP_ENV === "local", which alone
 * already makes these routes unreachable in preview/production).
 */
const TEST_FIXTURE_SECRET = "e2e-test-fixture-only-not-a-secret";

// page.request is a raw HTTP client, not a browser-originated fetch — it
// never sends an Origin header on its own, which trips require-session.ts's
// CSRF same-origin check on any POST. Send the one this suite's own server
// expects (PUBLIC_SITE_URL, same default playwright.config.ts uses).
const SITE_ORIGIN = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:4321";

/**
 * `workerd` (the real Cloudflare Workers runtime — Astro dev mode's
 * `@astrojs/cloudflare` integration runs it locally for D1-bound routes,
 * not a synthetic local error) occasionally cancels a request outright with
 * "The Workers runtime canceled this request because it detected that your
 * Worker's code had hung and would never generate a response", for these
 * simple, synchronous-await D1 read/write routes that have no loop or
 * external I/O to actually hang on. Observed across grant-super-admin,
 * set-plan, and other test-only routes, on CI's shared runner specifically
 * (never reproduced locally) — consistent with a transient CPU/wall-clock
 * scheduling hiccup on a shared runner tripping workerd's own hang-timeout
 * heuristic, not a real bug in the route or a real infinite loop (this
 * session's bounded CI-reliability investigation; see
 * docs/status/KNOWN_RISKS.md for the adjacent, distinct wrangler-dev-local
 * crash history this is not a recurrence of — that target was abandoned in
 * favor of Astro dev mode entirely). A same-request retry of this exact,
 * narrow signature is the correct fix at this boundary: retrying a
 * genuinely broken route would just fail again immediately, so this cannot
 * mask a real regression, only a transient one.
 */
const WORKERD_HANG_SIGNATURE = "detected that your Worker's code had hung";
const MAX_HANG_RETRIES = 2;

async function postTestOnly(page: Page, path: string, data?: unknown): Promise<{ data?: unknown }> {
  for (let attempt = 0; attempt <= MAX_HANG_RETRIES; attempt++) {
    const response = await page.request.post(path, {
      headers: { "X-Test-Fixture-Secret": TEST_FIXTURE_SECRET, Origin: SITE_ORIGIN },
      data,
    });
    if (response.ok()) return (await response.json().catch(() => ({}))) as { data?: unknown };

    const body = await response.text();
    const isTransientHang = response.status() === 500 && body.includes(WORKERD_HANG_SIGNATURE);
    if (!isTransientHang || attempt === MAX_HANG_RETRIES) {
      throw new Error(`${path} failed: ${response.status()} ${body}`);
    }
    console.warn(
      `[postTestOnly] ${path} hit a transient workerd hang, retrying (attempt ${attempt + 1}/${MAX_HANG_RETRIES})`,
    );
  }
  throw new Error(`${path} failed: exhausted retries`);
}

/**
 * Grants `super_admin` to whichever account `page` is currently signed in
 * as (self-service — see grant-super-admin.ts for why it's scoped to the
 * caller's own session rather than an arbitrary target).
 */
export async function grantSuperAdminToCurrentUser(page: Page): Promise<void> {
  await postTestOnly(page, "/api/test-only/grant-super-admin");
}

/**
 * Clears the anonymous-audit daily rate limit's counter (`security_events`
 * rows with `event_type = 'rate_limit'`, keyed by the caller's IP hash —
 * see `lib/auth/rate-limit.ts`). Every e2e run submits a real anonymous
 * audit from the same machine/CI-runner IP, sharing one counter across the
 * whole suite *and* across however many times this suite has run today —
 * the production 20/day cap is real, correct abuse protection, but that
 * makes the anonymous-audit e2e test non-repeatable without a reset.
 */
export async function clearAnonymousAuditRateLimit(page: Page): Promise<void> {
  await postTestOnly(page, "/api/test-only/clear-rate-limit", { kind: "anonymous_audit" });
}

/**
 * Clears the recovery-code brute-force rate limit's counter (`security_events`
 * rows with `event_type = 'recovery_code_failure'` — see
 * `pages/api/auth/recovery-codes/redeem.ts`, 5 failed attempts per 15
 * minutes per IP). Without resetting it first, repeated local/CI runs
 * eventually trip the real, correctly-working lockout instead of reaching
 * the behaviour under test.
 */
export async function clearRecoveryCodeRateLimit(page: Page): Promise<void> {
  await postTestOnly(page, "/api/test-only/clear-rate-limit", { kind: "recovery_code" });
}

/** Seeds a `failed` webhook event so the admin webhooks e2e test has
 * something real and eligible to retry, without waiting for a real Paddle
 * delivery to fail. */
export async function seedFailedWebhookEvent(page: Page): Promise<void> {
  await postTestOnly(page, "/api/test-only/seed-failed-webhook");
}

/**
 * Phase 9: sets the currently signed-in account's plan directly, so agency
 * workspace journeys can reach Pro/Agency-gated UI without a real Paddle
 * checkout (checkout-continuity.spec.ts already covers the real billing
 * flow separately).
 */
export async function setPlan(
  page: Page,
  planId: "free" | "solo" | "pro" | "agency",
): Promise<void> {
  await postTestOnly(page, "/api/test-only/set-plan", { planId });
}

/**
 * Phase 10: materialises a realistic monitoring/notification outcome for a
 * domain the signed-in session owns — calling the exact same production
 * notification-generation functions monitoring.ts uses (see
 * seed-notification-state.ts) — without waiting for a real scheduled scan.
 */
export async function seedNotificationState(
  page: Page,
  params: {
    action: "policy_change" | "resource_failure_episode" | "monitoring_paused";
    domainId: string;
    origin?: "website_policy" | "registry_driven" | "mixed";
    hasCritical?: boolean;
    occurrenceCount?: number;
  },
): Promise<void> {
  await postTestOnly(page, "/api/test-only/seed-notification-state", params);
}

/**
 * Ensures a real, published Registry Landscape research publication exists
 * (generated through the same generate -> review -> publish library functions
 * the Super Admin workflow uses, from the local database's active registry —
 * see seed-research-publication.ts) and returns its public slug, so a browser
 * test can render the actual `/research/<slug>` page. Idempotent.
 */
export async function seedPublishedResearchPublication(page: Page): Promise<string> {
  const result = await postTestOnly(page, "/api/test-only/seed-research-publication");
  const slug = (result.data as { slug?: string } | undefined)?.slug;
  if (!slug) throw new Error("seed-research-publication returned no slug");
  return slug;
}

/**
 * Pushes an audit continuation's expiry into the past (see
 * `pages/api/test-only/expire-continuation.ts`) so a browser test can take the
 * "abandoned sign-up, returned later" journey without waiting out the real
 * 60-minute TTL. Needs no session — an anonymous visitor holds the link.
 */
export async function expireContinuation(page: Page, continuationId: string): Promise<void> {
  await postTestOnly(page, "/api/test-only/expire-continuation", { continuationId });
}

export type SeedSubscriptionSpec = {
  status: "active" | "trialing" | "past_due" | "paused" | "cancelled" | "expired";
  planId?: "free" | "solo" | "pro" | "agency";
  billingInterval?: "month" | "year" | null;
  cancelAtPeriodEnd?: boolean;
};

/**
 * Seeds one or more `subscriptions` rows for the calling session (Phase 3, Checkout & Paid
 * Conversion Integrity) — the only way to reproduce, in a real browser, the exact live shape that
 * caused the production defect: more than one simultaneously "active" row for one billing
 * customer. `set-plan.ts` only sets `users.plan_id`, never a real subscription row.
 */
export async function seedSubscriptions(
  page: Page,
  subscriptions: SeedSubscriptionSpec[],
): Promise<void> {
  await postTestOnly(page, "/api/test-only/seed-subscription", { subscriptions });
}
