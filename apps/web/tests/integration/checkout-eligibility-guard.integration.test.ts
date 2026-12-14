import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { createD1TestHarness } from "./d1-harness";
import { createFakeR2Bucket } from "./fake-r2-bucket";
import { createVirtualCredential, simulateRegistration } from "./virtual-authenticator";
import { cookieFromResponse, ctx, jsonRequest, readJson } from "./test-helpers";

/**
 * Found live in Production (Phase 3, 2026-09-22): the owner's own admin account — Agency, active,
 * scheduled to cancel at period end — was shown a *brand-new* Paddle checkout for Agency/monthly
 * on the billing page, because the billing page's own `SELECT ... LIMIT 1` (no `ORDER BY`, no
 * ambiguity check) happened to select a different, malformed subscription row for that same
 * account (a 2026-07-28 Solo row missing `billing_interval`) and concluded the account had no
 * active subscription at all. `POST /api/billing/checkout` never checked existing billing state
 * either way, so a real completed purchase there would have created a genuine duplicate
 * subscription. This proves the fix (`resolveCanonicalBillingStateForUser`, used by the checkout
 * route, the billing page, and plan-change) against a real D1 database and the real routes a
 * browser actually calls — not just by reading the source. See
 * docs/baseline/2026-09-21-activation-paid-growth-phase3/CHECKOUT_FUNNEL_INTEGRITY.md.
 */

const RP_ID = "localhost";
const ORIGIN = "http://localhost:4321";

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const registerBegin = (await import("../../src/pages/api/auth/register/begin")).POST;
const registerFinish = (await import("../../src/pages/api/auth/register/finish")).POST;
const checkoutRoute = (await import("../../src/pages/api/billing/checkout")).POST;
const previewRoute = (await import("../../src/pages/api/billing/plan-change/preview")).POST;

async function signUpTestUser(displayName: string): Promise<{ cookie: string; userId: string }> {
  const beginResponse = await registerBegin(
    ctx(jsonRequest("http://x/register/begin", "POST", { displayName })),
  );
  const begin = await readJson<{
    challengeId: string;
    publicKeyCredentialCreationOptions: { challenge: string };
  }>(beginResponse);
  if (!begin.ok) throw new Error("begin failed");
  const credential = await createVirtualCredential();
  const response = await simulateRegistration(
    credential,
    begin.data.publicKeyCredentialCreationOptions.challenge,
    RP_ID,
    ORIGIN,
  );
  const finishResponse = await registerFinish(
    ctx(
      jsonRequest("http://x/register/finish", "POST", {
        challengeId: begin.data.challengeId,
        credential: response,
      }),
    ),
  );
  const cookie = cookieFromResponse(finishResponse);
  const finishBody = await readJson<{ user: { id: string } }>(finishResponse);
  if (!finishBody.ok) throw new Error("finish failed");
  return { cookie, userId: finishBody.data.user.id };
}

async function postCheckout(cookie: string, planId = "solo", interval = "month") {
  return checkoutRoute(
    ctx(jsonRequest("http://x/api/billing/checkout", "POST", { planId, interval }, cookie)),
  );
}

async function postPlanChangePreview(cookie: string, planId = "pro", interval = "month") {
  return previewRoute(
    ctx(
      jsonRequest("http://x/api/billing/plan-change/preview", "POST", { planId, interval }, cookie),
    ),
  );
}

