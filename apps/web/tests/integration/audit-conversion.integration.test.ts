import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { eq } from "drizzle-orm";
import { applyDelivery, issueClaim, redeem } from "../../src/lib/billing/appsumo";
import { countManualScansThisMonth } from "../../src/lib/domains";
import type { DnsResolver } from "@crawlpact/scanner";
import { createD1TestHarness } from "./d1-harness";
import { createFakeR2Bucket } from "./fake-r2-bucket";
import { createVirtualCredential, simulateRegistration } from "./virtual-authenticator";
import {
  cookieFromResponse,
  ctx,
  getRequest,
  jsonRequest,
  mutatingRequest,
  readJson,
} from "./test-helpers";

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const registerBegin = (await import("../../src/pages/api/auth/register/begin")).POST;
const registerFinish = (await import("../../src/pages/api/auth/register/finish")).POST;
const createContinuationRoute = (await import("../../src/pages/api/audit/[auditId]/continuation"))
  .POST;
const completeContinuationRoute = (
  await import("../../src/pages/api/audit/continuation/[continuationId]")
).POST;
const createDomainRoute = (await import("../../src/pages/api/domains/index")).POST;
const getDomainRoute = (await import("../../src/pages/api/domains/[domainId]/index")).GET;
const patchDomainRoute = (await import("../../src/pages/api/domains/[domainId]/index")).PATCH;
const deleteDomainRoute = (await import("../../src/pages/api/domains/[domainId]/index")).DELETE;
const { runMonitoringSweep } = await import("../../src/lib/monitoring");
const { resolveContinuationView } = await import("../../src/lib/audit-continuation");
const { getActiveRegistry } = await import("../../src/lib/registry-data");
const { runAudit } = await import("../../src/lib/run-audit");
const { persistScan } = await import("../../src/lib/persist-scan");

const RP_ID = "localhost";
const ORIGIN = "http://localhost:4321";

// Real DNS-over-HTTPS resolution needs outbound network this sandboxed test
// environment doesn't have — same fake resolver as
// audit-report-signals.integration.test.ts.
const publicResolver: DnsResolver = async () => ({ ok: true, addresses: ["93.184.216.34"] });

function robotsAllowAllFetch(): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/robots.txt")) {
      return new Response("User-agent: *\nAllow: /\n", { status: 200 });
    }
    if (url.endsWith("/sitemap.xml")) return new Response("", { status: 404 });
    return new Response("<html></html>", { status: 200 });
  }) as unknown as typeof fetch;
}

/**
 * Proves the Phase 5 conversion flow — creating and consuming an
 * `audit_continuations` record, adopting or rerunning the underlying scan,
 * saving the domain, and leaving monitoring paused until an explicit later
 * step — against a real D1 instance and the real HTTP route handlers, not
 * mocks. See docs/security/PHASE_05_AUDIT_CONVERSION_THREAT_REVIEW.md and
 * docs/product/ANONYMOUS_TO_AUTHENTICATED_BASELINE_POLICY.md for the design
 * this exercises.
 */
