// AppSumo reviewer redemption (submission 231510 revision request, 2026-12-22).
//
// Production evidence: while APPSUMO_STAGE=test a reviewer's Tier 4 portal order arrived signed,
// without a plan name, and was stored as a qa: license. The reviewer then signed up with Google
// (an ordinary, non-internal account) and "Link license to this account" failed twice, because
// only internal test accounts could claim qa: licenses. These tests reproduce that journey and
// pin the bounded reviewer window that replaces it, plus every isolation rule around it.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { signedDeliveryRequest } from "./appsumo-fixture";
import { createDb } from "@crawlpact/database";
import { createD1TestHarness, type D1TestHarness } from "./d1-harness";
import {
  digest,
  explainRedeemFailure,
  issueClaim,
  reconcileExpiredReviewerDomains,
  redeem,
  reviewerAccessDays,
  type LicenseEvent,
} from "../../src/lib/billing/appsumo";
import { getPlan } from "../../src/lib/plan";
import { createDomain, domainWithinLicenseLimit } from "../../src/lib/domains";
import { createSession } from "../../src/lib/auth/session";
import { POST as group } from "../../src/pages/api/groups";
import { GET as csv } from "../../src/pages/api/domains/export.csv";
import { POST as feed } from "../../src/pages/api/notifications/feed-token";
import { POST as shareReport } from "../../src/pages/api/audit/[auditId]/share";
import { DELETE as revokeReportLink } from "../../src/pages/api/app/report-shares/[shareId]";
import { getShareForToken } from "../../src/lib/sharing";
import { ctx, getRequest, jsonRequest } from "./test-helpers";
import { POST } from "../../src/pages/api/appsumo/webhook";
import { POST as lookup } from "../../src/pages/api/admin/appsumo-lookup";
import { trackEvent } from "../../src/lib/analytics";

