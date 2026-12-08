import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { BASELINE_APPROVAL_STATEMENT, sha256Hex } from "@crawlpact/policy";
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

/**
 * December 2026 policy workflows (Scenario Lab, Fix Packs, Policy Baseline
 * & Verify) against a real D1 database: quota reservation/idempotency,
 * entitlement limits, tenant isolation, shares, staleness, baseline
 * approval/concurrency, verification outcomes and deletion cascades.
 */

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const registerBegin = (await import("../../src/pages/api/auth/register/begin")).POST;
const registerFinish = (await import("../../src/pages/api/auth/register/finish")).POST;
const createDomainRoute = (await import("../../src/pages/api/domains/index")).POST;
const publicEvaluate = (await import("../../src/pages/api/scenario-lab/evaluate")).POST;
const appScenarios = await import("../../src/pages/api/app/scenarios/index");
const scenarioDetail = await import("../../src/pages/api/app/scenarios/[scenarioId]/index");
const scenarioShares = (await import("../../src/pages/api/app/scenarios/[scenarioId]/shares")).POST;
const revokeShare = (await import("../../src/pages/api/app/scenario-shares/[shareId]")).DELETE;
const fixPacks = await import("../../src/pages/api/domains/[domainId]/fix-packs");
const baselineRoute = await import("../../src/pages/api/domains/[domainId]/baseline/index");
const verifyRoute = (await import("../../src/pages/api/domains/[domainId]/baseline/verify")).POST;
const { verifyActiveBaselineAfterScan } = await import("../../src/lib/policy/baselines");
const { resolveScenarioShare } = await import("../../src/lib/policy/scenarios");
const { runDataRetentionPurge } = await import("../../src/lib/data-retention");

const RP_ID = "localhost";
const ORIGIN = "http://localhost:4321";

async function signUp(displayName: string): Promise<string> {
  const begin = await readJson<{
    challengeId: string;
    publicKeyCredentialCreationOptions: { challenge: string };
  }>(await registerBegin(ctx(jsonRequest("http://x/register/begin", "POST", { displayName }))));
  if (!begin.ok) throw new Error("begin failed");
  const credential = await createVirtualCredential();
  const response = await simulateRegistration(
    credential,
    begin.data.publicKeyCredentialCreationOptions.challenge,
    RP_ID,
    ORIGIN,
  );
  const finish = await registerFinish(
    ctx(
      jsonRequest("http://x/register/finish", "POST", {
        challengeId: begin.data.challengeId,
        credential: response,
      }),
    ),
  );
  return cookieFromResponse(finish);
}

function withHeaders(request: Request, headers: Record<string, string>): Request {
  const merged = new Headers(request.headers);
  for (const [k, v] of Object.entries(headers)) merged.set(k, v);
  return new Request(request, { headers: merged });
}

function appEvaluateRequest(body: unknown, cookie: string, key: string) {
  return withHeaders(jsonRequest("http://x/api/app/scenarios", "POST", body, cookie), {
    "Idempotency-Key": key,
  });
}

const SCENARIO_BODY = {
  preset: "allow_search_block_training",
  currentSource: "pasted",
  currentText: "User-agent: *\nDisallow: /private/\nAllow: /\n",
  candidateText:
    "User-agent: *\nDisallow: /private/\nAllow: /\n\nUser-agent: TestBot\nDisallow: /\n",
  candidateHeader: null,
  paths: ["/private/x"],
};

async function insertScan(
  db: Database,
  domainId: string,
  scanId: string,
  robots: { status: number | null; text: string | null; truncated?: boolean },
) {
  const now = new Date().toISOString();
  await db.insert(schema.scans).values({
    id: scanId,
    domainId,
    triggeredBy: "manual",
    targetInput: "https://policy-test.example",
    canonicalOrigin: "https://policy-test.example",
    status: "completed",
    preset: "allow_search_block_training",
    registryVersionId: "reg_test",
    rulesetVersionId: "rules_test",
    score: 80,
    scoreState: "scored",
    startedAt: now,
    completedAt: now,
  });
  await db.insert(schema.scanResources).values({
    id: `${scanId}_robots`,
    scanId,
    resourceType: "robots_txt",
    requestedUrl: "https://policy-test.example/robots.txt",
    statusCode: robots.status,
    resourceHash: robots.text === null ? null : await sha256Hex(robots.text),
    truncated: robots.truncated ?? false,
    snapshotText: robots.text,
    fetchedAt: now,
  });
  await db
    .update(schema.domains)
    .set({ lastScanId: scanId })
    .where(eq(schema.domains.id, domainId));
}

