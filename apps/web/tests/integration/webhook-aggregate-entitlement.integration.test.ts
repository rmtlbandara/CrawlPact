import { applyDelivery, issueClaim, redeem } from "../../src/lib/billing/appsumo";
import { getPlan } from "../../src/lib/plan";
import { runDataRetentionPurge } from "../../src/lib/data-retention";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { D1Database } from "@cloudflare/workers-types";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { createD1TestHarness } from "./d1-harness";
import { createFakeR2Bucket } from "./fake-r2-bucket";
import { createVirtualCredential, simulateRegistration } from "./virtual-authenticator";
import { cookieFromResponse, ctx, jsonRequest, readJson } from "./test-helpers";

/**
 * Second, more serious defect found on review of the split-brain checkout fix (Phase 3,
 * 2026-09-22): `applyPlanFromStatus` (webhook-processor.ts) used to set `users.plan_id` from the
 * *single* subscription event just applied — a cancellation for one row unconditionally set the
 * whole account to Free, with no check for whether another subscription was still genuinely
 * active. With the owner's own two duplicate Agency subscriptions live in Production, cancelling
 * either one in Paddle would have incorrectly downgraded the account to Free and reconciled every
 * monitored domain down to the Free (no monitoring) cadence, even though the other Agency
 * subscription remains active throughout. This exercises the fix
 * (`reconcileEntitlementFromAggregateState`, deriving entitlement from
 * `resolveCanonicalBillingState` computed fresh after each row update, never from one event in
 * isolation) against a real D1 database and the real webhook route.
 */
const RP_ID = "localhost";
const ORIGIN = "http://localhost:4321";

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const registerBegin = (await import("../../src/pages/api/auth/register/begin")).POST;
const registerFinish = (await import("../../src/pages/api/auth/register/finish")).POST;
const webhookRoute = (await import("../../src/pages/api/billing/webhook")).POST;
const { computeAlertCandidates } = await import("../../src/lib/admin/operational-alerts");

const WEBHOOK_SECRET = "integration_test_secret_for_aggregate_entitlement";

