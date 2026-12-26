import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { createD1TestHarness } from "./d1-harness";
import { ctx, jsonRequest, readJson } from "./test-helpers";

/**
 * Every plan at one below its limit, at the limit and one above it, through the real routes and
 * services. A result for one plan is never evidence for another, so each row runs on its own.
 */
let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const { createSession } = await import("../../src/lib/auth/session");
const { getPlan } = await import("../../src/lib/plan");
const { chargeOnce, countFeatureUsage } = await import("../../src/lib/feature-usage");
const pages = await import("../../src/lib/readiness/prospect-pages");
const reports = await import("../../src/lib/readiness/reports");
const createDomainRoute = (await import("../../src/pages/api/domains/index")).POST;
const scanRoute = (await import("../../src/pages/api/domains/[domainId]/scan")).POST;
const scenarioRoute = (await import("../../src/pages/api/app/scenarios/index")).POST;
const profileRoute = (await import("../../src/pages/api/growth/profiles/[domainId]")).PUT;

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
    // Off on purpose: a re-scan inside the allowance stops here, before any network request.
    AUDIT_ENGINE_ENABLED: "false",
  } as never;
});
afterAll(() => harness.dispose());

type Limits = {
  sites: number;
  rescans: number;
  evaluations: number;
  paths: number;
  saves: number;
  urls: number;
  peers: number;
  prospects: number;
  schedules: number;
  hosted: number;
  widgets: number;
  cadence: "none" | "monthly" | "weekly";
  days: number;
};
const row = (values: string, cadence: Limits["cadence"], days: number): Limits => {
  const [sites, rescans, evaluations, paths, saves, urls, peers, prospects, schedules, ...rest] =
    values.split(" ").map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
  const [hosted, widgets] = rest as [number, number];
  return {
    sites,
    rescans,
    evaluations,
    paths,
    saves,
    urls,
    peers,
    prospects,
    schedules,
    hosted,
    widgets,
    cadence,
    days,
  };
};
// Columns: sites, rescans, evaluations, paths, saves, URLs, comparisons, prospects, schedules, hosted, widgets.
const PLANS: [string, string, number | undefined, Limits][] = [
  ["Free", "free", undefined, row("1 2 15 3 1 1 1 0 0 0 0", "none", 30)],
  ["Solo", "solo", undefined, row("5 5 75 10 15 5 10 20 3 1 0", "monthly", 365)],
  ["Pro", "pro", undefined, row("25 10 300 25 100 10 30 50 10 3 1", "weekly", 730)],
  ["Agency", "agency", undefined, row("100 20 1200 50 500 20 75 150 20 10 5", "weekly", 1095)],
  ["AppSumo Starter", "free", 1, row("1 2 30 5 3 3 3 5 1 0 0", "monthly", 365)],
  ["AppSumo Portfolio", "free", 2, row("5 5 75 10 15 5 10 20 3 1 0", "monthly", 365)],
  ["AppSumo Pro", "free", 3, row("10 10 150 15 50 10 30 50 10 3 1", "weekly", 730)],
  ["AppSumo Agency", "free", 4, row("20 20 300 25 100 20 75 150 20 10 5", "weekly", 1095)],
];

const now = () => new Date().toISOString();
let n = 0;
async function license(id: string, tier: number) {
  const key = `key_${id}_${tier}`;
  await db.run(sql`INSERT INTO appsumo_licenses(key_hash,tier,state,changed_at,owner_id,claimed,root_hash)
    VALUES(${key},${tier},'active',${now()},${id},1,${key})`);
  await db.run(sql`INSERT INTO appsumo_grants(root,key_hash,user_id) VALUES(${key},${key},${id})`);
  return key;
}
async function account(planId: string, tier?: number) {
  const id = `bound_${(n += 1)}`;
  await db.run(sql`INSERT INTO users(id,display_name,status,plan_id,is_admin,created_at,updated_at)
    VALUES(${id},'Test','active',${planId},0,${now()},${now()})`);
  if (tier) await license(id, tier);
  const { token } = await createSession(db, id);
  return { id, cookie: `crawlpact_session=${token}` };
}
/** The numbers `from` to `to` as rows, so a setup needs one statement and not one for each row. */
const numbers = (from: number, to: number) =>
  sql.raw(
    `(WITH RECURSIVE k(i) AS (SELECT ${from} WHERE ${from}<=${to} UNION ALL SELECT i+1 FROM k WHERE i<${to}) SELECT i FROM k) AS k`,
  );
