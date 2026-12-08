import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { createD1TestHarness } from "./d1-harness";
import { createFakeR2Bucket } from "./fake-r2-bucket";
import { createVirtualCredential, simulateRegistration } from "./virtual-authenticator";
import { cookieFromResponse, ctx, getRequest, jsonRequest, readJson } from "./test-helpers";

/**
 * Owner self-service export of policy-workflow data (closure order §5, RISK-059) against a
 * real D1 database. It covers owner-only rows, cross-tenant isolation, no share secrets,
 * every plan (including after a downgrade), truncation flags, CSV formula-injection
 * neutralisation and response headers.
 */

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const registerBegin = (await import("../../src/pages/api/auth/register/begin")).POST;
const registerFinish = (await import("../../src/pages/api/auth/register/finish")).POST;
const createDomainRoute = (await import("../../src/pages/api/domains/index")).POST;
const exportRoute = (await import("../../src/pages/api/account/policy-export")).GET;
const { EXPORT_MAX_VERIFICATIONS_PER_BASELINE, POLICY_EXPORT_SCHEMA } =
  await import("../../src/lib/policy/export");

const RP_ID = "localhost";
const ORIGIN = "http://localhost:4321";
const SHARE_TOKEN_HASH = "f".repeat(64);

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

async function createDomain(db: Database, cookie: string, target: string) {
  const created = await readJson<{ domainId: string }>(
    await createDomainRoute(ctx(jsonRequest("http://x/domains", "POST", { target }, cookie))),
  );
  if (!created.ok) throw new Error(`domain create failed: ${JSON.stringify(created)}`);
  const [domain] = await db
    .select()
    .from(schema.domains)
    .where(eq(schema.domains.id, created.data.domainId));
  return { domainId: domain!.id, userId: domain!.ownerUserId };
}

async function insertScenario(
  db: Database,
  userId: string,
  domainId: string | null,
  id: string,
  name: string,
  currentText: string | null,
) {
  const now = new Date().toISOString();
  await db.insert(schema.policyScenarios).values({
    id,
    userId,
    domainId,
    name,
    preset: "allow_search_block_training",
    sourceKind: currentText === null ? "scan_snapshot" : "pasted",
    currentText,
    currentHash: currentText === null ? null : "current-hash",
    candidateText: "User-agent: *\nDisallow: /private/\n",
    candidateHash: "candidate-hash",
    candidateHeader: null,
    pathsJson: JSON.stringify(["/", "/private/x"]),
    registryVersionId: "reg_test",
    rulesetVersionId: "rules_test",
    inputHash: `input-${id}`,
    summaryJson: JSON.stringify({ summary: { cells: 2 } }),
    createdAt: now,
    updatedAt: now,
  });
}

async function insertBaseline(
  db: Database,
  userId: string,
  domainId: string,
  id: string,
  version: number,
  status: "active" | "superseded",
  payloadPruned = false,
) {
  const now = new Date().toISOString();
  await db.insert(schema.policyBaselines).values({
    id,
    domainId,
    userId,
    version,
    status,
    preset: "publisher_protection",
    pathsJson: JSON.stringify(["/"]),
    expectationsJson: JSON.stringify([{ token: "TestBot", path: "/", expected: "blocked" }]),
    referenceKind: "observed_scan",
    referenceId: null,
    referenceScanId: null,
    referenceRobotsHash: "reference-hash",
    registryVersionId: "reg_test",
    rulesetVersionId: "rules_test",
    approvedByUserId: userId,
    approvedAt: now,
    approvalReason: "=1+1",
    payloadPruned,
    supersededAt: status === "superseded" ? now : null,
    createdAt: now,
  });
}

