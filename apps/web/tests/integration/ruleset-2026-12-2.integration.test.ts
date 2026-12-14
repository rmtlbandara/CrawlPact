import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import type { DnsResolver } from "@crawlpact/scanner";
import { RULESET_2026_12_1, RULESET_2026_12_2 } from "@crawlpact/policy";
import type { PolicyPreset } from "@crawlpact/policy";
import { createD1TestHarness } from "./d1-harness";
import { createFakeR2Bucket } from "./fake-r2-bucket";

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const { runAudit } = await import("../../src/lib/run-audit");
const { persistScan } = await import("../../src/lib/persist-scan");
const { getScanReport } = await import("../../src/lib/get-scan-report");
const { loadReportViewData } = await import("../../src/lib/report-view-data");

// Same injected resolver as audit-report-signals.integration.test.ts: no outbound DNS here.
const publicResolver: DnsResolver = async () => ({ ok: true, addresses: ["93.184.216.34"] });

const CRAWLERS = [
  {
    id: "crw_t_gptbot",
    name: "GPTBot",
    operatorName: "OpenAI",
    token: "GPTBot",
    purpose: "training",
  },
  {
    id: "crw_t_googlebot",
    name: "Googlebot",
    operatorName: "Google",
    token: "Googlebot",
    purpose: "search",
  },
  {
    id: "crw_t_oai",
    name: "OAI-SearchBot",
    operatorName: "OpenAI",
    token: "OAI-SearchBot",
    purpose: "search",
  },
  {
    id: "crw_t_applebot",
    name: "Applebot",
    operatorName: "Apple",
    token: "Applebot",
    purpose: "mixed",
  },
] as const;

const registryRows = CRAWLERS.map((crawler) => ({
  id: crawler.id,
  name: crawler.name,
  operatorName: crawler.operatorName,
  userAgentToken: crawler.token,
  purpose: crawler.purpose,
  lifecycleStatus: "active" as const,
  replacementCrawlerId: null,
}));

const HTML_404 =
  "<!DOCTYPE html>\n<html>\n<head><title>404 Not Found</title></head>\n<body>\n<h1>Not Found</h1>\n<p>The requested URL was not found on this server.</p>\n</body>\n</html>\n";

/** Stubs every fetch: robots.txt answers with the given status/body, everything else 404. */
function stubSite(robotsStatus: number, robotsBody: string): string[] {
  const requested: string[] = [];
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    requested.push(url);
    if (url.endsWith("/robots.txt")) return new Response(robotsBody, { status: robotsStatus });
    if (url.endsWith("/")) return new Response("<html><head></head></html>", { status: 200 });
    return new Response(HTML_404, { status: 404 });
  }) as unknown as typeof fetch;
  return requested;
}

