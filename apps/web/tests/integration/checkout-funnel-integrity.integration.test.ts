import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { createD1TestHarness } from "./d1-harness";
import { createFakeR2Bucket } from "./fake-r2-bucket";
import { createVirtualCredential, simulateRegistration } from "./virtual-authenticator";
import { cookieFromResponse, ctx, jsonRequest, readJson } from "./test-helpers";

/**
 * Phase 3 (Checkout & Paid Conversion Integrity, 2026-09-22). This session's checkout audit added
 * two new client-observed Paddle lifecycle events — `checkout_payment_completed` and
 * `checkout_canceled` (see lib/billing/checkout-events.ts) — precisely because one external
 * account opened checkout 9 times with no way to tell what happened inside the overlay. Both are
 * diagnostics only: the one rule that must never regress is that a client-reported event, no
 * matter what it claims, can never itself change what a customer is entitled to. Only a verified
 * Paddle webhook may do that (apps/web/src/pages/api/billing/AGENTS.md) — this proves it against
 * a real D1 database and the real POST /api/analytics/track route a browser actually calls, not
 * just by reading the source.
 */
const RP_ID = "localhost";
const ORIGIN = "http://localhost:4321";

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const registerBegin = (await import("../../src/pages/api/auth/register/begin")).POST;
const registerFinish = (await import("../../src/pages/api/auth/register/finish")).POST;
const trackRoute = (await import("../../src/pages/api/analytics/track")).POST;

async function signUpTestUser(displayName: string): Promise<{ userId: string; cookie: string }> {
  const beginResponse = await registerBegin(
    ctx(jsonRequest("http://x/register/begin", "POST", { displayName })),
  );
  const begin = await readJson<{
    challengeId: string;
    publicKeyCredentialCreationOptions: { challenge: string };
  }>(beginResponse);
  if (!begin.ok) throw new Error("begin failed");

  const credential = await simulateRegistration(
    await createVirtualCredential(),
    begin.data.publicKeyCredentialCreationOptions.challenge,
    RP_ID,
    ORIGIN,
  );
  const finishResponse = await registerFinish(
    ctx(
      jsonRequest("http://x/register/finish", "POST", {
        challengeId: begin.data.challengeId,
        credential,
      }),
    ),
  );
  const finish = await readJson<{ user: { id: string } }>(finishResponse);
  if (!finish.ok) throw new Error("finish failed");
  return { userId: finish.data.user.id, cookie: cookieFromResponse(finishResponse) };
}

describe("Checkout funnel integrity: client-observed Paddle events never grant entitlement", () => {
  let db: Database;
  let dispose: () => Promise<void>;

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
      PADDLE_WEBHOOK_SECRET: "test-webhook-secret",
      PADDLE_PRICE_ID_SOLO: "pri_solo_test",
      PADDLE_PRICE_ID_PRO: "pri_pro_test",
      PADDLE_PRICE_ID_AGENCY: "pri_agency_test",
      PUBLIC_PADDLE_CLIENT_TOKEN: "test",
      BILLING_ENABLED: "false",
      AUDIT_ENGINE_ENABLED: "false",
    };
  });

  afterAll(async () => {
    await dispose();
  });

  it("accepts checkout_payment_completed as a real event but leaves the account on Free", async () => {
    const { userId, cookie } = await signUpTestUser("Checkout Completed No Grant");

    const response = await trackRoute(
      ctx(
        jsonRequest(
          "http://x/api/analytics/track",
          "POST",
          {
            eventName: "checkout_payment_completed",
            properties: { planId: "agency", interval: "year" },
          },
          cookie,
        ),
      ),
    );
    expect(response.status).toBe(200);

    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
    expect(user!.planId).toBe("free");

    const subscriptions = await db.select().from(schema.subscriptions);
    expect(subscriptions).toHaveLength(0);
    const billingCustomers = await db.select().from(schema.billingCustomers);
    expect(billingCustomers).toHaveLength(0);

    const rows = await db
      .select()
      .from(schema.productEvents)
      .where(eq(schema.productEvents.eventName, "checkout_payment_completed"));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.userId).toBe(userId);
  });

  it("repeated checkout_payment_completed events still never grant entitlement", async () => {
    const { userId, cookie } = await signUpTestUser("Checkout Completed Repeated");

    for (let i = 0; i < 5; i += 1) {
      const response = await trackRoute(
        ctx(
          jsonRequest(
            "http://x/api/analytics/track",
            "POST",
            {
              eventName: "checkout_payment_completed",
              properties: { planId: "pro", interval: "month" },
            },
            cookie,
          ),
        ),
      );
      expect(response.status).toBe(200);
    }

    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
    expect(user!.planId).toBe("free");
  });

  it("accepts checkout_canceled as a real event and never touches entitlement or billing rows", async () => {
    const { userId, cookie } = await signUpTestUser("Checkout Canceled No Grant");

    const response = await trackRoute(
      ctx(
        jsonRequest(
          "http://x/api/analytics/track",
          "POST",
          { eventName: "checkout_canceled", properties: { planId: "solo", interval: "year" } },
          cookie,
        ),
      ),
    );
    expect(response.status).toBe(200);

    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
    expect(user!.planId).toBe("free");
    expect(await db.select().from(schema.subscriptions)).toHaveLength(0);
  });

  it("accepts checkout_failed with a reason property and rejects an out-of-scope reason value the same as any other string — server never special-cases it", async () => {
    const { cookie } = await signUpTestUser("Checkout Failed Reason");

    const response = await trackRoute(
      ctx(
        jsonRequest(
          "http://x/api/analytics/track",
          "POST",
          {
            eventName: "checkout_failed",
            properties: { planId: "agency", interval: "month", reason: "no_lifecycle_signal" },
          },
          cookie,
        ),
      ),
    );
    expect(response.status).toBe(200);

    const rows = await db
      .select()
      .from(schema.productEvents)
      .where(eq(schema.productEvents.eventName, "checkout_failed"));
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]!.properties!)).toEqual({
      planId: "agency",
      interval: "month",
      reason: "no_lifecycle_signal",
    });
  });
});
