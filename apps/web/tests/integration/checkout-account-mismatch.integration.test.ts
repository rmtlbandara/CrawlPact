import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { D1Database } from "@cloudflare/workers-types";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { createD1TestHarness } from "./d1-harness";
import { createFakeR2Bucket } from "./fake-r2-bucket";
import { ctx, readJson } from "./test-helpers";

/**
 * 2026-12-14 duplicate Agency subscription reconciliation. Paddle reuses an existing customer when
 * the email typed into checkout already belongs to one. On 2026-09-11 and again on 2026-12-10 a
 * checkout opened by one CrawlPact account (custom_data.userId = B) arrived on the Paddle customer
 * owned by another account (A). The webhook processor resolved the billing customer by Paddle
 * customer id alone, so B's new subscription — and its plan — silently landed on A, B received
 * nothing, and A briefly held two active Agency subscriptions (the ambiguous-state fail-safe
 * fired). This proves the correction against a real D1 database and the real webhook route:
 * a *new* cross-account subscription is held for manual reconciliation (no row, no entitlement for
 * either account, a critical operational alert), while a subscription already recorded locally —
 * like the owner's live one — keeps processing exactly as before.
 */

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const webhookRoute = (await import("../../src/pages/api/billing/webhook")).POST;
const { computeAlertCandidates } = await import("../../src/lib/admin/operational-alerts");

const WEBHOOK_SECRET = "integration_test_secret_for_checkout_account_mismatch";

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

async function postWebhook(payload: unknown): Promise<{ status: number; outcome?: string }> {
  const body = JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000);
  const request = new Request("http://localhost:4321/api/billing/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Paddle-Signature": await signBody(body, ts) },
    body,
  });
  const response = await webhookRoute(ctx(request));
  const json = await readJson<{ outcome: string }>(response);
  return { status: response.status, outcome: json.ok ? json.data.outcome : undefined };
}

function subscriptionEvent(fields: {
  eventId: string;
  eventType: string;
  occurredAt: string;
  paddleSubscriptionId: string;
  paddleCustomerId: string;
  checkoutUserId: string;
  status?: string;
}) {
  return {
    event_id: fields.eventId,
    event_type: fields.eventType,
    occurred_at: fields.occurredAt,
    data: {
      id: fields.paddleSubscriptionId,
      customer_id: fields.paddleCustomerId,
      status: fields.status ?? "active",
      items: [{ price: { id: "pri_test_agency_month" } }],
      current_billing_period: {
        starts_at: fields.occurredAt,
        ends_at: "2027-01-10T03:43:13.527378Z",
      },
      scheduled_change: null,
      custom_data: { userId: fields.checkoutUserId },
    },
  };
}