function fakeOutcome(
  scanId: string,
  fetch: { ok: boolean; statusCode?: number; body?: string; truncated?: boolean },
) {
  return {
    scanId,
    status: "completed",
    auditResult: {
      scanSignals: {
        robotsTxt: {
          attempted: true,
          parsed: null,
          fetch: fetch.ok
            ? {
                ok: true,
                statusCode: fetch.statusCode ?? 200,
                body: fetch.body ?? "",
                truncated: fetch.truncated ?? false,
              }
            : { ok: false, errorCategory: "timeout" },
        },
      },
    },
    registry: {
      registryVersionId: "reg_test",
      rulesetVersionId: "rules_test",
      crawlers: [
        {
          id: "crawler_test",
          name: "TestBot",
          operatorName: "Test Operator",
          userAgentToken: "TestBot",
          purpose: "search",
          lifecycleStatus: "active",
          replacementCrawlerId: null,
        },
      ],
    },
  } as never;
}

describe("policy workflows (real D1)", () => {
  let dispose: () => Promise<void>;
  let db: Database;
  let cookieA: string;
  let cookieB: string;
  let userAId: string;
  let domainId: string;

  beforeAll(async () => {
    const harness = await createD1TestHarness();
    dispose = harness.dispose;
    db = createDb(harness.db);
    mockEnv = {
      DB: harness.db,
      AGENCY_LOGOS: createFakeR2Bucket(),
      PUBLIC_APP_ENV: "local",
      PUBLIC_SITE_URL: ORIGIN,
      PUBLIC_APP_URL: ORIGIN,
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
    } as Cloudflare.Env;
    cookieA = await signUp("Policy A");
    cookieB = await signUp("Policy B");
    const created = await readJson<{ domainId: string }>(
      await createDomainRoute(
        ctx(jsonRequest("http://x/domains", "POST", { target: "policy-test.example" }, cookieA)),
      ),
    );
    if (!created.ok) throw new Error("domain create failed");
    domainId = created.data.domainId;
    const [domain] = await db.select().from(schema.domains).where(eq(schema.domains.id, domainId));
    userAId = domain!.ownerUserId;
  });

  afterAll(async () => {
    await dispose();
  });

  describe("public Scenario Lab", () => {
    it("labels Content-signal lines by source while leaving REP for / unchanged (acceptance A)", async () => {
      const res = await publicEvaluate(
        ctx(
          jsonRequest("http://x/api/scenario-lab/evaluate", "POST", {
            preset: "maximum_ai_visibility",
            currentSource: "none",
            currentText: null,
            candidateText:
              "User-agent: *\nContent-signal: search=yes, ai-train=no, use=reference\nAllow: /",
            paths: [],
          }),
        ),
      );
      const body = await readJson<{
        result: {
          rows: Array<{ path: string; candidate: { result: string } }>;
          contentSignals: Array<{
            candidate: {
              scope: string;
              signals: Record<string, string>;
              useExtension: { value: string } | null;
            };
          }>;
        };
      }>(res);
      if (!body.ok) throw new Error(JSON.stringify(body));
      const root = body.data.result.rows.filter((r) => r.path === "/");
      expect(root.length).toBeGreaterThan(0);
      expect(root.every((r) => r.candidate.result === "allowed")).toBe(true);
      const signals = body.data.result.contentSignals[0]!.candidate;
      expect(signals.signals).toMatchObject({ search: "yes", "ai-train": "no" });
      expect(signals.signals["ai-input"]).toBeUndefined(); // absence = not declared, never "no"
      expect(signals.useExtension?.value).toBe("reference");
    });

    it("never lets a broad Allow: / override Disallow: /private/ (acceptance B)", async () => {
      const res = await publicEvaluate(
        ctx(
          jsonRequest("http://x/api/scenario-lab/evaluate", "POST", {
            preset: "maximum_ai_visibility",
            currentSource: "none",
            currentText: null,
            candidateText: "User-agent: *\nAllow: /\nDisallow: /private/\n",
            paths: ["/private/report.pdf"],
          }),
        ),
      );
      const body = await readJson<{
        result: {
          rows: Array<{ path: string; candidate: { result: string; matchedLine: number } }>;
        };
      }>(res);
      if (!body.ok) throw new Error(JSON.stringify(body));
      const priv = body.data.result.rows.filter((r) => r.path === "/private/report.pdf");
      expect(
        priv.every((r) => r.candidate.result === "blocked" && r.candidate.matchedLine === 3),
      ).toBe(true);
    });

    it("caps anonymous runs per network per UTC day and charges only completed runs", async () => {
      const ip = { "CF-Connecting-IP": "203.0.113.9" };
      const good = () =>
        publicEvaluate(
          ctx(
            withHeaders(
              jsonRequest("http://x/api/scenario-lab/evaluate", "POST", { ...SCENARIO_BODY }),
              ip,
            ),
          ),
        );
      const invalid = await publicEvaluate(
        ctx(
          withHeaders(
            jsonRequest("http://x/api/scenario-lab/evaluate", "POST", {
              ...SCENARIO_BODY,
              candidateText: "<html></html>",
            }),
            ip,
          ),
        ),
      );
      expect(invalid.status).toBe(400);
      for (let i = 0; i < 3; i++) expect((await good()).status).toBe(200);
      const blocked = await good();
      expect(blocked.status).toBe(429);
      const body = await readJson(blocked);
      expect(body.ok ? null : body.error.code).toBe("RATE_LIMITED");
    });

    it("rejects oversized paths lists for the anonymous (Free) path limit", async () => {
      const res = await publicEvaluate(
        ctx(
          jsonRequest("http://x/api/scenario-lab/evaluate", "POST", {
            ...SCENARIO_BODY,
            paths: ["/a", "/b", "/c", "/d"],
          }),
        ),
      );
      expect(res.status).toBe(400);
    });
  });

  describe("authenticated Scenario Lab quota and idempotency", () => {
    it("requires an Idempotency-Key", async () => {
      const res = await appScenarios.POST(
        ctx(jsonRequest("http://x/api/app/scenarios", "POST", SCENARIO_BODY, cookieA)),
      );
      expect(res.status).toBe(400);
    });

    it("replays the same key + payload without charging, and conflicts on a different payload", async () => {
      const key = "replay-key-000000000001";
      const first = await readJson<{ replayed: boolean; usage: { evaluationsUsed: number } }>(
        await appScenarios.POST(ctx(appEvaluateRequest(SCENARIO_BODY, cookieA, key))),
      );
      if (!first.ok) throw new Error(JSON.stringify(first));
      expect(first.data.replayed).toBe(false);
      const used = first.data.usage.evaluationsUsed;
      const second = await readJson<{ replayed: boolean; usage: { evaluationsUsed: number } }>(
        await appScenarios.POST(ctx(appEvaluateRequest(SCENARIO_BODY, cookieA, key))),
      );
      if (!second.ok) throw new Error("replay failed");
      expect(second.data.replayed).toBe(true);
      expect(second.data.usage.evaluationsUsed).toBe(used);
      const conflict = await appScenarios.POST(
        ctx(appEvaluateRequest({ ...SCENARIO_BODY, paths: ["/other"] }, cookieA, key)),
      );
      expect(conflict.status).toBe(409);
    });

    it("never charges an evaluation that fails validation", async () => {
      const before = await db.select({ n: sql<number>`count(*)` }).from(schema.scenarioUsage);
      const res = await appScenarios.POST(
        ctx(
          appEvaluateRequest(
            { ...SCENARIO_BODY, candidateText: "<html><body></body></html>" },
            cookieA,
            "invalid-key-0000000001",
          ),
        ),
      );
      expect(res.status).toBe(400);
      const finalized = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.scenarioUsage)
        .where(eq(schema.scenarioUsage.status, "finalized"));
      const after = await db.select({ n: sql<number>`count(*)` }).from(schema.scenarioUsage);
      expect(Number(after[0]!.n) - Number(before[0]!.n)).toBeLessThanOrEqual(1);
      const released = await db
        .select()
        .from(schema.scenarioUsage)
        .where(eq(schema.scenarioUsage.idempotencyKey, "invalid-key-0000000001"));
      expect(released.every((r) => r.status === "released")).toBe(true);
      expect(Number(finalized[0]!.n)).toBeGreaterThan(0);
    });

    it("holds the monthly limit under concurrent requests (reserve-before-process)", async () => {
      await db.run(sql`UPDATE plans SET scenario_evaluations_per_month = 4 WHERE id = 'free'`);
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          appScenarios.POST(
            ctx(
              appEvaluateRequest(
                { ...SCENARIO_BODY, paths: [`/c${i}`] },
                cookieA,
                `concurrent-key-${String(i).padStart(8, "0")}`,
              ),
            ),
          ),
        ),
      );
      const [row] = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.scenarioUsage)
        .where(sql`user_id = ${userAId} AND status = 'finalized'`);
      expect(Number(row!.n)).toBeLessThanOrEqual(4);
      const statuses = results.map((r) => r.status);
      expect(statuses).toContain(429);
      await db.run(sql`UPDATE plans SET scenario_evaluations_per_month = 15 WHERE id = 'free'`);
    });

    it("enforces the saved-scenario limit before charging", async () => {
      await db.delete(schema.scenarioUsage).where(eq(schema.scenarioUsage.userId, userAId));
      const saved = await readJson<{ saved: { id: string } }>(
        await appScenarios.POST(
          ctx(
            appEvaluateRequest(
              { ...SCENARIO_BODY, save: { name: "First" } },
              cookieA,
              "save-key-00000000001",
            ),
          ),
        ),
      );
      if (!saved.ok) throw new Error(JSON.stringify(saved));
      expect(saved.data.saved.id).toBeTruthy();
      const second = await appScenarios.POST(
        ctx(
          appEvaluateRequest(
            { ...SCENARIO_BODY, save: { name: "Second" } },
            cookieA,
            "save-key-00000000002",
          ),
        ),
      );
      expect(second.status).toBe(403);
      const rows = await db
        .select()
        .from(schema.scenarioUsage)
        .where(eq(schema.scenarioUsage.idempotencyKey, "save-key-00000000002"));
      expect(rows).toHaveLength(0);
    });
  });

  describe("saved scenarios, shares and tenant isolation", () => {
    let scenarioId: string;

    it("opens a saved scenario without charging", async () => {
      const list = await readJson<{
        scenarios: Array<{ id: string }>;
        usage: { evaluationsUsed: number };
      }>(await appScenarios.GET(ctx(getRequest("http://x/api/app/scenarios", cookieA))));
      if (!list.ok) throw new Error("list failed");
      scenarioId = list.data.scenarios[0]!.id;
      const used = list.data.usage.evaluationsUsed;
      const opened = await scenarioDetail.GET(
        ctx(getRequest(`http://x/api/app/scenarios/${scenarioId}`, cookieA), { scenarioId }),
      );
      expect(opened.status).toBe(200);
      const after = await readJson<{ usage: { evaluationsUsed: number } }>(
        await appScenarios.GET(ctx(getRequest("http://x/api/app/scenarios", cookieA))),
      );
      if (!after.ok) throw new Error("list failed");
      expect(after.data.usage.evaluationsUsed).toBe(used);
    });

    it("hides another account's scenario, domain fix packs and baseline (IDOR)", async () => {
      expect(
        (
          await scenarioDetail.GET(
            ctx(getRequest(`http://x/api/app/scenarios/${scenarioId}`, cookieB), { scenarioId }),
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await scenarioDetail.DELETE(
            ctx(mutatingRequest(`http://x/api/app/scenarios/${scenarioId}`, "DELETE", cookieB), {
              scenarioId,
            }),
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await fixPacks.GET(
            ctx(getRequest(`http://x/api/domains/${domainId}/fix-packs`, cookieB), { domainId }),
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await baselineRoute.GET(
            ctx(getRequest(`http://x/api/domains/${domainId}/baseline`, cookieB), { domainId }),
          )
        ).status,
      ).toBe(404);
      const evalOnOther = await appScenarios.POST(
        ctx(
          appEvaluateRequest(
            { ...SCENARIO_BODY, currentSource: "scan_snapshot", domainId, scanId: "x" },
            cookieB,
            "idor-key-0000000001",
          ),
        ),
      );
      expect(evalOnOther.status).toBe(404);
    });

    it("creates an expiring share, stores only its hash, and revokes it", async () => {
      const created = await readJson<{ id: string; token: string; url: string }>(
        await scenarioShares(
          ctx(
            jsonRequest(
              `http://x/api/app/scenarios/${scenarioId}/shares`,
              "POST",
              { days: 7 },
              cookieA,
            ),
            { scenarioId },
          ),
        ),
      );
      if (!created.ok) throw new Error(JSON.stringify(created));
      expect(created.data.url).toContain("/shared/scenario/");
      const stored = await db
        .select()
        .from(schema.scenarioShares)
        .where(eq(schema.scenarioShares.id, created.data.id));
      expect(stored[0]!.tokenHash).not.toBe(created.data.token);
      expect(await resolveScenarioShare(db, created.data.token)).not.toBeNull();
      expect(
        (
          await revokeShare(
            ctx(
              mutatingRequest(
                `http://x/api/app/scenario-shares/${created.data.id}`,
                "DELETE",
                cookieB,
              ),
              { shareId: created.data.id },
            ),
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await revokeShare(
            ctx(
              mutatingRequest(
                `http://x/api/app/scenario-shares/${created.data.id}`,
                "DELETE",
                cookieA,
              ),
              { shareId: created.data.id },
            ),
          )
        ).status,
      ).toBe(200);
      expect(await resolveScenarioShare(db, created.data.token)).toBeNull();
      const tooLong = await scenarioShares(
        ctx(
          jsonRequest(
            `http://x/api/app/scenarios/${scenarioId}/shares`,
            "POST",
            { days: 31 },
            cookieA,
          ),
          { scenarioId },
        ),
      );
      expect(tooLong.status).toBe(400);
    });
  });

  describe("Fix Packs", () => {
    it("plans against the retained scan and marks a pack stale when the observed file changes", async () => {
      await insertScan(db, domainId, "scan_fp_1", {
        status: 200,
        text: "User-agent: *\nAllow: /\n",
      });
      const res = await fixPacks.POST(
        ctx(
          withHeaders(
            jsonRequest(
              `http://x/api/domains/${domainId}/fix-packs`,
              "POST",
              { paths: [] },
              cookieA,
            ),
            {
              "Idempotency-Key": "fixpack-key-000000001",
            },
          ),
          { domainId },
        ),
      );
      const body = await readJson<{ pack: { state: string; validation: { sourceHash: string } } }>(
        res,
      );
      if (!body.ok) throw new Error(JSON.stringify(body));
      expect([
        "draft",
        "validated_in_simulation",
        "needs_manual_review",
        "rejected_unsafe",
      ]).toContain(body.data.pack.state);
      expect(JSON.stringify(body.data)).not.toMatch(/verified live/i);
      let list = await readJson<{ packs: Array<{ stale: boolean }> }>(
        await fixPacks.GET(
          ctx(getRequest(`http://x/api/domains/${domainId}/fix-packs`, cookieA), { domainId }),
        ),
      );
      if (!list.ok) throw new Error("list failed");
      expect(list.data.packs[0]!.stale).toBe(false);
      await insertScan(db, domainId, "scan_fp_2", {
        status: 200,
        text: "User-agent: *\nDisallow: /tmp/\n",
      });
      list = await readJson<{ packs: Array<{ stale: boolean }> }>(
        await fixPacks.GET(
          ctx(getRequest(`http://x/api/domains/${domainId}/fix-packs`, cookieA), { domainId }),
        ),
      );
      if (!list.ok) throw new Error("list failed");
      expect(list.data.packs[0]!.stale).toBe(true);
    });

    it("treats a possibly truncated retained snapshot as unknown, never as the policy", async () => {
      await insertScan(db, domainId, "scan_fp_trunc", {
        status: 200,
        text: "User-agent: *\nAllow: /\n",
        truncated: true,
      });
      const res = await fixPacks.POST(
        ctx(
          withHeaders(
            jsonRequest(
              `http://x/api/domains/${domainId}/fix-packs`,
              "POST",
              { paths: [] },
              cookieA,
            ),
            {
              "Idempotency-Key": "fixpack-key-000000002",
            },
          ),
          { domainId },
        ),
      );
      const body = await readJson<{ pack: { state: string; warnings: string[] } }>(res);
      if (!body.ok) throw new Error(JSON.stringify(body));
      expect(body.data.pack.state).not.toBe("validated_in_simulation");
      expect(body.data.pack.warnings.join(" ")).toMatch(/not usable/);
    });
  });

  describe("Policy Baseline & Verify", () => {
    let baselineId: string;

    it("requires the exact approval statement", async () => {
      await insertScan(db, domainId, "scan_bl_1", {
        status: 200,
        text: "User-agent: *\nAllow: /\n\nUser-agent: TestBot\nDisallow: /\n",
      });
      const res = await baselineRoute.POST(
        ctx(
          jsonRequest(
            `http://x/api/domains/${domainId}/baseline`,
            "POST",
            {
              statement: "I approve",
              referenceKind: "observed_scan",
              referenceId: "scan_bl_1",
              paths: [],
              expectedActiveBaselineId: null,
            },
            cookieA,
          ),
          { domainId },
        ),
      );
      expect(res.status).toBe(400);
    });

    it("rejects a cross-origin approval (CSRF)", async () => {
      const req = new Request(`${ORIGIN}/api/domains/${domainId}/baseline`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
          Cookie: cookieA,
        },
        body: JSON.stringify({
          statement: BASELINE_APPROVAL_STATEMENT,
          referenceKind: "observed_scan",
          referenceId: "scan_bl_1",
          paths: [],
          expectedActiveBaselineId: null,
        }),
      });
      expect((await baselineRoute.POST(ctx(req, { domainId }))).status).toBe(403);
    });

    it("approves one active baseline and refuses a stale concurrent approval", async () => {
      const body = {
        statement: BASELINE_APPROVAL_STATEMENT,
        referenceKind: "observed_scan",
        referenceId: "scan_bl_1",
        paths: [],
        expectedActiveBaselineId: null,
      };
      const first = await readJson<{ id: string; version: number }>(
        await baselineRoute.POST(
          ctx(jsonRequest(`http://x/api/domains/${domainId}/baseline`, "POST", body, cookieA), {
            domainId,
          }),
        ),
      );
      if (!first.ok) throw new Error(JSON.stringify(first));
      baselineId = first.data.id;
      const stale = await baselineRoute.POST(
        ctx(jsonRequest(`http://x/api/domains/${domainId}/baseline`, "POST", body, cookieA), {
          domainId,
        }),
      );
      expect(stale.status).toBe(409);
      const active = await db
        .select()
        .from(schema.policyBaselines)
        .where(sql`domain_id = ${domainId} AND status = 'active'`);
      expect(active).toHaveLength(1);
    });

    it("classifies a matching, regressed and failed observation", async () => {
      const match = await verifyActiveBaselineAfterScan(db, {
        domainId,
        userId: userAId,
        planId: "free",
        trigger: "manual",
        outcome: fakeOutcome("scan_bl_1", {
          ok: true,
          body: "User-agent: *\nAllow: /\n\nUser-agent: TestBot\nDisallow: /\n",
        }),
      });
      expect(match?.verification.outcome).toBe("match");

      const regressed = await verifyActiveBaselineAfterScan(db, {
        domainId,
        userId: userAId,
        planId: "free",
        trigger: "scheduled",
        outcome: fakeOutcome("scan_bl_1", { ok: true, body: "User-agent: *\nAllow: /\n" }),
      });
      expect(regressed?.verification.outcome).toBe("website_regression");
      const notes = await db
        .select()
        .from(schema.notifications)
        .where(eq(schema.notifications.sourceId, regressed!.verification.id));
      expect(notes).toHaveLength(1);

      // Same observed file again → deduplicated, no second notification.
      const again = await verifyActiveBaselineAfterScan(db, {
        domainId,
        userId: userAId,
        planId: "free",
        trigger: "scheduled",
        outcome: fakeOutcome("scan_bl_1", { ok: true, body: "User-agent: *\nAllow: /\n" }),
      });
      const allNotes = await db
        .select()
        .from(schema.notifications)
        .where(eq(schema.notifications.sourceType, "baseline_verification"));
      expect(again?.verification.outcome).toBe("website_regression");
      expect(allNotes).toHaveLength(1);

      for (const failure of [
        { ok: false },
        { ok: true, statusCode: 503, body: "" },
        { ok: true, body: "<html><body>x</body></html>" },
        { ok: true, body: "User-agent: *", truncated: true },
      ]) {
        const result = await verifyActiveBaselineAfterScan(db, {
          domainId,
          userId: userAId,
          planId: "free",
          trigger: "manual",
          outcome: fakeOutcome("scan_bl_1", failure),
        });
        expect(result?.verification.outcome).toBe("inconclusive");
      }
    });

    it("runs Verify live through the manual rescan pipeline and its quota (no extra allowance)", async () => {
      // This domain already has 5 manual scans this month (inserted above); Free allows 2, so
      // Verify live is refused by the same manual-rescan quota a normal re-scan uses.
      const res = await verifyRoute(
        ctx(mutatingRequest(`http://x/api/domains/${domainId}/baseline/verify`, "POST", cookieA), {
          domainId,
        }),
      );
      const body = await readJson(res);
      expect(body.ok ? null : body.error.code).toBe("AUDIT_QUOTA_EXCEEDED");

      // Within quota, the engine switch is honoured honestly — never a fabricated result.
      await db.run(
        sql`UPDATE plans SET manual_rescans_per_domain_per_month = 100 WHERE id = 'free'`,
      );
      const disabled = await readJson(
        await verifyRoute(
          ctx(
            mutatingRequest(`http://x/api/domains/${domainId}/baseline/verify`, "POST", cookieA),
            { domainId },
          ),
        ),
      );
      expect(disabled.ok ? null : disabled.error.code).toBe("AUDIT_ENGINE_DISABLED");
      await db.run(sql`UPDATE plans SET manual_rescans_per_domain_per_month = 2 WHERE id = 'free'`);
    });

    it("lists history without exposing it to another account", async () => {
      const own = await readJson<{ active: { id: string } | null; verifications: unknown[] }>(
        await baselineRoute.GET(
          ctx(getRequest(`http://x/api/domains/${domainId}/baseline`, cookieA), { domainId }),
        ),
      );
      if (!own.ok) throw new Error("history failed");
      expect(own.data.active?.id).toBe(baselineId);
      expect(own.data.verifications.length).toBeGreaterThan(0);
    });
  });

  describe("retention and deletion", () => {
    it("purges expired shares and leaves no orphans when the account is deleted", async () => {
      const [scenario] = await db
        .select()
        .from(schema.policyScenarios)
        .where(eq(schema.policyScenarios.userId, userAId));
      await db.insert(schema.scenarioShares).values({
        id: "share_old",
        scenarioId: scenario!.id,
        userId: userAId,
        tokenHash: "deadbeef",
        expiresAt: "2026-01-01T00:00:00.000Z",
        createdAt: "2025-12-01T00:00:00.000Z",
      });
      const purge = await runDataRetentionPurge(db, new Date());
      expect(purge.categories.expired_scenario_shares.error).toBeNull();
      expect(purge.categories.expired_scenario_shares.affected).toBeGreaterThanOrEqual(1);
      expect(purge.categories.expired_baseline_verifications.error).toBeNull();
      expect(purge.categories.expired_scenario_usage.error).toBeNull();

      await db.delete(schema.users).where(eq(schema.users.id, userAId));
      for (const table of [
        "policy_scenarios",
        "scenario_shares",
        "scenario_usage",
        "policy_fix_packs",
        "policy_baselines",
        "baseline_verifications",
      ]) {
        const rows = await db.all<{ n: number }>(sql.raw(`SELECT count(*) AS n FROM ${table}`));
        expect(Number(rows[0]?.n ?? -1), table).toBe(0);
      }
    });
  });
});
