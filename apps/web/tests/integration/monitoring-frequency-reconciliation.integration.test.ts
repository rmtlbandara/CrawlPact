import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { createD1TestHarness } from "./d1-harness";
import { createFakeR2Bucket } from "./fake-r2-bucket";
import { createVirtualCredential, simulateRegistration } from "./virtual-authenticator";
import { cookieFromResponse, ctx, jsonRequest, readJson } from "./test-helpers";

/**
 * Found live in Production (Phase 3, 2026-09-22): a domain's `monitoring_frequency` is stamped
 * once — at creation, or whenever a user manually toggles monitoring on (`setDomainMonitoring`)
 * — and nothing re-derives it when the owner's *plan itself* changes. The owner's Agency domains
 * (entitled `weekly`) were still stamped `monthly` from when they were created back on Solo. This
 * exercises the fix (`reconcileMonitoringForPlanChange` in lib/domains.ts, called from the
 * billing webhook handler, the only place `users.plan_id` changes) against a real D1 database and
 * a real signed HMAC webhook delivery — mirroring billing-webhook.integration.test.ts's approach.
 */

const WEBHOOK_SECRET = "integration_test_secret_for_monitoring_reconciliation";
const RP_ID = "localhost";
const ORIGIN = "http://localhost:4321";

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const registerBegin = (await import("../../src/pages/api/auth/register/begin")).POST;
const registerFinish = (await import("../../src/pages/api/auth/register/finish")).POST;
const webhookRoute = (await import("../../src/pages/api/billing/webhook")).POST;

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