describe("Cross-account checkout attribution (real D1)", () => {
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
      PUBLIC_SITE_URL: "http://localhost:4321",
      SESSION_SIGNING_SECRET: "integration-test-secret-value-long-enough",
      ABUSE_MONITORING_SECRET: "integration-test-abuse-secret-value-long-enough",
      WEBAUTHN_RP_ID: "localhost",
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

  async function insertUser(name: string): Promise<string> {
    seq += 1;
    const id = `usr_mismatch_${seq}`;
    const now = new Date().toISOString();
    await db.insert(schema.users).values({
      id,
      displayName: name,
      status: "active",
      planId: "free",
      isAdmin: false,
      createdAt: now,
      updatedAt: now,
    });
    return id;
  }

  async function insertBillingCustomer(userId: string): Promise<string> {
    seq += 1;
    const now = new Date().toISOString();
    await db.insert(schema.billingCustomers).values({
      id: `bc_mismatch_${seq}`,
      userId,
      paddleCustomerId: `ctm_mismatch_${seq}`,
      createdAt: now,
      updatedAt: now,
    });
    return `ctm_mismatch_${seq}`;
  }

  async function planOf(userId: string) {
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
    return row?.planId;
  }

  async function subscriptionRow(paddleSubscriptionId: string) {
    const [row] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.paddleSubscriptionId, paddleSubscriptionId));
    return row;
  }

  it("holds a new subscription whose checkout account differs from the Paddle customer's account", async () => {
    const owner = await insertUser("Customer owner A");
    const payer = await insertUser("Checkout account B");
    const ctm = await insertBillingCustomer(owner);

    for (const [i, eventType] of ["subscription.created", "subscription.activated"].entries()) {
      const result = await postWebhook(
        subscriptionEvent({
          eventId: `evt_mismatch_new_${i}`,
          eventType,
          occurredAt: `2026-12-10T03:43:1${4 + i}.000000Z`,
          paddleSubscriptionId: "sub_mismatch_new",
          paddleCustomerId: ctm,
          checkoutUserId: payer,
        }),
      );
      // Paddle must never retry this (retrying cannot fix it), so the route still answers 200.
      expect(result.status).toBe(200);
      expect(result.outcome).toBe("held_checkout_account_mismatch");
    }

    expect(await subscriptionRow("sub_mismatch_new")).toBeUndefined();
    expect(await planOf(owner)).toBe("free");
    expect(await planOf(payer)).toBe("free");

    const held = await db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.paddleEventId, "evt_mismatch_new_1"));
    expect(held[0]?.status).toBe("permanently_failed");
    expect(held[0]?.error).toMatch(/^checkout_account_mismatch:/);

    // A replay is an idempotent no-op, not a second hold.
    const replay = await postWebhook(
      subscriptionEvent({
        eventId: "evt_mismatch_new_1",
        eventType: "subscription.activated",
        occurredAt: "2026-12-10T03:43:15.000000Z",
        paddleSubscriptionId: "sub_mismatch_new",
        paddleCustomerId: ctm,
        checkoutUserId: payer,
      }),
    );
    expect(replay.outcome).toBe("duplicate");

    const alerts = await computeAlertCandidates(db, rawDb, createFakeR2Bucket());
    const alert = alerts.find((a) => a.alertKey === "billing.checkout_account_mismatch");
    expect(alert?.severity).toBe("critical");
    expect(alert?.detail).toMatch(/^2 subscription webhook event\(s\) were held/);
  });

  it("still applies a new subscription when the checkout account owns the Paddle customer", async () => {
    const owner = await insertUser("Returning customer");
    const ctm = await insertBillingCustomer(owner);

    const result = await postWebhook(
      subscriptionEvent({
        eventId: "evt_mismatch_same_account",
        eventType: "subscription.activated",
        occurredAt: "2026-12-10T04:00:00.000000Z",
        paddleSubscriptionId: "sub_mismatch_same_account",
        paddleCustomerId: ctm,
        checkoutUserId: owner,
      }),
    );
    expect(result.outcome).toBe("processed");
    expect((await subscriptionRow("sub_mismatch_same_account"))?.status).toBe("active");
    expect(await planOf(owner)).toBe("agency");
  });

  it("keeps processing a subscription that is already recorded locally, whatever its custom_data says", async () => {
    // The owner's live Agency subscription (recorded 2026-12-10, before this correction) carries
    // another account's userId in custom_data. Its renewals and changes must keep applying.
    const owner = await insertUser("Existing subscriber");
    const otherAccount = await insertUser("Account that opened the checkout");
    const ctm = await insertBillingCustomer(owner);
    const now = new Date().toISOString();
    const [bc] = await db
      .select()
      .from(schema.billingCustomers)
      .where(eq(schema.billingCustomers.paddleCustomerId, ctm));
    await db.insert(schema.subscriptions).values({
      id: "sub_row_existing_mismatch",
      billingCustomerId: bc!.id,
      paddleSubscriptionId: "sub_mismatch_existing",
      planId: "agency",
      status: "active",
      currentPeriodEnd: "2027-01-10T03:43:13.527378Z",
      paddlePriceId: "pri_test_agency_month",
      billingInterval: "month",
      cancelAtPeriodEnd: false,
      lastAppliedOccurredAt: "2026-12-10T03:43:14.156836Z",
      createdAt: now,
      updatedAt: now,
    });
    await db.update(schema.users).set({ planId: "agency" }).where(eq(schema.users.id, owner));

    const result = await postWebhook(
      subscriptionEvent({
        eventId: "evt_mismatch_existing_cancel",
        eventType: "subscription.updated",
        occurredAt: "2027-01-10T03:43:14.000000Z",
        paddleSubscriptionId: "sub_mismatch_existing",
        paddleCustomerId: ctm,
        checkoutUserId: otherAccount,
        status: "canceled",
      }),
    );
    expect(result.outcome).toBe("processed");
    expect((await subscriptionRow("sub_mismatch_existing"))?.status).toBe("cancelled");
    expect(await planOf(owner)).toBe("free");
    expect(await planOf(otherAccount)).toBe("free");
  });
});