async function insertVerifications(
  db: Database,
  baselineId: string,
  domainId: string,
  count: number,
) {
  const base = Date.parse("2026-11-01T00:00:00.000Z");
  const rows = Array.from({ length: count }, (_, i) => ({
    id: `${baselineId}_v${i}`,
    baselineId,
    domainId,
    scanId: null,
    trigger: "scheduled" as const,
    outcome: (i === count - 1 ? "website_regression" : "match") as "match" | "website_regression",
    observedRobotsHash: `observed-${i}`,
    registryVersionId: "reg_test",
    rulesetVersionId: "rules_test",
    detailsJson: JSON.stringify({ index: i }),
    notifiedAt: null,
    createdAt: new Date(base + i * 60_000).toISOString(),
  }));
  // D1 caps bound parameters at 100 per statement: 8 rows × 12 columns = 96.
  for (let i = 0; i < rows.length; i += 8) {
    await db.insert(schema.baselineVerifications).values(rows.slice(i, i + 8));
  }
}

type ExportBody = {
  schema: string;
  account: Record<string, unknown>;
  scenarios: Array<{
    name: string;
    domain: string | null;
    labels: { current: string; candidate: string };
    currentState: string;
    shares: { active: number; revoked: number; expired: number };
    registryVersion: string | null;
  }>;
  baselines: Array<{
    version: number;
    status: string;
    sourceStatus: string;
    verifications: Array<{ outcome: string }>;
    verificationsTruncated: boolean;
  }>;
  fixPacks: unknown[];
};

