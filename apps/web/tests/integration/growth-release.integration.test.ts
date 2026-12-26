import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { READINESS_MODEL_VERSION, assessReadiness } from "@crawlpact/readiness";
import type { ReadinessAssessment } from "@crawlpact/readiness";
import { createD1TestHarness } from "./d1-harness";
import { ctx, getRequest, jsonRequest, mutatingRequest, readJson } from "./test-helpers";

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const { createSession } = await import("../../src/lib/auth/session");
const { getPlan } = await import("../../src/lib/plan");
const { countFeatureUsage } = await import("../../src/lib/feature-usage");
const { runMonitoringCatchUp } = await import("../../src/lib/monitoring");
const { runDataRetentionPurge } = await import("../../src/lib/data-retention");
const service = await import("../../src/lib/readiness/service");
const prospects = await import("../../src/lib/readiness/prospects");
const pages = await import("../../src/lib/readiness/prospect-pages");
const hooks = {
  ...(await import("../../src/lib/readiness/events")),
  ...(await import("../../src/lib/readiness/webhooks")),
};
const reports = await import("../../src/lib/readiness/reports");
const { nextRun } = await import("../../src/lib/readiness/schedule");
const rateLimit = await import("../../src/lib/auth/rate-limit");
const portals = await import("../../src/lib/readiness/portals");
const performance = await import("../../src/lib/readiness/performance");
const digest = await import("../../src/lib/readiness/digest");
const deliveries = await import("../../src/lib/admin/deliveries");
const { emailDelivery } = await import("../../src/lib/readiness/email");
const { renderPdf } = await import("../../src/lib/readiness/pdf");
const tokensRoute = await import("../../src/pages/api/growth/tokens/index");
const tokenRoute = await import("../../src/pages/api/growth/tokens/[id]");
const sitesRoute = await import("../../src/pages/api/v1/sites/index");
const siteRoute = await import("../../src/pages/api/v1/sites/[id]");
const reportsRoute = await import("../../src/pages/api/growth/reports/index");
const reportRoute = await import("../../src/pages/api/growth/reports/[id]");
const profileRoute = await import("../../src/pages/api/growth/profiles/[domainId]");
const respondRoute = await import("../../src/pages/api/public/respond");

let harness: Awaited<ReturnType<typeof createD1TestHarness>>;
let db: Database;

beforeAll(async () => {
  harness = await createD1TestHarness();
  db = createDb(harness.db as never);
  mockEnv = {
    DB: harness.db,
    PUBLIC_APP_ENV: "local",
    PUBLIC_SITE_URL: "http://localhost:4321",
    PUBLIC_APP_URL: "http://localhost:4321",
    SESSION_SIGNING_SECRET: "test-signing-secret-value",
    ABUSE_MONITORING_SECRET: "test-abuse-secret-value",
    AUDIT_ENGINE_ENABLED: "true",
  } as never;
});
afterAll(() => harness.dispose());

const now = () => new Date().toISOString();
let n = 0;
async function user(planId = "agency", tier?: number): Promise<{ id: string; cookie: string }> {
  const id = `user_${(n += 1)}`;
  await db.run(sql`INSERT INTO users(id,display_name,status,plan_id,is_admin,created_at,updated_at)
    VALUES(${id},'Test','active',${planId},0,${now()},${now()})`);
  if (tier) {
    const key = `key_${id}`;
    await db.run(sql`INSERT INTO appsumo_licenses(key_hash,tier,state,changed_at,owner_id,claimed,root_hash)
      VALUES(${key},${tier},'active',${now()},${id},1,${key})`);
    await db.run(
      sql`INSERT INTO appsumo_grants(root,key_hash,user_id) VALUES(${key},${key},${id})`,
    );
  }
  const { token } = await createSession(db, id);
  return { id, cookie: `crawlpact_session=${token}` };
}
async function site(ownerUserId: string, host = `site-${(n += 1)}.example`) {
  const id = `domain_${host}`;
  await db.insert(schema.domains).values({
    id,
    ownerUserId,
    canonicalOrigin: `https://${host}`,
    originalInput: host,
    displayName: host,
    preset: "maximum_ai_visibility",
    monitoringState: "active",
    monitoringFrequency: "weekly",
    createdAt: now(),
    updatedAt: now(),
  } as never);
  const [row] = await db.select().from(schema.domains).where(eq(schema.domains.id, id));
  return row!;
}

function assessment(origin: string, robots = "User-agent: *\nAllow: /\n"): ReadinessAssessment {
  return assessReadiness({
    origin,
    observedAt: now(),
    robots: { availability: "found", status: 200, text: robots },
    crawlers: [
      { token: "Googlebot", name: "Googlebot", operator: "Google", purpose: "search" },
      { token: "GPTBot", name: "GPTBot", operator: "OpenAI", purpose: "training" },
    ],
    pages: [
      {
        url: `${origin}/`,
        kind: "homepage",
        source: "homepage",
        fetch: {
          kind: "response",
          status: 200,
          finalUrl: `${origin}/`,
          redirects: 0,
          contentType: "text/html",
        },
        signals: null,
      },
    ],
    skipped: [],
    sitemap: { declared: false, outcome: "not_attempted", valid: null },
    intent: service.UNDECLARED,
    versions: { registry: "r", ruleset: "s" },
  });
}
let audits = 0;
const fakeAudit = async (_db: Database, origin: string) => {
  audits += 1;
  return service.readinessBlob(assessment(origin));
};
const failingAudit = async () => {
  throw new Error("network");
};
beforeEach(() => {
  audits = 0;
});

async function saveScan(
  domainId: string,
  a: ReadinessAssessment,
  at = now(),
  robots = "User-agent: *\nAllow: /\n",
) {
  const scanId = crypto.randomUUID();
  await db.run(sql`INSERT INTO scans(id,target_input,canonical_origin,preset,registry_version_id,ruleset_version_id,status,domain_id,triggered_by,started_at,completed_at)
    SELECT ${scanId},'x',canonical_origin,preset,'reg_test',(SELECT id FROM ruleset_versions LIMIT 1),'completed',id,'manual',${at},${at} FROM domains WHERE id=${domainId}`);
  await db.run(sql`INSERT INTO scan_resources(id,scan_id,resource_type,requested_url,status_code,snapshot_text,fetched_at)
    VALUES(${crypto.randomUUID()},${scanId},'robots_txt','https://x/robots.txt',200,${robots},${at})`);
  const blob = await service.readinessBlob(a);
  await db.insert(schema.readinessBlobs).values(blob).onConflictDoNothing();
  await db.insert(schema.readinessAssessments).values({
    scanId,
    blobHash: blob.hash,
    modelVersion: READINESS_MODEL_VERSION,
    score: a.score.state === "scored" ? a.score.value : null,
    coveragePercent: a.score.coveragePercent,
    observedAt: at,
  });
  return scanId;
}

