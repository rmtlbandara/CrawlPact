import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { signedDeliveryRequest } from "./appsumo-fixture";
import { createDb } from "@crawlpact/database";
import { createD1TestHarness, type D1TestHarness } from "./d1-harness";
import {
  applyDelivery,
  digest,
  resolveReceipt,
  type HeldReceipt,
  exchangeLicense,
  issueClaim,
  redeem,
  type LicenseEvent,
} from "../../src/lib/billing/appsumo";
import { requestAccountDeletion, cancelAccountDeletion } from "../../src/lib/account";
import { getPlan } from "../../src/lib/plan";
import { createDomain, batchImportDomains, domainWithinLicenseLimit } from "../../src/lib/domains";
import { createSession } from "../../src/lib/auth/session";
import { POST as evaluate } from "../../src/pages/api/app/scenarios";
import { POST as feed } from "../../src/pages/api/notifications/feed-token";
import { POST as group } from "../../src/pages/api/groups";
import { GET as csv } from "../../src/pages/api/domains/export.csv";
import { POST as scan } from "../../src/pages/api/domains/[domainId]/scan";
import { POST as shareReport } from "../../src/pages/api/audit/[auditId]/share";
import { GET as reportLinks } from "../../src/pages/api/app/report-shares/index";
import { DELETE as revokeReportLink } from "../../src/pages/api/app/report-shares/[shareId]";
import { getShareForToken } from "../../src/lib/sharing";
import { POST as resolve } from "../../src/pages/api/admin/appsumo-resolve";
import { POST as lookup } from "../../src/pages/api/admin/appsumo-lookup";
import { computeAlertCandidates } from "../../src/lib/admin/operational-alerts";
import { createFakeR2Bucket } from "./fake-r2-bucket";
import { runDataRetentionPurge } from "../../src/lib/data-retention";
import { ctx, jsonRequest, getRequest } from "./test-helpers";
import { POST } from "../../src/pages/api/appsumo/webhook";
import { GET } from "../../src/pages/api/appsumo/callback";