describe("New-checkout eligibility guard (real D1)", () => {
  let db: Database;
  let dispose: () => Promise<void>;
  let seq = 0;

  beforeAll(async () => {
    const harness = await createD1TestHarness();
    dispose = harness.dispose;
    db = createDb(harness.db);
    mockEnv = {
      DB: harness.db,
      AGENCY_LOGOS: createFakeR2Bucket(),
      PUBLIC_APP_ENV: "local",
      PUBLIC_SITE_URL: ORIGIN,
      SESSION_SIGNING_SECRET: "integration-test-secret-value-long-enough",
      ABUSE_MONITORING_SECRET: "integration-test-abuse-secret-value-long-enough",
      WEBAUTHN_RP_ID: RP_ID,
      GOOGLE_CLIENT_ID: "test-client-id.apps.googleusercontent.com",
      PADDLE_API_KEY: "test",
      PADDLE_ENVIRONMENT: "sandbox",
      PADDLE_WEBHOOK_SECRET: "test",
      PADDLE_PRICE_ID_SOLO: "pri_solo_test",
      PADDLE_PRICE_ID_PRO: "pri_pro_test",
      PADDLE_PRICE_ID_AGENCY: "pri_agency_test",
      PUBLIC_PADDLE_CLIENT_TOKEN: "test",
      BILLING_ENABLED: "true",
      AUDIT_ENGINE_ENABLED: "false",
    };
  });

  afterAll(async () => {
    await dispose();
  });

  async function seedBillingCustomer(userId: string): Promise<string> {
    seq += 1;
    const id = `bc_${seq}`;
    const now = new Date().toISOString();
    await db.insert(schema.billingCustomers).values({
      id,
      userId,
      paddleCustomerId: `ctm_${seq}`,
      createdAt: now,
      updatedAt: now,
    });
    return id;
  }

  async function seedSubscription(
    billingCustomerId: string,
    fields: Partial<typeof schema.subscriptions.$inferInsert> = {},
  ): Promise<void> {
    seq += 1;
    const now = new Date().toISOString();
    await db.insert(schema.subscriptions).values({
      id: `sub_${seq}`,
      billingCustomerId,
      paddleSubscriptionId: `sub_paddle_${seq}`,
      planId: "agency",
      status: "active",
      currentPeriodEnd: "2027-01-01T00:00:00.000Z",
      paddlePriceId: "pri_test_agency_month",
      billingInterval: "month",
      cancelAtPeriodEnd: false,
      createdAt: now,
      updatedAt: now,
      ...fields,
    });
  }

  it("refuses a live checkout for an internal test account, and only in the production Paddle environment", async () => {
    // 2026-12-14: a QA account's live checkout on 2026-12-10 created a real subscription on the
    // owner's Paddle customer. QA plans come from Super Admin temporary grants instead.
    const { userId, cookie } = await signUpTestUser("Guard Internal QA");
    await db.update(schema.users).set({ isInternalTest: true }).where(eq(schema.users.id, userId));

    mockEnv.PADDLE_ENVIRONMENT = "production";
    try {
      const response = await postCheckout(cookie);
      expect(response.status).toBe(403);
      const body = await readJson<never>(response);
      if (!body.ok) expect(body.error.code).toBe("FORBIDDEN");
    } finally {
      mockEnv.PADDLE_ENVIRONMENT = "sandbox";
    }

    // Sandbox checkouts stay available to QA accounts (no real money moves there).
    const sandboxResponse = await postCheckout(cookie);
    expect(sandboxResponse.status).toBe(200);
  });

  it("allows checkout for a Free account with no billing customer at all", async () => {
    const { cookie } = await signUpTestUser("Guard Free No BC");
    const response = await postCheckout(cookie);
    expect(response.status).toBe(200);
  });

  it("allows checkout for an account whose only subscription rows are cancelled/expired", async () => {
    const { userId, cookie } = await signUpTestUser("Guard Fully Cancelled");
    const bc = await seedBillingCustomer(userId);
    await seedSubscription(bc, { status: "cancelled" });
    await seedSubscription(bc, { status: "expired" });

    const response = await postCheckout(cookie);
    expect(response.status).toBe(200);
  });

  it("blocks checkout for an active subscriber", async () => {
    const { userId, cookie } = await signUpTestUser("Guard Active");
    const bc = await seedBillingCustomer(userId);
    await seedSubscription(bc, { status: "active" });

    const response = await postCheckout(cookie);
    expect(response.status).toBe(409);
    const body = await readJson<never>(response);
    if (!body.ok) expect(body.error.code).toBe("SUBSCRIPTION_ALREADY_ACTIVE");
  });

  it("blocks checkout for an active subscriber scheduled to cancel at period end — still entitled until then", async () => {
    const { userId, cookie } = await signUpTestUser("Guard Cancel At Period End");
    const bc = await seedBillingCustomer(userId);
    await seedSubscription(bc, { status: "active", cancelAtPeriodEnd: true });

    const response = await postCheckout(cookie);
    expect(response.status).toBe(409);
    const body = await readJson<never>(response);
    if (!body.ok) expect(body.error.code).toBe("SUBSCRIPTION_ALREADY_ACTIVE");
  });

  it("blocks checkout for a trialing subscriber", async () => {
    const { userId, cookie } = await signUpTestUser("Guard Trialing");
    const bc = await seedBillingCustomer(userId);
    await seedSubscription(bc, { status: "trialing" });

    const response = await postCheckout(cookie);
    expect(response.status).toBe(409);
  });

  it("blocks checkout for a past_due subscriber", async () => {
    const { userId, cookie } = await signUpTestUser("Guard Past Due");
    const bc = await seedBillingCustomer(userId);
    await seedSubscription(bc, { status: "past_due" });

    const response = await postCheckout(cookie);
    expect(response.status).toBe(409);
  });

  it("blocks checkout with a distinct error when billing state is genuinely ambiguous (two simultaneously active rows)", async () => {
    const { userId, cookie } = await signUpTestUser("Guard Ambiguous");
    const bc = await seedBillingCustomer(userId);
    await seedSubscription(bc, { status: "active", cancelAtPeriodEnd: false });
    await seedSubscription(bc, { status: "active", cancelAtPeriodEnd: true });

    const response = await postCheckout(cookie);
    expect(response.status).toBe(409);
    const body = await readJson<never>(response);
    if (!body.ok) expect(body.error.code).toBe("BILLING_STATE_AMBIGUOUS");
  });

  it.each(["active", "trialing", "past_due"] as const)(
    "blocks checkout for a lone malformed %s row (missing billing_interval) — incompleteness is never treated as no subscription",
    async (status) => {
      const { userId, cookie } = await signUpTestUser(`Guard Incomplete ${status}`);
      const bc = await seedBillingCustomer(userId);
      await seedSubscription(bc, { status, billingInterval: null, paddlePriceId: null });

      const response = await postCheckout(cookie);
      expect(response.status).toBe(409);
      const body = await readJson<never>(response);
      if (!body.ok) expect(body.error.code).toBe("BILLING_STATE_AMBIGUOUS");
    },
  );

  it("a stale malformed row next to a valid active row still fails closed — never silently allowed and never silently ignored beside the valid one", async () => {
    const { userId, cookie } = await signUpTestUser("Guard Malformed Plus Valid");
    const bc = await seedBillingCustomer(userId);
    // The exact shape found live: an old row missing billingInterval/paddlePriceId.
    await seedSubscription(bc, {
      status: "active",
      planId: "solo",
      billingInterval: null,
      paddlePriceId: null,
    });
    await seedSubscription(bc, { status: "active", billingInterval: "month" });

    const response = await postCheckout(cookie);
    expect(response.status).toBe(409);
    const body = await readJson<never>(response);
    if (!body.ok) expect(body.error.code).toBe("BILLING_STATE_AMBIGUOUS");
  });

  it("row insertion order never changes the outcome — the malformed row first vs. last gives the same result", async () => {
    const first = await signUpTestUser("Guard Order A");
    const bcA = await seedBillingCustomer(first.userId);
    await seedSubscription(bcA, {
      status: "active",
      billingInterval: null,
      paddlePriceId: null,
    });
    await seedSubscription(bcA, { status: "active", billingInterval: "month" });

    const second = await signUpTestUser("Guard Order B");
    const bcB = await seedBillingCustomer(second.userId);
    await seedSubscription(bcB, { status: "active", billingInterval: "month" });
    await seedSubscription(bcB, {
      status: "active",
      billingInterval: null,
      paddlePriceId: null,
    });

    const responseA = await postCheckout(first.cookie);
    const responseB = await postCheckout(second.cookie);
    expect(responseA.status).toBe(responseB.status);
    expect(responseA.status).toBe(409);
  });

  it("plan-change preview also refuses with the ambiguous error, not the generic 'no subscription' message", async () => {
    const { userId, cookie } = await signUpTestUser("Guard Ambiguous Plan Change");
    const bc = await seedBillingCustomer(userId);
    await seedSubscription(bc, { status: "active", cancelAtPeriodEnd: false });
    await seedSubscription(bc, { status: "trialing" });

    const response = await postPlanChangePreview(cookie);
    expect(response.status).toBe(409);
    const body = await readJson<never>(response);
    if (!body.ok) expect(body.error.code).toBe("BILLING_STATE_AMBIGUOUS");
  });
});