describe("policy data export (real D1)", () => {
  let dispose: () => Promise<void>;
  let db: Database;
  let cookieA: string;
  let cookieB: string;
  let userA: string;
  let userB: string;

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

    cookieA = await signUp("Export A");
    cookieB = await signUp("Export B");
    const a = await createDomain(db, cookieA, "export-a.example");
    const b = await createDomain(db, cookieB, "export-b.example");
    userA = a.userId;
    userB = b.userId;

    // Account A: 3 scenarios (above Free's limit of 1, as after a downgrade), one share,
    // an active baseline with 201 verifications, and a superseded, purged prior version.
    await insertScenario(db, userA, a.domainId, "sc_a1", '=HYPERLINK("x")', "User-agent: *\n");
    await insertScenario(db, userA, null, "sc_a2", "A pasted", "User-agent: *\nAllow: /\n");
    await insertScenario(db, userA, a.domainId, "sc_a3", "A snapshot", null);
    await db.insert(schema.scenarioShares).values({
      id: "share_a1",
      scenarioId: "sc_a1",
      userId: userA,
      tokenHash: SHARE_TOKEN_HASH,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      revokedAt: null,
      createdAt: new Date().toISOString(),
    });
    await insertBaseline(db, userA, a.domainId, "bl_a_v1", 1, "superseded", true);
    await insertBaseline(db, userA, a.domainId, "bl_a_v2", 2, "active");
    await insertVerifications(db, "bl_a_v2", a.domainId, EXPORT_MAX_VERIFICATIONS_PER_BASELINE + 1);

    // Account B: data that must never appear in A's export.
    await insertScenario(db, userB, b.domainId, "sc_b1", "B secret scenario", "B-only-text");
    await insertBaseline(db, userB, b.domainId, "bl_b_v1", 1, "active");
    await insertVerifications(db, "bl_b_v1", b.domainId, 2);
  }, 60_000);

  afterAll(async () => {
    await dispose();
  });

  async function exportAs(cookie: string | undefined, format?: string) {
    const query = format ? `?format=${format}` : "";
    return exportRoute(ctx(getRequest(`http://x/api/account/policy-export${query}`, cookie)));
  }

  it("rejects an unauthenticated request", async () => {
    const res = await exportAs(undefined);
    expect(res.status).toBe(401);
  });

  it("rejects an unknown format", async () => {
    const res = await exportAs(cookieA, "xml");
    expect(res.status).toBe(400);
  });

  it("returns the owner's own data as a versioned, non-cacheable JSON attachment", async () => {
    const res = await exportAs(cookieA);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="crawlpact-policy-export-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");

    const body = (await res.json()) as ExportBody;
    expect(body.schema).toBe(POLICY_EXPORT_SCHEMA);
    expect(Object.keys(body.account)).toEqual(["planId"]);
    expect(body.scenarios.map((s) => s.name).sort()).toEqual(
      ['=HYPERLINK("x")', "A pasted", "A snapshot"].sort(),
    );
    const snapshot = body.scenarios.find((s) => s.name === "A snapshot")!;
    expect(snapshot.labels).toEqual({ current: "live_observed", candidate: "simulated" });
    expect(snapshot.currentState).toBe("not_retained");
    expect(snapshot.domain).toBe("export-a.example");
    expect(body.scenarios.find((s) => s.name === "A pasted")!.labels.current).toBe("user_supplied");
    expect(body.scenarios.find((s) => s.name.startsWith("=HYPERLINK"))!.shares).toEqual({
      active: 1,
      revoked: 0,
      expired: 0,
    });
    expect(snapshot.registryVersion).toBe("test-1");

    expect(body.baselines.map((b) => [b.version, b.status, b.sourceStatus])).toEqual([
      [2, "active", "retained"],
      [1, "superseded", "purged"],
    ]);
    const active = body.baselines[0]!;
    expect(active.verifications).toHaveLength(EXPORT_MAX_VERIFICATIONS_PER_BASELINE);
    expect(active.verificationsTruncated).toBe(true);
    expect(active.verifications[0]!.outcome).toBe("website_regression"); // newest first
  });

  it("never includes another account's rows, share tokens or token hashes", async () => {
    const text = await (await exportAs(cookieA)).text();
    expect(text).not.toContain("B secret scenario");
    expect(text).not.toContain("B-only-text");
    expect(text).not.toContain("export-b.example");
    expect(text).not.toContain(userB);
    expect(text).not.toContain(SHARE_TOKEN_HASH);
    expect(text).not.toMatch(/tokenHash|token_hash/);

    const bodyB = (await (await exportAs(cookieB)).json()) as ExportBody;
    expect(bodyB.scenarios.map((s) => s.name)).toEqual(["B secret scenario"]);
    expect(bodyB.baselines).toHaveLength(1);
    expect(JSON.stringify(bodyB)).not.toContain("export-a.example");
  });

  it("keeps retained data exportable on Free after a downgrade, without charging quota", async () => {
    await db.update(schema.users).set({ planId: "agency" }).where(eq(schema.users.id, userA));
    await db.update(schema.users).set({ planId: "free" }).where(eq(schema.users.id, userA));
    const usageBefore = await db
      .select()
      .from(schema.scenarioUsage)
      .where(eq(schema.scenarioUsage.userId, userA));
    const body = (await (await exportAs(cookieA)).json()) as ExportBody;
    expect(body.account.planId).toBe("free");
    expect(body.scenarios).toHaveLength(3); // above Free's saved-scenario limit, still readable
    const usageAfter = await db
      .select()
      .from(schema.scenarioUsage)
      .where(eq(schema.scenarioUsage.userId, userA));
    expect(usageAfter).toHaveLength(usageBefore.length);
  });

  it("exports a CSV summary with formula injection neutralised and no policy text", async () => {
    const res = await exportAs(cookieA, "csv");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(/\.csv"$/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const csv = await res.text();
    const lines = csv.trim().split("\r\n");
    expect(lines[0]!.startsWith("record_type,")).toBe(true);
    expect(lines.filter((l) => l.startsWith("scenario,"))).toHaveLength(3);
    expect(lines.filter((l) => l.startsWith("baseline_version,"))).toHaveLength(2);
    expect(csv).toContain(`'=HYPERLINK`);
    expect(csv).not.toMatch(/(^|,)"?=HYPERLINK/m);
    expect(csv).not.toContain("User-agent");
  });
});
