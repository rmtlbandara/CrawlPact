import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { createD1TestHarness } from "./d1-harness";
import { NAMED_RATE_LIMIT_SCOPES } from "../../src/lib/auth/rate-limit";
import { createFakeR2Bucket } from "./fake-r2-bucket";
import { ctx, jsonRequest, readJson } from "./test-helpers";

/**
 * Verifies the two abuse-prevention controls added to /api/audit in Step
 * 19 (SRS §28.8 / docs/security/SSRF_SECURITY_MODEL.md's "Abuse rate
 * limiting and target blocklist" section): the admin target blocklist and
 * the per-IP anonymous daily audit limit. Both checks run *before* any
 * network fetch is attempted, so this test needs at most one real request
 * to a live domain (respectful of Part 2's "test real domains
 * respectfully" rule) — the blocklist case makes zero.
 */

const ORIGIN = "http://localhost:4321";

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const auditRoute = (await import("../../src/pages/api/audit/index")).POST;

describe("audit abuse prevention (real D1)", () => {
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
      WEBAUTHN_RP_ID: "localhost",
      GOOGLE_CLIENT_ID: "test-client-id.apps.googleusercontent.com",
      PADDLE_API_KEY: "test",
      PADDLE_ENVIRONMENT: "sandbox",
      PADDLE_WEBHOOK_SECRET: "test",
      PADDLE_PRICE_ID_SOLO: "test",
      PADDLE_PRICE_ID_PRO: "test",
      PADDLE_PRICE_ID_AGENCY: "test",
      PUBLIC_PADDLE_CLIENT_TOKEN: "test",
      BILLING_ENABLED: "false",
      AUDIT_ENGINE_ENABLED: "true",
    };

    const now = new Date().toISOString();
    await db.insert(schema.users).values({
      id: "usr_fixture_admin",
      displayName: "Fixture Admin",
      status: "active",
      planId: "free",
      isAdmin: true,
      createdAt: now,
      updatedAt: now,
    });
  });

  afterAll(async () => {
    await dispose();
  });

  it("rejects a blocklisted target without attempting any network fetch", async () => {
    await db.insert(schema.blockedTargets).values({
      id: crypto.randomUUID(),
      targetPattern: "blocked-by-admin.example",
      reason: "Test fixture",
      blockedByUserId: "usr_fixture_admin",
      createdAt: new Date().toISOString(),
    });

    const response = await auditRoute(
      ctx(jsonRequest("http://x/api/audit", "POST", { target: "blocked-by-admin.example" })),
    );
    const body = await readJson<{ status: string }>(response);
    if (body.ok) {
      // Every resource fetch was refused by the blocklist — this must
      // never be reported as a genuine "completed" audit.
      expect(body.data.status).not.toBe("completed");
      expect(body.data.status).not.toBe("completed_with_warnings");
    }

    const securityEvents = await db
      .select()
      .from(schema.securityEvents)
      .where(eq(schema.securityEvents.eventType, "unsafe_scan_attempt"));
    expect(securityEvents.length).toBeGreaterThan(0);
  });

  it("enforces the per-IP daily anonymous audit limit before touching the network", async () => {
    await db
      .update(schema.runtimeConfiguration)
      .set({ value: "1" })
      .where(eq(schema.runtimeConfiguration.key, "anonymous_audit_daily_limit"));

    const ipHeaders = { "CF-Connecting-IP": "198.51.100.42" };

    const first = await auditRoute(
      ctx(
        new Request("http://localhost:4321/api/audit", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...ipHeaders },
          body: JSON.stringify({ target: "example.com" }),
        }),
      ),
    );
    // First request consumes the only slot — allowed through to a real (single) scan attempt.
    expect(first.status).not.toBe(429);

    const second = await auditRoute(
      ctx(
        new Request("http://localhost:4321/api/audit", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...ipHeaders },
          body: JSON.stringify({ target: "example.com" }),
        }),
      ),
    );
    expect(second.status).toBe(429);
    const body = await readJson(second);
    if (!body.ok) expect(body.error.code).toBe("RATE_LIMITED");
  }, 30_000);

  it("does not count RUM beacons or other scoped rate-limit events toward the audit limit", async () => {
    await db
      .update(schema.runtimeConfiguration)
      .set({ value: "2" })
      .where(eq(schema.runtimeConfiguration.key, "anonymous_audit_daily_limit"));
    const ip = "198.51.100.77";
    const request = () =>
      auditRoute(
        ctx(
          new Request("http://localhost:4321/api/audit", {
            method: "POST",
            headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
            body: JSON.stringify({ target: "scoped-events.example" }),
          }),
        ),
      );
    // One audit records this IP's hash; reuse it to add 25 events from the other scopes, as a
    // visitor browsing ~25 pages (RUM) plus other actions would.
    expect((await request()).status).not.toBe(429);
    const [own] = await db
      .select({ ipHash: schema.securityEvents.ipHash })
      .from(schema.securityEvents)
      .where(eq(schema.securityEvents.target, "https://scoped-events.example"))
      .limit(1);
    const now = new Date().toISOString();
    for (let i = 0; i < 25; i++) {
      await db.insert(schema.securityEvents).values({
        eventType: "rate_limit",
        ipHash: own!.ipHash,
        target: NAMED_RATE_LIMIT_SCOPES[i % NAMED_RATE_LIMIT_SCOPES.length],
        createdAt: now,
      });
    }
    // Second audit: still within the limit of 2 — the 25 scoped events are not audits.
    expect((await request()).status).not.toBe(429);
    // Third: the limit applies to audits themselves.
    expect((await request()).status).toBe(429);
  }, 60_000);

  it("records a target-abuse observation (opaque HMACs only) for an allowed request, not the rejected one", async () => {
    await db
      .update(schema.runtimeConfiguration)
      .set({ value: "100" })
      .where(eq(schema.runtimeConfiguration.key, "anonymous_audit_daily_limit"));

    const before = await db.select().from(schema.targetAbuseObservations);

    await auditRoute(
      ctx(
        new Request("http://localhost:4321/api/audit", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9" },
          body: JSON.stringify({ target: "example.com" }),
        }),
      ),
    );

    const after = await db.select().from(schema.targetAbuseObservations);
    expect(after.length).toBe(before.length + 1);
    const newRow = after[after.length - 1];
    if (!newRow) throw new Error("expected a new target_abuse_observations row");
    // Never a raw IP or raw domain — both must be opaque HMAC output.
    expect(newRow.targetKey).not.toContain("example.com");
    expect(newRow.callerKey).not.toContain("203.0.113.9");
    expect(newRow.targetKey.length).toBeGreaterThan(20);
    expect(newRow.callerKey.length).toBeGreaterThan(20);
  }, 30_000);
});
