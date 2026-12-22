// AppSumo's confirmed plan names for deal 263197 (2026-12-22, partners@appsumo.com, ref FB-1609).
// Production sets APPSUMO_PLAN_NAMES to exactly this array. These tests pin the four mappings, an
// upgrade and a downgrade, the old plan's deactivation, and the fail-closed handling of a missing
// or unknown name, through the same webhook and redemption code production runs in the live stage.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { signedDeliveryRequest } from "./appsumo-fixture";
import { createDb } from "@crawlpact/database";
import { appSumoPlanNames } from "@crawlpact/config";
import { createD1TestHarness, type D1TestHarness } from "./d1-harness";
import {
  digest,
  explainRedeemFailure,
  issueClaim,
  redeem,
  type LicenseEvent,
} from "../../src/lib/billing/appsumo";
import { getPlan } from "../../src/lib/plan";
import { ctx } from "./test-helpers";
import { POST } from "../../src/pages/api/appsumo/webhook";

const CONFIRMED = [
  "CrawlPact LTD Starter",
  "CrawlPact LTD Portfolio",
  "CrawlPact LTD Pro",
  "CrawlPact LTD Agency",
];
let env: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => env }));
let h: D1TestHarness;
beforeAll(async () => {
  h = await createD1TestHarness();
  env = {
    DB: h.db,
    APPSUMO_STAGE: "live",
    APPSUMO_CLIENT_ID: "fixture-client",
    APPSUMO_CLIENT_SECRET: "fixture-secret",
    APPSUMO_PRIVATE_KEY: "local-fixture-signing-secret",
    APPSUMO_PLAN_NAMES: JSON.stringify(CONFIRMED),
    PUBLIC_SITE_URL: "http://localhost:4321",
  } as Cloudflare.Env;
});
afterAll(async () => {
  await h.dispose();
});

async function account() {
  const id = crypto.randomUUID();
  await h.db
    .prepare("INSERT INTO users(id,display_name,is_internal_test,plan_id) VALUES (?,?,0,'free')")
    .bind(id, "Local fixture")
    .run();
  return id;
}
// A $0 review order or a paid sale: signed, no test flag, named by AppSumo.
function sale(
  key: string,
  tier: number,
  kind: LicenseEvent["event"] = "activate",
  time = 10,
  name: string | null = CONFIRMED[tier - 1]!,
): LicenseEvent {
  return {
    license_key: key,
    tier,
    created_at: time,
    event_timestamp: time,
    event: kind,
    ...(name === null ? {} : { partner_plan_name: name }),
  };
}
const deliver = (e: LicenseEvent) => POST(ctx(signedDeliveryRequest(e, Date.now())));
const link = async (user: string, key: string) =>
  redeem(env.DB, user, await issueClaim(env.DB, key));
const plan = async (user: string) => (await getPlan(createDb(h.db), "free", user)).id;

describe("AppSumo live fulfillment with the confirmed plan names", () => {
  it("parses the production binding as four single-name tiers", () => {
    expect(appSumoPlanNames(JSON.stringify(CONFIRMED))).toEqual(CONFIRMED.map((n) => [n]));
  });

  it.each([1, 2, 3, 4])("maps %s to its tier for an ordinary buyer", async (tier) => {
    const key = crypto.randomUUID(),
      buyer = await account();
    expect((await deliver(sale(key, tier, "purchase", 1))).status).toBe(200);
    expect((await deliver(sale(key, tier))).status).toBe(200);
    expect(await link(buyer, key)).toBe(true);
    expect(await plan(buyer)).toBe("as231510_" + tier);
    const row = await h.db
      .prepare("SELECT reviewer_until FROM appsumo_licenses WHERE key_hash=?")
      .bind("live:" + (await digest(key)))
      .first();
    expect(row).toEqual({ reviewer_until: null });
  });

  it("follows an upgrade and a downgrade with the old plan's named deactivation", async () => {
    const [starter, agency, pro] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    const buyer = await account();
    expect((await deliver(sale(starter, 1, "activate", 1))).status).toBe(200);
    expect(await link(buyer, starter)).toBe(true);
    expect(await plan(buyer)).toBe("as231510_1");
    expect(
      (await deliver({ ...sale(agency, 4, "upgrade", 2), prev_license_key: starter })).status,
    ).toBe(200);
    expect((await deliver(sale(starter, 1, "deactivate", 3))).status).toBe(200);
    expect(await plan(buyer)).toBe("as231510_4");
    expect(
      (await deliver({ ...sale(pro, 3, "downgrade", 4), prev_license_key: agency })).status,
    ).toBe(200);
    expect((await deliver(sale(agency, 4, "deactivate", 5))).status).toBe(200);
    expect(await plan(buyer)).toBe("as231510_3");
    expect((await deliver(sale(pro, 3, "deactivate", 6))).status).toBe(200);
    expect(await plan(buyer)).toBe("free");
  });

  it.each([
    ["a missing name", null],
    ["an unknown name", "CrawlPact LTD Enterprise"],
    ["another tier's name", "CrawlPact LTD Starter"],
    ["a differently spaced name", "CrawlPact LTD  Agency"],
  ])("holds %s and grants nothing", async (_label, name) => {
    const key = crypto.randomUUID(),
      buyer = await account();
    expect((await deliver(sale(key, 4, "activate", 10, name))).status).toBe(200);
    const proof = await issueClaim(env.DB, key);
    expect(await redeem(env.DB, buyer, proof)).toBe(false);
    expect(await explainRedeemFailure(env.DB, buyer, proof, null)).toBe("held");
    expect(await plan(buyer)).toBe("free");
  });

  it("keeps sample test events out of commercial fulfillment", async () => {
    const key = crypto.randomUUID(),
      buyer = await account();
    expect((await deliver({ ...sale(key, 4), test: true })).status).toBe(200);
    const proof = await issueClaim(env.DB, key);
    expect(await redeem(env.DB, buyer, proof)).toBe(false);
    expect(await explainRedeemFailure(env.DB, buyer, proof, null)).toBe("reviewer_unavailable");
    expect(await plan(buyer)).toBe("free");
  });
});
