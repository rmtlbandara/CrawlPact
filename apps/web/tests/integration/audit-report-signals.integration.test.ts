import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import type { DnsResolver } from "@crawlpact/scanner";
import { createD1TestHarness } from "./d1-harness";
import { createFakeR2Bucket } from "./fake-r2-bucket";
import { createVirtualCredential, simulateRegistration } from "./virtual-authenticator";
import { cookieFromResponse, ctx, jsonRequest, readJson } from "./test-helpers";

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const registerBegin = (await import("../../src/pages/api/auth/register/begin")).POST;
const registerFinish = (await import("../../src/pages/api/auth/register/finish")).POST;
const createDomainRoute = (await import("../../src/pages/api/domains/index")).POST;
const { getActiveRegistry } = await import("../../src/lib/registry-data");
const { runAudit } = await import("../../src/lib/run-audit");
const { persistScan } = await import("../../src/lib/persist-scan");
const { getScanReport } = await import("../../src/lib/get-scan-report");
const { selectScanResources } = await import("../../src/lib/scan-resources");
const { runDataRetentionPurge } = await import("../../src/lib/data-retention");
const { listAllDomains } = await import("../../src/lib/admin/domains");
const { getAffectedDomains, scheduleReEvaluation } = await import("../../src/lib/admin/registry");

const RP_ID = "localhost";
const ORIGIN = "http://localhost:4321";

// Real DNS-over-HTTPS resolution (the scanner's default) needs outbound
// network access this sandboxed test environment doesn't have — inject a
// fake resolver, exactly like packages/scanner/src/orchestrator.test.ts
// does, so the target-safety check passes without depending on it.
const publicResolver: DnsResolver = async () => ({ ok: true, addresses: ["93.184.216.34"] });

function makeResponse(
  status: number,
  body: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(body, { status, headers });
}

/**
 * Proves the real, end-to-end persist -> read round trip for the signal
 * data (llms.txt, llms-full.txt, RSL, Content Signals, robots meta) that
 * Part 3 Step 14 added to the report contract. This is the load-bearing
 * test for "the free tools show a real, honest scoped result" — without
 * it, the new `AuditReportResponse` fields would only be typechecked, not
 * proven to actually round-trip through D1 correctly. Calls the real
 * `runAudit` + `persistScan` pipeline directly (same functions the admin
 * and customer scan routes call) rather than going through HTTP, so a
 * custom DNS resolver can be injected.
 */