describe("plan allowances", () => {
  const matrix = {
    // urls, peers, prospects, destinations, hosted, widgets, logs, portal, guard, imports, branding
    free: [1, 1, 0, 0, 0, 0, 1, 0, 1, false, false],
    solo: [5, 10, 20, 3, 1, 0, 2, 1, 1, true, false],
    pro: [10, 30, 50, 10, 3, 1, 3, 2, 2, true, false],
    agency: [20, 75, 150, 20, 10, 5, 4, 3, 3, true, true],
    1: [3, 3, 5, 1, 0, 0, 1, 1, 1, true, false],
    2: [5, 10, 20, 3, 1, 0, 2, 1, 1, true, false],
    3: [10, 30, 50, 10, 3, 1, 3, 2, 2, true, false],
    4: [20, 75, 150, 20, 10, 5, 4, 3, 3, true, true],
  } as const;
  const read = (p: Awaited<ReturnType<typeof getPlan>>) => [
    p.importantUrlsPerDomain,
    p.peerComparisonsPerMonth,
    p.prospectAuditsPerMonth,
    p.reportDestinationsLimit,
    p.hostedPagesLimit,
    p.widgetsLimit,
    p.logAnalysisLevel,
    p.clientPortalLevel,
    p.guardLevel,
    p.performanceImportsEnabled,
    p.agencyBrandingEnabled,
  ];

  it.each(Object.entries(matrix))("plan %s matches the approved matrix", async (key, expected) => {
    const lifetime = /^\d$/.test(key) ? Number(key) : undefined;
    const u = await user(lifetime ? "free" : key, lifetime);
    expect(read(await getPlan(db, lifetime ? "free" : key, u.id))).toEqual(expected);
  });

  it("combines two purchases by the best value and never adds them", async () => {
    const u = await user("pro", 2);
    expect(read(await getPlan(db, "pro", u.id))).toEqual(matrix.pro);
    // Refunding the lifetime license leaves the subscription as it was, and the reverse.
    await db.run(sql`UPDATE appsumo_licenses SET state='inactive' WHERE owner_id=${u.id}`);
    expect(read(await getPlan(db, "pro", u.id))).toEqual(matrix.pro);
    const v = await user("free", 2);
    expect(read(await getPlan(db, "free", v.id))).toEqual(matrix[2]);
  });
});