describe("anonymous audit continuation and account conversion (real D1)", () => {
  let dispose: () => Promise<void>;
  let db: Database;
  const originalFetch = globalThis.fetch;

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
      PADDLE_PRICE_ID_SOLO: "test",
      PADDLE_PRICE_ID_PRO: "test",
      PADDLE_PRICE_ID_AGENCY: "test",
      PUBLIC_PADDLE_CLIENT_TOKEN: "test",
      BILLING_ENABLED: "false",
      AUDIT_ENGINE_ENABLED: "false",
    };
  });

  afterAll(async () => {
    await dispose();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  async function signUpUser(displayName: string): Promise<{ cookie: string; userId: string }> {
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

  /** Seeds a real, fully-persisted anonymous scan — bypassing the disabled anonymous /api/audit
   * HTTP endpoint, exactly like audit-report-signals.integration.test.ts's runAndPersistScan. */
  async function seedAnonymousScan(
    target: string,
    overrides: { status?: "completed" | "target_unavailable" } = {},
  ): Promise<{ scanId: string; canonicalOrigin: string }> {
    globalThis.fetch = robotsAllowAllFetch();
    const registry = await getActiveRegistry(db);
    if (!registry) throw new Error("no active registry in test harness");

    const result = await runAudit(
      target,
      "maximum_ai_visibility",
      registry.crawlers,
      registry.rulesetVersionId,
      { resolver: publicResolver },
    );

    const scanId = crypto.randomUUID();
    await persistScan(
      db,
      {
        scanId,
        targetInput: target,
        preset: "maximum_ai_visibility",
        registryVersionId: registry.registryVersionId,
        rulesetVersionId: registry.rulesetVersionId,
      },
      result,
    );

    if (overrides.status) {
      await db
        .update(schema.scans)
        .set({ status: overrides.status })
        .where(eq(schema.scans.id, scanId));
    }

    const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId)).limit(1);
    return { scanId, canonicalOrigin: scan!.canonicalOrigin };
  }

  async function createContinuation(
    auditId: string,
    intendedAction: "save_and_monitor" | "save_only" = "save_and_monitor",
  ): Promise<{ continuationId: string; expiresAt: string }> {
    const response = await createContinuationRoute(
      ctx(jsonRequest(`http://x/audit/${auditId}/continuation`, "POST", { intendedAction }), {
        auditId,
      }),
    );
    expect(response.status).toBe(201);
    const body = await readJson<{ continuationId: string; expiresAt: string }>(response);
    if (!body.ok) throw new Error("continuation create failed");
    return body.data;
  }

  it("creates a continuation for a completed anonymous scan without requiring a session", async () => {
    const { scanId } = await seedAnonymousScan("https://conversion-one.example");
    const { continuationId, expiresAt } = await createContinuation(scanId);
    expect(continuationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("rejects creating a continuation for a scan that did not complete successfully", async () => {
    const { scanId } = await seedAnonymousScan("https://conversion-unavailable.example", {
      status: "target_unavailable",
    });
    const response = await createContinuationRoute(
      ctx(
        jsonRequest(`http://x/audit/${scanId}/continuation`, "POST", {
          intendedAction: "save_and_monitor",
        }),
        { auditId: scanId },
      ),
    );
    expect(response.status).toBe(400);
    const body = await readJson(response);
    if (!body.ok) expect(body.error.code).toBe("VALIDATION_FAILED");
  });

  it("returns AUDIT_NOT_FOUND for a continuation request against an unknown audit id", async () => {
    const response = await createContinuationRoute(
      ctx(
        jsonRequest("http://x/audit/does-not-exist/continuation", "POST", {
          intendedAction: "save_only",
        }),
        { auditId: "does-not-exist" },
      ),
    );
    expect(response.status).toBe(404);
  });

  it("requires a session to complete a continuation", async () => {
    const { scanId } = await seedAnonymousScan("https://conversion-noauth.example");
    const { continuationId } = await createContinuation(scanId);

    const response = await completeContinuationRoute(
      ctx(mutatingRequest(`http://x/audit/continuation/${continuationId}`, "POST"), {
        continuationId,
      }),
    );
    expect(response.status).toBe(401);
  });

  it("completes the full lifecycle: adopts the anonymous scan, saves the domain, leaves monitoring paused", async () => {
    const { scanId, canonicalOrigin } = await seedAnonymousScan("https://conversion-full.example");
    const { continuationId } = await createContinuation(scanId, "save_and_monitor");
    const { cookie } = await signUpUser("Full Flow User");

    const response = await completeContinuationRoute(
      ctx(mutatingRequest(`http://x/audit/continuation/${continuationId}`, "POST", cookie), {
        continuationId,
      }),
    );
    expect(response.status).toBe(200);
    const body = await readJson<{
      domainId: string;
      canonicalOrigin: string;
      baselineEstablished: boolean;
      baselineStrategy: "adopted" | "rerun" | null;
      monitoringEligible: boolean;
    }>(response);
    if (!body.ok) throw new Error("complete failed");
    expect(body.data.canonicalOrigin).toBe(canonicalOrigin);
    expect(body.data.baselineEstablished).toBe(true);
    expect(body.data.baselineStrategy).toBe("adopted");
    expect(body.data.monitoringEligible).toBe(false); // free plan: monitoringFrequency "none"

    const domainResponse = await getDomainRoute(
      ctx(getRequest(`http://x/domains/${body.data.domainId}`, cookie), {
        domainId: body.data.domainId,
      }),
    );
    const domain = await readJson<{
      monitoringState: string;
      lastScanAt: string | null;
      currentScore: number | null;
    }>(domainResponse);
    if (!domain.ok) throw new Error("get domain failed");
    expect(domain.data.monitoringState).toBe("paused");
    expect(domain.data.lastScanAt).not.toBeNull();

    const [domainRow] = await db
      .select()
      .from(schema.domains)
      .where(eq(schema.domains.id, body.data.domainId));
    expect(domainRow!.lastScanId).toBe(scanId);

    const [claimedScan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    expect(claimedScan!.domainId).toBe(body.data.domainId);
    expect(claimedScan!.triggeredBy).toBe("manual");
    expect(await countManualScansThisMonth(db, body.data.domainId)).toBe(1);
  });

  it("includes only the first saved baseline in lifetime rights before the monthly rescans", async () => {
    const { cookie, userId } = await signUpUser("Lifetime baseline fixture");
    await db.update(schema.users).set({ isInternalTest: true }).where(eq(schema.users.id, userId));
    const key = crypto.randomUUID();
    await applyDelivery(mockEnv.DB, {
      license_key: key,
      tier: 1,
      event: "activate",
      event_timestamp: 1,
      created_at: 1,
      test: true,
    });
    expect(await redeem(mockEnv.DB, userId, await issueClaim(mockEnv.DB, key))).toBe(true);
    for (const expectedStrategy of ["adopted", null]) {
      const { scanId } = await seedAnonymousScan("https://lifetime-baseline.example");
      const { continuationId } = await createContinuation(scanId, "save_and_monitor");
      const response = await completeContinuationRoute(
        ctx(mutatingRequest("http://x/audit/continuation", "POST", cookie), { continuationId }),
      );
      const body = await readJson<{ domainId: string; baselineStrategy: string | null }>(response);
      if (!body.ok) throw new Error("Expected an owned baseline");
      expect(body.data.baselineStrategy).toBe(expectedStrategy);
      expect(await countManualScansThisMonth(db, body.data.domainId)).toBe(0);
    }
  });

  it("rejects an expired continuation with AUDIT_CONTINUATION_INVALID", async () => {
    const { scanId } = await seedAnonymousScan("https://conversion-expired.example");
    const { continuationId } = await createContinuation(scanId);
    await db
      .update(schema.auditContinuations)
      .set({ expiresAt: new Date(Date.now() - 60_000).toISOString() })
      .where(eq(schema.auditContinuations.id, continuationId));

    const { cookie } = await signUpUser("Expired Link User");
    const response = await completeContinuationRoute(
      ctx(mutatingRequest(`http://x/audit/continuation/${continuationId}`, "POST", cookie), {
        continuationId,
      }),
    );
    expect(response.status).toBe(410);
    const body = await readJson(response);
    if (!body.ok) {
      expect(body.error.code).toBe("AUDIT_CONTINUATION_INVALID");
      expect(body.error.message).toMatch(/expired/i);
    }
  });

  it("rejects a replayed (already-consumed) continuation on the second attempt", async () => {
    const { scanId } = await seedAnonymousScan("https://conversion-replay.example");
    const { continuationId } = await createContinuation(scanId);
    const { cookie } = await signUpUser("Replay User");

    const first = await completeContinuationRoute(
      ctx(mutatingRequest(`http://x/audit/continuation/${continuationId}`, "POST", cookie), {
        continuationId,
      }),
    );
    expect(first.status).toBe(200);

    const second = await completeContinuationRoute(
      ctx(mutatingRequest(`http://x/audit/continuation/${continuationId}`, "POST", cookie), {
        continuationId,
      }),
    );
    expect(second.status).toBe(410);
    const secondBody = await readJson(second);
    if (!secondBody.ok) {
      expect(secondBody.error.code).toBe("AUDIT_CONTINUATION_INVALID");
      expect(secondBody.error.message).toMatch(/already been used/i);
    }
  });

  it("returns AUDIT_CONTINUATION_INVALID for a continuation id that never existed", async () => {
    const { cookie } = await signUpUser("Bogus Link User");
    const response = await completeContinuationRoute(
      ctx(mutatingRequest("http://x/audit/continuation/not-a-real-id", "POST", cookie), {
        continuationId: "not-a-real-id",
      }),
    );
    expect(response.status).toBe(410);
    const body = await readJson(response);
    if (!body.ok) expect(body.error.code).toBe("AUDIT_CONTINUATION_INVALID");
  });

  it("reuses an already-saved domain instead of creating a duplicate", async () => {
    const { cookie } = await signUpUser("Existing Domain User");
    const existing = await createDomainRoute(
      ctx(
        jsonRequest("http://x/domains", "POST", { target: "conversion-existing.example" }, cookie),
      ),
    );
    const existingBody = await readJson<{ domainId: string }>(existing);
    if (!existingBody.ok) throw new Error("pre-create failed");

    const { scanId } = await seedAnonymousScan("https://conversion-existing.example");
    const { continuationId } = await createContinuation(scanId);

    const response = await completeContinuationRoute(
      ctx(mutatingRequest(`http://x/audit/continuation/${continuationId}`, "POST", cookie), {
        continuationId,
      }),
    );
    expect(response.status).toBe(200);
    const body = await readJson<{ domainId: string }>(response);
    if (!body.ok) throw new Error("complete failed");
    expect(body.data.domainId).toBe(existingBody.data.domainId);
  });

  it("returns DOMAIN_LIMIT_REACHED on the free plan's saved-domain limit instead of silently failing", async () => {
    const { cookie } = await signUpUser("Limited User");
    await createDomainRoute(
      ctx(
        jsonRequest(
          "http://x/domains",
          "POST",
          { target: "conversion-limit-first.example" },
          cookie,
        ),
      ),
    );

    const { scanId } = await seedAnonymousScan("https://conversion-limit-second.example");
    const { continuationId } = await createContinuation(scanId);

    const response = await completeContinuationRoute(
      ctx(mutatingRequest(`http://x/audit/continuation/${continuationId}`, "POST", cookie), {
        continuationId,
      }),
    );
    expect(response.status).toBe(403);
    const body = await readJson(response);
    if (!body.ok) expect(body.error.code).toBe("DOMAIN_LIMIT_REACHED");
  });

  it("falls back to a rerun (rather than a privacy-leaking adoption) once the scan is already claimed by a different account, and honestly reports it could not complete while the engine is disabled", async () => {
    const { scanId } = await seedAnonymousScan("https://conversion-race.example");

    const firstContinuation = await createContinuation(scanId);
    const { cookie: firstCookie } = await signUpUser("Race Winner");
    const firstComplete = await completeContinuationRoute(
      ctx(
        mutatingRequest(
          `http://x/audit/continuation/${firstContinuation.continuationId}`,
          "POST",
          firstCookie,
        ),
        {
          continuationId: firstContinuation.continuationId,
        },
      ),
    );
    expect(firstComplete.status).toBe(200);
    const firstBody = await readJson<{ domainId: string; baselineStrategy: string }>(firstComplete);
    if (firstBody.ok) expect(firstBody.data.baselineStrategy).toBe("adopted");

    // A second continuation against the very same already-claimed scan (e.g. a second browser
    // tab that clicked "Save" before the first tab's save completed).
    const secondContinuation = await createContinuation(scanId);
    const { cookie: secondCookie } = await signUpUser("Race Loser");
    const secondComplete = await completeContinuationRoute(
      ctx(
        mutatingRequest(
          `http://x/audit/continuation/${secondContinuation.continuationId}`,
          "POST",
          secondCookie,
        ),
        {
          continuationId: secondContinuation.continuationId,
        },
      ),
    );
    expect(secondComplete.status).toBe(200);
    const secondBody = await readJson<{
      domainId: string;
      baselineEstablished: boolean;
      warning: string | null;
    }>(secondComplete);
    if (!secondBody.ok) throw new Error("second complete failed");
    // The loser gets their own, separate domain row — never a peek at the winner's account.
    if (firstBody.ok) expect(secondBody.data.domainId).not.toBe(firstBody.data.domainId);
    // Falls through to rerun; with the audit engine disabled in this harness, that rerun cannot
    // actually run — proving the honest, non-fabricated failure path (KNOWN_RISKS.md), not a
    // silent adoption of someone else's scan.
    expect(secondBody.data.baselineEstablished).toBe(false);
    expect(secondBody.data.warning).toMatch(/engine is not enabled/i);
  });

  // ---------------------------------------------------------------------------------------------
  // Phase 3 (Activation Continuity & First Monitored Domain), 2026-09-21. Each case below pins a
  // defect found by tracing the real journey; the first four were run against the pre-fix code
  // and fail there (see docs/baseline/2026-09-21-activation-paid-growth-phase3/ACTIVATION_CONTINUITY.md).
  // ---------------------------------------------------------------------------------------------

  async function completeContinuation(continuationId: string, cookie: string) {
    return completeContinuationRoute(
      ctx(mutatingRequest(`http://x/audit/continuation/${continuationId}`, "POST", cookie), {
        continuationId,
      }),
    );
  }

  async function patchMonitoring(domainId: string, cookie: string, monitoringState: string) {
    return patchDomainRoute(
      ctx(jsonRequest(`http://x/domains/${domainId}`, "PATCH", { monitoringState }, cookie), {
        domainId,
      }),
    );
  }

  async function saveDomainViaApi(cookie: string, target: string): Promise<string> {
    const response = await createDomainRoute(
      ctx(jsonRequest("http://x/domains", "POST", { target }, cookie)),
    );
    expect(response.status).toBe(201);
    const body = await readJson<{ domainId: string }>(response);
    if (!body.ok) throw new Error("save failed");
    return body.data.domainId;
  }

  async function setPlan(userId: string, planId: "free" | "solo" | "pro" | "agency") {
    await db.update(schema.users).set({ planId }).where(eq(schema.users.id, userId));
  }

  async function domainRow(domainId: string) {
    const [row] = await db.select().from(schema.domains).where(eq(schema.domains.id, domainId));
    return row!;
  }

  it("never labels a free-plan domain 'active': the plan has no monitoring, so nothing will ever scan it", async () => {
    const { cookie } = await signUpUser("Truthful Free User");
    const domainId = await saveDomainViaApi(cookie, "truthful-free.example");
    const row = await domainRow(domainId);
    expect(row.monitoringFrequency).toBe("none");
    // Pre-fix this was "active" — a green "Active" chip on a domain the sweep can never pick up.
    expect(row.monitoringState).toBe("paused");
  });

  it("refuses to switch monitoring on when the plan includes none, instead of silently accepting it", async () => {
    const { cookie } = await signUpUser("No Monitoring User");
    const domainId = await saveDomainViaApi(cookie, "no-monitoring.example");
    const response = await patchMonitoring(domainId, cookie, "active");
    expect(response.status).toBe(403);
    const body = await readJson(response);
    if (!body.ok) expect(body.error.code).toBe("MONITORING_NOT_INCLUDED");
    expect((await domainRow(domainId)).monitoringState).toBe("paused");
  });

  it("free → paid upgrade: enabling monitoring re-derives the frequency, so the scheduled sweep really scans the saved domain", async () => {
    const { cookie, userId } = await signUpUser("Upgrader");
    const domainId = await saveDomainViaApi(cookie, "upgrade-path.example");
    expect((await domainRow(domainId)).monitoringFrequency).toBe("none");

    // The owner pays. The billing webhook only ever updates users.plan_id — never their domains.
    await setPlan(userId, "solo");
    // Pre-fix, the PATCH only flipped the state flag and left frequency "none" forever, so the
    // sweep's `monitoring_frequency !== 'none'` filter skipped this domain for as long as it lived.
    const enable = await patchMonitoring(domainId, cookie, "active");
    expect(enable.status).toBe(200);

    const enabled = await domainRow(domainId);
    expect(enabled.monitoringState).toBe("active");
    expect(enabled.monitoringFrequency).toBe("monthly");

    globalThis.fetch = robotsAllowAllFetch();
    const sweep = await runMonitoringSweep(
      db,
      (origin, preset, crawlers, rulesetVersionId, options) =>
        runAudit(origin, preset, crawlers, rulesetVersionId, {
          ...options,
          resolver: publicResolver,
        }),
    );
    expect(sweep.scansCompleted).toBeGreaterThanOrEqual(1);
    const [scheduled] = await db
      .select()
      .from(schema.scans)
      .where(eq(schema.scans.domainId, domainId));
    expect(scheduled?.triggeredBy).toBe("scheduled");
  });

  it("a paid-plan domain is still created active (no separate decision on the manual add path)", async () => {
    const { cookie, userId } = await signUpUser("Paid Manual User");
    await setPlan(userId, "pro");
    const domainId = await saveDomainViaApi(cookie, "paid-manual.example");
    const row = await domainRow(domainId);
    expect(row.monitoringState).toBe("active");
    expect(row.monitoringFrequency).toBe("weekly");
    // Pausing and resuming works and keeps the plan-derived frequency.
    expect((await patchMonitoring(domainId, cookie, "paused")).status).toBe(200);
    expect((await domainRow(domainId)).monitoringState).toBe("paused");
    expect((await patchMonitoring(domainId, cookie, "active")).status).toBe(200);
    expect((await domainRow(domainId)).monitoringFrequency).toBe("weekly");
  });

  it("hitting the saved-domain limit does not burn the link: after a slot is freed, the same continuation still saves the domain", async () => {
    const { cookie } = await signUpUser("Limit Then Retry");
    const firstId = await saveDomainViaApi(cookie, "limit-retry-first.example");
    const { scanId, canonicalOrigin } = await seedAnonymousScan(
      "https://limit-retry-second.example",
    );
    const { continuationId } = await createContinuation(scanId);

    const blocked = await completeContinuation(continuationId, cookie);
    expect(blocked.status).toBe(403);

    // The user frees the slot and comes back to the very same link. Pre-fix the continuation had
    // already been consumed before the save was attempted, so this said "already been used" and the
    // audited context was lost.
    const removed = await deleteDomainRoute(
      ctx(mutatingRequest(`http://x/domains/${firstId}`, "DELETE", cookie), { domainId: firstId }),
    );
    expect(removed.status).toBe(200);
    const retried = await completeContinuation(continuationId, cookie);
    expect(retried.status).toBe(200);
    const body = await readJson<{ canonicalOrigin: string }>(retried);
    if (!body.ok) throw new Error("retry failed");
    expect(body.data.canonicalOrigin).toBe(canonicalOrigin);
  });

  it("issues exactly one server event per continuation ('audit_continuation_created') and never duplicates the client's CTA-click event", async () => {
    const before = await db.select().from(schema.productEvents);
    const { scanId } = await seedAnonymousScan("https://one-event.example");
    await createContinuation(scanId);
    const added = (await db.select().from(schema.productEvents)).slice(before.length);
    // Pre-fix the server route also wrote `anonymous_conversion_cta_clicked`, which
    // AuditConversionCta already fires client-side, so every real click counted twice.
    expect(added.filter((e) => e.eventName === "anonymous_conversion_cta_clicked")).toHaveLength(0);
    expect(added.filter((e) => e.eventName === "audit_continuation_created")).toHaveLength(1);
  });

  it("links the journey with one opaque key across issue → save → baseline, and never stores the raw continuation id, scan id or domain in any event", async () => {
    const before = (await db.select().from(schema.productEvents)).length;
    const { scanId, canonicalOrigin } = await seedAnonymousScan("https://journey-link.example");
    const { continuationId } = await createContinuation(scanId);
    const { cookie, userId } = await signUpUser("Journey Linker");
    expect((await completeContinuation(continuationId, cookie)).status).toBe(200);

    // This describe block shares one database across tests, so look only at what this journey wrote.
    const events = (await db.select().from(schema.productEvents)).slice(before);
    const journey = events.filter((e) => e.anonymousId);
    const keys = new Set(journey.map((e) => e.anonymousId));
    expect(keys.size).toBe(1);
    const key = [...keys][0]!;
    expect(key).not.toBe(continuationId);
    expect(key.length).toBeGreaterThanOrEqual(16);
    expect(journey.map((e) => e.eventName).sort()).toEqual(
      [
        "audit_baseline_adopted",
        "audit_continuation_created",
        "audit_conversion_completed",
        "audit_domain_save_started",
      ].sort(),
    );
    // The pre-auth event has no user; the post-auth ones carry the account — that is the join.
    expect(journey.find((e) => e.eventName === "audit_continuation_created")?.userId).toBeNull();
    expect(journey.find((e) => e.eventName === "audit_conversion_completed")?.userId).toBe(userId);

    const dump = JSON.stringify(events);
    expect(dump).not.toContain(continuationId);
    expect(dump).not.toContain(scanId);
    expect(dump).not.toContain(canonicalOrigin);
    expect(dump).not.toContain("journey-link.example");
  });

  it("two simultaneous confirmations of one link save exactly one domain: one wins, the other is told the link was used", async () => {
    const { scanId } = await seedAnonymousScan("https://double-confirm.example");
    const { continuationId } = await createContinuation(scanId);
    const { cookie, userId } = await signUpUser("Double Clicker");

    const [a, b] = await Promise.all([
      completeContinuation(continuationId, cookie),
      completeContinuation(continuationId, cookie),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 410]);
    const owned = await db
      .select()
      .from(schema.domains)
      .where(eq(schema.domains.ownerUserId, userId));
    expect(owned).toHaveLength(1);
  });

  it("ignores anything the client sends in the confirm body: the saved domain and action come only from the server-side record", async () => {
    const { scanId, canonicalOrigin } = await seedAnonymousScan("https://tamper-body.example");
    const { continuationId } = await createContinuation(scanId, "save_only");
    const { cookie } = await signUpUser("Body Tamperer");
    const response = await completeContinuationRoute(
      ctx(
        jsonRequest(
          `http://x/audit/continuation/${continuationId}`,
          "POST",
          {
            canonicalOrigin: "https://evil.example",
            intendedAction: "save_and_monitor",
            scanId: "00000000-0000-0000-0000-000000000000",
          },
          cookie,
        ),
        { continuationId },
      ),
    );
    expect(response.status).toBe(200);
    const body = await readJson<{ canonicalOrigin: string }>(response);
    if (!body.ok) throw new Error("confirm failed");
    expect(body.data.canonicalOrigin).toBe(canonicalOrigin);
    const [row] = await db
      .select()
      .from(schema.domains)
      .where(eq(schema.domains.canonicalOrigin, canonicalOrigin));
    expect(row?.monitoringState).toBe("paused"); // save_only + free plan
    const evil = await db
      .select()
      .from(schema.domains)
      .where(eq(schema.domains.canonicalOrigin, "https://evil.example"));
    expect(evil).toHaveLength(0);
  });

  it.each([
    [
      "a single flipped character of a real id",
      (id: string) => `${id.slice(0, -1)}${id.endsWith("0") ? "1" : "0"}`,
    ],
    ["an oversized id", () => "a".repeat(5000)],
    ["SQL metacharacters", () => "' OR '1'='1"],
    ["a path-traversal shape", () => "../../etc/passwd"],
    ["an empty-looking uuid", () => "00000000-0000-0000-0000-000000000000"],
  ])(
    "treats a tampered continuation id (%s) as an ordinary invalid link, never a server error",
    async (_label, tamper) => {
      const { scanId } = await seedAnonymousScan("https://tamper-id.example");
      const { continuationId } = await createContinuation(scanId);
      const { cookie } = await signUpUser("Id Tamperer");
      const bad = tamper(continuationId);
      const response = await completeContinuation(bad, cookie);
      expect(response.status).toBe(410);
      const body = await readJson(response);
      if (!body.ok) expect(body.error.code).toBe("AUDIT_CONTINUATION_INVALID");
      // The genuine link is untouched by any of that.
      const [row] = await db
        .select()
        .from(schema.auditContinuations)
        .where(eq(schema.auditContinuations.id, continuationId));
      expect(row?.consumedAt).toBeNull();
    },
  );

  it("a different signed-in user cannot reuse a link that has already been consumed, and the original owner's domain is unaffected", async () => {
    const { scanId } = await seedAnonymousScan("https://replay-other.example");
    const { continuationId } = await createContinuation(scanId);
    const owner = await signUpUser("Link Owner");
    expect((await completeContinuation(continuationId, owner.cookie)).status).toBe(200);
    const other = await signUpUser("Link Replayer");
    const replay = await completeContinuation(continuationId, other.cookie);
    expect(replay.status).toBe(410);
    const otherDomains = await db
      .select()
      .from(schema.domains)
      .where(eq(schema.domains.ownerUserId, other.userId));
    expect(otherDomains).toHaveLength(0);
    const ownerDomains = await db
      .select()
      .from(schema.domains)
      .where(eq(schema.domains.ownerUserId, owner.userId));
    expect(ownerDomains).toHaveLength(1);
  });

  describe("what a returning visitor sees for their link (resolveContinuationView)", () => {
    it("usable: a live, unconsumed link carries the domain and the chosen action", async () => {
      const { scanId, canonicalOrigin } = await seedAnonymousScan("https://view-usable.example");
      const { continuationId } = await createContinuation(scanId, "save_only");
      expect(await resolveContinuationView(db, continuationId, null)).toEqual({
        state: "usable",
        canonicalOrigin,
        intendedAction: "save_only",
      });
    });

    it("abandoned sign-up, returning later: an expired link points back at the still-available public report instead of a dead end", async () => {
      const { scanId, canonicalOrigin } = await seedAnonymousScan("https://view-expired.example");
      const { continuationId } = await createContinuation(scanId);
      await db
        .update(schema.auditContinuations)
        .set({ expiresAt: new Date(Date.now() - 60_000).toISOString() })
        .where(eq(schema.auditContinuations.id, continuationId));
      expect(await resolveContinuationView(db, continuationId, null)).toEqual({
        state: "expired",
        canonicalOrigin,
        auditId: scanId,
      });
      // The report itself is still there, and a brand-new link can be issued from it.
      const fresh = await createContinuation(scanId);
      expect(fresh.continuationId).not.toBe(continuationId);
      expect((await resolveContinuationView(db, fresh.continuationId, null)).state).toBe("usable");
    });

    it("refresh or back button after a successful save: the owner is told it is already saved, and where", async () => {
      const { scanId, canonicalOrigin } = await seedAnonymousScan("https://view-saved.example");
      const { continuationId } = await createContinuation(scanId);
      const { cookie, userId } = await signUpUser("Refresher");
      const done = await completeContinuation(continuationId, cookie);
      const body = await readJson<{ domainId: string }>(done);
      if (!body.ok) throw new Error("confirm failed");
      expect(await resolveContinuationView(db, continuationId, userId)).toEqual({
        state: "already_saved",
        canonicalOrigin,
        domainId: body.data.domainId,
      });
    });

    it("a consumed link reveals nothing to anyone who does not own the saved domain", async () => {
      const { scanId } = await seedAnonymousScan("https://view-private.example");
      const { continuationId } = await createContinuation(scanId);
      const owner = await signUpUser("Private Owner");
      await completeContinuation(continuationId, owner.cookie);
      const stranger = await signUpUser("Stranger");
      expect(await resolveContinuationView(db, continuationId, stranger.userId)).toEqual({
        state: "consumed",
      });
      expect(await resolveContinuationView(db, continuationId, null)).toEqual({
        state: "consumed",
      });
    });

    it("unknown, oversized and missing ids are all just not_found", async () => {
      expect(await resolveContinuationView(db, null, null)).toEqual({ state: "not_found" });
      expect(await resolveContinuationView(db, "", null)).toEqual({ state: "not_found" });
      expect(await resolveContinuationView(db, "x".repeat(500), null)).toEqual({
        state: "not_found",
      });
      expect(
        await resolveContinuationView(db, "00000000-0000-0000-0000-000000000000", null),
      ).toEqual({ state: "not_found" });
    });
  });
});