let env: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => env }));
const bindings = JSON.stringify(["Fixture A", "Fixture B", "Fixture C", "Fixture D"]);
const WINDOW = 30;
let h: D1TestHarness;
beforeAll(async () => {
  h = await createD1TestHarness();
  env = {
    DB: h.db,
    APPSUMO_STAGE: "test",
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

async function account(internal = false, plan = "free") {
  const id = crypto.randomUUID();
  await h.db
    .prepare("INSERT INTO users(id,display_name,is_internal_test,plan_id) VALUES (?,?,?,?)")
    .bind(id, "Local fixture", Number(internal), plan)
    .run();
  return id;
}
// A portal "Test as a customer" order: signed like a sale, no test flag and no plan name.
function order(key: string, tier: number, kind: LicenseEvent["event"] = "activate", time = 10) {
  return {
    license_key: key,
    tier,
    created_at: time,
    event_timestamp: time,
    event: kind,
  } as LicenseEvent;
}
const deliver = (e: LicenseEvent) => POST(ctx(signedDeliveryRequest(e, Date.now())));
const claim = (key: string) => issueClaim(env.DB, key);
const link = async (user: string, key: string, days: number | null = WINDOW) =>
  redeem(env.DB, user, await claim(key), days);
const plan = (user: string) => getPlan(createDb(h.db), "free", user);
const endWindow = async (key: string, at = "2020-01-01T00:00:00.000Z") =>
  h.db
    .prepare("UPDATE appsumo_licenses SET reviewer_until=? WHERE key_hash=?")
    .bind(at, "qa:" + (await digest(key)))
    .run();
const until = async (key: string) =>
  h.db
    .prepare("SELECT reviewer_until FROM appsumo_licenses WHERE key_hash=?")
    .bind("qa:" + (await digest(key)))
    .first<string | null>("reviewer_until");

describe("AppSumo reviewer redemption", () => {
  it("parses only an explicit 1-30 day window and otherwise keeps reviewer access off", () => {
    for (const [value, days] of [
      [undefined, null],
      ["", null],
      ["0", null],
      ["31", null],
      ["7.5", null],
      [" 30", null],
      ["abc", null],
      ["1", 1],
      ["30", 30],
    ] as const)
      expect(reviewerAccessDays(value)).toBe(days);
  });

  it("links the production Tier 4 reviewer order to a newly registered ordinary account", async () => {
    const key = crypto.randomUUID();
    const reviewer = await account();
    expect((await deliver(order(key, 4, "purchase", 1))).status).toBe(200);
    expect((await deliver(order(key, 4, "activate", 2))).status).toBe(200);
    const before = Date.now();
    const proof = await claim(key);
    // The behaviour production showed before the fix, with reviewer access off.
    expect(await redeem(env.DB, reviewer, proof, null)).toBe(false);
    expect(await explainRedeemFailure(env.DB, reviewer, proof, null)).toBe("reviewer_unavailable");
    expect(await redeem(env.DB, reviewer, proof, WINDOW)).toBe(true);
    expect(await redeem(env.DB, reviewer, proof, WINDOW)).toBe(false);
    expect(await explainRedeemFailure(env.DB, reviewer, proof, WINDOW)).toBe("expired");

    const ends = Date.parse((await until(key))!);
    expect(ends).toBeGreaterThanOrEqual(before + WINDOW * 86400000 - 1000);
    expect(ends).toBeLessThanOrEqual(Date.now() + WINDOW * 86400000 + 1000);
    expect(await plan(reviewer)).toMatchObject({
      id: "as231510_4",
      savedDomainLimit: 20,
      monitoringFrequency: "weekly",
      agencyBrandingEnabled: true,
    });
    // Sign-out and a later sign-in: entitlement follows the account, not the session.
    await h.db.prepare("DELETE FROM sessions WHERE user_id=?").bind(reviewer).run();
    await createSession(createDb(h.db), reviewer);
    expect((await plan(reviewer)).id).toBe("as231510_4");
    // No live row and no internal privilege came from the review.
    expect(
      await h.db
        .prepare("SELECT count(*) n FROM appsumo_licenses WHERE key_hash=?")
        .bind("live:" + (await digest(key)))
        .first("n"),
    ).toBe(0);
    expect(
      await h.db
        .prepare("SELECT is_internal_test+is_admin FROM users WHERE id=?")
        .bind(reviewer)
        .first(),
    ).toMatchObject({ "is_internal_test+is_admin": 0 });
  });

  it.each([
    [1, 1, false, false, false],
    [2, 5, false, false, false],
    [3, 10, true, true, false],
    [4, 20, true, true, true],
  ])(
    "gives a reviewer the tier %i features and ceilings, including report links",
    async (tier, domains, groups, exportCsv, branding) => {
      const key = crypto.randomUUID(),
        reviewer = await account(),
        db = createDb(h.db);
      expect((await deliver(order(key, tier))).status).toBe(200);
      expect(await link(reviewer, key)).toBe(true);
      expect(await plan(reviewer)).toMatchObject({
        id: "as231510_" + tier,
        savedDomainLimit: domains,
        domainGroupsEnabled: groups,
        csvExportEnabled: exportCsv,
        agencyBrandingEnabled: branding,
        privateAtomFeedEnabled: true,
      });
      const cookie = "crawlpact_session=" + (await createSession(db, reviewer)).token;
      expect(
        (await group(ctx(jsonRequest("http://x/api/groups", "POST", { name: "Sites" }, cookie))))
          .status,
      ).toBe(groups ? 201 : 403);
      expect((await csv(ctx(getRequest("http://x/api/domains/export.csv", cookie)))).status).toBe(
        exportCsv ? 200 : 403,
      );
      expect(
        (await feed(ctx(jsonRequest("http://x/api/notifications/feed-token", "POST", {}, cookie))))
          .status,
      ).toBe(200);
      for (let i = 0; i <= domains; i++) {
        const origin = "https://r" + i + ".example.org";
        const saved = await createDomain(db, reviewer, {
          canonicalOrigin: origin,
          originalInput: origin,
          displayName: "Fixture",
          groupId: null,
          preset: undefined,
          savedDomainLimit: domains,
          monitoringFrequency: tier < 3 ? "monthly" : "weekly",
        });
        expect(saved.ok).toBe(i < domains);
        if (i === 0 && saved.ok) {
          const auditId = crypto.randomUUID();
          await h.db
            .prepare(
              "INSERT INTO scans(id,domain_id,triggered_by,target_input,canonical_origin,status) VALUES (?,?,'manual','fixture',?,'completed')",
            )
            .bind(auditId, saved.domain.id, origin)
            .run();
          const response = await shareReport(
            ctx(
              jsonRequest(
                "http://x/api/audit/x/share",
                "POST",
                branding ? { agencyBranding: { agencyName: "Fixture Agency" } } : {},
                cookie,
              ),
              { auditId },
            ),
          );
          expect(response.status).toBe(201);
          const { data } = (await response.json()) as { data: { shareId: string; url: string } };
          const token = data.url.split("/").pop()!;
          expect(await getShareForToken(db, token)).toMatchObject({ status: "valid" });
          const revoked = await revokeReportLink(
            ctx(jsonRequest("http://x/api/app/report-shares/x", "DELETE", {}, cookie), {
              shareId: data.shareId,
            }),
          );
          expect(revoked.status).toBe(200);
          expect(await getShareForToken(db, token)).toEqual({ status: "revoked" });
        }
      }
    },
    45000,
  );

  it("waits for a delayed activation and then links with the same proof", async () => {
    const key = crypto.randomUUID(),
      reviewer = await account();
    const proof = await claim(key);
    expect(await redeem(env.DB, reviewer, proof, WINDOW)).toBe(false);
    expect(await explainRedeemFailure(env.DB, reviewer, proof, WINDOW)).toBe("pending");
    expect((await deliver(order(key, 2, "purchase", 1))).status).toBe(200);
    expect(await redeem(env.DB, reviewer, proof, WINDOW)).toBe(false);
    expect(await explainRedeemFailure(env.DB, reviewer, proof, WINDOW)).toBe("pending");
    // A repeated activation delivery is applied once.
    for (let i = 0; i < 2; i++) expect((await deliver(order(key, 2))).status).toBe(200);
    expect(await redeem(env.DB, reviewer, proof, WINDOW)).toBe(true);
    expect((await plan(reviewer)).id).toBe("as231510_2");
  });

  it("refuses an expired claim and a license already linked to another account", async () => {
    const key = crypto.randomUUID(),
      first = await account(),
      second = await account();
    expect((await deliver(order(key, 3))).status).toBe(200);
    const stale = await claim(key);
    await h.db.prepare("UPDATE appsumo_claims SET expires_at=0 WHERE expires_at>0").run();
    expect(await redeem(env.DB, first, stale, WINDOW)).toBe(false);
    expect(await explainRedeemFailure(env.DB, first, stale, WINDOW)).toBe("expired");
    expect(await link(first, key)).toBe(true);
    const proof = await claim(key);
    expect(await redeem(env.DB, second, proof, WINDOW)).toBe(false);
    expect(await explainRedeemFailure(env.DB, second, proof, WINDOW)).toBe("owned");
    expect((await plan(second)).id).toBe("free");
    expect((await plan(first)).id).toBe("as231510_3");
    // The same owner may re-activate, without extending the window.
    const ends = await until(key);
    expect(await link(first, key)).toBe(true);
    expect(await until(key)).toBe(ends);
  });

  it("follows upgrade, downgrade and refund without extending the window", async () => {
    const [k1, k2, k3] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    const reviewer = await account();
    expect((await deliver(order(k1, 1, "activate", 1))).status).toBe(200);
    expect(await link(reviewer, k1)).toBe(true);
    const ends = await until(k1);
    expect((await deliver({ ...order(k2, 3, "upgrade", 2), prev_license_key: k1 })).status).toBe(
      200,
    );
    expect((await deliver(order(k1, 1, "deactivate", 3))).status).toBe(200);
    expect((await plan(reviewer)).id).toBe("as231510_3");
    expect((await deliver({ ...order(k3, 2, "downgrade", 4), prev_license_key: k2 })).status).toBe(
      200,
    );
    expect((await deliver(order(k2, 3, "deactivate", 5))).status).toBe(200);
    expect((await plan(reviewer)).id).toBe("as231510_2");
    expect(await until(k1)).toBe(ends);
    expect(await until(k3)).toBeNull();
    expect((await deliver(order(k3, 2, "deactivate", 6))).status).toBe(200);
    expect((await plan(reviewer)).id).toBe("free");
  });

  it("ends reviewer rights when the window passes and keeps a separately paid plan", async () => {
    const key = crypto.randomUUID(),
      reviewer = await account(false, "solo"),
      db = createDb(h.db);
    expect((await deliver(order(key, 4))).status).toBe(200);
    expect(await link(reviewer, key)).toBe(true);
    expect(await plan(reviewer)).toMatchObject({ id: "as231510_4", savedDomainLimit: 20 });
    const domains = [];
    for (let i = 0; i < 12; i++) {
      const origin = "https://w" + i + ".example.org";
      const saved = await createDomain(db, reviewer, {
        canonicalOrigin: origin,
        originalInput: origin,
        displayName: "Fixture",
        groupId: null,
        preset: undefined,
        savedDomainLimit: 20,
        monitoringFrequency: "weekly",
      });
      if (!saved.ok) throw new Error("fixture setup failed");
      domains.push(saved.domain.id);
    }
    expect(await domainWithinLicenseLimit(db, domains[11]!)).toBe(true);
    await h.db
      .prepare("UPDATE appsumo_licenses SET reviewer_until=? WHERE key_hash=?")
      .bind("2020-01-01T00:00:00.000Z", "qa:" + (await digest(key)))
      .run();
    const solo = await getPlan(db, "solo");
    expect((await getPlan(db, "solo", reviewer)).id).toBe("solo");
    expect(
      await h.db
        .prepare("SELECT state FROM appsumo_account_licenses WHERE user_id=?")
        .bind(reviewer)
        .first("state"),
    ).toBe("inactive");
    // Monitoring and limits read the same projection: excess origins drop out of scope.
    expect(await domainWithinLicenseLimit(db, domains[solo.savedDomainLimit]!)).toBe(false);
    expect(await domainWithinLicenseLimit(db, domains[0]!)).toBe(true);
    expect(
      await h.db
        .prepare("SELECT frequency FROM appsumo_domain_policy WHERE id=?")
        .bind(domains[0])
        .first("frequency"),
    ).toBe(solo.monitoringFrequency);
  });

  it("keeps internal QA, reviewer and commercial licenses isolated", async () => {
    const internal = await account(true),
      reviewer = await account(),
      buyer = await account(),
      qaKey = crypto.randomUUID(),
      liveKey = crypto.randomUUID();
    // Internal QA accounts keep unrestricted qa: access with no window.
    expect((await deliver(order(qaKey, 2))).status).toBe(200);
    expect(await link(internal, qaKey, null)).toBe(true);
    expect(await until(qaKey)).toBeNull();
    expect((await plan(internal)).id).toBe("as231510_2");

    const original = env.APPSUMO_STAGE;
    try {
      env.APPSUMO_STAGE = "live";
      const sale = { ...order(liveKey, 1), partner_plan_name: "Fixture A" };
      expect((await deliver(sale)).status).toBe(200);
      // An internal account can never hold a commercial license.
      const proof = await claim(liveKey);
      expect(await redeem(env.DB, internal, proof, WINDOW)).toBe(false);
      expect(await explainRedeemFailure(env.DB, internal, proof, WINDOW)).toBe("pending");
      // A commercial license links normally and never carries a review window.
      expect(await link(buyer, liveKey)).toBe(true);
      expect(
        await h.db
          .prepare("SELECT reviewer_until FROM appsumo_licenses WHERE key_hash=?")
          .bind("live:" + (await digest(liveKey)))
          .first("reviewer_until"),
      ).toBeNull();
      // The schema refuses a review window on any live: key.
      await expect(
        h.db
          .prepare(
            "UPDATE appsumo_licenses SET reviewer_until='2099-01-01T00:00:00.000Z' WHERE key_hash=?",
          )
          .bind("live:" + (await digest(liveKey)))
          .run(),
      ).rejects.toThrow(/CHECK/);
      // A key recorded in both namespaces is held for support rather than guessed.
      const both = crypto.randomUUID();
      expect((await deliver({ ...order(both, 1), partner_plan_name: "Fixture A" })).status).toBe(
        200,
      );
      env.APPSUMO_STAGE = "test";
      expect((await deliver(order(both, 1))).status).toBe(200);
      const held = await claim(both);
      expect(await redeem(env.DB, reviewer, held, WINDOW)).toBe(false);
      expect(await explainRedeemFailure(env.DB, reviewer, held, WINDOW)).toBe("held");
    } finally {
      env.APPSUMO_STAGE = original;
    }
    // An unknown commercial plan name still grants nothing to an ordinary account.
    try {
      env.APPSUMO_STAGE = "live";
      const unknown = crypto.randomUUID();
      expect(
        (await deliver({ ...order(unknown, 4), partner_plan_name: "Unconfirmed" })).status,
      ).toBe(200);
      const proof = await claim(unknown);
      expect(await redeem(env.DB, reviewer, proof, WINDOW)).toBe(false);
      expect(await explainRedeemFailure(env.DB, reviewer, proof, WINDOW)).toBe("held");
    } finally {
      env.APPSUMO_STAGE = original;
    }
    expect((await plan(reviewer)).id).toBe("free");
  });

  // Regression tests for the independent review of PR #337.
  it("restores a surviving plan's cadence and pauses excess domains at the sweep after the window", async () => {
    const paid = await account(false, "solo"),
      unpaid = await account(),
      db = createDb(h.db);
    const keys = [crypto.randomUUID(), crypto.randomUUID()];
    const owned: Record<string, string[]> = {};
    for (const [i, user] of [paid, unpaid].entries()) {
      expect((await deliver(order(keys[i]!, 4))).status).toBe(200);
      expect(await link(user, keys[i]!)).toBe(true);
      owned[user] = [];
      for (let n = 0; n < 6; n++) {
        const origin = `https://s${i}-${n}.example.org`;
        const saved = await createDomain(db, user, {
          canonicalOrigin: origin,
          originalInput: origin,
          displayName: "Fixture",
          groupId: null,
          preset: undefined,
          savedDomainLimit: 20,
          monitoringFrequency: "weekly",
        });
        if (!saved.ok) throw new Error("fixture setup failed");
        owned[user]!.push(saved.domain.id);
      }
      await endWindow(keys[i]!);
    }
    const state = (id: string) =>
      h.db
        .prepare("SELECT monitoring_state AS s,monitoring_frequency AS f FROM domains WHERE id=?")
        .bind(id)
        .first<{ s: string; f: string }>();
    // No delivery arrives when a window ends, so the stored weekly cadence is still in place.
    expect(await state(owned[paid]![0]!)).toEqual({ s: "active", f: "weekly" });
    await reconcileExpiredReviewerDomains(env.DB, new Date().toISOString());
    const solo = await getPlan(db, "solo");
    expect(await state(owned[paid]![0]!)).toEqual({ s: "active", f: solo.monitoringFrequency });
    expect((await state(owned[paid]![solo.savedDomainLimit]!))?.s).toBe("paused");
    const free = await getPlan(db, "free");
    for (const id of owned[unpaid]!.slice(free.savedDomainLimit))
      expect((await state(id))?.s).toBe("paused");
    // Idempotent: a second sweep changes nothing.
    const snapshot = () =>
      h.db
        .prepare(
          "SELECT id,monitoring_state,monitoring_frequency,next_scan_at FROM domains WHERE owner_user_id IN (?,?) ORDER BY id",
        )
        .bind(paid, unpaid)
        .all();
    const before = (await snapshot()).results;
    await reconcileExpiredReviewerDomains(env.DB, new Date().toISOString());
    expect((await snapshot()).results).toEqual(before);
  });

  it("refuses to relink a license whose review window has ended", async () => {
    const key = crypto.randomUUID(),
      reviewer = await account(),
      other = await account();
    expect((await deliver(order(key, 3))).status).toBe(200);
    expect(await link(reviewer, key)).toBe(true);
    await endWindow(key);
    for (const user of [reviewer, other]) {
      const proof = await claim(key);
      expect(await redeem(env.DB, user, proof, WINDOW)).toBe(false);
      expect(await explainRedeemFailure(env.DB, user, proof, WINDOW)).toBe(
        user === reviewer ? "review_ended" : "owned",
      );
    }
    expect((await plan(reviewer)).id).toBe("free");
    // A fresh activation of the same key does not reopen the window either.
    expect((await deliver(order(key, 3, "activate", 20))).status).toBe(200);
    expect(await link(reviewer, key)).toBe(false);
    expect((await plan(reviewer)).id).toBe("free");
  });

  it("keeps a refund's retention transition time when the window later passes", async () => {
    const [active, refunded] = [crypto.randomUUID(), crypto.randomUUID()];
    const a = await account(),
      r = await account();
    for (const [key, user] of [
      [active, a],
      [refunded, r],
    ] as const) {
      expect((await deliver(order(key, 4))).status).toBe(200);
      expect(await link(user, key)).toBe(true);
    }
    expect((await deliver(order(refunded, 4, "deactivate", 20))).status).toBe(200);
    for (const key of [active, refunded])
      await h.db
        .prepare(
          "UPDATE appsumo_licenses SET changed_at='2025-01-01T00:00:00.000Z',reviewer_until='2026-01-01T00:00:00.000Z' WHERE key_hash=?",
        )
        .bind("qa:" + (await digest(key)))
        .run();
    const view = (user: string) =>
      h.db
        .prepare("SELECT state,changed_at FROM appsumo_account_licenses WHERE user_id=?")
        .bind(user)
        .first();
    // An active license that expires changes at the window's end; a refunded one already changed.
    expect(await view(a)).toEqual({ state: "inactive", changed_at: "2026-01-01T00:00:00.000Z" });
    expect(await view(r)).toEqual({ state: "inactive", changed_at: "2025-01-01T00:00:00.000Z" });
  });

  it("keeps the review window when the same owner relinks after reclassification", async () => {
    const key = crypto.randomUUID(),
      reviewer = await account();
    expect((await deliver(order(key, 2))).status).toBe(200);
    expect(await link(reviewer, key)).toBe(true);
    const ends = await until(key);
    expect(ends).not.toBeNull();
    await h.db.prepare("UPDATE users SET is_internal_test=1 WHERE id=?").bind(reviewer).run();
    expect(await link(reviewer, key, null)).toBe(true);
    expect(await until(key)).toBe(ends);
    await h.db.prepare("UPDATE users SET is_internal_test=0 WHERE id=?").bind(reviewer).run();
    expect((await plan(reviewer)).id).toBe("as231510_2");
  });

  it("holds a quarantined replacement for support instead of reporting it pending", async () => {
    const old = crypto.randomUUID(),
      accepted = crypto.randomUUID(),
      fork = crypto.randomUUID(),
      reviewer = await account();
    expect((await deliver(order(old, 1, "activate", 1))).status).toBe(200);
    expect(await link(reviewer, old)).toBe(true);
    expect(
      (await deliver({ ...order(accepted, 2, "upgrade", 20), prev_license_key: old })).status,
    ).toBe(200);
    expect(
      (await deliver({ ...order(fork, 4, "upgrade", 30), prev_license_key: old })).status,
    ).toBe(200);
    const proof = await claim(fork);
    const other = await account();
    expect(await redeem(env.DB, other, proof, WINDOW)).toBe(false);
    expect(await explainRedeemFailure(env.DB, other, proof, WINDOW)).toBe("held");
    expect((await plan(other)).id).toBe("free");
  });

  it("shows support the review window and effective state, and marks reviewer events synthetic", async () => {
    const key = crypto.randomUUID(),
      reviewer = await account(),
      admin = await account();
    expect((await deliver(order(key, 4))).status).toBe(200);
    expect(await link(reviewer, key)).toBe(true);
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
    const read = async () => {
      const response = await lookup(
        ctx(
          jsonRequest(
            "http://x/api/admin/appsumo-lookup",
            "POST",
            { licenseKey: key, test: true },
            "crawlpact_session=" + token,
          ),
        ),
      );
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).not.toContain(key);
      return JSON.parse(body).data.license;
    };
    const ends = await until(key);
    expect(await read()).toMatchObject({
      state: "active",
      effectiveState: "active",
      reviewerUntil: ends,
    });
    await endWindow(key);
    expect(await read()).toMatchObject({ state: "active", effectiveState: "inactive" });

    const db = createDb(h.db);
    await trackEvent(db, "pricing_viewed", { userId: reviewer });
    const ordinary = await account();
    await trackEvent(db, "pricing_viewed", { userId: ordinary });
    const source = (user: string) =>
      h.db
        .prepare(
          "SELECT sample_source FROM product_events WHERE user_id=? ORDER BY created_at DESC",
        )
        .bind(user)
        .first("sample_source");
    expect(await source(reviewer)).toBe("synthetic");
    expect(await source(ordinary)).toBe("real");
  });
});