describe("prospect audits and comparisons", () => {
  const input = (userId: string, limit: number, target: string, key: string) => ({
    userId,
    limit,
    target,
    idempotencyKey: key,
  });

  it("allows exactly the plan limit, including under a race", async () => {
    const u = await user();
    const results = await Promise.allSettled(
      [1, 2, 3, 4, 5].map((i) =>
        prospects.createProspect(
          db,
          input(u.id, 3, `r${i}.example.com`, `race-key-${i}`),
          fakeAudit,
        ),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(await countFeatureUsage(db, u.id, "prospect_audit")).toBe(3);
    await expect(
      prospects.createProspect(db, input(u.id, 0, "x.example.com", "zero-key-1"), fakeAudit),
    ).rejects.toMatchObject({ code: "FEATURE_QUOTA_EXCEEDED" });
  });

  it("charges a repeated request once and a failed one never", async () => {
    const u = await user();
    const first = await prospects.createProspect(
      db,
      input(u.id, 5, "a.example.com", "same-key-1"),
      fakeAudit,
    );
    const again = await prospects.createProspect(
      db,
      input(u.id, 5, "a.example.com", "same-key-1"),
      fakeAudit,
    );
    expect(again).toEqual({ id: first.id, replayed: true });
    expect(audits).toBe(1);
    await expect(
      prospects.createProspect(db, input(u.id, 5, "b.example.com", "same-key-1"), fakeAudit),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    await expect(
      prospects.createProspect(db, input(u.id, 5, "c.example.com", "fail-key-1"), failingAudit),
    ).rejects.toThrow("network");
    expect(await countFeatureUsage(db, u.id, "prospect_audit")).toBe(1);
    // The same key works after the failure.
    await prospects.createProspect(db, input(u.id, 5, "c.example.com", "fail-key-1"), fakeAudit);
    expect(await countFeatureUsage(db, u.id, "prospect_audit")).toBe(2);
  });

  it("starts a new allowance in a new UTC month", async () => {
    const u = await user();
    await prospects.createProspect(db, input(u.id, 1, "m.example.com", "month-key-1"), fakeAudit);
    await db.run(sql`UPDATE feature_usage SET period='2026-01' WHERE user_id=${u.id}`);
    await prospects.createProspect(db, input(u.id, 1, "m.example.com", "month-key-2"), fakeAudit);
    expect(await countFeatureUsage(db, u.id, "prospect_audit")).toBe(1);
  });

  it("keeps a prospect private to its owner and stops a replaced or revoked link", async () => {
    const [a, b] = [await user(), await user()];
    const { id } = await prospects.createProspect(
      db,
      input(a.id, 5, "p.example.com", "owner-key-1"),
      fakeAudit,
    );
    expect(await prospects.getProspect(db, b.id, id)).toBeNull();
    expect(await prospects.shareProspect(db, b.id, id)).toBeNull();
    expect(await prospects.updateProspect(db, b.id, id, { status: "won" })).toBe(false);
    const one = (await prospects.shareProspect(db, a.id, id))!.token;
    const two = (await prospects.shareProspect(db, a.id, id))!.token;
    expect(await prospects.prospectByToken(db, one)).toBeNull();
    expect((await prospects.prospectByToken(db, two))?.prospect.id).toBe(id);
    await prospects.revokeProspectShare(db, a.id, id);
    expect(await prospects.prospectByToken(db, two)).toBeNull();
  });

  it("turns a prospect into a saved site once", async () => {
    const u = await user();
    const plan = await getPlan(db, "agency", u.id);
    const { id } = await prospects.createProspect(
      db,
      input(u.id, 5, "won.example.com", "convert-key"),
      fakeAudit,
    );
    const domainId = await prospects.convertProspect(db, u.id, plan, id);
    expect(await prospects.convertProspect(db, u.id, plan, id)).toBe(domainId);
  });

  it("reuses a comparison made in the last 24 hours and refuses the same site", async () => {
    const u = await user();
    const d = await site(u.id);
    const c = (peer: string, key: string) =>
      prospects.createComparison(
        db,
        {
          userId: u.id,
          limit: 5,
          domainId: d.id,
          targetOrigin: d.canonicalOrigin,
          peer,
          idempotencyKey: key,
        },
        fakeAudit,
      );
    const first = await c("peer.example.com", "compare-key-1");
    expect(audits).toBe(2);
    expect(await c("peer.example.com", "compare-key-2")).toEqual({ id: first.id, replayed: true });
    expect(audits).toBe(2);
    await expect(c(d.canonicalOrigin, "compare-key-3")).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    expect((await prospects.getComparison(db, u.id, first.id))?.peerOrigin).toBe(
      "https://peer.example.com",
    );
    expect(await prospects.getComparison(db, (await user()).id, first.id)).toBeNull();
  });
});

describe("hosted pages and leads", () => {
  const page = (over = {}) =>
    pages.prospectPageSchema.parse({ title: "Free check", providerName: "Studio", ...over });

  it("keeps pages within the limit, and pauses the newest after a downgrade", async () => {
    const u = await user("solo");
    const solo = await getPlan(db, "solo", u.id);
    const agency = await getPlan(db, "agency");
    await pages.createProspectPage(db, u.id, agency, "hosted", page());
    await pages.createProspectPage(db, u.id, agency, "hosted", page());
    await expect(pages.createProspectPage(db, u.id, solo, "hosted", page())).rejects.toMatchObject({
      code: "PLAN_FEATURE_REQUIRED",
    });
    const rows = await db
      .select()
      .from(schema.prospectPages)
      .where(eq(schema.prospectPages.userId, u.id));
    const live = await Promise.all(
      rows.map((r) => pages.livePage(db, r.slug, "hosted", async () => solo)),
    );
    expect(live.filter(Boolean)).toHaveLength(1);
    expect(rows).toHaveLength(2);
  });

  it("refuses unreadable colours, half a button, and contact collection without a notice", () => {
    const bad = (over: object) =>
      pages.prospectPageSchema.safeParse({ title: "Free check", providerName: "Studio", ...over })
        .success;
    expect(bad({ accent: "#ffff00" })).toBe(false);
    expect(bad({ ctaLabel: "Book" })).toBe(false);
    expect(bad({ collectContact: true })).toBe(false);
    expect(bad({ ctaLabel: "Book", ctaUrl: "http://plain.example" })).toBe(false);
  });

  it("stores the exact consent and deletes the details on withdrawal", async () => {
    const u = await user();
    const id = await pages.createProspectPage(
      db,
      u.id,
      await getPlan(db, "agency"),
      "hosted",
      page({ collectContact: true, privacyUrl: "https://studio.example/privacy" }),
    );
    const row = (await pages.pageForLead(db, id, () => getPlan(db, "agency")))!;
    const p = await prospects.createProspect(
      db,
      {
        userId: u.id,
        limit: 5,
        target: "lead.example.com",
        idempotencyKey: "lead-key-1",
        page: row,
      },
      fakeAudit,
    );
    expect(
      pages.leadSchema.safeParse({ email: "a@example.com", contactConsent: false }).success,
    ).toBe(false);
    const { withdrawToken } = await pages.saveLead(db, row, p.id, {
      email: "A@Example.com",
      contactConsent: true,
      marketingConsent: false,
    });
    const [lead] = await pages.listLeads(db, u.id);
    expect(lead).toMatchObject({ email: "a@example.com", marketingConsent: false });
    expect(lead!.consentText).toBe("Studio may contact me about this website check.");
    expect(await pages.listLeads(db, (await user()).id)).toEqual([]);
    expect(await pages.withdrawLead(db, withdrawToken)).toBe(true);
    expect(await pages.listLeads(db, u.id)).toEqual([]);
  });
});

describe("webhooks", () => {
  const plan = "agency";
  const event = { site: "x.example", summary: "Changed <@everyone>", path: "/app/" };
  async function endpoint(format: "generic" | "slack") {
    const u = await user(plan);
    const url =
      format === "slack" ? "https://hooks.slack.com/services/T/B/C" : "https://hook.example.com/in";
    const w = await hooks.createWebhook(db, u.id, { name: "Hook", format, url });
    return { u, ...w };
  }
  const run = (send: Parameters<typeof hooks.deliverWebhook>[2], at = new Date()) =>
    hooks.dispatchOutbox(
      db,
      {
        webhook: (d, r, i) => hooks.deliverWebhook(d, r, send, i),
        email: async () => ({ state: "cancelled", error: "test" }),
      },
      { now: at },
    );
  const state = async (userId: string) =>
    (await hooks.recentDeliveries(db, userId)).map((d) => d.state);

  it("sends once, signed, and ignores a repeated event", async () => {
    const { u, id, secret } = await endpoint("generic");
    await hooks.enqueueEvent(db, u.id, "policy_change", "e1", event);
    await hooks.enqueueEvent(db, u.id, "policy_change", "e1", event);
    const calls: { body: string; headers: Record<string, string> }[] = [];
    await run(async (_url, body, headers) => {
      calls.push({ body, headers });
      return { outcome: "answered", status: 200, retryAfterSeconds: null };
    });
    await run(async () => ({ outcome: "answered", status: 200, retryAfterSeconds: null }));
    expect(calls).toHaveLength(1);
    const ts = Number(/t=(\d+)/.exec(calls[0]!.headers["CrawlPact-Signature"]!)![1]);
    expect(calls[0]!.headers["CrawlPact-Signature"]).toBe(
      await hooks.signBody(secret, calls[0]!.body, ts * 1000),
    );
    expect(await state(u.id)).toEqual(["sent"]);
    const stored = await db.get<{ c: string }>(
      sql`SELECT url_ciphertext AS c FROM webhook_endpoints WHERE id=${id}`,
    );
    expect(stored!.c).not.toContain("hook.example.com");
  });

  it("retries a generic timeout later, but never repeats an uncertain chat message", async () => {
    const generic = await endpoint("generic");
    const slack = await endpoint("slack");
    await hooks.enqueueEvent(db, generic.u.id, "policy_change", "e2", event);
    await hooks.enqueueEvent(db, slack.u.id, "policy_change", "e2", event);
    await run(async () => ({ outcome: "uncertain", reason: "timeout" }));
    expect(await state(generic.u.id)).toEqual(["queued"]);
    expect(await state(slack.u.id)).toEqual(["uncertain"]);
    let sent = 0;
    const good = async () => {
      sent += 1;
      return { outcome: "answered" as const, status: 204, retryAfterSeconds: null };
    };
    await run(good);
    expect(sent).toBe(0);
    await run(good, new Date(Date.now() + 86_400_000));
    expect(sent).toBe(1);
  });

  it("stops after repeated failures, and re-checks the plan when it sends", async () => {
    const { u } = await endpoint("generic");
    await hooks.enqueueEvent(db, u.id, "policy_change", "e3", event);
    for (let i = 1; i <= 7; i += 1)
      await run(
        async () => ({ outcome: "answered", status: 500, retryAfterSeconds: null }),
        new Date(Date.now() + i * 7 * 86_400_000),
      );
    expect(await state(u.id)).toEqual(["dead"]);
    const other = await endpoint("generic");
    await hooks.enqueueEvent(db, other.u.id, "policy_change", "e4", event);
    await db.run(sql`UPDATE users SET plan_id='free' WHERE id=${other.u.id}`);
    await run(async () => {
      throw new Error("must not send");
    });
    expect(await state(other.u.id)).toEqual(["cancelled"]);
  });

  it("does not let a site name mention people in a chat", () => {
    const body = hooks.renderBody("discord", "1", { type: "test", createdAt: now(), data: event });
    expect(body).not.toContain("@everyone");
    expect(JSON.parse(body).allowed_mentions).toEqual({ parse: [] });
    expect(
      hooks.webhookSchema.safeParse({
        name: "Hook",
        format: "slack",
        url: "https://evil.example/x",
      }).success,
    ).toBe(false);
  });
});

describe("reports, schedules and portals", () => {
  it("creates a report from saved evidence, and stops a revoked link", async () => {
    const u = await user("solo");
    const d = await site(u.id);
    await saveScan(d.id, assessment(d.canonicalOrigin));
    const at = new Date().toISOString();
    await db.run(sql`INSERT INTO readiness_issues(domain_id,check_id,episode,state,first_seen_at,last_seen_at,resolved_at)
      VALUES (${d.id},'homepage_indexable',7,'resolved',${at},${at},${at}),
        (${d.id},'homepage_indexable',8,'open',${at},${at},NULL),
        (${d.id},'sitemap_usable',7,'resolved',${at},${at},${at})`);
    const made = await readJson<{ id: string; link: string }>(
      await reportsRoute.POST(
        ctx(
          jsonRequest(
            "http://x/api/growth/reports",
            "POST",
            { domainId: d.id, message: "Hello" },
            u.cookie,
          ),
        ),
      ),
    );
    if (!made.ok) throw new Error(made.error.message);
    const token = made.data.link.split("/").at(-2)!;
    const found = (await reports.reportByToken(db, token))!;
    expect(found.snapshot).toMatchObject({ site: d.displayName, brand: null, message: "Hello" });
    // The homepage problem came back, so only the sitemap counts as fixed.
    expect(found.snapshot.resolved.map((i) => i.label)).toEqual(["The sitemap works"]);
    const respond = (body: object) =>
      respondRoute.POST(ctx(jsonRequest("http://x/api/public/respond", "POST", body)));
    expect((await respond({ kind: "acknowledge", token, name: "Ann Client" })).status).toBe(200);
    const pdf = await reportRoute.GET(
      ctx(getRequest(`http://x/api/growth/reports/${made.data.id}`, u.cookie), {
        id: made.data.id,
      }),
    );
    expect(new TextDecoder().decode((await pdf.arrayBuffer()).slice(0, 8))).toBe("%PDF-1.4");
    const stranger = await user();
    const other = await reportRoute.GET(
      ctx(getRequest(`http://x/api/growth/reports/${made.data.id}`, stranger.cookie), {
        id: made.data.id,
      }),
    );
    expect(other.status).toBe(404);
    await reports.revokeReport(db, u.id, made.data.id);
    expect(await reports.reportByToken(db, token)).toBeNull();
    expect((await respond({ kind: "acknowledge", token, name: "Ann Client" })).status).toBe(404);
  });

  it("prepares one report per period and pauses schedules above the plan limit", async () => {
    const u = await user("solo");
    const d = await site(u.id);
    const plan = await getPlan(db, "solo", u.id);
    const cadence = {
      domainId: d.id,
      frequency: "weekly" as const,
      day: 1,
      hour: 9,
      timeZone: "Asia/Colombo",
    };
    for (let i = 0; i < 3; i += 1) await reports.createSchedule(db, u.id, plan, cadence);
    await expect(reports.createSchedule(db, u.id, plan, cadence)).rejects.toMatchObject({
      code: "PLAN_FEATURE_REQUIRED",
    });
    const due = new Date(Date.now() + 8 * 86_400_000);
    expect(await reports.runDueSchedules(db, due)).toEqual({ due: 3, prepared: 3 });
    expect((await reports.runDueSchedules(db, due)).due).toBe(0);
    await db.run(sql`UPDATE users SET plan_id='free' WHERE id=${u.id}`);
    expect(await reports.runDueSchedules(db, new Date(due.getTime() + 8 * 86_400_000))).toEqual({
      due: 3,
      prepared: 0,
    });
    expect(await reports.listSchedules(db, u.id)).toHaveLength(3);
  });

  it("emails only a confirmed recipient, and honours an unsubscribe", async () => {
    await db.run(
      sql`UPDATE runtime_configuration SET value='true' WHERE key='feature_report_email_enabled'`,
    );
    const u = await user("solo");
    const d = await site(u.id);
    const { id } = await reports.createSchedule(db, u.id, await getPlan(db, "solo", u.id), {
      domainId: d.id,
      email: "client@example.com",
      frequency: "monthly",
      day: 1,
      hour: 8,
      timeZone: "America/New_York",
    });
    const mail: { subject: string; text: string }[] = [];
    const email = emailDelivery(
      {
        send: async (m) => {
          mail.push(m);
          return { messageId: "m1" };
        },
      },
      "reports@mail.crawlpact.com",
    );
    const send = (at: Date) =>
      hooks.dispatchOutbox(
        db,
        { email, webhook: async () => ({ state: "cancelled", error: "test" }) },
        { now: at },
      );
    await send(new Date());
    expect(mail).toHaveLength(1);
    const later = new Date(Date.now() + 32 * 86_400_000);
    await reports.runDueSchedules(db, later);
    await send(new Date(later.getTime() + 60_000));
    expect(mail).toHaveLength(1);
    const token = /recipient\/([\w-]+)\//.exec(mail[0]!.text)![1]!;
    expect(await reports.setRecipient(db, token, "confirm")).toEqual({ site: d.displayName });
    const next = new Date(later.getTime() + 32 * 86_400_000);
    await reports.runDueSchedules(db, next);
    await send(new Date());
    await send(new Date(Date.now() + 3 * 60_000));
    expect(mail).toHaveLength(2);
    expect(mail[1]!.text).toMatch(/\/shared\/report\/[\w-]+\//);
    await reports.setRecipient(db, token, "unsubscribe");
    expect(await reports.setRecipient(db, token, "confirm")).toBeNull();
    const [row] = (await reports.listSchedules(db, u.id)).filter((s) => s.id === id);
    expect(row!.emailState).toBe("unsubscribed");
    await db.run(
      sql`UPDATE runtime_configuration SET value='false' WHERE key='feature_report_email_enabled'`,
    );
  });

  it("closes a portal on revoke, renewal and downgrade", async () => {
    const [u, other] = [await user("pro"), await user("pro")];
    const d = await site(u.id);
    const make = (userId: string) =>
      portals.createPortal(db, userId, { name: "Client", domainIds: [d.id], message: "" });
    await expect(make(other.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const p = await make(u.id);
    const open = (t: string, plan = "pro") => portals.portalByToken(db, t, () => getPlan(db, plan));
    expect((await open(p.token))?.portal.id).toBe(p.id);
    expect(await open(p.token, "solo")).toBeNull();
    const renewed = (await portals.changePortal(db, u.id, p.id, "renew"))!.token!;
    expect(await open(p.token)).toBeNull();
    expect(await open(renewed)).not.toBeNull();
    await portals.changePortal(db, u.id, p.id, "revoke");
    expect(await open(renewed)).toBeNull();
  });

  it("writes a well-formed PDF whose offsets match", () => {
    const bytes = renderPdf("T", [
      { kind: "title", text: "Café (test) \\ 日本" },
      ...Array.from({ length: 120 }, () => ({ kind: "text" as const, text: "word ".repeat(40) })),
    ]);
    const text = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe("xref");
    const offsets = [...text.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
    offsets.forEach((o, i) => expect(text.slice(o, o + 8)).toContain(`${i + 1} 0 obj`));
    expect(text).toContain("appear as a question mark");
  });
});

describe("access tokens", () => {
  it("reads only its owner's sites, needs the scan scope to scan, and stops when revoked", async () => {
    const [a, b] = [await user(), await user()];
    const [mine, theirs] = [await site(a.id), await site(b.id)];
    const made = await readJson<{ id: string; token: string }>(
      await tokensRoute.POST(
        ctx(
          jsonRequest(
            "http://x/api/growth/tokens",
            "POST",
            { name: "CI", scopes: ["read"], days: 30 },
            a.cookie,
          ),
        ),
      ),
    );
    if (!made.ok) throw new Error(made.error.message);
    const call = (token: string, id?: string, method = "GET") => {
      const request = new Request("http://localhost:4321/api/v1/sites", {
        method,
        headers: { Authorization: `Bearer ${token}` },
      });
      return id
        ? siteRoute[method as "GET" | "POST"](ctx(request, { id }))
        : sitesRoute.GET(ctx(request));
    };
    const list = await readJson<{ id: string }[]>((await call(made.data.token)) as Response);
    expect(list.ok && list.data.map((d) => d.id)).toEqual([mine.id]);
    expect(((await call(made.data.token, theirs.id)) as Response).status).toBe(404);
    expect(((await call(made.data.token, mine.id, "POST")) as Response).status).toBe(403);
    expect(((await call("cpk_wrong")) as Response).status).toBe(401);
    // Starting scans from a build needs the CI level, whatever the token form allows.
    const solo = await user("solo");
    const refused = await tokensRoute.POST(
      ctx(
        jsonRequest(
          "http://x/api/growth/tokens",
          "POST",
          { name: "CI", scopes: ["read", "scan"], days: 30 },
          solo.cookie,
        ),
      ),
    );
    expect(refused.status).toBe(403);
    // A browser session is not accepted here.
    const cookieOnly = await sitesRoute.GET(ctx(getRequest("http://x/api/v1/sites", a.cookie)));
    expect(cookieOnly.status).toBe(401);
    const row = await db.get<{ h: string }>(
      sql`SELECT token_hash AS h FROM api_tokens WHERE id=${made.data.id}`,
    );
    expect(row!.h).not.toBe(made.data.token);
    await tokenRoute.DELETE(
      ctx(mutatingRequest("http://x/api/growth/tokens/1", "DELETE", a.cookie), {
        id: made.data.id,
      }),
    );
    expect(((await call(made.data.token)) as Response).status).toBe(401);
  });
});

describe("goals, issues and page risk", () => {
  it("saves only this site's pages, within the plan", async () => {
    const u = await user("free");
    const d = await site(u.id);
    const put = (body: object) =>
      profileRoute.PUT(
        ctx(jsonRequest("http://x/api/growth/profiles/1", "PUT", body, u.cookie), {
          domainId: d.id,
        }),
      );
    const base = { search: "allow", training: "restrict", platform: "wordpress" };
    expect((await put({ ...base, importantUrls: ["/pricing"] })).status).toBe(200);
    expect((await put({ ...base, importantUrls: ["/a", "/b"] })).status).toBe(403);
    expect((await put({ ...base, importantUrls: ["https://other.example/"] })).status).toBe(400);
    expect(await service.getDomainProfile(db, d.id)).toEqual({
      intent: { search: "allow", training: "restrict" },
      importantUrls: [`${d.canonicalOrigin}/pricing`],
      platform: "wordpress",
    });
  });

  it("reports pages at risk once, and only for a real block", async () => {
    const u = await user();
    const d = await site(u.id);
    const file = `page,clicks,impressions\n${d.canonicalOrigin}/pricing,5,100\n${d.canonicalOrigin}/blog,1,10\n`;
    const save = () =>
      performance.saveImport(db, {
        userId: u.id,
        domainId: d.id,
        origin: d.canonicalOrigin,
        source: "gsc_ai",
        text: file,
        periodStart: "2026-12-01",
        periodEnd: "2026-12-07",
      });
    expect((await save()).duplicate).toBe(false);
    expect((await save()).duplicate).toBe(true);
    await db.run(
      sql`UPDATE registry_version_entries SET snapshot=json_set(snapshot,'$.operatorName','Google','$.userAgentToken','Googlebot')`,
    );
    await saveScan(d.id, assessment(d.canonicalOrigin), "2026-12-01T00:00:00.000Z");
    expect(await performance.currentPagesAtRisk(db, d.id)).toEqual([]);
    const blocked = "User-agent: *\nDisallow: /pricing\n";
    await saveScan(
      d.id,
      assessment(d.canonicalOrigin, blocked),
      "2026-12-02T00:00:00.000Z",
      blocked,
    );
    const risks = await performance.currentPagesAtRisk(db, d.id);
    expect(risks.map((r) => r.page)).toEqual([`${d.canonicalOrigin}/pricing`]);
    await performance.notifyPagesAtRisk(db, d);
    await performance.notifyPagesAtRisk(db, d);
    const notices = await db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, u.id));
    expect(notices).toHaveLength(1);
  });
});

describe("scheduled work and retention", () => {
  it("keeps one account's imports inside 25 MB", async () => {
    const u = await user();
    const d = await site(u.id, "large.example");
    const t = schema.performanceImports;
    for (let i = 0; i < 17; i += 1)
      await db.insert(t).values({
        id: `large_${i}`,
        userId: u.id,
        domainId: d.id,
        source: "bing_ai",
        periodStart: "2025-01-01",
        periodEnd: "2025-01-31",
        contentHash: `large_${i}`,
        rowCount: 1,
        rowsJson: JSON.stringify("x".repeat(1_470_580)),
        createdAt: now(),
      });
    const save = () =>
      performance.saveImport(db, {
        userId: u.id,
        domainId: d.id,
        origin: d.canonicalOrigin,
        source: "gsc_ai",
        text: `page,clicks,impressions\n${d.canonicalOrigin}/a,5,100\n`,
        periodStart: "2026-12-01",
        periodEnd: "2026-12-07",
      });
    await expect(save()).rejects.toThrow("25 MB account limit");
    expect(await performance.deleteImport(db, u.id, "large_0")).toBe(true);
    expect((await save()).duplicate).toBe(false);
  });

  it("deletes a comparison after 180 days", async () => {
    const u = await user();
    const d = await site(u.id, "compared.example");
    const blob = "c".repeat(64);
    await db.run(
      sql`INSERT INTO readiness_blobs(hash,json,byte_length,created_at) VALUES(${blob},'{}',2,${now()})`,
    );
    for (const [id, days] of [
      ["cmp_old", 181],
      ["cmp_new", 179],
    ] as const)
      await db.insert(schema.peerComparisons).values({
        id,
        userId: u.id,
        domainId: d.id,
        peerOrigin: "https://peer.example",
        targetHash: blob,
        peerHash: blob,
        createdAt: new Date(Date.now() - days * 864e5).toISOString(),
      });
    const run = await runDataRetentionPurge(db);
    expect(run.categories.expired_comparisons.affected).toBe(1);
    expect((await db.select().from(schema.peerComparisons)).map((row) => row.id)).toContain(
      "cmp_new",
    );
  });

  it("finishes a backlog larger than one sweep without moving anyone's cadence", async () => {
    const u = await user("agency");
    const due = "2026-12-20T03:00:00.000Z";
    for (let i = 0; i < 45; i += 1) await site(u.id, `backlog-${i}.example`);
    await db.run(sql`UPDATE domains SET next_scan_at=NULL,monitoring_state='paused'`);
    await db.run(
      sql`UPDATE domains SET next_scan_at=${due},monitoring_state='active' WHERE canonical_origin LIKE 'https://backlog-%'`,
    );
    const seen = new Map<string, number>();
    const result = await runMonitoringCatchUp(db, {
      now: new Date("2026-12-20T09:17:00.000Z"),
      runAuditFn: (async (origin: string) => {
        seen.set(origin, (seen.get(origin) ?? 0) + 1);
        throw new Error("offline test");
      }) as never,
    });
    expect(seen.size).toBe(45);
    expect(Math.max(...seen.values())).toBe(1);
    expect(result.domainsSelected).toBe(45);
  });

  it("deletes expired records, then the evidence nothing points to", async () => {
    const u = await user();
    const { id } = await prospects.createProspect(
      db,
      { userId: u.id, limit: 5, target: "old.example.com", idempotencyKey: "old-key-01" },
      fakeAudit,
    );
    const hash = (await prospects.getProspect(db, u.id, id))!.prospect.blobHash;
    await db.run(sql`UPDATE prospects SET expires_at='2026-01-01T00:00:00.000Z' WHERE id=${id}`);
    const run = await runDataRetentionPurge(db);
    expect(run.hasErrors).toBe(false);
    expect(run.categories.expired_prospects.affected).toBe(1);
    const left = await db
      .select()
      .from(schema.readinessBlobs)
      .where(eq(schema.readinessBlobs.hash, hash));
    expect(left).toEqual([]);
  });
});

describe("weekly digest, important pages and operator view", () => {
  const monday = new Date("2027-01-04T07:00:00.000Z");
  const at = "2027-01-02T00:00:00.000Z";

  it("counts new and fixed problems once, and sends one notice on Monday", async () => {
    const owner = await user();
    const other = await user();
    const mine = await site(owner.id);
    const theirs = await site(other.id);
    const issue = (
      domainId: string,
      check: string,
      state: string,
      resolved: string | null,
      episode = sql.raw("1"),
    ) =>
      db.run(sql`INSERT INTO readiness_issues(domain_id,check_id,episode,state,first_seen_at,last_seen_at,resolved_at)
        VALUES(${domainId},${check},${episode},${state},${state === "open" ? at : "2026-11-01T00:00:00.000Z"},${at},${resolved})`);
    // Fixed, then broken again: this is a problem now, never something we call fixed.
    await issue(mine.id, "homepage_indexable", "resolved", at);
    await issue(mine.id, "homepage_indexable", "open", null, sql.raw("2"));
    await issue(mine.id, "sitemap_usable", "resolved", at);
    await issue(theirs.id, "sitemap_usable", "resolved", "2026-11-05T00:00:00.000Z");

    const view = await digest.accountDigest(db, owner.id, monday);
    expect(view.opened.map((i) => i.label)).toEqual(["The homepage allows indexing"]);
    expect(view.resolved.map((i) => i.label)).toEqual(["The sitemap works"]);

    expect(await digest.sendWeeklyDigests(db, new Date("2027-01-05T07:00:00.000Z"))).toEqual({
      sent: 0,
    });
    expect((await digest.sendWeeklyDigests(db, monday)).sent).toBeGreaterThanOrEqual(1);
    await digest.sendWeeklyDigests(db, new Date(monday.getTime() + 3_600_000));
    const notices = await db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.dedupeKey, "weekly_digest:2027-01-04"));
    expect(notices.filter((x) => x.userId === owner.id).map((x) => x.body)).toEqual([
      "1 new problem and 1 fixed on 1 site. See the list on your overview.",
    ]);
    expect(notices.some((x) => x.userId === other.id)).toBe(false);
  });

  it("lists an important page as not checked until a scan reads it", async () => {
    const owner = await user();
    const d = await site(owner.id);
    await service.saveDomainProfile(db, d, 5, {
      search: "allow",
      training: "undeclared",
      importantUrls: ["/pricing"],
      platform: null,
    });
    expect(await digest.watchedPages(db, owner.id)).toMatchObject([
      { url: `${d.canonicalOrigin}/pricing`, state: "unknown" },
    ]);
    expect(await digest.watchedPages(db, (await user()).id)).toEqual([]);
  });

  it("queues a stopped delivery again and never shows its destination", async () => {
    const owner = await user();
    const id = crypto.randomUUID();
    await db.insert(schema.outbox).values({
      id,
      userId: owner.id,
      channel: "webhook",
      targetId: "hook",
      dedupeKey: id,
      payload: JSON.stringify({ secret: "do-not-show" }),
      state: "dead",
      attempts: 5,
      lastError: "HTTP 410",
      nextAttemptAt: at,
      createdAt: now(),
    });
    const overview = await deliveries.deliveryOverview(db, harness.db as never);
    expect(overview.stopped).toContainEqual(expect.objectContaining({ id, error: "HTTP 410" }));
    expect(JSON.stringify(overview)).not.toContain("do-not-show");
    expect(await deliveries.replayDelivery(db, id)).toBe(true);
    expect(await deliveries.replayDelivery(db, id)).toBe(false);
    expect((await deliveries.accountGrowthCounts(db, owner.id)).stoppedDeliveries).toBe(0);
  });
});

describe("defects found in the independent review", () => {
  it("keeps client reports in paid plans, but always lets an old link be ended", async () => {
    const create = async (u: { cookie: string }, domainId: string) =>
      reportsRoute.POST(
        ctx(jsonRequest("http://x/api/growth/reports", "POST", { domainId }, u.cookie)),
      );
    const act = (u: { cookie: string }, id: string, action: string) =>
      reportRoute.POST(
        ctx(jsonRequest("http://x/api/growth/reports/1", "POST", { action }, u.cookie), { id }),
      );
    const free = await user("free");
    expect((await create(free, (await site(free.id)).id)).status).toBe(403);

    const paid = await user("solo");
    const made = await readJson<{ id: string }>(await create(paid, (await site(paid.id)).id));
    if (!made.ok) throw new Error("report failed");
    await db.run(sql`UPDATE users SET plan_id='free' WHERE id=${paid.id}`);
    expect((await act(paid, made.data.id, "renew")).status).toBe(403);
    expect((await act(paid, made.data.id, "revoke")).status).toBe(200);
  });

  it("holds a visitor's daily limit when requests arrive together", async () => {
    const options = { scope: "public_check", max: 5, windowMs: 86_400_000 } as const;
    const take = () => rateLimit.takeRateLimitSlot(db, "visitor-1", options);
    const slots = (await Promise.all(Array.from({ length: 12 }, take))).filter((s) => s !== null);
    expect(slots).toHaveLength(5);
    expect(await take()).toBeNull();
    await rateLimit.releaseRateLimitSlot(db, slots[0]!);
    expect(await take()).not.toBeNull();
    expect(await rateLimit.takeRateLimitSlot(db, "visitor-2", options)).not.toBeNull();
  });

  it("never stores two imports for the same day, even from two uploads at once", async () => {
    const u = await user();
    const d = await site(u.id);
    const save = (periodStart: string, periodEnd: string) =>
      performance.saveImport(db, {
        userId: u.id,
        domainId: d.id,
        origin: d.canonicalOrigin,
        source: "gsc_ai",
        text: `Top pages,Clicks,Impressions\n${d.canonicalOrigin}/a,1,10\n`,
        periodStart,
        periodEnd,
      });
    const overlapping = await Promise.allSettled([
      save("2026-12-01", "2026-12-15"),
      save("2026-12-10", "2026-12-20"),
    ]);
    expect(overlapping.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const [a, b] = await Promise.all([
      save("2026-10-01", "2026-10-31"),
      save("2026-10-01", "2026-10-31"),
    ]);
    expect(a.id).toBe(b.id);
    expect([a.duplicate, b.duplicate].sort()).toEqual([false, true]);
    expect((await performance.loadImports(db, d.id)).map((i) => i.id)).toContain(a.id);
  });

  const weekly = (domainId: string, email?: string) => ({
    domainId,
    email,
    frequency: "weekly" as const,
    day: 1,
    hour: 9,
    timeZone: "UTC",
  });
  const confirmed = (userId: string) =>
    db.run(sql`UPDATE report_schedules SET email_state='verified' WHERE user_id=${userId}`);
  const emails = (userId: string) =>
    db.all<{ state: string; dedupe_key: string }>(
      sql`SELECT state,dedupe_key FROM outbox WHERE user_id=${userId} AND channel='email' AND dedupe_key<>'confirm' ORDER BY created_at,id`,
    );
  const sendMail = async (at: Date) => {
    const sent: string[] = [];
    const binding = {
      send: async (m: { to: string }) => {
        sent.push(m.to);
        return { messageId: "m" };
      },
    };
    await db.run(
      sql`UPDATE runtime_configuration SET value='true' WHERE key='feature_report_email_enabled'`,
    );
    await hooks.dispatchOutbox(
      db,
      {
        email: emailDelivery(binding, "reports@mail.crawlpact.com"),
        webhook: async () => ({ state: "cancelled", error: "test" }),
      },
      { now: at },
    );
    await db.run(
      sql`UPDATE runtime_configuration SET value='false' WHERE key='feature_report_email_enabled'`,
    );
    return sent;
  };

  it("finishes a scheduled report that failed half way, without a second one", async () => {
    const u = await user("solo");
    const d = await site(u.id);
    const plan = await getPlan(db, "solo", u.id);
    const { id } = await reports.createSchedule(db, u.id, plan, weekly(d.id, "c@example.com"));
    await confirmed(u.id);
    const next = async () =>
      (await db.get<{ at: string }>(
        sql`SELECT next_run_at AS at FROM report_schedules WHERE id=${id}`,
      ))!.at;
    const planned = await next();
    const due = new Date(new Date(planned).getTime() + 60_000);
    await db.run(
      sql`CREATE TRIGGER notice_down BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT,'down'); END`,
    );
    await reports.runDueSchedules(db, due);
    await db.run(sql`DROP TRIGGER notice_down`);
    // The schedule waits for the next hour, and the report and its email exist together.
    expect(await next()).toBe(planned);
    expect(await reports.listReports(db, u.id)).toHaveLength(1);
    expect(await emails(u.id)).toHaveLength(1);

    await reports.runDueSchedules(db, new Date(due.getTime() + 3_600_000));
    expect(await reports.listReports(db, u.id)).toHaveLength(1);
    expect(await emails(u.id)).toHaveLength(1);
    const notices = await db.get<{ n: number }>(
      sql`SELECT count(*) AS n FROM notifications WHERE user_id=${u.id}`,
    );
    expect(notices!.n).toBe(1);
    expect((await next()) > planned).toBe(true);
  });

  it("skips a report that still fails after a day, so later ones are not blocked", async () => {
    const u = await user("solo");
    const d = await site(u.id);
    const { id } = await reports.createSchedule(
      db,
      u.id,
      await getPlan(db, "solo", u.id),
      weekly(d.id),
    );
    const next = () =>
      db.get<{ at: string }>(sql`SELECT next_run_at AS at FROM report_schedules WHERE id=${id}`);
    const planned = (await next())!.at;
    await db.run(
      sql`CREATE TRIGGER report_down BEFORE INSERT ON report_deliveries BEGIN SELECT RAISE(ABORT,'down'); END`,
    );
    const at = (hours: number) => new Date(new Date(planned).getTime() + hours * 3_600_000);
    await reports.runDueSchedules(db, at(1));
    expect((await next())!.at).toBe(planned);
    await reports.runDueSchedules(db, at(25));
    expect((await next())!.at > planned).toBe(true);
    await db.run(sql`DROP TRIGGER report_down`);
  });

  it("does not email a link that was replaced, or more schedules than the plan has now", async () => {
    await db.run(sql`DELETE FROM outbox`);
    const u = await user("agency");
    const d = await site(u.id);
    const plan = await getPlan(db, "agency", u.id);
    for (const name of ["first", "second", "third"]) {
      await reports.createSchedule(db, u.id, plan, weekly(d.id, `${name}@example.com`));
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await confirmed(u.id);
    const due = new Date(Date.now() + 8 * 86_400_000);
    await reports.runDueSchedules(db, due);
    expect(await emails(u.id)).toHaveLength(3);
    // The plan drops to one schedule before anything was sent.
    await db.run(sql`UPDATE users SET plan_id='free' WHERE id=${u.id}`);
    const key = `key_drop_${u.id}`;
    await db.run(sql`INSERT INTO appsumo_licenses(key_hash,tier,state,changed_at,owner_id,claimed,root_hash)
      VALUES(${key},1,'active',${now()},${u.id},1,${key})`);
    await db.run(
      sql`INSERT INTO appsumo_grants(root,key_hash,user_id) VALUES(${key},${key},${u.id})`,
    );
    expect((await getPlan(db, "free", u.id)).reportDestinationsLimit).toBe(1);
    expect(await sendMail(due)).toEqual(["first@example.com"]);
    expect((await emails(u.id)).map((e) => e.state).sort()).toEqual([
      "cancelled",
      "cancelled",
      "sent",
    ]);

    const v = await user("agency");
    const s = await site(v.id);
    await reports.createSchedule(db, v.id, plan, weekly(s.id, "renewed@example.com"));
    await confirmed(v.id);
    await reports.runDueSchedules(db, due);
    const [report] = await reports.listReports(db, v.id);
    await reports.renewReport(db, v.id, report!.id);
    expect(await sendMail(due)).toEqual([]);
    expect((await emails(v.id)).map((e) => e.state)).toEqual(["cancelled"]);
  });

  it("ignores the late result of a worker that lost its turn", async () => {
    const u = await user("agency");
    await hooks.createWebhook(db, u.id, {
      name: "Hook",
      format: "generic",
      url: "https://hook.example.com/in",
    });
    await hooks.enqueueEvent(db, u.id, "policy_change", "fence", {
      site: "x.example",
      summary: "Changed",
      path: "/app/",
    });
    const run = (send: Parameters<typeof hooks.deliverWebhook>[2], at: Date) =>
      hooks.dispatchOutbox(
        db,
        {
          webhook: (x, r, i) => hooks.deliverWebhook(x, r, send, i),
          email: async () => ({ state: "cancelled", error: "test" }),
        },
        { now: at },
      );
    const start = new Date();
    const totals = await run(async () => {
      // While this worker waits, its lease ends and another worker delivers the event.
      const other = await run(
        async () => ({ outcome: "answered", status: 200, retryAfterSeconds: null }),
        new Date(start.getTime() + 3_600_000),
      );
      expect(other.sent).toBe(1);
      return { outcome: "answered", status: 500, retryAfterSeconds: null };
    }, start);
    expect(totals).toEqual({ sent: 0, retried: 0, stopped: 0 });
    expect((await hooks.recentDeliveries(db, u.id)).map((x) => x.state)).toEqual(["sent"]);
  });

  it("stops collecting contacts from an old result when the page is no longer in the plan", async () => {
    const u = await user("agency");
    const agency = await getPlan(db, "agency", u.id);
    const id = await pages.createProspectPage(
      db,
      u.id,
      agency,
      "hosted",
      pages.prospectPageSchema.parse({
        title: "Free check",
        providerName: "Studio",
        collectContact: true,
        privacyUrl: "https://studio.example/privacy",
      }),
    );
    expect(await pages.pageForLead(db, id, async () => agency)).not.toBeNull();
    const free = await getPlan(db, "free", u.id);
    expect(await pages.pageForLead(db, id, async () => free)).toBeNull();
  });

  it("keeps local times through daylight saving", () => {
    const run = (timeZone: string, hour: number, after: string) =>
      nextRun({ frequency: "weekly", day: 0, hour, timeZone }, new Date(after)).toISOString();
    // 02:00 does not exist on these days. The report goes out after the gap, not before it.
    expect(run("America/New_York", 2, "2027-03-13T12:00:00Z")).toBe("2027-03-14T07:00:00.000Z");
    expect(run("Australia/Sydney", 2, "2027-10-02T00:00:00Z")).toBe("2027-10-02T16:00:00.000Z");
    // 01:00 and 02:00 happen twice on these days. One of the two is chosen, once.
    expect(run("America/New_York", 1, "2027-11-06T12:00:00Z")).toBe("2027-11-07T05:00:00.000Z");
    expect(run("Australia/Sydney", 2, "2027-04-03T00:00:00Z")).toBe("2027-04-03T16:00:00.000Z");
    expect(run("Asia/Colombo", 9, "2027-03-13T12:00:00Z")).toBe("2027-03-14T03:30:00.000Z");
  });
});