describe("ruleset 2026.12.2 — RFC 9309 robots.txt status handling and sitemap neutrality (real runAudit + D1)", () => {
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
      PUBLIC_SITE_URL: "http://localhost:4321",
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
      AUDIT_ENGINE_ENABLED: "false",
    };
    const now = new Date().toISOString();
    for (const crawler of CRAWLERS) {
      await harness.db
        .prepare(
          `INSERT INTO crawlers (id, operator_id, name, user_agent_token, purpose, description,
             official_source_url, lifecycle_status, first_verified_at, last_verified_at, created_at, updated_at)
           VALUES (?, 'op_test', ?, ?, ?, 'Test fixture', 'https://example.test/crawler', 'active', ?, ?, ?, ?)`,
        )
        .bind(crawler.id, crawler.name, crawler.token, crawler.purpose, now, now, now, now)
        .run();
    }
    for (const [id, label] of [
      [RULESET_2026_12_1, "2026.12.1"],
      [RULESET_2026_12_2, "2026.12.2"],
    ] as const) {
      await db.insert(schema.rulesetVersions).values({
        id,
        versionLabel: label,
        description: "Test fixture copy of the published ruleset id.",
        isActive: false,
        createdAt: now,
      });
    }
  });

  afterAll(async () => {
    await dispose();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  async function audit(
    rulesetVersion: string,
    preset: PolicyPreset = "allow_search_block_training",
  ) {
    return runAudit("https://example.com", preset, registryRows, rulesetVersion, {
      resolver: publicResolver,
    });
  }

  async function auditAndPersist(rulesetVersion: string) {
    const result = await audit(rulesetVersion);
    const scanId = crypto.randomUUID();
    await persistScan(
      db,
      {
        scanId,
        targetInput: "example.com",
        preset: "allow_search_block_training",
        registryVersionId: "reg_test",
        rulesetVersionId: rulesetVersion,
        triggeredBy: "manual",
      },
      result,
    );
    return { result, scanId };
  }

  function breakdown(result: Awaited<ReturnType<typeof audit>>) {
    if (result.score.state !== "scored") throw new Error(`expected a score, got ${result.status}`);
    return result.score.categoryBreakdown;
  }

  it("404 with an HTML error page: scored as 'no robots.txt file', never parsed, persisted and rendered from an empty file", async () => {
    const requested = stubSite(404, HTML_404);
    const { result, scanId } = await auditAndPersist(RULESET_2026_12_2);

    expect(result.status).toBe("completed");
    expect(result.score.state).toBe("scored");
    // No HTML-line syntax penalties, and a 404 /sitemap.xml is absence, not a broken sitemap.
    expect(breakdown(result).syntax_evaluation).toBe(100);
    expect(breakdown(result).resource_availability).toBe(100);
    expect(result.crawlerEvaluations.map((row) => row.result)).toEqual([
      "no_explicit_rule",
      "no_explicit_rule",
      "no_explicit_rule",
      "no_explicit_rule",
    ]);
    expect(result.originalRobotsText).toBeNull();
    expect(result.proposedRobotsText).not.toContain("<");
    expect(result.proposedRobotsText).not.toContain("Not Found");
    // Every crawler is no_explicit_rule, so nothing conflicts and nothing is added: the proposed
    // file is an empty robots.txt, never the error page.
    expect(result.diff).toEqual([]);
    expect(result.proposedRobotsText.trim()).toBe("");
    expect(requested).toContain("https://example.com/sitemap.xml");

    const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    expect(scan?.scoreState).toBe("scored");
    expect(scan?.rulesetVersionId).toBe(RULESET_2026_12_2);
    const report = await getScanReport(db, scanId);
    expect(report?.robotsTxt?.found).toBe(false);
    expect(report?.robotsTxt?.statusCode).toBe(404);
    expect(report?.crawlerMatrix.every((row) => row.result === "no_explicit_rule")).toBe(true);
    const view = await loadReportViewData(db, scanId);
    expect(view.proposedRobotsText).not.toContain("<");
    expect(view.proposedRobotsText).toBe(result.proposedRobotsText);
    expect(view.diffLines).toEqual([]);
  });

  it("403 whose body says 'Disallow: /': no blocked result, no critical finding, nothing from the body is used", async () => {
    const requested = stubSite(
      403,
      "User-agent: *\nContent-Signal: ai-train=no\nDisallow: /\nSitemap: https://example.com/from-403.xml\n",
    );
    const result = await audit(RULESET_2026_12_2);

    expect(result.score.state).toBe("scored");
    expect(result.crawlerEvaluations.some((row) => row.result === "blocked")).toBe(false);
    expect(result.findings.some((finding) => finding.severity === "critical")).toBe(false);
    expect(result.originalRobotsText).toBeNull();
    expect(result.proposedRobotsText).not.toContain("Disallow: /\nSitemap");
    expect(result.scanSignals.robotsContentSignals).toBeNull();
    expect(requested).not.toContain("https://example.com/from-403.xml");
    expect(breakdown(result).syntax_evaluation).toBe(100);
  });

  it("429 is unreachable: incomplete and unscored, like a 5xx", async () => {
    stubSite(429, "");
    const { result, scanId } = await auditAndPersist(RULESET_2026_12_2);
    expect(result.status).toBe("incomplete");
    expect(result.score).toEqual({ state: "incomplete" });
    expect(result.crawlerEvaluations.every((row) => row.result === "resource_unavailable")).toBe(
      true,
    );
    const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    expect(scan?.status).toBe("incomplete");
    expect(scan?.scoreState).toBe("incomplete");
  });

  it("410 'Gone' is treated as absent, with no syntax penalty for the body", async () => {
    stubSite(410, "Gone");
    const result = await audit(RULESET_2026_12_2);
    expect(result.status).toBe("completed");
    expect(breakdown(result).syntax_evaluation).toBe(100);
    expect(result.originalRobotsText).toBeNull();
    expect(result.proposedRobotsText).not.toContain("Gone");
  });

  it("5xx stays incomplete under 2026.12.2", async () => {
    stubSite(503, "");
    const result = await audit(RULESET_2026_12_2);
    expect(result.status).toBe("incomplete");
  });

  it("Applebot follows a Googlebot group under 2026.12.2 only", async () => {
    stubSite(200, "User-agent: Googlebot\nAllow: /\n\nUser-agent: *\nDisallow: /\n");
    const applebot = (r: Awaited<ReturnType<typeof audit>>) =>
      r.crawlerEvaluations.find((row) => row.userAgentToken === "Applebot")!;
    expect(applebot(await audit(RULESET_2026_12_2)).result).toBe("allowed");
    expect(applebot(await audit(RULESET_2026_12_1)).result).toBe("blocked");
  });

  describe("replay: a 2026.12.1 scan keeps its original interpretation", () => {
    it("404 HTML is still parsed and scored as robots.txt under 2026.12.1", async () => {
      stubSite(404, HTML_404);
      const { result, scanId } = await auditAndPersist(RULESET_2026_12_1);
      expect(result.status).toBe("completed");
      expect(breakdown(result).syntax_evaluation).toBeLessThan(100);
      expect(breakdown(result).resource_availability).toBe(80);
      expect(result.originalRobotsText).toBe(HTML_404);
      expect(result.proposedRobotsText).toContain("<!DOCTYPE html>");

      const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
      expect(scan?.score).toBe(result.score.state === "scored" ? result.score.value : null);
      // The report view never presents an error page as the original robots.txt, for any
      // ruleset (rendering only — the persisted score, findings and additions are unchanged).
      const view = await loadReportViewData(db, scanId);
      expect(view.proposedRobotsText).not.toContain("<!DOCTYPE html>");
      expect(view.diffLines?.some((line) => line.type === "unchanged")).toBe(false);
    });

    it("a persisted 2026.12.1 scan of a 403 robots.txt keeps its score and additions, but the view starts from an empty file", async () => {
      stubSite(403, "User-agent: *\nDisallow: /\n");
      const { result, scanId } = await auditAndPersist(RULESET_2026_12_1);
      expect(result.recommendation.proposedAdditions.length).toBeGreaterThan(0);
      // Audit-time output for 2026.12.1 is unchanged: it was built on the 403 body.
      expect(result.proposedRobotsText.startsWith("User-agent: *\nDisallow: /\n")).toBe(true);
      const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
      expect(JSON.parse(scan!.recommendedAdditions!)).toEqual(
        result.recommendation.proposedAdditions,
      );
      const view = await loadReportViewData(db, scanId);
      expect(view.diffLines!.length).toBeGreaterThan(0);
      expect(view.diffLines!.every((line) => line.type === "added")).toBe(true);
      expect(view.proposedRobotsText!.startsWith("User-agent: *\nDisallow: /\n")).toBe(false);
    });

    it("403 'Disallow: /' still blocks under 2026.12.1, and 429 is still scored", async () => {
      stubSite(403, "User-agent: *\nDisallow: /\n");
      const forbidden = await audit(RULESET_2026_12_1);
      expect(forbidden.crawlerEvaluations.every((row) => row.result === "blocked")).toBe(true);
      expect(forbidden.findings.some((finding) => finding.severity === "critical")).toBe(true);

      stubSite(429, "");
      const limited = await audit(RULESET_2026_12_1);
      expect(limited.status).toBe("completed");
      expect(limited.score.state).toBe("scored");
    });
  });

  it("report view shows a 2xx robots.txt as the original file", async () => {
    stubSite(200, "User-agent: *\nDisallow: /private/\n");
    const { scanId } = await auditAndPersist(RULESET_2026_12_2);
    const view = await loadReportViewData(db, scanId);
    expect(view.proposedRobotsText?.startsWith("User-agent: *\nDisallow: /private/\n")).toBe(true);
    expect(view.diffLines?.some((line) => line.type === "unchanged")).toBe(true);
  });
});