async function signBody(body: string, ts: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signatureBytes = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${ts}:${body}`),
  );
  const hex = Array.from(new Uint8Array(signatureBytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return `ts=${ts};h1=${hex}`;
}

async function postWebhook(payload: unknown): Promise<Response> {
  const body = JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000);
  const request = new Request("http://localhost:4321/api/billing/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Paddle-Signature": await signBody(body, ts) },
    body,
  });
  return webhookRoute(ctx(request));
}

function cancelPayload(fields: {
  eventId: string;
  paddleSubscriptionId: string;
  paddleCustomerId: string;
  occurredAt: string;
  status?: string;
}) {
  return {
    event_id: fields.eventId,
    event_type: "subscription.updated",
    occurred_at: fields.occurredAt,
    data: {
      id: fields.paddleSubscriptionId,
      customer_id: fields.paddleCustomerId,
      status: fields.status ?? "canceled",
      items: [],
      current_billing_period: null,
      scheduled_change: null,
      custom_data: null,
    },
  };
}

async function signUpTestUser(displayName: string): Promise<string> {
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
  cookieFromResponse(finishResponse);
  return finish.data.user.id;
}

describe("Webhook entitlement reconciliation uses aggregate billing state (real D1)", () => {
  let db: Database;
  let rawDb: D1Database;
  let dispose: () => Promise<void>;
  let seq = 0;

  beforeAll(async () => {
    const harness = await createD1TestHarness();
    dispose = harness.dispose;
    rawDb = harness.db as unknown as D1Database;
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
      PADDLE_WEBHOOK_SECRET: WEBHOOK_SECRET,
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

  async function setupCustomer(
    userId: string,
    planId: string,
  ): Promise<{ billingCustomerId: string; paddleCustomerId: string }> {
    seq += 1;
    const billingCustomerId = `bc_${seq}`;
    const paddleCustomerId = `ctm_${seq}`;
    const now = new Date().toISOString();
    await db.insert(schema.billingCustomers).values({
      id: billingCustomerId,
      userId,
      paddleCustomerId,
      createdAt: now,
      updatedAt: now,
    });
    await db
      .update(schema.users)
      .set({ planId: planId as never })
      .where(eq(schema.users.id, userId));
    return { billingCustomerId, paddleCustomerId };
  }

  async function seedSubscription(
    billingCustomerId: string,
    fields: Partial<typeof schema.subscriptions.$inferInsert> & { paddleSubscriptionId: string },
  ): Promise<void> {
    seq += 1;
    const now = new Date().toISOString();
    await db.insert(schema.subscriptions).values({
      id: `sub_${seq}`,
      billingCustomerId,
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

  async function seedDomain(userId: string, frequency: "monthly" | "weekly" | "none") {
    seq += 1;
    const now = new Date().toISOString();
    await db.insert(schema.domains).values({
      id: `dom_${seq}`,
      ownerUserId: userId,
      displayName: `aggregate-entitlement-${seq}.example`,
      canonicalOrigin: `https://aggregate-entitlement-${seq}.example`,
      originalInput: `aggregate-entitlement-${seq}.example`,
      preset: "maximum_ai_visibility",
      monitoringState: frequency === "none" ? "paused" : "active",
      monitoringFrequency: frequency,
      lastScanId: `scan_${seq}`,
      lastScanAt: "2026-09-01T00:00:00.000Z",
      consecutiveFailureCount: 0,
      createdAt: now,
      updatedAt: now,
    });
    return `dom_${seq}`;
  }

  async function getUser(userId: string) {
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
    return user!;
  }

  async function getDomain(domainId: string) {
    const [domain] = await db
      .select()
      .from(schema.domains)
      .where(eq(schema.domains.id, domainId))
      .limit(1);
    return domain!;
  }

  it("preserves a claimed lifetime tier and bounds scheduled origins after a Paddle cancellation", async () => {
    const user = await signUpTestUser("Lifetime and subscription fixture");
    const { billingCustomerId, paddleCustomerId } = await setupCustomer(user, "agency");
    await seedSubscription(billingCustomerId, { paddleSubscriptionId: "sub_lifetime_coexistence" });
    const first = await seedDomain(user, "weekly"),
      second = await seedDomain(user, "weekly");
    const key = crypto.randomUUID();
    await applyDelivery(
      mockEnv.DB,
      {
        event: "activate",
        license_key: key,
        tier: 1,
        event_timestamp: 1,
        created_at: 1,
        partner_plan_name: "Bound A",
      },
      JSON.stringify(["Bound A", "Bound B", "Bound C", "Bound D"]),
    );
    expect(await redeem(mockEnv.DB, user, await issueClaim(mockEnv.DB, key))).toBe(true);
    expect(
      (
        await postWebhook(
          cancelPayload({
            eventId: "evt_ltd_cancel",
            paddleSubscriptionId: "sub_lifetime_coexistence",
            paddleCustomerId,
            occurredAt: "2026-12-19T00:00:00Z",
          }),
        )
      ).ok,
    ).toBe(true);
    expect((await getUser(user)).planId).toBe("free");
    expect(await getPlan(db, "free", user)).toMatchObject({
      id: "as231510_1",
      savedDomainLimit: 1,
      monitoringFrequency: "monthly",
    });
    expect(
      [(await getDomain(first)).monitoringState, (await getDomain(second)).monitoringState].sort(),
    ).toEqual(["active", "paused"]);
  });
  it("keeps a separately funded Paddle subscription through an AppSumo refund and its retention grace period", async () => {
    const user = await signUpTestUser("Subscription survives lifetime refund fixture");
    const { billingCustomerId, paddleCustomerId } = await setupCustomer(user, "pro");
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_survives_appsumo_refund",
      planId: "pro",
      paddlePriceId: "pri_pro_test",
    });
    const first = await seedDomain(user, "weekly"),
      second = await seedDomain(user, "weekly");
    const paddleOnly = await getPlan(db, "pro", user);
    const states = async () => [
      (await getDomain(first)).monitoringState,
      (await getDomain(second)).monitoringState,
    ];
    const before = await states();
    const names = JSON.stringify(["Bound A", "Bound B", "Bound C", "Bound D"]);
    const key = crypto.randomUUID();
    const license = (event: "activate" | "deactivate", time: number) => ({
      event,
      license_key: key,
      tier: 4,
      event_timestamp: time,
      created_at: 1,
      partner_plan_name: "Bound D",
    });
    await applyDelivery(mockEnv.DB, license("activate", 1), names);
    expect(await redeem(mockEnv.DB, user, await issueClaim(mockEnv.DB, key))).toBe(true);
    expect((await getPlan(db, "pro", user)).id).toBe("as231510_4");

    await applyDelivery(mockEnv.DB, license("deactivate", 2), names);
    expect((await getUser(user)).planId).toBe("pro");
    expect(await getPlan(db, "pro", user)).toEqual(paddleOnly);
    expect(await states()).toEqual(before);

    // The refunded licence's history grace period ends without touching the paid source.
    await runDataRetentionPurge(db, new Date(Date.now() + 31 * 86400000));
    expect((await getUser(user)).planId).toBe("pro");
    expect(await getPlan(db, "pro", user)).toEqual(paddleOnly);

    // A later Paddle event for the same subscription still re-derives the paid plan.
    expect(
      (
        await postWebhook(
          cancelPayload({
            eventId: "evt_after_appsumo_refund",
            paddleSubscriptionId: "sub_survives_appsumo_refund",
            paddleCustomerId,
            occurredAt: "2026-12-22T00:00:00Z",
            status: "active",
          }),
        )
      ).ok,
    ).toBe(true);
    expect((await getUser(user)).planId).toBe("pro");
    expect(await states()).toEqual(before);
  });
  it("cancelling one of two active subscriptions never downgrades the account — the remaining one still controls entitlement", async () => {
    const userId = await signUpTestUser("Aggregate Two Active Cancel One");
    const { billingCustomerId, paddleCustomerId } = await setupCustomer(userId, "agency");
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_agg_a1",
      status: "active",
    });
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_agg_a2",
      status: "active",
    });

    const response = await postWebhook(
      cancelPayload({
        eventId: "evt_agg_cancel_1",
        paddleSubscriptionId: "sub_agg_a1",
        paddleCustomerId,
        occurredAt: "2026-09-22T10:00:00.000000Z",
      }),
    );
    expect(response.status).toBe(200);

    const [cancelled] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.paddleSubscriptionId, "sub_agg_a1"));
    expect(cancelled!.status).toBe("cancelled");

    const user = await getUser(userId);
    expect(user.planId).toBe("agency");
  });

  it("three active subscriptions, cancel one: two remain — ambiguous state preserved, entitlement not destroyed", async () => {
    const userId = await signUpTestUser("Aggregate Three Active Cancel One");
    const { billingCustomerId, paddleCustomerId } = await setupCustomer(userId, "agency");
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_agg_b1",
      status: "active",
    });
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_agg_b2",
      status: "active",
    });
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_agg_b3",
      status: "active",
    });

    const response = await postWebhook(
      cancelPayload({
        eventId: "evt_agg_cancel_2",
        paddleSubscriptionId: "sub_agg_b1",
        paddleCustomerId,
        occurredAt: "2026-09-22T10:05:00.000000Z",
      }),
    );
    expect(response.status).toBe(200);

    const user = await getUser(userId);
    expect(user.planId).toBe("agency");

    const remaining = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.billingCustomerId, billingCustomerId));
    const stillActive = remaining.filter((r) => r.status === "active");
    expect(stillActive).toHaveLength(2);
  });

  it("exactly one valid subscription remaining after the second duplicate is cancelled: canonical entitlement takes over, including a plan change and its monitoring cadence", async () => {
    const userId = await signUpTestUser("Aggregate Exactly One Remains");
    // Starts on Solo (monthly monitoring) with a mixed pair: one Solo sub (about to be cancelled)
    // and one Agency sub (the one that should end up controlling entitlement).
    const { billingCustomerId, paddleCustomerId } = await setupCustomer(userId, "solo");
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_agg_c1",
      status: "active",
      planId: "solo",
      billingInterval: "month",
    });
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_agg_c2",
      status: "active",
      planId: "agency",
      billingInterval: "month",
    });
    const domainId = await seedDomain(userId, "monthly");

    // Ambiguous in between (both still active) — entitlement must not move yet.
    const midUser = await getUser(userId);
    expect(midUser.planId).toBe("solo");

    const response = await postWebhook(
      cancelPayload({
        eventId: "evt_agg_cancel_3",
        paddleSubscriptionId: "sub_agg_c1",
        paddleCustomerId,
        occurredAt: "2026-09-22T10:10:00.000000Z",
      }),
    );
    expect(response.status).toBe(200);

    const user = await getUser(userId);
    expect(user.planId).toBe("agency");

    const domain = await getDomain(domainId);
    expect(domain.monitoringFrequency).toBe("weekly");
  });

  it("cancelling the final active subscription reverts the account to Free and reconciles monitoring accordingly", async () => {
    const userId = await signUpTestUser("Aggregate Final Cancel To Free");
    const { billingCustomerId, paddleCustomerId } = await setupCustomer(userId, "agency");
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_agg_d1",
      status: "active",
    });
    const domainId = await seedDomain(userId, "weekly");

    const response = await postWebhook(
      cancelPayload({
        eventId: "evt_agg_cancel_4",
        paddleSubscriptionId: "sub_agg_d1",
        paddleCustomerId,
        occurredAt: "2026-09-22T10:15:00.000000Z",
      }),
    );
    expect(response.status).toBe(200);

    const user = await getUser(userId);
    expect(user.planId).toBe("free");

    const domain = await getDomain(domainId);
    expect(domain.monitoringState).toBe("paused");
  });

  it("a lone past_due subscription preserves the current entitlement — the grace period behavior falls out of the aggregate rule with no special case needed", async () => {
    const userId = await signUpTestUser("Aggregate Past Due Grace");
    const { billingCustomerId, paddleCustomerId } = await setupCustomer(userId, "agency");
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_agg_e1",
      status: "active",
    });

    const response = await postWebhook(
      cancelPayload({
        eventId: "evt_agg_past_due",
        paddleSubscriptionId: "sub_agg_e1",
        paddleCustomerId,
        occurredAt: "2026-09-22T10:20:00.000000Z",
        status: "past_due",
      }),
    );
    expect(response.status).toBe(200);

    const user = await getUser(userId);
    expect(user.planId).toBe("agency");
  });

  it("an ambiguous billing state surfaces as a real operational alert candidate", async () => {
    const userId = await signUpTestUser("Aggregate Alert Surface");
    const { billingCustomerId } = await setupCustomer(userId, "agency");
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_agg_f1",
      status: "active",
    });
    await seedSubscription(billingCustomerId, {
      paddleSubscriptionId: "sub_agg_f2",
      status: "active",
    });

    const candidates = await computeAlertCandidates(db, rawDb, createFakeR2Bucket());
    const billingAlert = candidates.find(
      (c) => c.alertKey === "billing.ambiguous_subscription_state",
    );
    expect(billingAlert).toBeDefined();
    expect(billingAlert!.severity).toBe("critical");
    expect(billingAlert!.detail).toContain("ambiguous");
  });
});