function subscriptionPayload(fields: {
  subscriptionId: string;
  eventId: string;
  eventType: string;
  occurredAt: string;
  status: string;
  priceId: string;
  userId: string;
}) {
  return {
    event_id: fields.eventId,
    event_type: fields.eventType,
    occurred_at: fields.occurredAt,
    data: {
      id: fields.subscriptionId,
      customer_id: `ctm_${fields.subscriptionId}`,
      status: fields.status,
      items: [{ price: { id: fields.priceId } }],
      current_billing_period: null,
      scheduled_change: null,
      custom_data: { userId: fields.userId },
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

async function insertDomain(
  db: Database,
  userId: string,
  fields: {
    id: string;
    origin: string;
    monitoringState: "active" | "paused";
    monitoringFrequency: "none" | "monthly" | "weekly";
    lastScanId?: string | null;
    lastScanAt?: string | null;
  },
): Promise<void> {
  const now = new Date().toISOString();
  await db.insert(schema.domains).values({
    id: fields.id,
    ownerUserId: userId,
    displayName: fields.origin,
    canonicalOrigin: fields.origin,
    originalInput: fields.origin,
    preset: "maximum_ai_visibility",
    monitoringState: fields.monitoringState,
    monitoringFrequency: fields.monitoringFrequency,
    lastScanId: fields.lastScanId ?? null,
    lastScanAt: fields.lastScanAt ?? null,
    consecutiveFailureCount: 0,
    createdAt: now,
    updatedAt: now,
  });
}

async function getDomain(db: Database, id: string) {
  const [row] = await db.select().from(schema.domains).where(eq(schema.domains.id, id)).limit(1);
  return row!;
}

describe("Domain monitoring frequency reconciliation on plan change", () => {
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

  it("re-derives an active domain's frequency when the owner upgrades to a plan with a shorter cadence", async () => {
    const userId = await signUpTestUser("Reconcile Upgrade");
    const domainId = crypto.randomUUID();
    // Simulates a domain created (or last toggled active) back when this account was on Solo
    // (monthly) — the exact stale shape found live on the owner's Agency domains.
    await insertDomain(db, userId, {
      id: domainId,
      origin: "https://upgrade-reconcile.example",
      monitoringState: "active",
      monitoringFrequency: "monthly",
      lastScanId: "scan_1",
      lastScanAt: "2026-01-01T00:00:00.000Z",
    });

    const response = await postWebhook(
      subscriptionPayload({
        subscriptionId: "sub_upgrade_reconcile",
        eventId: "evt_upgrade_reconcile",
        eventType: "subscription.created",
        occurredAt: "2026-02-01T00:00:00.000000Z",
        status: "active",
        priceId: "pri_test_agency_month", // agency = weekly
        userId,
      }),
    );
    expect(response.status).toBe(200);

    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
    expect(user!.planId).toBe("agency");

    const domain = await getDomain(db, domainId);
    expect(domain.monitoringState).toBe("active");
    expect(domain.monitoringFrequency).toBe("weekly");
    // Re-derived from the last scan, not left null or recomputed from "now".
    expect(domain.nextScanAt).toBe(
      new Date(
        new Date("2026-01-01T00:00:00.000Z").getTime() + 7 * 24 * 60 * 60 * 1000,
      ).toISOString(),
    );

    const events = await db
      .select()
      .from(schema.productEvents)
      .where(
        and(
          eq(schema.productEvents.userId, userId),
          eq(schema.productEvents.eventName, "domain_monitoring_reconciled"),
        ),
      );
    expect(events).toHaveLength(1);
    const properties = JSON.parse(events[0]!.properties ?? "{}") as Record<string, unknown>;
    expect(properties).toMatchObject({
      planId: "agency",
      frequencyChangedCount: 1,
      pausedCount: 0,
    });
  });

  it("re-derives an active domain that has never completed a baseline with a null next-scan (picked up immediately)", async () => {
    const userId = await signUpTestUser("Reconcile No Baseline");
    const domainId = crypto.randomUUID();
    await insertDomain(db, userId, {
      id: domainId,
      origin: "https://no-baseline-reconcile.example",
      monitoringState: "active",
      monitoringFrequency: "monthly",
      lastScanId: null,
      lastScanAt: null,
    });

    await postWebhook(
      subscriptionPayload({
        subscriptionId: "sub_no_baseline",
        eventId: "evt_no_baseline",
        eventType: "subscription.created",
        occurredAt: "2026-02-01T00:00:00.000000Z",
        status: "active",
        priceId: "pri_test_pro_month", // pro = weekly
        userId,
      }),
    );

    const domain = await getDomain(db, domainId);
    expect(domain.monitoringFrequency).toBe("weekly");
    expect(domain.nextScanAt).toBeNull();
  });

  it("pauses (never deletes or silently keeps scanning) an active domain when the owner downgrades to a plan with no monitoring", async () => {
    const userId = await signUpTestUser("Reconcile Downgrade");
    const domainId = crypto.randomUUID();
    await insertDomain(db, userId, {
      id: domainId,
      origin: "https://downgrade-reconcile.example",
      monitoringState: "active",
      monitoringFrequency: "weekly",
      lastScanId: "scan_1",
      lastScanAt: "2026-01-01T00:00:00.000Z",
    });

    // First put the user on a paid plan...
    await postWebhook(
      subscriptionPayload({
        subscriptionId: "sub_downgrade_reconcile",
        eventId: "evt_downgrade_grant",
        eventType: "subscription.created",
        occurredAt: "2026-02-01T00:00:00.000000Z",
        status: "active",
        priceId: "pri_test_pro_month",
        userId,
      }),
    );

    // ...then cancel it (the webhook's "no active entitlement" branch, which reverts plan_id to
    // "free" — free's monitoring_frequency is "none").
    const response = await postWebhook(
      subscriptionPayload({
        subscriptionId: "sub_downgrade_reconcile",
        eventId: "evt_downgrade_cancel",
        eventType: "subscription.updated",
        occurredAt: "2026-03-01T00:00:00.000000Z",
        status: "canceled",
        priceId: "pri_test_pro_month",
        userId,
      }),
    );
    expect(response.status).toBe(200);

    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
    expect(user!.planId).toBe("free");

    const domain = await getDomain(db, domainId);
    expect(domain.monitoringState).toBe("paused");
    // Pausing never overwrites entitlement-derived fields it can't currently grant — mirrors
    // setDomainMonitoring's manual-pause behaviour. It's inert while paused either way.
    expect(domain.monitoringFrequency).toBe("weekly");

    const events = await db
      .select()
      .from(schema.productEvents)
      .where(
        and(
          eq(schema.productEvents.userId, userId),
          eq(schema.productEvents.eventName, "domain_monitoring_reconciled"),
        ),
      );
    // One reconciliation from the initial grant (no active domain to touch yet — domain
    // didn't exist under this user's paid plan window in a way that changes anything) is not
    // expected; only the downgrade should have produced a change here since the domain was
    // already on the correct "weekly" frequency for the "pro" plan granted just before.
    expect(events).toHaveLength(1);
    const properties = JSON.parse(events[0]!.properties ?? "{}") as Record<string, unknown>;
    expect(properties).toMatchObject({ planId: "free", pausedCount: 1, frequencyChangedCount: 0 });
  });

  it("leaves a paused domain untouched by a plan change — nothing to fix until it's turned back on", async () => {
    const userId = await signUpTestUser("Reconcile Paused Untouched");
    const domainId = crypto.randomUUID();
    await insertDomain(db, userId, {
      id: domainId,
      origin: "https://paused-untouched.example",
      monitoringState: "paused",
      monitoringFrequency: "monthly",
      lastScanId: "scan_1",
      lastScanAt: "2026-01-01T00:00:00.000Z",
    });

    await postWebhook(
      subscriptionPayload({
        subscriptionId: "sub_paused_untouched",
        eventId: "evt_paused_untouched",
        eventType: "subscription.created",
        occurredAt: "2026-02-01T00:00:00.000000Z",
        status: "active",
        priceId: "pri_test_agency_month",
        userId,
      }),
    );

    const domain = await getDomain(db, domainId);
    // Untouched — a paused domain has no operational effect and setDomainMonitoring re-derives
    // its frequency fresh whenever it's actually turned back on.
    expect(domain.monitoringState).toBe("paused");
    expect(domain.monitoringFrequency).toBe("monthly");

    const events = await db
      .select()
      .from(schema.productEvents)
      .where(
        and(
          eq(schema.productEvents.userId, userId),
          eq(schema.productEvents.eventName, "domain_monitoring_reconciled"),
        ),
      );
    expect(events).toHaveLength(0);
  });

  it("does nothing (and emits no reconciliation event) when the domain is already on the new plan's frequency", async () => {
    const userId = await signUpTestUser("Reconcile Already Correct");
    const domainId = crypto.randomUUID();
    await insertDomain(db, userId, {
      id: domainId,
      origin: "https://already-correct.example",
      monitoringState: "active",
      monitoringFrequency: "weekly",
      lastScanId: "scan_1",
      lastScanAt: "2026-01-01T00:00:00.000Z",
    });
    const before = await getDomain(db, domainId);

    await postWebhook(
      subscriptionPayload({
        subscriptionId: "sub_already_correct",
        eventId: "evt_already_correct",
        eventType: "subscription.created",
        occurredAt: "2026-02-01T00:00:00.000000Z",
        status: "active",
        priceId: "pri_test_pro_month", // pro = weekly, already matches
        userId,
      }),
    );

    const after = await getDomain(db, domainId);
    expect(after.monitoringFrequency).toBe("weekly");
    expect(after.nextScanAt).toBe(before.nextScanAt);
    expect(after.updatedAt).toBe(before.updatedAt);

    const events = await db
      .select()
      .from(schema.productEvents)
      .where(
        and(
          eq(schema.productEvents.userId, userId),
          eq(schema.productEvents.eventName, "domain_monitoring_reconciled"),
        ),
      );
    expect(events).toHaveLength(0);
  });

  it("only reconciles the account's own domains, never another user's", async () => {
    const userA = await signUpTestUser("Reconcile Isolation A");
    const userB = await signUpTestUser("Reconcile Isolation B");
    const domainB = crypto.randomUUID();
    await insertDomain(db, userB, {
      id: domainB,
      origin: "https://other-user-untouched.example",
      monitoringState: "active",
      monitoringFrequency: "monthly",
      lastScanId: "scan_1",
      lastScanAt: "2026-01-01T00:00:00.000Z",
    });

    await postWebhook(
      subscriptionPayload({
        subscriptionId: "sub_isolation_a",
        eventId: "evt_isolation_a",
        eventType: "subscription.created",
        occurredAt: "2026-02-01T00:00:00.000000Z",
        status: "active",
        priceId: "pri_test_agency_month",
        userId: userA,
      }),
    );

    const untouched = await getDomain(db, domainB);
    expect(untouched.monitoringFrequency).toBe("monthly");
  });
});