let env: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => env }));
const bindings = JSON.stringify(["Fixture A", "Fixture B", "Fixture C", "Fixture D"]);
let h: D1TestHarness;
beforeAll(async () => {
  h = await createD1TestHarness();
  env = {
    DB: h.db,
    APPSUMO_STAGE: "live",
    APPSUMO_CLIENT_ID: "fixture-client",
    APPSUMO_CLIENT_SECRET: "fixture-secret",
    APPSUMO_PRIVATE_KEY: "local-fixture-signing-secret",
    APPSUMO_PLAN_NAMES: bindings,
    PUBLIC_SITE_URL: "http://localhost:4321",
  } as Cloudflare.Env;
});
afterAll(async () => {
  await h.dispose();
});
async function account(test = false, plan = "free") {
  const id = crypto.randomUUID();
  await h.db
    .prepare("INSERT INTO users(id,display_name,is_internal_test,plan_id) VALUES (?,?,?,?)")
    .bind(id, "Local fixture", Number(test), plan)
    .run();
  return id;
}
function event(
  key: string,
  tier: number,
  kind: LicenseEvent["event"] = "activate",
  time = 10,
): LicenseEvent {
  return {
    license_key: key,
    tier,
    created_at: time,
    event_timestamp: time,
    event: kind,
    partner_plan_name: "Fixture " + String.fromCharCode(64 + tier),
  };
}
async function deliver(
  e: LicenseEvent,
  time = Date.now(),
  secret = "local-fixture-signing-secret",
) {
  return POST(ctx(signedDeliveryRequest(e, time, secret)));
}
async function link(user: string, key: string) {
  return redeem(env.DB, user, await issueClaim(env.DB, key));
}
describe("AppSumo lifetime licensing", () => {
  it.each([
    [1, 1, 2, 365, 0, 30, 5, 3, 2],
    [2, 5, 5, 365, 0, 75, 10, 15, 3],
    [3, 10, 10, 730, 10, 150, 15, 50, 5],
    [4, 20, 20, 1095, 20, 300, 25, 100, 10],
  ])(
    "delivers tier %i and enforces the saved-origin and import boundaries",
    async (tier, domains, rescans, days, batch, evaluations, paths, saves, revisions) => {
      const user = await account(),
        key = crypto.randomUUID(),
        db = createDb(h.db);
      expect((await deliver(event(key, tier, "purchase", 1))).status).toBe(200);
      expect(await link(user, key)).toBe(false);
      const proof = await issueClaim(env.DB, key);
      expect((await deliver(event(key, tier))).status).toBe(200);
      expect(await redeem(env.DB, user, proof)).toBe(true);
      expect(await redeem(env.DB, user, proof)).toBe(false);
      const plan = await getPlan(db, "free", user);
      expect(plan).toMatchObject({
        savedDomainLimit: domains,
        manualRescansPerDomainPerMonth: rescans,
        historyRetentionDays: days,
        monitoringFrequency: tier < 3 ? "monthly" : "weekly",
        batchImportLimit: batch,
        privateAtomFeedEnabled: true,
        domainGroupsEnabled: tier >= 3,
        csvExportEnabled: tier >= 3,
        agencyBrandingEnabled: tier === 4,
        scenarioEvaluationsPerMonth: evaluations,
        scenarioPathsPerRun: paths,
        savedScenariosLimit: saves,
        baselineRevisionsRetained: revisions,
      });
      const params = {
        groupId: null,
        savedDomainLimit: domains,
        monitoringFrequency: plan.monitoringFrequency,
        batchImportLimit: batch,
      };
      expect(
        (
          await batchImportDomains(db, user, {
            ...params,
            targets: Array.from({ length: batch + 1 }, (_, i) => "d" + i + ".example.org"),
          })
        ).savedCount,
      ).toBe(0);
      for (let i = 0; i <= domains; i++) {
        const origin = "https://d" + i + ".example.org";
        expect(
          (
            await createDomain(db, user, {
              ...params,
              canonicalOrigin: origin,
              originalInput: origin,
              displayName: "Fixture",
              preset: undefined,
            })
          ).ok,
        ).toBe(i < domains);
      }
    },
  );
  it.each([
    [1, 2, 30, 5, 3],
    [2, 5, 75, 10, 15],
    [3, 10, 150, 15, 50],
    [4, 20, 300, 25, 100],
  ])(
    "checks signed-in tier %i policy, rescan, feed and portfolio routes at their boundaries",
    async (tier, rescans, evaluations, paths, saves) => {
      const user = await account(true),
        key = crypto.randomUUID(),
        db = createDb(h.db);
      expect((await deliver({ ...event(key, tier), test: true })).status).toBe(200);
      expect(await link(user, key)).toBe(true);
      const cookie = "crawlpact_session=" + (await createSession(db, user)).token;
      expect(
        (await group(ctx(jsonRequest("http://x/api/groups", "POST", { name: "Sites" }, cookie))))
          .status,
      ).toBe(tier >= 3 ? 201 : 403);
      expect((await csv(ctx(getRequest("http://x/api/domains/export.csv", cookie)))).status).toBe(
        tier >= 3 ? 200 : 403,
      );
      expect(
        (await feed(ctx(jsonRequest("http://x/api/notifications/feed-token", "POST", {}, cookie))))
          .status,
      ).toBe(200);
      expect(
        (
          await lookup(
            ctx(
              jsonRequest(
                "http://x/api/admin/appsumo-lookup",
                "POST",
                { licenseKey: key, test: true },
                cookie,
              ),
            ),
          )
        ).status,
      ).toBe(403);
      const scenario = (n: number, save = false) => {
        const request = jsonRequest(
          "http://x/api/app/scenarios",
          "POST",
          {
            preset: "allow_search_block_training",
            currentSource: "pasted",
            currentText: "User-agent: *\nAllow: /",
            candidateText: "User-agent: *\nDisallow: /private/",
            paths: Array.from({ length: n }, (_, i) => (i === 0 ? "/" : "/p" + i)),
            ...(save ? { save: { name: "Work" } } : {}),
          },
          cookie,
        );
        request.headers.set("Idempotency-Key", crypto.randomUUID());
        return evaluate(ctx(request));
      };
      expect((await scenario(paths + 1)).status).toBe(400);
      // All but the last two saves are rows, not requests, so the suite does not open thousands of
      // local connections. The limit itself is still reached and refused through the route.
      await h.db
        .prepare(
          `WITH RECURSIVE seq(i) AS (SELECT 1 WHERE 1<=?1 UNION ALL SELECT i+1 FROM seq WHERE i<?1)
    INSERT INTO policy_scenarios(id,user_id,name,preset,source_kind,candidate_text,candidate_hash,paths_json,registry_version_id,ruleset_version_id,input_hash,summary_json,created_at,updated_at)
    SELECT lower(hex(randomblob(16))),?2,'x','maximum_ai_visibility','pasted','x','x','[]','reg_test',(SELECT id FROM ruleset_versions LIMIT 1),'x','{}',?3,?3 FROM seq`,
        )
        .bind(saves - 2, user, new Date().toISOString())
        .run();
      for (let i = 0; i < 2; i++) {
        const response = await scenario(paths, true);
        if (!response.ok) throw new Error(await response.text());
      }
      expect((await scenario(paths, true)).status).toBe(403);
      await h.db
        .prepare(
          `WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<?)
    INSERT INTO scenario_usage(id,user_id,period,idempotency_key,payload_hash,kind,status,created_at)
    SELECT lower(hex(randomblob(16))),?,strftime('%Y-%m','now'),lower(hex(randomblob(16))),'fixture','fix_pack','finalized',strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM seq`,
        )
        .bind(evaluations - 2 - 1, user)
        .run();
      expect((await scenario(paths)).ok).toBe(true);
      expect((await scenario(paths)).status).toBe(429);
      const d = await createDomain(db, user, {
        displayName: "Controlled fixture",
        canonicalOrigin: "https://example.org",
        originalInput: "example.org",
        preset: undefined,
        savedDomainLimit: 1,
        monitoringFrequency: "monthly",
        groupId: null,
      });
      if (!d.ok) throw new Error("fixture setup failed");
      const addScan = () =>
        h.db
          .prepare(
            "INSERT INTO scans(id,domain_id,triggered_by,target_input,canonical_origin,status) VALUES (?,?, 'manual','fixture','https://example.org','completed')",
          )
          .bind(crypto.randomUUID(), d.domain.id)
          .run();
      for (let i = 0; i < rescans - 1; i++) await addScan();
      const rescan = () =>
        scan(
          ctx(jsonRequest("http://x/api/domains/scan", "POST", {}, cookie), {
            domainId: d.domain.id,
          }),
        );
      expect(await (await rescan()).json()).toMatchObject({
        error: { code: "AUDIT_ENGINE_DISABLED" },
      });
      await addScan();
      expect(await (await rescan()).json()).toMatchObject({
        error: { code: "AUDIT_QUOTA_EXCEEDED" },
      });
      expect(
        (
          await h.db
            .prepare(
              "SELECT count(*) n FROM product_events WHERE user_id=? AND sample_source='real'",
            )
            .bind(user)
            .first<{ n: number }>()
        )?.n,
      ).toBe(0);
    },
    45000,
  );
  it.each([1, 2, 3, 4])(
    "lets a tier %i customer list and revoke one report link, and no one else's",
    async (tier) => {
      const db = createDb(h.db),
        user = await account(),
        stranger = await account(),
        key = crypto.randomUUID();
      expect((await deliver(event(key, tier))).status).toBe(200);
      expect(await link(user, key)).toBe(true);
      const cookie = "crawlpact_session=" + (await createSession(db, user)).token;
      const strangerCookie = "crawlpact_session=" + (await createSession(db, stranger)).token;
      const d = await createDomain(db, user, {
        displayName: "Controlled fixture",
        canonicalOrigin: "https://example.org",
        originalInput: "example.org",
        preset: undefined,
        savedDomainLimit: 1,
        monitoringFrequency: "monthly",
        groupId: null,
      });
      if (!d.ok) throw new Error("fixture setup failed");
      const auditId = crypto.randomUUID();
      await h.db
        .prepare(
          "INSERT INTO scans(id,domain_id,triggered_by,target_input,canonical_origin,status) VALUES (?,?,'manual','fixture','https://example.org','completed')",
        )
        .bind(auditId, d.domain.id)
        .run();
      const share = async () => {
        const response = await shareReport(
          ctx(
            jsonRequest(
              "http://x/api/audit/x/share",
              "POST",
              tier === 4 ? { agencyBranding: { agencyName: "Fixture Agency" } } : {},
              cookie,
            ),
            { auditId },
          ),
        );
        expect(response.status).toBe(201);
        const { data } = (await response.json()) as { data: { shareId: string; url: string } };
        return { id: data.shareId, token: data.url.split("/").pop()! };
      };
      const list = async (as: string) => {
        const response = await reportLinks(ctx(getRequest("http://x/api/app/report-shares", as)));
        const text = await response.text();
        return {
          text,
          ids: (JSON.parse(text) as { data: { shareId: string }[] }).data.map((l) => l.shareId),
        };
      };
      const revoke = async (shareId: string, as?: string) =>
        (
          await revokeReportLink(
            ctx(jsonRequest("http://x/api/app/report-shares/x", "DELETE", {}, as), { shareId }),
          )
        ).status;

      const first = await share(),
        second = await share(),
        expired = await share();
      await h.db
        .prepare("UPDATE shared_reports SET expires_at='2020-01-01T00:00:00.000Z' WHERE id=?")
        .bind(expired.id)
        .run();
      const listed = await list(cookie);
      expect(listed.ids.sort()).toEqual([first.id, second.id].sort());
      expect(listed.text).not.toContain(first.token);
      expect((await list(strangerCookie)).ids).toEqual([]);

      expect(await revoke(first.id)).toBe(401);
      expect(await revoke(first.id, strangerCookie)).toBe(404);
      expect(await getShareForToken(db, first.token)).toMatchObject({ status: "valid" });

      // Losing the license must not take away the ability to withdraw a link.
      expect((await deliver(event(key, tier, "deactivate", 20))).status).toBe(200);
      expect(await revoke(first.id, cookie)).toBe(200);
      expect(await getShareForToken(db, first.token)).toEqual({ status: "revoked" });
      expect(await getShareForToken(db, second.token)).toMatchObject({ status: "valid" });
      expect((await list(cookie)).ids).toEqual([second.id]);
      expect(await revoke(first.id, cookie)).toBe(404);
    },
  );
  it("keeps history through an AppSumo refund grace period, then applies the surviving source", async () => {
    const user = await account(),
      key = crypto.randomUUID(),
      db = createDb(h.db);
    await applyDelivery(env.DB, event(key, 3), bindings);
    expect(await link(user, key)).toBe(true);
    const d = await createDomain(db, user, {
      displayName: "History fixture",
      canonicalOrigin: "https://example.org",
      originalInput: "fixture",
      preset: undefined,
      savedDomainLimit: 10,
      groupId: null,
      monitoringFrequency: "weekly",
    });
    if (!d.ok) throw new Error("fixture setup failed");
    const scanId = crypto.randomUUID();
    await h.db
      .prepare(
        "INSERT INTO scans(id,domain_id,triggered_by,target_input,canonical_origin,status,started_at) VALUES (?,?,'manual','fixture','https://example.org','completed',strftime('%Y-%m-%dT%H:%M:%fZ','now','-100 days'))",
      )
      .bind(scanId, d.domain.id)
      .run();
    const exists = async () =>
      !!(await h.db.prepare("SELECT 1 FROM scans WHERE id=?").bind(scanId).first());
    await runDataRetentionPurge(db, new Date(Date.now() + 31 * 86400000));
    expect(await exists()).toBe(true);
    await applyDelivery(env.DB, event(key, 3, "deactivate", 20), bindings);
    await runDataRetentionPurge(db, new Date(Date.now() + 29 * 86400000));
    expect(await exists()).toBe(true);
    await runDataRetentionPurge(db, new Date(Date.now() + 31 * 86400000));
    expect(await exists()).toBe(false);
  });
  it("preserves lineage across out-of-order replacements, duplicates, cancellation and reactivation", async () => {
    const user = await account(false, "pro"),
      db = createDb(h.db);
    const k1 = crypto.randomUUID(),
      k2 = crypto.randomUUID(),
      k3 = crypto.randomUUID();
    await applyDelivery(env.DB, event(k1, 1), bindings);
    expect(await link(user, k1)).toBe(true);
    await applyDelivery(env.DB, { ...event(k3, 4, "upgrade", 40), prev_license_key: k2 }, bindings);
    await applyDelivery(env.DB, event(k2, 2, "deactivate", 41), bindings);
    const middle = { ...event(k2, 2, "upgrade", 30), prev_license_key: k1 };
    await Promise.all([
      applyDelivery(env.DB, middle, bindings),
      applyDelivery(env.DB, middle, bindings),
    ]);
    await applyDelivery(env.DB, event(k1, 1, "deactivate", 32), bindings);
    expect(await getPlan(db, "pro", user)).toMatchObject({
      savedDomainLimit: 25,
      agencyBrandingEnabled: true,
      batchImportLimit: 20,
    });
    expect(await link(await account(), k3)).toBe(false);
    await h.db.prepare("UPDATE users SET plan_id='free' WHERE id=?").bind(user).run();
    expect(await getPlan(db, "free", user)).toMatchObject({ savedDomainLimit: 20 });
    await applyDelivery(env.DB, event(k3, 4, "deactivate", 50), bindings);
    await applyDelivery(env.DB, event(k3, 4, "activate", 50), bindings);
    expect((await getPlan(db, "free", user)).id).toBe("free");
    await applyDelivery(env.DB, event(k3, 4, "activate", 60), bindings);
    const k4 = crypto.randomUUID();
    await applyDelivery(
      env.DB,
      { ...event(k4, 2, "downgrade", 70), prev_license_key: k3 },
      bindings,
    );
    expect((await getPlan(db, "free", user)).savedDomainLimit).toBe(5);
    await h.db.prepare("UPDATE users SET plan_id='solo' WHERE id=?").bind(user).run();
    await applyDelivery(env.DB, event(k4, 2, "deactivate", 80), bindings);
    expect((await getPlan(db, "solo", user)).id).toBe("solo");
  });
  it("holds unbound names and unknown tiers, and keeps signed QA isolated", async () => {
    const user = await account(),
      qa = await account(true),
      key = crypto.randomUUID();
    const test = { ...event(key, 4), partner_plan_name: undefined, test: true as const };
    expect((await deliver(test)).status).toBe(200);
    expect(await link(user, key)).toBe(false);
    expect(await link(qa, key)).toBe(true);
    for (const e of [
      { ...event(key, 4), partner_plan_name: undefined },
      event(key, 6, "activate", 20),
    ]) {
      expect((await deliver(e)).status).toBe(200);
      expect(await link(user, key)).toBe(false);
    }
    expect((await getPlan(createDb(h.db), "free", qa)).savedDomainLimit).toBe(20);
  });
  it("keeps confirmed rights through an unknown upgrade and applies one audited remap", async () => {
    const user = await account(),
      old = crypto.randomUUID(),
      next = crypto.randomUUID();
    await deliver(event(old, 1));
    expect(await link(user, old)).toBe(true);
    const upgrade = {
      ...event(next, 3, "upgrade", 20),
      prev_license_key: old,
      partner_plan_name: "Partner renamed Pro",
    };
    expect((await deliver(upgrade)).status).toBe(200);
    await deliver(event(old, 1, "deactivate", 21));
    const plan = () => getPlan(createDb(h.db), "free", user);
    expect((await plan()).savedDomainLimit).toBe(1);
    expect((await plan()).privateAtomFeedEnabled).toBe(true);
    const receipt = await h.db
      .prepare("SELECT * FROM appsumo_receipts WHERE plan_name=?")
      .bind(upgrade.partner_plan_name)
      .first<HeldReceipt>();
    expect(receipt).toMatchObject({ raw_tier: 3, quantity: 1, hold_reason: "unmapped" });
    const corrected = JSON.stringify([
      "Fixture A",
      "Fixture B",
      ["Fixture C", upgrade.partner_plan_name],
      "Fixture D",
    ]);
    expect(await resolveReceipt(env.DB, receipt!, bindings, "remap", "failed-case")).toBe(false);
    expect(await resolveReceipt(env.DB, receipt!, corrected, "remap", "approved-case")).toBe(true);
    await deliver(upgrade);
    expect((await plan()).savedDomainLimit).toBe(10);
    expect(await resolveReceipt(env.DB, receipt!, corrected, "remap", "second-case")).toBe(false);
    expect(
      await h.db
        .prepare("SELECT resolution_ref FROM appsumo_receipts WHERE id=?")
        .bind(receipt!.id)
        .first("resolution_ref"),
    ).toBe("approved-case");
  });

  it("recovers an unnamed upgrade after the predecessor deactivation arrives first", async () => {
    const user = await account(),
      old = crypto.randomUUID(),
      key = crypto.randomUUID();
    await deliver(event(old, 2));
    await link(user, old);
    await deliver(event(old, 2, "deactivate", 31));
    const upgrade = {
      ...event(key, 3, "upgrade", 30),
      prev_license_key: old,
      partner_plan_name: undefined,
    };
    await deliver(upgrade);
    expect((await getPlan(createDb(h.db), "free", user)).savedDomainLimit).toBe(5);
    const receipt = await h.db
      .prepare("SELECT * FROM appsumo_receipts WHERE key_hash=?")
      .bind("live:" + (await digest(key)))
      .first<HeldReceipt>();
    const admin = await account();
    await h.db.batch([
      h.db.prepare("UPDATE users SET is_admin=1 WHERE id=?").bind(admin),
      h.db
        .prepare(
          "INSERT INTO admin_role_assignments(id,user_id,role_id) VALUES (?,?,'super_admin')",
        )
        .bind(crypto.randomUUID(), admin),
    ]);
    const cookie =
      "crawlpact_session=" +
      (await createSession(createDb(h.db), admin, { isAdminSession: true })).token;
    const response = await resolve(
      ctx(
        jsonRequest(
          "http://x/api/admin/appsumo-resolve",
          "POST",
          {
            receiptId: receipt!.id,
            action: "remap",
            verifiedTier: 3,
            caseReference: "issuer-confirmed",
          },
          cookie,
        ),
      ),
    );
    expect(response.status).toBe(200);
    const audit = await h.db
      .prepare(
        `SELECT a.administrator_user_id,a.reason FROM admin_audit_logs a JOIN appsumo_receipts r
      ON r.resolution_ref=a.request_id WHERE r.id=?`,
      )
      .bind(receipt!.id)
      .first();
    expect(audit).toEqual({ administrator_user_id: admin, reason: "issuer-confirmed" });
    expect((await getPlan(createDb(h.db), "free", user)).savedDomainLimit).toBe(10);
  });
  it("acknowledges conflicting signed successors once and preserves the accepted chain", async () => {
    const user = await account(),
      old = crypto.randomUUID(),
      accepted = crypto.randomUUID(),
      fork = crypto.randomUUID();
    await deliver(event(old, 1));
    await link(user, old);
    await deliver({ ...event(accepted, 2, "upgrade", 20), prev_license_key: old });
    await deliver(event(fork, 4, "activate", 25));
    const e = { ...event(fork, 4, "upgrade", 30), prev_license_key: old };
    for (let i = 0; i < 2; i++) expect((await deliver(e)).status).toBe(200);
    const key = "live:" + (await digest(fork));
    const held = await h.db
      .prepare("SELECT * FROM appsumo_receipts WHERE key_hash=? AND hold_reason IS NOT NULL")
      .bind(key)
      .all<HeldReceipt>();
    expect(held.results).toHaveLength(1);
    expect(held.results[0]).toMatchObject({ hold_reason: "replacement_conflict", raw_tier: 4 });
    expect(
      await resolveReceipt(env.DB, held.results[0]!, bindings, "dismiss", "partner-refused-fork"),
    ).toBe(true);
    await deliver(event(fork, 4, "activate", 40));
    expect(await link(await account(), fork)).toBe(false);
    expect((await getPlan(createDb(h.db), "free", user)).savedDomainLimit).toBe(5);
  });
  it("holds a late join across two claimed segments and preserves both histories during the purge", async () => {
    const db = createDb(h.db);
    const x = await account(false, "solo"),
      y = await account();
    const [a, b, c, d] = Array.from({ length: 4 }, () => crypto.randomUUID()) as [
      string,
      string,
      string,
      string,
    ];
    await deliver(event(a, 3));
    expect(await link(x, a)).toBe(true);
    await deliver({ ...event(b, 3, "upgrade", 20), prev_license_key: a });
    // The other segment is already bound at its leaf, not at the proposed join.
    await deliver({ ...event(d, 4, "upgrade", 40), prev_license_key: c });
    expect(await link(y, d)).toBe(true);
    const scanIds: string[] = [];
    for (const owner of [x, y]) {
      const origin = await createDomain(db, owner, {
        displayName: "History",
        canonicalOrigin: "https://history.example",
        originalInput: "fixture",
        preset: undefined,
        savedDomainLimit: 10,
        groupId: null,
        monitoringFrequency: "weekly",
      });
      if (!origin.ok) throw new Error("Domain fixture failed");
      const scanId = crypto.randomUUID();
      scanIds.push(scanId);
      await h.db
        .prepare(
          "INSERT INTO scans(id,domain_id,triggered_by,target_input,canonical_origin,status,started_at) VALUES (?,?,'manual','fixture','https://history.example','completed',strftime('%Y-%m-%dT%H:%M:%fZ','now','-100 days'))",
        )
        .bind(scanId, origin.domain.id)
        .run();
    }
    const join = { ...event(c, 4, "upgrade", 30), prev_license_key: b };
    await Promise.all([deliver(join), deliver(join)]);
    const heldKey = "live:" + (await digest(c));
    const holds = await h.db
      .prepare("SELECT * FROM appsumo_receipts WHERE key_hash=? AND hold_reason IS NOT NULL")
      .bind(heldKey)
      .all<HeldReceipt>();
    expect(holds.results).toHaveLength(1);
    expect(holds.results[0]?.hold_reason).toBe("replacement_conflict");
    expect(
      await h.db
        .prepare("SELECT predecessor FROM appsumo_licenses WHERE key_hash=?")
        .bind(heldKey)
        .first(),
    ).toEqual({ predecessor: null });
    expect(
      (await computeAlertCandidates(db, env.DB, createFakeR2Bucket())).map((item) => item.alertKey),
    ).toContain("billing.appsumo_quarantine");
    expect((await getPlan(db, "solo", x)).historyRetentionDays).toBe(730);
    expect((await getPlan(db, "free", y)).historyRetentionDays).toBe(1095);
    // An outstanding OAuth proof cannot bind the disputed segment through its leaf.
    expect(await link(await account(), d)).toBe(false);
    const histories = async () =>
      h.db
        .prepare("SELECT count(*) n FROM scans WHERE id IN (?,?)")
        .bind(...scanIds)
        .first("n");
    const purge = async (days: number) => {
      const result = await runDataRetentionPurge(db, new Date(Date.now() + days * 86400000));
      expect(result.categories.domain_scans.error).toBeNull();
    };
    await purge(31);
    expect(await histories()).toBe(2);
    // Simulate loss of the projection itself. A paid claim survives even with
    // no policy row. Retention must hold history until the projection is repaired.
    const grant = await h.db
      .prepare("DELETE FROM appsumo_grants WHERE user_id=? RETURNING root,key_hash,user_id")
      .bind(y)
      .first<{ root: string; key_hash: string; user_id: string }>();
    await purge(31);
    expect(await histories()).toBe(2);
    await h.db
      .prepare("INSERT INTO appsumo_grants(root,key_hash,user_id) VALUES (?,?,?)")
      .bind(grant!.root, grant!.key_hash, y)
      .run();
    expect(await resolveReceipt(env.DB, holds.results[0]!, bindings, "remap", "invalid")).toBe(
      false,
    );
    const next = crypto.randomUUID();
    await deliver({ ...event(next, 2, "downgrade", 50), prev_license_key: d });
    expect((await getPlan(db, "free", y)).savedDomainLimit).toBe(5);
    await deliver(event(next, 2, "deactivate", 60));
    await deliver(event(b, 3, "deactivate", 60));
    expect((await getPlan(db, "solo", x)).id).toBe("solo");
    expect((await getPlan(db, "free", y)).id).toBe("free");
    await purge(29);
    expect(await histories()).toBe(2);
    await purge(31);
    expect(await histories()).toBe(1);
  });
  it("keeps a paid upgrade when its sole owner cancels a deletion request", async () => {
    const db = createDb(h.db);
    const user = await account();
    const old = crypto.randomUUID();
    const next = crypto.randomUUID();
    await deliver(event(old, 1));
    expect(await link(user, old)).toBe(true);
    await requestAccountDeletion(db, user);
    const upgrade = { ...event(next, 3, "upgrade", 20), prev_license_key: old };
    expect((await deliver(upgrade)).status).toBe(200);
    await deliver(event(old, 1, "deactivate", 30));
    await cancelAccountDeletion(db, user);
    expect((await getPlan(db, "free", user)).savedDomainLimit).toBe(10);
    await deliver(upgrade);
    expect(await link(user, next)).toBe(true);
    expect(await link(await account(), next)).toBe(false);
    await deliver(event(next, 3, "deactivate", 40));
    expect((await getPlan(db, "free", user)).id).toBe("free");
  });
  it.each(["pending", "deleted"] as const)(
    "refuses a new edge to a %s owner without consuming the other account's grant",
    async (state) => {
      const old = crypto.randomUUID(),
        next = crypto.randomUUID(),
        buyer = await account(),
        departing = await account();
      await deliver(event(old, 2));
      await deliver(event(next, 3));
      await link(departing, old);
      await link(buyer, next);
      if (state === "pending")
        await h.db
          .prepare("UPDATE users SET status='pending_deletion' WHERE id=?")
          .bind(departing)
          .run();
      else await h.db.prepare("DELETE FROM users WHERE id=?").bind(departing).run();
      const edge = { ...event(next, 3, "upgrade", 20), prev_license_key: old };
      await deliver(edge);
      expect(
        await h.db
          .prepare("SELECT hold_reason FROM appsumo_receipts WHERE key_hash=? AND event='upgrade'")
          .bind("live:" + (await digest(next)))
          .first("hold_reason"),
      ).toBe("replacement_conflict");
      expect((await getPlan(createDb(h.db), "free", buyer)).savedDomainLimit).toBe(10);
      await deliver(event(next, 3, "deactivate", 30));
      expect((await getPlan(createDb(h.db), "free", buyer)).id).toBe("free");
    },
  );
  it("joins two grants owned by one account and refreshes retention for a delayed accepted downgrade", async () => {
    const user = await account(),
      old = crypto.randomUUID(),
      next = crypto.randomUUID();
    await deliver(event(old, 4));
    await deliver(event(next, 2, "activate", 30));
    await link(user, old);
    await link(user, next);
    await h.db
      .prepare("UPDATE appsumo_licenses SET changed_at='2020-01-01' WHERE owner_id=?")
      .bind(user)
      .run();
    await deliver({ ...event(next, 2, "downgrade", 20), prev_license_key: old });
    const row = await h.db
      .prepare("SELECT retention_days,changed_at FROM appsumo_account_policy WHERE user_id=?")
      .bind(user)
      .first<{ retention_days: number; changed_at: string }>();
    expect(row!.retention_days).toBe(365);
    expect(Date.parse(row!.changed_at)).toBeGreaterThan(Date.now() - 60000);
    expect(
      await h.db
        .prepare("SELECT count(*) FROM appsumo_grants WHERE user_id=?")
        .bind(user)
        .first("count(*)"),
    ).toBe(1);
  });
  it.each([false, true])(
    "retains the verified tier across consecutive unknown replacements (reverse arrival %s)",
    async (reverse) => {
      const user = await account(),
        old = crypto.randomUUID(),
        middle = crypto.randomUUID(),
        last = crypto.randomUUID();
      await deliver(event(old, 2));
      await link(user, old);
      const first = {
        ...event(middle, 3, "upgrade", 20),
        partner_plan_name: undefined,
        prev_license_key: old,
      };
      const second = {
        ...event(last, 4, "upgrade", 40),
        partner_plan_name: undefined,
        prev_license_key: middle,
      };
      if (!reverse) await deliver(first);
      await deliver(event(middle, 3, "deactivate", 41));
      await deliver(second);
      if (reverse) await deliver(first);
      await deliver(second);
      const plan = () => getPlan(createDb(h.db), "free", user);
      expect((await plan()).savedDomainLimit).toBe(5);
      const receipt = async (key: string) =>
        h.db
          .prepare("SELECT * FROM appsumo_receipts WHERE key_hash=? AND hold_reason='unmapped'")
          .bind("live:" + (await digest(key)))
          .first<HeldReceipt>();
      expect(
        await resolveReceipt(env.DB, (await receipt(middle))!, bindings, "remap", "old-case", 3),
      ).toBe(false);
      expect(
        await resolveReceipt(
          env.DB,
          (await receipt(last))!,
          bindings,
          "remap",
          "confirmed-case",
          4,
        ),
      ).toBe(true);
      expect((await plan()).historyRetentionDays).toBe(1095);
      await deliver(event(last, 4, "deactivate", 50));
      await deliver({ ...event(last, 4, "activate", 49), partner_plan_name: undefined });
      expect((await plan()).id).toBe("free");
    },
  );
  it("keeps an accepted chain usable after refusing a cycle and holds unclaimed detached descendants", async () => {
    const a = crypto.randomUUID(),
      b = crypto.randomUUID(),
      c = crypto.randomUUID();
    const owner = await account();
    await deliver(event(a, 2));
    await link(owner, a);
    await deliver({ ...event(b, 4, "upgrade", 20), prev_license_key: a });
    await deliver({ ...event(a, 2, "downgrade", 30), prev_license_key: b });
    await deliver({ ...event(c, 1, "downgrade", 40), prev_license_key: b });
    expect((await getPlan(createDb(h.db), "free", owner)).historyRetentionDays).toBe(365);
    const detached = crypto.randomUUID(),
      leaf = crypto.randomUUID(),
      buyer = await account();
    await deliver({ ...event(leaf, 2, "upgrade", 20), prev_license_key: detached });
    const proof = await issueClaim(env.DB, leaf);
    await deliver({ ...event(detached, 4, "upgrade", 25), prev_license_key: a });
    expect(await redeem(env.DB, buyer, proof)).toBe(false);
    const refused = await h.db
      .prepare(
        "SELECT * FROM appsumo_receipts WHERE key_hash=? AND hold_reason='replacement_conflict'",
      )
      .bind("live:" + (await digest(detached)))
      .first<HeldReceipt>();
    expect(await resolveReceipt(env.DB, refused!, bindings, "dismiss", "verified-refusal")).toBe(
      true,
    );
    expect(await redeem(env.DB, buyer, proof)).toBe(false);
    await deliver({ ...event(crypto.randomUUID(), 4, "upgrade", 40), prev_license_key: leaf });
    expect(
      await h.db
        .prepare("SELECT count(*) n FROM appsumo_licenses WHERE predecessor=?")
        .bind("live:" + (await digest(leaf)))
        .first("n"),
    ).toBe(0);
    expect((await getPlan(createDb(h.db), "free", buyer)).id).toBe("free");
  });
  it("checks the last synthetic state for each fixed QA key on two signed lifecycle runs", async () => {
    const keys = Array.from({ length: 3 }, () => crypto.randomUUID());
    const [a, b, c] = keys as [string, string, string];
    const live = await account();
    const liveKey = crypto.randomUUID();
    await deliver(event(liveKey, 4));
    await link(live, liveKey);
    const stage = env.APPSUMO_STAGE;
    try {
      env.APPSUMO_STAGE = "test";
      for (const offset of [100, 200]) {
        const qa = (
          key: string,
          tier: number,
          kind: LicenseEvent["event"],
          t: number,
          prev?: string,
        ) => ({
          ...event(key, tier, kind, offset + t),
          partner_plan_name: undefined,
          test: true as const,
          prev_license_key: prev,
        });
        const activate = qa(a, 1, "activate", 1);
        for (const item of [
          activate,
          activate,
          qa(b, 2, "upgrade", 2, a),
          qa(a, 1, "deactivate", 3),
          qa(c, 1, "downgrade", 4, b),
          qa(b, 2, "deactivate", 5),
          qa(c, 1, "deactivate", 6),
        ]) {
          expect((await deliver(item)).status).toBe(200);
        }
        for (const key of keys) {
          const hash = "qa:" + (await digest(key));
          expect(
            await h.db
              .prepare("SELECT state FROM appsumo_licenses WHERE key_hash=?")
              .bind(hash)
              .first("state"),
          ).toBe("inactive");
          expect(
            await h.db
              .prepare(
                "SELECT count(*) n FROM appsumo_receipts WHERE key_hash=? AND hold_reason IS NOT NULL",
              )
              .bind(hash)
              .first("n"),
          ).toBe(0);
        }
      }
      expect((await getPlan(createDb(h.db), "free", live)).historyRetentionDays).toBe(1095);
    } finally {
      env.APPSUMO_STAGE = stage;
    }
  });
  it("reports configuration readiness and keeps signed live fulfillment outside setup and QA", async () => {
    const original = env.APPSUMO_STAGE;
    try {
      for (const stage of ["setup", "test"] as const) {
        env.APPSUMO_STAGE = stage;
        const probe = await GET(ctx(new Request("http://localhost:4321/api/appsumo/callback")));
        expect(probe.status).toBe(200);
        expect(await probe.json()).toMatchObject({ data: { stage, ready: stage === "test" } });
        expect(
          (
            await POST(
              ctx(
                new Request("http://localhost:4321/api/appsumo/webhook", {
                  method: "POST",
                  body: "{}",
                }),
              ),
            )
          ).status,
        ).toBe(401);
        const key = crypto.randomUUID();
        expect((await deliver(event(key, 1))).status).toBe(stage === "test" ? 200 : 503);
        const rows = await h.db
          .prepare("SELECT key_hash FROM appsumo_licenses WHERE key_hash IN (?,?)")
          .bind("qa:" + (await digest(key)), "live:" + (await digest(key)))
          .all<{ key_hash: string }>();
        expect(rows.results.map((row) => row.key_hash)).toEqual(
          stage === "test" ? ["qa:" + (await digest(key))] : [],
        );
      }
    } finally {
      env.APPSUMO_STAGE = original;
    }
  });
  it("keeps unflagged customer-test orders in the QA namespace through purchase, upgrade and refund", async () => {
    const original = env.APPSUMO_STAGE;
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const buyer = await account();
    const internal = await account(true);
    const db = createDb(h.db);
    try {
      env.APPSUMO_STAGE = "test";
      // An unconfirmed plan name is recorded for the live binding and does not hold a QA tier.
      const order = { ...event(first, 1, "purchase", 1), partner_plan_name: "Unconfirmed name" };
      expect((await deliver(order)).status).toBe(200);
      expect(await link(internal, first)).toBe(false);
      expect((await deliver({ ...order, event: "activate", created_at: 2 })).status).toBe(200);
      expect(await link(buyer, first)).toBe(false);
      expect(await link(internal, first)).toBe(true);
      expect((await getPlan(db, "free", internal)).id).toBe("as231510_1");
      expect(
        await h.db
          .prepare("SELECT plan_name FROM appsumo_receipts WHERE key_hash=? AND event='activate'")
          .bind("qa:" + (await digest(first)))
          .first("plan_name"),
      ).toBe("Unconfirmed name");
      expect(
        (await deliver({ ...event(second, 2, "upgrade", 3), prev_license_key: first })).status,
      ).toBe(200);
      expect((await deliver(event(first, 1, "deactivate", 4))).status).toBe(200);
      expect((await getPlan(db, "free", internal)).id).toBe("as231510_2");
      expect((await deliver(event(second, 2, "deactivate", 5))).status).toBe(200);
      expect((await getPlan(db, "free", internal)).id).toBe("free");
      expect((await getPlan(db, "free", buyer)).id).toBe("free");
    } finally {
      env.APPSUMO_STAGE = original;
    }
  });
  it("checks signature and delivery window before writing and returns the documented envelope", async () => {
    const key = crypto.randomUUID(),
      e = event(key, 1);
    for (const res of [
      await deliver(e, Date.now(), "other fixture"),
      await deliver(e, Date.now() - 600000),
      await deliver(e, Date.now() + 600000),
    ])
      expect(res.status).toBe(401);
    for (const response of [await deliver(e), await deliver(e)]) {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        event: "activate",
        requestId: expect.any(String),
      });
    }
    const q = await h.db
      .prepare(
        "SELECT count(*) AS n FROM appsumo_receipts WHERE key_hash=(SELECT key_hash FROM appsumo_licenses WHERE key_hash=?)",
      )
      .bind(await applyDelivery(env.DB, e, bindings))
      .first<{ n: number }>();
    expect(q?.n).toBe(1);
  });
  it("pauses excess origins on downgrade and protects the remaining monthly cadence", async () => {
    const user = await account(),
      k1 = crypto.randomUUID(),
      k2 = crypto.randomUUID(),
      db = createDb(h.db);
    await applyDelivery(env.DB, event(k1, 4), bindings);
    expect(await link(user, k1)).toBe(true);

    for (let i = 0; i < 2; i++) {
      const d = await createDomain(db, user, {
        canonicalOrigin: "https://" + i + ".example.org",
        originalInput: "fixture",
        displayName: "Fixture",
        groupId: null,
        preset: undefined,
        savedDomainLimit: 20,
        monitoringFrequency: "weekly",
      });
      expect(d.ok).toBe(true);
    }
    await applyDelivery(
      env.DB,
      { ...event(k2, 1, "downgrade", 20), prev_license_key: k1 },
      bindings,
    );
    const states = await h.db
      .prepare(
        "SELECT id,monitoring_state AS state,monitoring_frequency AS frequency FROM domains WHERE owner_user_id=? ORDER BY created_at,id",
      )
      .bind(user)
      .all<{ id: string; state: string; frequency: string }>();
    expect(states.results.map((d) => [d.state, d.frequency])).toEqual([
      ["active", "monthly"],
      ["paused", "monthly"],
    ]);
    expect(await domainWithinLicenseLimit(db, states.results[1]!.id)).toBe(false);
  });
  it("enforces claim expiry, exclusive account ownership and highest-tier nonstacking", async () => {
    const first = await account(),
      second = await account(),
      key = crypto.randomUUID(),
      other = crypto.randomUUID();
    await applyDelivery(env.DB, event(key, 2), bindings);
    const expired = await issueClaim(env.DB, key);
    await h.db.prepare("UPDATE appsumo_claims SET expires_at=0").run();
    expect(await redeem(env.DB, first, expired)).toBe(false);
    const proof = await issueClaim(env.DB, key);
    const outcomes = await Promise.all([
      redeem(env.DB, first, proof),
      redeem(env.DB, second, proof),
    ]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    const winner = outcomes[0] ? first : second;
    await applyDelivery(env.DB, event(other, 3), bindings);
    expect(await link(winner, other)).toBe(true);
    expect((await getPlan(createDb(h.db), "free", winner)).savedDomainLimit).toBe(10);
    await applyDelivery(env.DB, event(other, 3, "deactivate", 20), bindings);
    expect((await getPlan(createDb(h.db), "free", winner)).savedDomainLimit).toBe(5);
  });
  it("shows redacted support history to a recently authenticated support administrator", async () => {
    const admin = await account(),
      key = crypto.randomUUID();
    await applyDelivery(env.DB, event(key, 2), bindings);
    await h.db.prepare("UPDATE users SET is_admin=1 WHERE id=?").bind(admin).run();
    await h.db
      .prepare(
        "INSERT OR IGNORE INTO admin_roles(id,name,description) VALUES ('support_viewer','Support','Fixture')",
      )
      .run();
    await h.db
      .prepare(
        "INSERT INTO admin_role_assignments(id,user_id,role_id) VALUES (?,?,'support_viewer')",
      )
      .bind(crypto.randomUUID(), admin)
      .run();
    const { token } = await createSession(createDb(h.db), admin, { isAdminSession: true });
    const response = await lookup(
      ctx(
        jsonRequest(
          "http://x/api/admin/appsumo-lookup",
          "POST",
          { licenseKey: key },
          "crawlpact_session=" + token,
        ),
      ),
    );
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).not.toContain(key);
    expect(JSON.parse(body).data).toMatchObject({
      license: { tier: 2, state: "active" },
      events: [{ event: "activate" }],
    });
  });
  it("probes the bare callback and exchanges a single-use code only at the fixed provider URLs", async () => {
    const probe = await GET(ctx(new Request("http://localhost:4321/api/appsumo/callback")));
    expect(probe.status).toBe(200);
    expect(probe.headers.has("Location")).toBe(false);
    const key = crypto.randomUUID(),
      send = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ access_token: "fixture-token" }))
        .mockResolvedValueOnce(Response.json({ license_key: key, status: "active" }));
    const config = { APPSUMO_CLIENT_ID: "fixture-client", APPSUMO_CLIENT_SECRET: "fixture-secret" };
    expect(
      await exchangeLicense(
        "fixture-code",
        "https://app.example.org/api/appsumo/callback",
        config,
        send,
      ),
    ).toBe(key);
    expect(send.mock.calls[0]![1].body.get("redirect_uri")).toBe(
      "https://app.example.org/api/appsumo/callback",
    );
    expect(new URL(send.mock.calls[1]![0]).pathname).toBe("/openid/license_key/");
    await expect(
      exchangeLicense(
        "expired",
        "https://app.example.org/api/appsumo/callback",
        config,
        vi.fn().mockResolvedValue(new Response(null, { status: 401 })),
      ),
    ).rejects.toThrow("exchange_http_401");
    const lookupStatus = (status: unknown) =>
      exchangeLicense(
        "fixture-code",
        "https://app.example.org/api/appsumo/callback",
        config,
        vi
          .fn()
          .mockResolvedValueOnce(Response.json({ access_token: "fixture-token" }))
          .mockResolvedValueOnce(Response.json({ license_key: key, status })),
      );
    // Production returned "Active" on December 21, 2026 where the documentation shows "active".
    for (const status of ["Active", "inactive", "Inactive"])
      expect(await lookupStatus(status)).toBe(key);
    await expect(lookupStatus("Deactivated")).rejects.toThrow("license_deactivated");
    await expect(lookupStatus("deactivated")).rejects.toThrow("license_deactivated");
    await expect(lookupStatus("secret " + key)).rejects.toThrow("license_status_unrecognized");
    await expect(lookupStatus(undefined)).rejects.toThrow("license_status_unrecognized");
  });
  describe("activation callback route", () => {
    const code = "fixture-secret-code";
    const accessToken = "fixture-access-token";
    async function callback(...replies: (Response | Error)[]) {
      const send = vi.fn();
      for (const reply of replies)
        if (reply instanceof Error) send.mockRejectedValueOnce(reply);
        else send.mockResolvedValueOnce(reply);
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const cookies = { set: vi.fn(), delete: vi.fn() };
      vi.stubGlobal("fetch", send);
      try {
        const request = new Request("http://localhost:4321/api/appsumo/callback?code=" + code);
        const response = await GET({ request, cookies } as never);
        return {
          location: response.headers.get("Location"),
          claim: cookies.set.mock.calls[0]?.[1] as string | undefined,
          logged: log.mock.calls,
        };
      } finally {
        vi.unstubAllGlobals();
        log.mockRestore();
      }
    }
    const token = () => Response.json({ access_token: accessToken });

    it("grants nothing for an inactive license until its own signed activation arrives", async () => {
      const original = env.APPSUMO_STAGE;
      const db = createDb(h.db);
      const [key, other] = [crypto.randomUUID(), crypto.randomUUID()];
      const internal = await account(true);
      const buyer = await account();
      const count = (table: string) =>
        h.db.prepare("SELECT count(*) AS n FROM " + table).first<number>("n");
      try {
        env.APPSUMO_STAGE = "test";
        const before = [await count("appsumo_licenses"), await count("appsumo_grants")];
        const result = await callback(
          token(),
          Response.json({ license_key: key, status: "inactive" }),
        );
        expect(result.location).toBe("/app/appsumo");
        expect(result.logged).toEqual([]);
        const claim = result.claim!;
        // The callback writes no license and no grant, and its proof cannot be redeemed alone.
        expect([await count("appsumo_licenses"), await count("appsumo_grants")]).toEqual(before);
        expect(await redeem(env.DB, internal, claim)).toBe(false);
        // Another license's activation, a forged activation and a bare purchase do not satisfy it.
        expect((await deliver(event(other, 4))).status).toBe(200);
        expect((await deliver(event(key, 4), Date.now(), "wrong-secret")).status).toBe(401);
        expect((await deliver(event(key, 1, "purchase", 1))).status).toBe(200);
        expect(await redeem(env.DB, internal, claim)).toBe(false);
        expect((await getPlan(db, "free", internal)).id).toBe("free");
        // The matching signed activation does, for the designated internal account only.
        expect((await deliver(event(key, 1, "activate", 2))).status).toBe(200);
        expect(await redeem(env.DB, buyer, claim)).toBe(false);
        expect(await redeem(env.DB, internal, claim)).toBe(true);
        expect((await getPlan(db, "free", internal)).id).toBe("as231510_1");
        expect((await getPlan(db, "free", buyer)).id).toBe("free");
      } finally {
        env.APPSUMO_STAGE = original;
      }
    });

    it("logs only a request ID and a fixed reason when activation fails", async () => {
      const key = crypto.randomUUID();
      const secrets = [code, accessToken, key, "fixture-client", "fixture-secret"];
      const detail = secrets.join(" ");
      const cases: [string, (Response | Error)[]][] = [
        ["exchange_http_401", [new Response(detail, { status: 401 })]],
        ["exchange_refused", [Response.json({ error: detail })]],
        ["lookup_http_403", [token(), new Response(detail, { status: 403 })]],
        [
          "license_deactivated",
          [token(), Response.json({ license_key: key, status: "deactivated" })],
        ],
        [
          "license_status_unrecognized",
          [token(), Response.json({ license_key: key, status: detail })],
        ],
        ["unexpected", [token(), Response.json({ license_key: detail, status: "active" })]],
        ["unexpected", [token(), new Error("request failed: " + detail)]],
      ];
      for (const [reason, replies] of cases) {
        const result = await callback(...replies);
        expect(result.location).toBe("/app/appsumo?recovery=1");
        expect(result.claim).toBeUndefined();
        expect(result.logged).toEqual([
          ["AppSumo activation callback failed", { requestId: expect.any(String), reason }],
        ]);
        for (const secret of secrets) expect(JSON.stringify(result.logged)).not.toContain(secret);
      }
    });
  });
});