async function sites(owner: string, count: number) {
  await db.run(sql`INSERT INTO domains(id,owner_user_id,canonical_origin,original_input,display_name,preset,monitoring_state,monitoring_frequency,created_at,updated_at)
    SELECT ${owner}||'_d'||i,${owner},'https://s'||i||'.'||${owner.replace("_", "-")}||'.example','x','x','maximum_ai_visibility','active','monthly',${now()},${now()} FROM ${numbers(0, count - 1)}`);
}
const code = async (response: Response) => {
  const body = await readJson(response);
  return body.ok ? "OK" : body.error.code;
};
const save = async (cookie: string, target: string) =>
  code(await createDomainRoute(ctx(jsonRequest("http://x/d", "POST", { target }, cookie))));

describe.each(PLANS)("%s", (_name, planId, tier, limit) => {
  it("has the monitoring cadence and history of its plan", async () => {
    const plan = await getPlan(db, planId, (await account(planId, tier)).id);
    expect([plan.monitoringFrequency, plan.historyRetentionDays]).toEqual([
      limit.cadence,
      limit.days,
    ]);
  });

  it("saves the last site and refuses the next, also when two arrive together", async () => {
    const u = await account(planId, tier);
    await sites(u.id, limit.sites - 1);
    const results = await Promise.all([
      save(u.cookie, `${u.id.replace("_", "")}a.com`),
      save(u.cookie, `${u.id.replace("_", "")}b.com`),
    ]);
    expect(results.sort()).toEqual(["DOMAIN_LIMIT_REACHED", "OK"]);
    expect(await save(u.cookie, `${u.id.replace("_", "")}c.com`)).toBe("DOMAIN_LIMIT_REACHED");
  });

  it("allows the last manual re-scan and refuses the next, and starts again next month", async () => {
    const u = await account(planId, tier);
    await sites(u.id, 1);
    const domainId = `${u.id}_d0`;
    const scan = async () =>
      code(await scanRoute(ctx(jsonRequest("http://x/s", "POST", {}, u.cookie), { domainId })));
    const used = async (from: number, to: number) =>
      db.run(sql`INSERT INTO scans(id,target_input,canonical_origin,preset,registry_version_id,ruleset_version_id,status,domain_id,triggered_by,started_at,completed_at)
        SELECT ${domainId}||'_s'||i,'x',canonical_origin,preset,'reg_test',(SELECT id FROM ruleset_versions LIMIT 1),'completed',id,'manual',${now()},${now()} FROM domains, ${numbers(from, to)} WHERE domains.id=${domainId}`);
    await used(1, limit.rescans - 1);
    // The engine is off, so reaching it proves the allowance let the request through.
    expect(await scan()).toBe("AUDIT_ENGINE_DISABLED");
    await used(limit.rescans, limit.rescans);
    expect(await scan()).toBe("AUDIT_QUOTA_EXCEEDED");
    const month = new Date();
    const lastMonth = new Date(
      Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1) - 1,
    ).toISOString();
    await db.run(sql`UPDATE scans SET started_at=${lastMonth} WHERE domain_id=${domainId}`);
    expect(await scan()).toBe("AUDIT_ENGINE_DISABLED");
  });

  it("runs a scenario with the last path and refuses one more", async () => {
    const u = await account(planId, tier);
    const run = async (paths: number, key: string, name?: string) => {
      const request = jsonRequest(
        "http://x/scenarios",
        "POST",
        {
          preset: "allow_search_block_training",
          currentSource: "pasted",
          currentText: "User-agent: *\nAllow: /\n",
          candidateText: "User-agent: *\nDisallow: /private/\n",
          candidateHeader: null,
          paths: Array.from({ length: paths }, (_, i) => (i ? `/p${i}` : "/")),
          ...(name && { save: { name } }),
        },
        u.cookie,
      );
      const headers = new Headers(request.headers);
      headers.set("Idempotency-Key", `${u.id}-${key}`.padEnd(20, "0"));
      return code(await scenarioRoute(ctx(new Request(request, { headers }))));
    };
    // The site root always counts as one of the paths.
    expect(await run(limit.paths, "at")).toBe("OK");
    expect(await run(limit.paths + 1, "over")).not.toBe("OK");

    // One below the save limit, the last save, and one refused save that costs nothing.
    await db.run(sql`INSERT INTO policy_scenarios(id,user_id,name,preset,source_kind,candidate_text,candidate_hash,paths_json,registry_version_id,ruleset_version_id,input_hash,summary_json,created_at,updated_at)
        SELECT ${u.id}||'_c'||i,${u.id},'x','maximum_ai_visibility','pasted','x','x','[]','reg_test',(SELECT id FROM ruleset_versions LIMIT 1),'x','{}',${now()},${now()} FROM ${numbers(1, limit.saves - 1)}`);
    expect(await run(1, "save-last", "Last")).toBe("OK");
    const before = await db
      .select()
      .from(schema.scenarioUsage)
      .where(eq(schema.scenarioUsage.userId, u.id));
    expect(await run(1, "save-over", "Over")).toBe("SCENARIO_LIMIT_REACHED");
    expect(
      await db.select().from(schema.scenarioUsage).where(eq(schema.scenarioUsage.userId, u.id)),
    ).toHaveLength(before.length);
  });

  it("stops at the monthly number of scenario runs", async () => {
    const u = await account(planId, tier);
    const { reserveEvaluation } = await import("../../src/lib/policy/quota");
    const plan = await getPlan(db, planId, u.id);
    expect(plan.scenarioEvaluationsPerMonth).toBe(limit.evaluations);
    const period = now().slice(0, 7);
    await db.run(sql`WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM k WHERE i<${limit.evaluations - 1})
      INSERT INTO scenario_usage(id,user_id,period,idempotency_key,payload_hash,kind,status,created_at)
      SELECT ${u.id}||'_u'||i,${u.id},${period},'used-'||i,'x','evaluation','finalized',${now()} FROM k`);
    const reserve = (key: string) =>
      reserveEvaluation(db, {
        userId: u.id,
        idempotencyKey: key,
        payloadHash: "x",
        limit: plan.scenarioEvaluationsPerMonth,
        kind: "evaluation",
      });
    const both = await Promise.allSettled([reserve("last-slot-a"), reserve("last-slot-b")]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it.each([
    ["peer_comparison", "peers"],
    ["prospect_audit", "prospects"],
  ] as const)("counts %s to the limit exactly", async (kind, key) => {
    const u = await account(planId, tier);
    const max = limit[key];
    const period = now().slice(0, 7);
    if (max > 1)
      await db.run(sql`WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM k WHERE i<${max - 1})
        INSERT INTO feature_usage(id,user_id,kind,period,idempotency_key,payload_hash,status,created_at)
        SELECT ${u.id}||'_f'||i,${u.id},${kind},${period},'used-'||i,'x','finalized',${now()} FROM k`);
    const plan = await getPlan(db, planId, u.id);
    const charge = (idempotencyKey: string) =>
      chargeOnce(
        db,
        {
          userId: u.id,
          kind,
          limit:
            kind === "peer_comparison" ? plan.peerComparisonsPerMonth : plan.prospectAuditsPerMonth,
          idempotencyKey,
          payloadHash: "x",
        },
        async () => idempotencyKey,
      );
    const both = await Promise.allSettled([charge("last-a"), charge("last-b")]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(max ? 1 : 0);
    expect(await countFeatureUsage(db, u.id, kind)).toBe(max);
    await expect(charge("over")).rejects.toMatchObject({ code: "FEATURE_QUOTA_EXCEEDED" });
  });

  it("keeps important pages, schedules, hosted pages and widgets inside the plan", async () => {
    const u = await account(planId, tier);
    await sites(u.id, 1);
    const plan = await getPlan(db, planId, u.id);
    const put = async (count: number) =>
      (
        await profileRoute(
          ctx(
            jsonRequest(
              "http://x/p",
              "PUT",
              {
                search: "allow",
                training: "allow",
                platform: "wordpress",
                importantUrls: Array.from({ length: count }, (_, i) => `/p${i}`),
              },
              u.cookie,
            ),
            { domainId: `${u.id}_d0` },
          ),
        )
      ).status;
    expect(await put(limit.urls)).toBe(200);
    expect(await put(limit.urls + 1)).toBeGreaterThanOrEqual(400);

    const page = pages.prospectPageSchema.parse({
      title: "Free check",
      providerName: "Studio",
      allowedOrigins: ["https://studio.example"],
    });
    for (const [max, create] of [
      [
        limit.schedules,
        () =>
          reports.createSchedule(db, u.id, plan, {
            domainId: `${u.id}_d0`,
            frequency: "monthly",
            day: 1,
            hour: 9,
            timeZone: "UTC",
          }),
      ],
      [limit.hosted, () => pages.createProspectPage(db, u.id, plan, "hosted", page)],
      [limit.widgets, () => pages.createProspectPage(db, u.id, plan, "widget", page)],
    ] as const) {
      for (let i = 0; i < max; i += 1) await create();
      await expect(create()).rejects.toMatchObject({ code: "PLAN_FEATURE_REQUIRED" });
    }
  });
});

describe("two purchases on one account", () => {
  it("keeps 25 sites and agency branding for direct Pro with lifetime Agency, in either order", async () => {
    const u = await account("pro");
    const pro = await getPlan(db, "pro", u.id);
    expect([pro.savedDomainLimit, pro.agencyBrandingEnabled]).toEqual([25, false]);
    const key = await license(u.id, 4);
    const both = await getPlan(db, "pro", u.id);
    // The best of each: 25 sites from Pro, 20 re-scans, 1,095 days and branding from Agency.
    expect([
      both.savedDomainLimit,
      both.manualRescansPerDomainPerMonth,
      both.historyRetentionDays,
      both.agencyBrandingEnabled,
      both.prospectAuditsPerMonth,
      both.guardLevel,
    ]).toEqual([25, 20, 1095, true, 150, 3]);

    // The lifetime purchase is refunded. A repeated refund changes nothing.
    for (let i = 0; i < 2; i += 1)
      await db.run(sql`UPDATE appsumo_licenses SET state='inactive' WHERE key_hash=${key}`);
    expect(await getPlan(db, "pro", u.id)).toEqual(pro);

    // The other order: the subscription ends first and the lifetime rights stay whole.
    const v = await account("free", 4);
    const alone = await getPlan(db, "free", v.id);
    expect([alone.savedDomainLimit, alone.agencyBrandingEnabled]).toEqual([20, true]);
    const upgraded = await getPlan(db, "pro", v.id);
    expect(upgraded.savedDomainLimit).toBe(25);
    expect(await getPlan(db, "free", v.id)).toEqual(alone);
  });

  it("uses the more frequent cadence and never adds two limits together", async () => {
    const u = await account("agency", 1);
    const plan = await getPlan(db, "agency", u.id);
    expect([plan.monitoringFrequency, plan.savedDomainLimit, plan.prospectAuditsPerMonth]).toEqual([
      "weekly",
      100,
      150,
    ]);
  });
});