describe("audit report signal fields (llms.txt/RSL/Content Signals/robots meta) (real D1)", () => {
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

  async function runAndPersistScan(cookie: string, target: string): Promise<string> {
    const createResponse = await createDomainRoute(
      ctx(jsonRequest("http://x/domains", "POST", { target }, cookie)),
    );
    const created = await readJson<{ domainId: string; canonicalOrigin: string }>(createResponse);
    if (!created.ok) throw new Error("domain create failed");

    const registry = await getActiveRegistry(db);
    if (!registry) throw new Error("no active registry in test harness");

    const result = await runAudit(
      created.data.canonicalOrigin,
      "maximum_ai_visibility",
      registry.crawlers,
      registry.rulesetVersionId,
      { resolver: publicResolver },
    );
    expect(result.status).not.toBe("target_unavailable");

    const scanId = crypto.randomUUID();
    await persistScan(
      db,
      {
        scanId,
        targetInput: target,
        preset: "maximum_ai_visibility",
        registryVersionId: registry.registryVersionId,
        rulesetVersionId: registry.rulesetVersionId,
        domainId: created.data.domainId,
        triggeredBy: "manual",
      },
      result,
    );
    return scanId;
  }

  it("records an audit whose robots.txt answers 5xx as incomplete and unscored", async () => {
    const { cookie } = await signUpUser("Robots 5xx User");
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) {
        return makeResponse(522, "<!DOCTYPE html><html><body>Connection timed out</body></html>");
      }
      if (url.endsWith("/sitemap.xml") || url.includes("/llms") || url.includes("rsl")) {
        return makeResponse(404, "");
      }
      return makeResponse(200, "<html><head></head></html>");
    }) as unknown as typeof fetch;

    const scanId = await runAndPersistScan(cookie, "robots-5xx.example");
    const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    expect(scan?.status).toBe("incomplete");
    expect(scan?.scoreState).toBe("incomplete");
    const report = await getScanReport(db, scanId);
    expect(report?.score).toEqual({ state: "incomplete" });
    expect(report?.crawlerMatrix.every((row) => row.result === "resource_unavailable")).toBe(true);
  });

  it("renders a scan recorded under ruleset 2026.07.2 exactly as before (no re-interpretation)", async () => {
    const { cookie } = await signUpUser("Legacy Ruleset User");
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) {
        return makeResponse(200, "User-agent: *\nContent-Signal: ai-train=no\nAllow: /\n");
      }
      if (url.endsWith("/.well-known/rsl.xml")) {
        return makeResponse(200, "<license><permits>search</permits></license>");
      }
      if (url.endsWith("/sitemap.xml") || url.includes("/llms")) return makeResponse(404, "");
      return makeResponse(200, "<html><head></head></html>");
    }) as unknown as typeof fetch;

    const scanId = await runAndPersistScan(cookie, "legacy-ruleset.example");
    await db
      .insert(schema.rulesetVersions)
      .values({
        id: "rules_2026_07_2",
        versionLabel: "2026.07.2",
        description: "First published ruleset.",
        isActive: false,
        createdAt: new Date().toISOString(),
      })
      .onConflictDoNothing();
    await db
      .update(schema.scans)
      .set({ rulesetVersionId: "rules_2026_07_2" })
      .where(eq(schema.scans.id, scanId));

    const report = await getScanReport(db, scanId);
    if (!report) throw new Error("report not found");
    expect(report.rulesetVersion).toBe("2026.07.2");
    // Old regex reading of the legacy location, as originally shown.
    expect(report.rsl.discovered).toBe(true);
    expect(report.rsl.permits).toEqual(["search"]);
    expect(report.rsl.rsl10?.evaluated).toBe(false);
    expect(report.rsl.rsl10?.notEvaluatedReason).toMatch(/2026\.07\.2/);
    // The robots.txt Content-Signal line is not re-read for an old scan.
    expect(report.contentSignals.robotsTxt?.evaluated).toBe(false);
  });

  it("persists and re-derives llms.txt, llms-full.txt, RSL, Content Signals, and robots meta when they are present", async () => {
    const { cookie } = await signUpUser("Signal User");

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) {
        return makeResponse(
          200,
          "License: https://example.com/license.xml\nUser-agent: *\nContent-Signal: search=yes, ai-train=no\nAllow: /\n",
        );
      }
      if (url.endsWith("/llms-full.txt")) {
        return makeResponse(200, "# Full docs\n[API reference](/api)\n[Guide](/guide)\n");
      }
      // RSL 1.0 discovery (ruleset 2026.10.1): the licence named by robots.txt `License:`.
      if (url.endsWith("/license.xml")) {
        return makeResponse(
          200,
          '<rsl xmlns="https://rslstandard.org/rsl"><content url="/"><license><permits type="usage">search</permits><prohibits type="usage">ai-train</prohibits><payment type="subscription"><custom>https://example.com/licensing</custom></payment></license></content></rsl>',
        );
      }
      if (url.endsWith("/llms.txt")) {
        return makeResponse(200, "# Example Site\n[Docs](/docs)\n");
      }
      if (url.endsWith("/.well-known/rsl.xml")) {
        throw new Error(
          "the legacy location must not be fetched when robots.txt declares a License",
        );
      }
      if (url.endsWith("/sitemap.xml")) {
        return makeResponse(404, "");
      }
      // Homepage.
      return makeResponse(
        200,
        '<html><head><meta name="robots" content="noindex"><link rel="canonical" href="https://example.com/"></head></html>',
        { "x-robots-tag": "noindex, noarchive", "content-signal": "search=yes, ai-train=no" },
      );
    }) as unknown as typeof fetch;

    const scanId = await runAndPersistScan(cookie, "example.com");
    const report = await getScanReport(db, scanId);
    if (!report) throw new Error("report not found");

    expect(report.llmsTxt).toEqual({
      checked: true,
      found: true,
      hasH1Heading: true,
      linkedResources: ["/docs"],
      sizeBytes: expect.any(Number),
      issues: [],
    });
    expect(report.llmsFullTxt.found).toBe(true);
    expect(report.llmsFullTxt.linkedResources).toEqual(["/api", "/guide"]);

    expect(report.rsl.checked).toBe(true);
    expect(report.rsl.discovered).toBe(true);
    expect(report.rsl.permits).toEqual(["usage: search"]);
    expect(report.rsl.prohibits).toEqual(["usage: ai-train"]);
    expect(report.rsl.paymentTerms).toEqual(["subscription"]);
    expect(report.rsl.rsl10).toMatchObject({
      evaluated: true,
      discovery: {
        method: "robots_license",
        url: "https://example.com/license.xml",
        lineNumber: 1,
      },
      retrieved: true,
      conformant: true,
    });
    expect(report.rsl.rsl10?.contents[0]?.licenses[0]?.usage).toEqual({
      search: "permitted",
      "ai-index": "not_permitted",
      "ai-input": "not_permitted",
      "ai-train": "prohibited",
    });

    expect(report.contentSignals.checked).toBe(true);
    expect(report.contentSignals.present).toBe(true);
    expect(report.contentSignals.recognised).toEqual({ search: "yes", "ai-train": "no" });
    expect(report.contentSignals.robotsTxt).toMatchObject({
      evaluated: true,
      declarationCount: 1,
      groups: [
        expect.objectContaining({
          userAgents: ["*"],
          isWildcard: true,
          signals: { search: "yes", "ai-train": "no" },
          evidenceLines: { search: [3], "ai-train": [3] },
        }),
      ],
      issues: [],
    });

    // robots.txt syntax is now surfaced: the Content-Signal and License lines are info notes.
    expect(report.robotsTxt?.found).toBe(true);
    expect(report.robotsTxt?.issues.every((issue) => issue.severity === "info")).toBe(true);

    expect(report.robotsMeta.checked).toBe(true);
    expect(report.robotsMeta.metaRobots).toBe("noindex");
    expect(report.robotsMeta.canonicalUrl).toBe("https://example.com/");
    expect(report.robotsMeta.xRobotsTag).toEqual(["noindex", "noarchive"]);

    // The crawler matrix now carries the matched robots.txt line number too.
    expect(report.crawlerMatrix[0]?.matchedLineNumber).not.toBeUndefined();

    // This harness's fixture registry has no crawler matching a governed
    // robots.txt-compliance caveat entry, so the field is present and null
    // — see build-crawler-matrix-row.test.ts for the positive-path proof
    // (this file's fixture registry is intentionally minimal; see
    // d1-harness.ts's "TestBot" comment).
    expect(report.crawlerMatrix[0]?.robotsComplianceCaveat ?? null).toBeNull();
  });

  it("honestly reports checked-but-absent (not fabricated 'not found') when none of these signals exist", async () => {
    const { cookie } = await signUpUser("Absent Signal User");

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return makeResponse(200, "User-agent: *\nAllow: /\n");
      if (url.endsWith("/llms.txt") || url.endsWith("/llms-full.txt")) return makeResponse(404, "");
      if (url.endsWith("/.well-known/rsl.xml")) return makeResponse(404, "");
      if (url.endsWith("/sitemap.xml")) return makeResponse(404, "");
      return makeResponse(200, "<html><head></head><body>hi</body></html>");
    }) as unknown as typeof fetch;

    const scanId = await runAndPersistScan(cookie, "example.net");
    const report = await getScanReport(db, scanId);
    if (!report) throw new Error("report not found");

    expect(report.llmsTxt.checked).toBe(true);
    expect(report.llmsTxt.found).toBe(false);
    expect(report.llmsFullTxt.checked).toBe(true);
    expect(report.llmsFullTxt.found).toBe(false);

    expect(report.rsl.checked).toBe(true);
    expect(report.rsl.discovered).toBe(false);

    expect(report.contentSignals.checked).toBe(true);
    expect(report.contentSignals.present).toBe(false);
    expect(report.contentSignals.raw).toBeNull();

    expect(report.robotsMeta.checked).toBe(true);
    expect(report.robotsMeta.metaRobots).toBeNull();
    expect(report.robotsMeta.xRobotsTag).toEqual([]);
  });

  it("stores html_meta as a minimised evidence blob with a resource hash, not the raw HTML (Phase 11, RISK-007)", async () => {
    const { cookie } = await signUpUser("Storage Reduction User");

    const homepageHtml =
      '<html><head><meta name="robots" content="noindex"><link rel="canonical" href="https://example.com/"></head></html>';
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return makeResponse(200, "User-agent: *\nAllow: /\n");
      if (url.endsWith("/llms.txt") || url.endsWith("/llms-full.txt")) return makeResponse(404, "");
      if (url.endsWith("/.well-known/rsl.xml")) return makeResponse(404, "");
      if (url.endsWith("/sitemap.xml")) return makeResponse(404, "");
      return makeResponse(200, homepageHtml);
    }) as unknown as typeof fetch;

    const scanId = await runAndPersistScan(cookie, "example.org");

    const [row] = await selectScanResources(db)
      .where(eq(schema.scanResources.id, `${scanId}_html_meta`))
      .limit(1);
    if (!row) throw new Error("html_meta resource row not found");

    expect(row.snapshotText).not.toBeNull();
    expect(row.snapshotText!.length).toBeLessThan(homepageHtml.length + 500);
    const parsed = JSON.parse(row.snapshotText!) as { format: string };
    expect(parsed.format).toBe("html_meta_evidence_v1");
    expect(row.resourceHash).not.toBeNull();
    expect(row.resourceHash).toMatch(/^[0-9a-f]{64}$/);

    // The report layer still reads the same, correct signals back out of
    // the minimised blob as it did from the old raw-HTML format.
    const report = await getScanReport(db, scanId);
    if (!report) throw new Error("report not found");
    expect(report.robotsMeta.metaRobots).toBe("noindex");
    expect(report.robotsMeta.canonicalUrl).toBe("https://example.com/");
  });

  // Real network call (runAndPersistScan against example.co) — under full-suite
  // system load this can exceed vitest's default 5000ms, same class of flake
  // fixed for the Phase 11 retention test in PR #87; same fix here.
  it(
    "still reads a pre-Phase-11 html_meta row that holds raw HTML instead of the minimised blob (backward compatibility)",
    { timeout: 20_000 },
    async () => {
      const { cookie } = await signUpUser("Legacy Row User");
      const scanId = await runAndPersistScan(cookie, "example.co");

      // Simulate a row written before this phase: overwrite the
      // just-persisted (minimised) html_meta row with raw HTML, exactly as
      // the old code path used to store it. Old rows are never rewritten by
      // this phase, so this is the real, permanent shape they're in.
      await db
        .update(schema.scanResources)
        .set({
          snapshotText:
            '<html><head><meta name="robots" content="noindex, nofollow"><link rel="canonical" href="https://legacy.example/"></head></html>',
          resourceHash: null,
        })
        .where(eq(schema.scanResources.id, `${scanId}_html_meta`));

      const report = await getScanReport(db, scanId);
      if (!report) throw new Error("report not found");
      expect(report.robotsMeta.checked).toBe(true);
      expect(report.robotsMeta.metaRobots).toBe("noindex, nofollow");
      expect(report.robotsMeta.canonicalUrl).toBe("https://legacy.example/");
    },
  );

  it("populates a SHA-256 resource_hash for every fetched resource type, not just html_meta (Phase 11, resource hashing)", async () => {
    const { cookie } = await signUpUser("Resource Hash User");

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return makeResponse(200, "User-agent: *\nAllow: /\n");
      if (url.endsWith("/llms.txt")) return makeResponse(200, "# Hash Test\n");
      if (url.endsWith("/llms-full.txt")) return makeResponse(404, "");
      if (url.endsWith("/.well-known/rsl.xml")) return makeResponse(404, "");
      if (url.endsWith("/sitemap.xml")) return makeResponse(404, "");
      return makeResponse(200, "<html><head></head><body>hash me</body></html>");
    }) as unknown as typeof fetch;

    const scanId = await runAndPersistScan(cookie, "example.dev");

    const rows = await db
      .select()
      .from(schema.scanResources)
      .where(eq(schema.scanResources.scanId, scanId));

    const robotsRow = rows.find((r) => r.resourceType === "robots_txt");
    const llmsRow = rows.find((r) => r.resourceType === "llms_txt");
    const htmlMetaRow = rows.find((r) => r.resourceType === "html_meta");

    for (const row of [robotsRow, llmsRow, htmlMetaRow]) {
      expect(row?.resourceHash).toMatch(/^[0-9a-f]{64}$/);
    }
    // Different fetched bodies must hash differently — a real digest, not a
    // constant placeholder.
    expect(robotsRow?.resourceHash).not.toBe(llmsRow?.resourceHash);
    expect(robotsRow?.resourceHash).not.toBe(htmlMetaRow?.resourceHash);
  });

  it("stores each distinct snapshot once and still reads every scan's report (migration 0054)", async () => {
    const robots = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n";
    let llms = "# First version\n";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return makeResponse(200, robots);
      if (url.endsWith("/llms.txt")) return makeResponse(200, llms);
      if (url.endsWith("/llms-full.txt")) return makeResponse(404, "");
      if (url.endsWith("/.well-known/rsl.xml")) return makeResponse(404, "");
      if (url.endsWith("/sitemap.xml")) return makeResponse(404, "");
      return makeResponse(200, "<html><head><title>dedup</title></head><body>same</body></html>");
    }) as unknown as typeof fetch;

    const blobsBefore = (
      await db.select({ hash: schema.snapshotBlobs.hash }).from(schema.snapshotBlobs)
    ).length;
    const first = await runAndPersistScan(
      (await signUpUser("Snapshot Dedup one")).cookie,
      "dedup-one.example",
    );
    const blobsAfterFirst = (
      await db.select({ hash: schema.snapshotBlobs.hash }).from(schema.snapshotBlobs)
    ).length;
    const second = await runAndPersistScan(
      (await signUpUser("Snapshot Dedup two")).cookie,
      "dedup-two.example",
    );
    const blobsAfterSecond = (
      await db.select({ hash: schema.snapshotBlobs.hash }).from(schema.snapshotBlobs)
    ).length;
    llms = "# Second version\n";
    const third = await runAndPersistScan(
      (await signUpUser("Snapshot Dedup three")).cookie,
      "dedup-three.example",
    );
    const blobsAfterThird = (
      await db.select({ hash: schema.snapshotBlobs.hash }).from(schema.snapshotBlobs)
    ).length;

    // The first scan adds blobs; an identical rescan adds none; one changed file adds exactly one.
    expect(blobsAfterFirst).toBeGreaterThan(blobsBefore);
    expect(blobsAfterSecond).toBe(blobsAfterFirst);
    expect(blobsAfterThird).toBe(blobsAfterSecond + 1);

    const raw = await db
      .select()
      .from(schema.scanResources)
      .where(eq(schema.scanResources.scanId, second));
    const rawRobots = raw.find((r) => r.resourceType === "robots_txt");
    expect(rawRobots?.snapshotText).toBeNull();
    expect(rawRobots?.snapshotHash).toMatch(/^[0-9a-f]{64}$/);

    const [firstRobots] = await selectScanResources(db).where(
      eq(schema.scanResources.id, `${first}_robots_txt`),
    );
    expect(firstRobots?.snapshotText).toBe(robots);
    const [thirdLlms] = await selectScanResources(db).where(
      eq(schema.scanResources.id, `${third}_llms_txt`),
    );
    expect(thirdLlms?.snapshotText).toBe("# Second version\n");

    const reportsBefore = await Promise.all(
      [first, second, third].map((id) => getScanReport(db, id)),
    );
    for (const report of reportsBefore) expect(report).not.toBeNull();

    // Restore drill (DISASTER_RECOVERY_RUNBOOK.md, "Rolling back past migration 0054"): copying
    // the shared text back inline must reproduce every report exactly, byte for byte.
    await db.run(sql`UPDATE scan_resources
      SET snapshot_text = (SELECT b.text FROM snapshot_blobs b WHERE b.hash = scan_resources.snapshot_hash)
      WHERE snapshot_text IS NULL AND snapshot_hash IS NOT NULL`);
    const rehydrated = await db
      .select()
      .from(schema.scanResources)
      .where(eq(schema.scanResources.id, `${second}_robots_txt`));
    expect(rehydrated[0]?.snapshotText).toBe(robots);
    const reportsAfter = await Promise.all(
      [first, second, third].map((id) => getScanReport(db, id)),
    );
    expect(JSON.stringify(reportsAfter)).toBe(JSON.stringify(reportsBefore));
  });

  it("stores each distinct evaluation once, rebuilds identical rows, and keeps a changed ruleset separate (migration 0055)", async () => {
    let robots = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return makeResponse(200, robots);
      if (url.includes("/llms") || url.endsWith("/sitemap.xml") || url.endsWith("/rsl.xml")) {
        return makeResponse(404, "");
      }
      return makeResponse(
        200,
        '<html><head><meta name="robots" content="index, follow"></head><body>x</body></html>',
      );
    }) as unknown as typeof fetch;

    const { cookie } = await signUpUser("Evaluation Dedup");
    const created = await readJson<{ domainId: string; canonicalOrigin: string }>(
      await createDomainRoute(
        ctx(
          jsonRequest("http://x/domains", "POST", { target: "evaluation-dedup.example" }, cookie),
        ),
      ),
    );
    if (!created.ok) throw new Error("domain create failed");
    const registry = await getActiveRegistry(db);
    if (!registry) throw new Error("no active registry in test harness");
    const searchBot = registry.crawlers.find((c) => c.purpose === "search");
    if (!searchBot) throw new Error("no search crawler in test registry");
    robots = `User-agent: ${searchBot.userAgentToken}\nDisallow: /\n\nUser-agent: *\nAllow: /\n`;
    const scan = async (
      rulesetVersionId = registry.rulesetVersionId,
      evaluationBlobMaxBytes?: number,
    ) => {
      const result = await runAudit(
        created.data.canonicalOrigin,
        "maximum_ai_visibility",
        registry.crawlers,
        rulesetVersionId,
        { resolver: publicResolver },
      );
      const scanId = crypto.randomUUID();
      await persistScan(
        db,
        {
          scanId,
          targetInput: "evaluation-dedup.example",
          preset: "maximum_ai_visibility",
          registryVersionId: registry.registryVersionId,
          rulesetVersionId,
          domainId: created.data.domainId,
          triggeredBy: "scheduled",
          evaluationBlobMaxBytes,
        },
        result,
      );
      return { scanId, result };
    };
    const blobCount = async () =>
      (await db.select({ hash: schema.evaluationBlobs.hash }).from(schema.evaluationBlobs)).length;
    const hashOf = async (id: string) =>
      (
        await db
          .select({ h: schema.scans.evaluationHash })
          .from(schema.scans)
          .where(eq(schema.scans.id, id))
      )[0]?.h;

    const before = await blobCount();
    const a = await scan();
    const afterFirst = await blobCount();
    const b = await scan();
    expect(afterFirst).toBe(before + 1);
    expect(await blobCount()).toBe(afterFirst);
    expect(await hashOf(b.scanId)).toBe(await hashOf(a.scanId));
    expect(a.result.findings.length).toBeGreaterThan(0);

    // No per-scan rows any more; the views rebuild them with per-scan ids and timestamps.
    const rawRows = await db.all<{ n: number }>(
      sql`SELECT (SELECT count(*) FROM scan_crawler_results WHERE scan_id IN (${a.scanId}, ${b.scanId}))
        + (SELECT count(*) FROM findings WHERE scan_id IN (${a.scanId}, ${b.scanId})) AS n`,
    );
    expect(rawRows[0]?.n).toBe(0);
    const crawlerRows = await db
      .select()
      .from(schema.scanCrawlerResultsAll)
      .where(eq(schema.scanCrawlerResultsAll.scanId, b.scanId));
    expect(crawlerRows).toEqual(
      b.result.crawlerEvaluations.map((e) => ({
        id: `${b.scanId}_${e.crawlerId}`,
        scanId: b.scanId,
        crawlerId: e.crawlerId,
        result: e.result,
        matchedRule: e.matchedRule,
        matchedLineNumber: e.matchedLineNumber,
        evaluationExplanation: null,
        sourceResourceId: `${b.scanId}_robots_txt`,
      })),
    );
    const [bScan] = await db.select().from(schema.scans).where(eq(schema.scans.id, b.scanId));
    const findingRows = await db
      .select()
      .from(schema.findingsAll)
      .where(eq(schema.findingsAll.scanId, b.scanId));
    expect(findingRows.map((f) => f.id)).toEqual(
      b.result.findings.slice(0, findingRows.length).map((_, i) => `${b.scanId}_finding_${i}`),
    );
    // created_at is recorded per scan where the findings rows used to be stamped.
    expect(bScan?.evaluatedAt).toBeTruthy();
    expect((bScan?.evaluatedAt ?? "") >= (bScan?.completedAt ?? "")).toBe(true);
    expect(findingRows.every((f) => f.createdAt === bScan?.evaluatedAt)).toBe(true);
    expect(findingRows.every((f) => f.rulesetVersionId === registry.rulesetVersionId)).toBe(true);
    expect(findingRows[0]?.fingerprint).toBe(b.result.findings[0]?.fingerprint);

    // A different ruleset always gets its own record and is evaluated afresh,
    // even though the website files are byte-identical.
    await db
      .insert(schema.rulesetVersions)
      .values({
        id: "rules_2026_07_2",
        versionLabel: "2026.07.2",
        description: "First published ruleset.",
        isActive: false,
        createdAt: new Date().toISOString(),
      })
      .onConflictDoNothing();
    const older = await scan("rules_2026_07_2");
    expect(await blobCount()).toBe(afterFirst + 1);
    expect(await hashOf(older.scanId)).not.toBe(await hashOf(a.scanId));
    const olderFindings = await db
      .select({ ruleset: schema.findingsAll.rulesetVersionId })
      .from(schema.findingsAll)
      .where(eq(schema.findingsAll.scanId, older.scanId));
    expect(olderFindings.length).toBeGreaterThan(0);
    expect(olderFindings.every((f) => f.ruleset === "rules_2026_07_2")).toBe(true);

    // A changed website file changes the evaluation and stores a new record.
    robots = `User-agent: ${searchBot.userAgentToken}\nDisallow: /evaluation-dedup-private/\n`;
    const changed = await scan();
    expect(await blobCount()).toBe(afterFirst + 2);
    expect(await hashOf(changed.scanId)).not.toBe(await hashOf(a.scanId));

    // An evaluation over the size cap (D1 limits a row to 2,000,000 bytes) keeps per-scan rows,
    // and readers see the same values as for a shared evaluation.
    robots = `User-agent: ${searchBot.userAgentToken}\nDisallow: /\n\nUser-agent: *\nAllow: /\n`;
    const blobsBeforeOversized = await blobCount();
    const oversized = await scan(registry.rulesetVersionId, 1);
    expect(await hashOf(oversized.scanId)).toBeNull();
    expect(await blobCount()).toBe(blobsBeforeOversized);
    const strip = (rows: object[], scanId: string) =>
      rows.map((row) => JSON.parse(JSON.stringify(row).split(scanId).join("SCAN")));
    const oversizedCrawlers = await db
      .select()
      .from(schema.scanCrawlerResults)
      .where(eq(schema.scanCrawlerResults.scanId, oversized.scanId));
    expect(strip(oversizedCrawlers, oversized.scanId)).toEqual(strip(crawlerRows, b.scanId));
    const [oversizedScan] = await db
      .select()
      .from(schema.scans)
      .where(eq(schema.scans.id, oversized.scanId));
    const oversizedFindings = await db
      .select()
      .from(schema.findingsAll)
      .where(eq(schema.findingsAll.scanId, oversized.scanId));
    expect(oversizedFindings.length).toBe(findingRows.length);
    expect(oversizedFindings.every((f) => f.createdAt === oversizedScan?.evaluatedAt)).toBe(true);
    const sameExceptTime = (rows: typeof findingRows, scanId: string) =>
      strip(
        rows.map((f) => ({ ...f, createdAt: "" })),
        scanId,
      );
    expect(sameExceptTime(oversizedFindings, oversized.scanId)).toEqual(
      sameExceptTime(findingRows, b.scanId),
    );
    expect(JSON.stringify((await getScanReport(db, oversized.scanId))?.crawlerMatrix)).toBe(
      JSON.stringify((await getScanReport(db, b.scanId))?.crawlerMatrix),
    );

    const ids = [a.scanId, b.scanId, older.scanId, changed.scanId];
    const reportsBefore = await Promise.all(ids.map((id) => getScanReport(db, id)));
    expect(reportsBefore[1]?.findings.length).toBeGreaterThan(0);
    expect(reportsBefore[1]?.crawlerMatrix.length).toBe(b.result.crawlerEvaluations.length);
    expect(JSON.stringify(reportsBefore[1]?.findings)).toBe(
      JSON.stringify(reportsBefore[0]?.findings),
    );

    // Admin lookups read the latest scan's shared evaluation without joining the whole view.
    await db
      .update(schema.domains)
      .set({ lastScanId: b.scanId })
      .where(eq(schema.domains.id, created.data.domainId));
    const listed = (await listAllDomains(db)).find((r) => r.domain.id === created.data.domainId);
    expect(listed?.criticalFindingsCount).toBe(
      findingRows.filter((f) => f.severity === "critical").length,
    );
    const affected = await getAffectedDomains(db, [searchBot.id]);
    expect(affected.map((d) => d.domainId)).toContain(created.data.domainId);
    expect(
      (await getAffectedDomains(db, ["crawler-not-in-registry"])).map((d) => d.domainId),
    ).not.toContain(created.data.domainId);
    // Re-evaluating more domains than D1's 100 bound parameters still updates every one.
    const many = [...Array.from({ length: 150 }, (_, i) => `absent-${i}`), created.data.domainId];
    expect(await scheduleReEvaluation(db, many)).toBe(151);
    const [rescheduled] = await db
      .select({ next: schema.domains.nextScanAt })
      .from(schema.domains)
      .where(eq(schema.domains.id, created.data.domainId));
    expect(rescheduled?.next).toBeTruthy();

    // Pruning one scan cannot remove evidence another scan still needs.
    const shared = await hashOf(a.scanId);
    await expect(
      db.run(sql`DELETE FROM evaluation_blobs WHERE hash = ${shared}`),
    ).rejects.toThrow();
    await db.run(sql`DELETE FROM scan_resources WHERE scan_id = ${a.scanId}`);
    await db.run(sql`DELETE FROM scans WHERE id = ${a.scanId}`);
    const swept = await runDataRetentionPurge(db, new Date());
    expect(await hashOf(b.scanId)).toBe(shared);
    expect(JSON.stringify(await getScanReport(db, b.scanId))).toBe(
      JSON.stringify(reportsBefore[1]),
    );
    expect(swept.categories.orphaned_evaluation_blobs.affected).toBe(0);
    // Once its last scan is gone, the record is swept.
    await db.run(sql`DELETE FROM scan_resources WHERE scan_id = ${changed.scanId}`);
    const changedHash = await hashOf(changed.scanId);
    await db.run(sql`DELETE FROM scans WHERE id = ${changed.scanId}`);
    const dry = await runDataRetentionPurge(db, new Date(), { dryRun: true });
    expect(dry.categories.orphaned_evaluation_blobs.wouldAffect).toBe(1);
    const sweptChanged = await runDataRetentionPurge(db, new Date());
    expect(sweptChanged.categories.orphaned_evaluation_blobs.affected).toBe(1);
    const gone = await db
      .select()
      .from(schema.evaluationBlobs)
      .where(eq(schema.evaluationBlobs.hash, changedHash ?? ""));
    expect(gone).toHaveLength(0);

    // Restore drill (DISASTER_RECOVERY_RUNBOOK.md, "Rolling back past migration 0055"). A scan
    // lands between the copies and the release; it keeps its pointer and its data.
    const copyCrawlers = sql`INSERT OR IGNORE INTO scan_crawler_results (id, scan_id, crawler_id,
      result, matched_rule, matched_line_number, evaluation_explanation, source_resource_id)
      SELECT id, scan_id, crawler_id, result, matched_rule, matched_line_number,
      evaluation_explanation, source_resource_id FROM scan_crawler_results_all`;
    const copyFindings = sql`INSERT OR IGNORE INTO findings (id, scan_id, finding_code, severity,
      category, title, summary, evidence, affected_crawler_id, business_impact, recommended_action,
      confidence, source_url, ruleset_version_id, created_at, fingerprint)
      SELECT id, scan_id, finding_code, severity, category, title, summary, evidence,
      affected_crawler_id, business_impact, recommended_action, confidence, source_url,
      ruleset_version_id, created_at, fingerprint FROM findings_all`;
    const release = sql`UPDATE scans SET evaluation_hash = NULL
      WHERE evaluation_hash IS NOT NULL
        AND (SELECT count(*) FROM scan_crawler_results r WHERE r.scan_id = scans.id)
          = (SELECT json_array_length(b.crawler_results) FROM evaluation_blobs b
             WHERE b.hash = scans.evaluation_hash)
        AND (SELECT count(*) FROM findings f WHERE f.scan_id = scans.id)
          = (SELECT json_array_length(b.findings) FROM evaluation_blobs b
             WHERE b.hash = scans.evaluation_hash)`;
    const viewSnapshot = async () => ({
      crawlers: await db.all(sql`SELECT * FROM scan_crawler_results_all ORDER BY scan_id, id`),
      findings: await db.all(sql`SELECT * FROM findings_all ORDER BY scan_id, id`),
    });
    const viewsBefore = await viewSnapshot();
    await db.run(copyCrawlers);
    // Reads during the rollback see each row exactly once.
    expect(await viewSnapshot()).toEqual(viewsBefore);
    const late = await scan();
    // The reference for the restored tables: everything readers saw before the rollback finished.
    const viewsMid = await viewSnapshot();
    await db.run(copyFindings);
    await db.run(release);
    expect(await hashOf(late.scanId)).toBeTruthy();
    const lateReport = JSON.stringify(await getScanReport(db, late.scanId));
    expect(JSON.parse(lateReport).findings.length).toBeGreaterThan(0);
    // Repeating the procedure finishes the job and changes nothing already copied.
    await db.run(copyCrawlers);
    await db.run(copyFindings);
    await db.run(release);
    const pointers = await db.all<{ n: number }>(
      sql`SELECT count(*) AS n FROM scans WHERE evaluation_hash IS NOT NULL`,
    );
    expect(pointers[0]?.n).toBe(0);
    // The tables now hold exactly what the views showed, column for column.
    const tables = {
      crawlers: await db.all(sql`SELECT * FROM scan_crawler_results ORDER BY scan_id, id`),
      findings: await db.all(sql`SELECT * FROM findings ORDER BY scan_id, id`),
    };
    expect(tables).toEqual(viewsMid);
    const reportsAfter = await Promise.all(
      [b.scanId, older.scanId, late.scanId].map((id) => getScanReport(db, id)),
    );
    expect(JSON.stringify(reportsAfter.slice(0, 2))).toBe(
      JSON.stringify([reportsBefore[1], reportsBefore[2]]),
    );
    expect(JSON.stringify(reportsAfter[2])).toBe(lateReport);
  });

  it("stores sitemap as its already-computed SitemapValidation result, not the raw XML (Phase 11, RISK-007)", async () => {
    const { cookie } = await signUpUser("Sitemap Storage User");

    const sitemapXml =
      `<?xml version="1.0"?><urlset><url><loc>https://example.io/a</loc></url></urlset>` +
      "x".repeat(5_000);
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return makeResponse(200, "User-agent: *\nAllow: /\n");
      if (url.endsWith("/llms.txt") || url.endsWith("/llms-full.txt")) return makeResponse(404, "");
      if (url.endsWith("/.well-known/rsl.xml")) return makeResponse(404, "");
      if (url.endsWith("/sitemap.xml")) return makeResponse(200, sitemapXml);
      return makeResponse(200, "<html><head></head><body>hi</body></html>");
    }) as unknown as typeof fetch;

    const scanId = await runAndPersistScan(cookie, "example.io");

    const [row] = await selectScanResources(db)
      .where(eq(schema.scanResources.id, `${scanId}_sitemap`))
      .limit(1);
    if (!row) throw new Error("sitemap resource row not found");

    expect(row.snapshotText).not.toBeNull();
    expect(row.snapshotText!.length).toBeLessThan(sitemapXml.length / 2);
    const parsed = JSON.parse(row.snapshotText!) as {
      looksLikeSitemap: boolean;
      sampledUrls: string[];
    };
    expect(parsed.looksLikeSitemap).toBe(true);
    expect(parsed.sampledUrls).toEqual(["https://example.io/a"]);
  });
});
