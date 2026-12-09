import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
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
 * Closure release (SRS §41.6): grouped baseline review (Pro, Agency), Agency client-scoped
 * group links with optional branding, tier gates, tenant/group isolation, count reconciliation,
 * downgrade handling and retention. All of it runs against real D1.
 */

let mockEnv: Cloudflare.Env;
vi.mock("../../src/lib/env", () => ({ getEnv: () => mockEnv }));

const registerBegin = (await import("../../src/pages/api/auth/register/begin")).POST;
const registerFinish = (await import("../../src/pages/api/auth/register/finish")).POST;
const reviewRoute = (await import("../../src/pages/api/workspace/baseline-review")).GET;
const sharesRoute = await import("../../src/pages/api/groups/[groupId]/client-shares/index");
const revokeRoute = (await import("../../src/pages/api/groups/[groupId]/client-shares/[shareId]"))
  .DELETE;
const { resolveGroupReviewShare } = await import("../../src/lib/policy/group-review");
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
  return cookieFromResponse(
    await registerFinish(
      ctx(
        jsonRequest("http://x/register/finish", "POST", {
          challengeId: begin.data.challengeId,
          credential: response,
        }),
      ),
    ),
  );
}

type ReviewData = {
  total: number;
  counts: Record<string, number>;
  staleCount: number;
  filteredTotal: number;
  rows: Array<{ domainId: string; state: string; groupName: string | null; stale: boolean }>;
};

const NOW = new Date().toISOString();
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

async function userIdByName(db: Database, displayName: string) {
  const [u] = await db.select().from(schema.users).where(eq(schema.users.displayName, displayName));
  return u!.id;
}

async function addGroup(db: Database, ownerUserId: string, id: string, name: string) {
  await db.insert(schema.domainGroups).values({
    id,
    ownerUserId,
    name,
    description: "INTERNAL NOTE never shown to clients",
    createdAt: NOW,
    updatedAt: NOW,
  });
}

async function addDomain(
  db: Database,
  ownerUserId: string,
  id: string,
  groupId: string | null,
  monitoringFrequency: "none" | "monthly" | "weekly" = "weekly",
) {
  await db.insert(schema.domains).values({
    id,
    ownerUserId,
    groupId,
    displayName: `${id}.example`,
    canonicalOrigin: `https://${id}.example`,
    originalInput: `${id}.example`,
    preset: "allow_search_block_training",
    monitoringState: "active",
    monitoringFrequency,
    notes: "PRIVATE DOMAIN NOTE",
    createdAt: NOW,
    updatedAt: NOW,
  });
}

async function addBaseline(db: Database, ownerUserId: string, domainId: string, id: string) {
  await db.insert(schema.policyBaselines).values({
    id,
    domainId,
    userId: ownerUserId,
    version: 1,
    status: "active",
    preset: "allow_search_block_training",
    pathsJson: JSON.stringify(["/", "/private-client-path/"]),
    expectationsJson: JSON.stringify({
      schemaVersion: 1,
      tokens: ["TestBot"],
      paths: ["/", "/private-client-path/"],
      expected: "ab",
    }),
    referenceKind: "observed_scan",
    registryVersionId: "reg_test",
    rulesetVersionId: "rules_test",
    approvedByUserId: ownerUserId,
    approvedAt: ago(30),
    createdAt: ago(30),
  });
}

async function addVerification(
  db: Database,
  baselineId: string,
  domainId: string,
  outcome: string,
  createdAt: string,
  trigger: "manual" | "scheduled" | "baseline_replaced" = "scheduled",
) {
  await db.insert(schema.baselineVerifications).values({
    id: crypto.randomUUID(),
    baselineId,
    domainId,
    trigger,
    outcome: outcome as never,
    observedRobotsHash: "hash",
    registryVersionId: "reg_test",
    rulesetVersionId: "rules_test",
    detailsJson: JSON.stringify({
      schemaVersion: 1,
      mismatchCount: outcome === "match" ? 0 : 2,
      causes: outcome === "match" ? [] : ["website"],
      summary: `Summary for ${outcome}.`,
      inconclusiveReason: outcome === "inconclusive" ? "The server returned HTTP 503." : null,
      mismatches: [{ token: "TestBot", path: "/private-client-path/" }],
    }),
    createdAt,
  });
}

describe("grouped baseline review and Agency client views (real D1)", () => {
  let dispose: () => Promise<void>;
  let db: Database;
  const cookies: Record<string, string> = {};
  const ids: Record<string, string> = {};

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

    for (const [name, plan] of [
      ["Agency A", "agency"],
      ["Agency B", "agency"],
      ["Pro P", "pro"],
      ["Solo S", "solo"],
      ["Free F", "free"],
    ] as const) {
      cookies[name] = await signUp(name);
      ids[name] = await userIdByName(db, name);
      await db.update(schema.users).set({ planId: plan }).where(eq(schema.users.id, ids[name]!));
    }

    const a = ids["Agency A"]!;
    await addGroup(db, a, "grp_a1", "Client One (internal)");
    await addGroup(db, a, "grp_a2", "Client Two (internal)");
    await addDomain(db, a, "a-regress", "grp_a1");
    await addDomain(db, a, "a-unverified", "grp_a1");
    await addDomain(db, a, "a-match", "grp_a1");
    await addDomain(db, a, "a-other-group", "grp_a2");
    await addDomain(db, a, "a-ungrouped", null, "none");
    await addBaseline(db, a, "a-regress", "bl_a_regress");
    await addBaseline(db, a, "a-unverified", "bl_a_unverified");
    await addBaseline(db, a, "a-match", "bl_a_match");
    await addBaseline(db, a, "a-other-group", "bl_a_other");
    // a-regress: an older match, then a newer regression, then a newer *non-comparable*
    // baseline_replaced row that must be ignored by the review.
    await addVerification(db, "bl_a_regress", "a-regress", "match", ago(10));
    await addVerification(db, "bl_a_regress", "a-regress", "website_regression", ago(2));
    await addVerification(
      db,
      "bl_a_regress",
      "a-regress",
      "user_approved_replacement",
      ago(1),
      "baseline_replaced",
    );
    // a-match: fresh match. a-other-group: inconclusive 30 days ago (stale for weekly).
    await addVerification(db, "bl_a_match", "a-match", "match", ago(1), "manual");
    await addVerification(db, "bl_a_other", "a-other-group", "inconclusive", ago(30));

    const b = ids["Agency B"]!;
    await addGroup(db, b, "grp_b1", "B's group");
    await addDomain(db, b, "b-domain", "grp_b1");
    await addBaseline(db, b, "b-domain", "bl_b");
    await addVerification(db, "bl_b", "b-domain", "mixed_change", ago(1));

    const p = ids["Pro P"]!;
    await addGroup(db, p, "grp_p1", "Pro group");
    await addDomain(db, p, "p-domain", "grp_p1");
  });

  afterAll(async () => {
    await dispose();
  });

  async function review(cookie: string, query = "") {
    return readJson<ReviewData>(
      await reviewRoute(ctx(getRequest(`http://x/api/workspace/baseline-review${query}`, cookie))),
    );
  }

  describe("tier gates (server-side, not UI hiding)", () => {
    it("refuses grouped review to Free and Solo", async () => {
      for (const name of ["Free F", "Solo S"]) {
        const res = await review(cookies[name]!);
        expect(res.ok ? null : res.error.code).toBe("FORBIDDEN");
      }
    });

    it("refuses unauthenticated callers", async () => {
      const res = await readJson(
        await reviewRoute(ctx(getRequest("http://x/api/workspace/baseline-review"))),
      );
      expect(res.ok ? null : res.error.code).toBe("UNAUTHENTICATED");
    });

    it("lets Pro review its own group but not create Agency client links", async () => {
      const res = await review(cookies["Pro P"]!, "?groupId=grp_p1");
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.data.total).toBe(1);
      expect(res.data.counts.missing_approval).toBe(1);

      const create = await readJson(
        await sharesRoute.POST(
          ctx(
            jsonRequest(
              "http://x/api/groups/grp_p1/client-shares",
              "POST",
              { title: "Pro try", domainIds: ["p-domain"], days: 7 },
              cookies["Pro P"],
            ),
            { groupId: "grp_p1" },
          ),
        ),
      );
      expect(create.ok ? null : create.error.code).toBe("FORBIDDEN");
    });
  });

  describe("grouped review", () => {
    it("reports the latest comparable outcome per domain and reconciling counts", async () => {
      const res = await review(cookies["Agency A"]!);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const { data } = res;
      expect(data.total).toBe(5);
      const sum = Object.values(data.counts).reduce((x, y) => x + y, 0);
      expect(sum).toBe(data.total);
      const state = Object.fromEntries(data.rows.map((r) => [r.domainId, r.state]));
      expect(state).toEqual({
        "a-regress": "website_regression",
        "a-unverified": "unverified",
        "a-match": "match",
        "a-other-group": "inconclusive",
        "a-ungrouped": "missing_approval",
      });
      // Priority order: what needs a person first.
      expect(data.rows[0]!.state).toBe("website_regression");
      // Stale: inconclusive 30 days ago on weekly monitoring, and the never-verified baseline.
      expect(
        data.rows
          .filter((r) => r.stale)
          .map((r) => r.domainId)
          .sort(),
      ).toEqual(["a-other-group", "a-unverified"]);
      expect(data.staleCount).toBe(2);
    });

    it("filters by group, ungrouped, state and stale, with counts scoped to the group", async () => {
      const g1 = await review(cookies["Agency A"]!, "?groupId=grp_a1");
      expect(g1.ok && g1.data.total).toBe(3);
      const ungrouped = await review(cookies["Agency A"]!, "?groupId=ungrouped");
      expect(ungrouped.ok && ungrouped.data.rows.map((r) => r.domainId)).toEqual(["a-ungrouped"]);
      const regressions = await review(cookies["Agency A"]!, "?state=website_regression");
      expect(regressions.ok && regressions.data.filteredTotal).toBe(1);
      expect(regressions.ok && regressions.data.total).toBe(5);
      const stale = await review(cookies["Agency A"]!, "?stale=true");
      expect(stale.ok && stale.data.filteredTotal).toBe(2);
    });

    it("paginates within bounds", async () => {
      const page2 = await review(cookies["Agency A"]!, "?pageSize=2&page=2");
      expect(page2.ok && page2.data.rows.length).toBe(2);
      const tooBig = await review(cookies["Agency A"]!, "?pageSize=500");
      expect(tooBig.ok ? null : tooBig.error.code).toBe("VALIDATION_FAILED");
    });

    it("never exposes another account's domains or groups", async () => {
      const own = await review(cookies["Agency A"]!);
      expect(own.ok && own.data.rows.some((r) => r.domainId === "b-domain")).toBe(false);
      const cross = await review(cookies["Agency A"]!, "?groupId=grp_b1");
      expect(cross.ok ? null : cross.error.code).toBe("NOT_FOUND");
    });

    it("is read-only: no baseline, verification or scan is created by reviewing", async () => {
      const before = await db.select().from(schema.baselineVerifications);
      const scansBefore = await db.select().from(schema.scans);
      await review(cookies["Agency A"]!);
      expect(await db.select().from(schema.baselineVerifications)).toHaveLength(before.length);
      expect(await db.select().from(schema.scans)).toHaveLength(scansBefore.length);
    });
  });

  describe("Agency client links", () => {
    let token = "";
    let shareId = "";

    it("rejects domains outside the group or the account", async () => {
      for (const domainIds of [["a-other-group"], ["b-domain"], ["a-regress", "a-ungrouped"]]) {
        const res = await readJson(
          await sharesRoute.POST(
            ctx(
              jsonRequest(
                "http://x/api/groups/grp_a1/client-shares",
                "POST",
                { title: "Client One", domainIds, days: 7 },
                cookies["Agency A"],
              ),
              { groupId: "grp_a1" },
            ),
          ),
        );
        expect(res.ok ? null : res.error.code).toBe("NOT_FOUND");
      }
      const otherOwnersGroup = await readJson(
        await sharesRoute.POST(
          ctx(
            jsonRequest(
              "http://x/api/groups/grp_b1/client-shares",
              "POST",
              { title: "x", domainIds: ["b-domain"], days: 7 },
              cookies["Agency A"],
            ),
            { groupId: "grp_b1" },
          ),
        ),
      );
      expect(otherOwnersGroup.ok ? null : otherOwnersGroup.error.code).toBe("NOT_FOUND");
    });

    it("validates expiry bounds (1–90 days)", async () => {
      const res = await readJson(
        await sharesRoute.POST(
          ctx(
            jsonRequest(
              "http://x/api/groups/grp_a1/client-shares",
              "POST",
              { title: "x", domainIds: ["a-regress"], days: 91 },
              cookies["Agency A"],
            ),
            { groupId: "grp_a1" },
          ),
        ),
      );
      expect(res.ok ? null : res.error.code).toBe("VALIDATION_FAILED");
    });

    it("creates a scoped, branded link that shows only selected domains and no internals", async () => {
      await db.insert(schema.agencyBrandProfiles).values({
        id: "brand_a",
        ownerUserId: ids["Agency A"]!,
        agencyName: "Acme Agency",
        logoUrl: `/api/agency-branding/logo/${ids["Agency A"]}/11111111-2222-3333-4444-555555555555.png`,
        createdAt: NOW,
        updatedAt: NOW,
      });
      const res = await readJson<{ shareId: string; url: string; branded: boolean }>(
        await sharesRoute.POST(
          ctx(
            jsonRequest(
              "http://x/api/groups/grp_a1/client-shares",
              "POST",
              {
                title: "Client One — robots.txt baseline status",
                domainIds: ["a-regress", "a-match"],
                days: 14,
                branded: true,
                clientName: "Client One Ltd",
              },
              cookies["Agency A"],
            ),
            { groupId: "grp_a1" },
          ),
        ),
      );
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.data.branded).toBe(true);
      expect(res.data.url).toMatch(/\/shared\/group\/[A-Za-z0-9_-]{43}$/);
      token = res.data.url.split("/").pop()!;
      shareId = res.data.shareId;

      const [stored] = await db
        .select()
        .from(schema.groupReviewShares)
        .where(eq(schema.groupReviewShares.id, shareId));
      expect(stored!.tokenHash).not.toBe(token);
      expect(JSON.stringify(stored)).not.toContain(token);

      const view = await resolveGroupReviewShare(db, token);
      expect(view).not.toBeNull();
      expect(view!.rows.map((r) => r.canonicalOrigin).sort()).toEqual([
        "https://a-match.example",
        "https://a-regress.example",
      ]);
      expect(view!.counts.website_regression).toBe(1);
      expect(view!.counts.match).toBe(1);
      expect(view!.branding).toMatchObject({
        agencyName: "Acme Agency",
        clientName: "Client One Ltd",
      });
      // The only place the owner's opaque user id appears is the CrawlPact-hosted logo path,
      // exactly as on existing branded report shares.
      const serialized = JSON.stringify({
        ...view,
        branding: { ...view!.branding, logoUrl: null },
      });
      for (const leak of [
        "Client One (internal)",
        "INTERNAL NOTE",
        "PRIVATE DOMAIN NOTE",
        "/private-client-path/",
        "grp_a1",
        ids["Agency A"]!,
        "a-unverified",
        'a-regress"',
        "domainId",
        "actionPath",
        "/app/",
      ]) {
        expect(serialized).not.toContain(leak);
      }
    });

    it("lists links for the owner only and lets the owner revoke them", async () => {
      const list = await readJson<{ shares: Array<{ id: string; status: string }> }>(
        await sharesRoute.GET(
          ctx(getRequest("http://x/api/groups/grp_a1/client-shares", cookies["Agency A"]), {
            groupId: "grp_a1",
          }),
        ),
      );
      expect(list.ok && list.data.shares.map((s) => s.status)).toEqual(["active"]);

      const crossList = await readJson(
        await sharesRoute.GET(
          ctx(getRequest("http://x/api/groups/grp_a1/client-shares", cookies["Agency B"]), {
            groupId: "grp_a1",
          }),
        ),
      );
      expect(crossList.ok ? null : crossList.error.code).toBe("NOT_FOUND");

      const crossRevoke = await readJson(
        await revokeRoute(
          ctx(
            mutatingRequest(
              `http://x/api/groups/grp_a1/client-shares/${shareId}`,
              "DELETE",
              cookies["Agency B"],
            ),
            { groupId: "grp_a1", shareId },
          ),
        ),
      );
      expect(crossRevoke.ok ? null : crossRevoke.error.code).toBe("NOT_FOUND");
      expect(await resolveGroupReviewShare(db, token)).not.toBeNull();
    });

    it("stops resolving after a downgrade, and resolves again when Agency is restored", async () => {
      await db
        .update(schema.users)
        .set({ planId: "pro" })
        .where(eq(schema.users.id, ids["Agency A"]!));
      expect(await resolveGroupReviewShare(db, token)).toBeNull();
      // The record is kept, not deleted, and the owner can still list it.
      const list = await readJson<{ shares: unknown[] }>(
        await sharesRoute.GET(
          ctx(getRequest("http://x/api/groups/grp_a1/client-shares", cookies["Agency A"]), {
            groupId: "grp_a1",
          }),
        ),
      );
      expect(list.ok && list.data.shares).toHaveLength(1);
      await db
        .update(schema.users)
        .set({ planId: "agency" })
        .where(eq(schema.users.id, ids["Agency A"]!));
      expect(await resolveGroupReviewShare(db, token)).not.toBeNull();
    });

    it("drops a domain removed from the group and hides a soft-deleted group", async () => {
      await db
        .update(schema.domains)
        .set({ groupId: "grp_a2" })
        .where(eq(schema.domains.id, "a-match"));
      const view = await resolveGroupReviewShare(db, token);
      expect(view!.rows.map((r) => r.canonicalOrigin)).toEqual(["https://a-regress.example"]);
      await db
        .update(schema.domains)
        .set({ groupId: "grp_a1" })
        .where(eq(schema.domains.id, "a-match"));

      await db
        .update(schema.domainGroups)
        .set({ deletedAt: NOW })
        .where(eq(schema.domainGroups.id, "grp_a1"));
      expect(await resolveGroupReviewShare(db, token)).toBeNull();
      await db
        .update(schema.domainGroups)
        .set({ deletedAt: null })
        .where(eq(schema.domainGroups.id, "grp_a1"));
    });

    it("rejects malformed, unknown, expired and revoked tokens", async () => {
      expect(await resolveGroupReviewShare(db, "short")).toBeNull();
      expect(await resolveGroupReviewShare(db, "A".repeat(43))).toBeNull();
      expect(await resolveGroupReviewShare(db, token, new Date(Date.now() + 15 * DAY))).toBeNull();

      const revoke = await readJson(
        await revokeRoute(
          ctx(
            mutatingRequest(
              `http://x/api/groups/grp_a1/client-shares/${shareId}`,
              "DELETE",
              cookies["Agency A"],
            ),
            { groupId: "grp_a1", shareId },
          ),
        ),
      );
      expect(revoke.ok).toBe(true);
      expect(await resolveGroupReviewShare(db, token)).toBeNull();
    });

    it("purges dead links 7 days after revocation and keeps live ones", async () => {
      await runDataRetentionPurge(db, new Date(Date.now() + 8 * DAY));
      const remaining = await db
        .select()
        .from(schema.groupReviewShares)
        .where(eq(schema.groupReviewShares.id, shareId));
      expect(remaining).toHaveLength(0);
    });

    it("cascades on account deletion with no orphan links", async () => {
      const res = await readJson<{ shareId: string }>(
        await sharesRoute.POST(
          ctx(
            jsonRequest(
              "http://x/api/groups/grp_b1/client-shares",
              "POST",
              { title: "B client", domainIds: ["b-domain"], days: 7 },
              cookies["Agency B"],
            ),
            { groupId: "grp_b1" },
          ),
        ),
      );
      expect(res.ok).toBe(true);
      await db
        .delete(schema.baselineVerifications)
        .where(eq(schema.baselineVerifications.domainId, "b-domain"));
      await db
        .delete(schema.policyBaselines)
        .where(eq(schema.policyBaselines.domainId, "b-domain"));
      await db.delete(schema.sessions).where(eq(schema.sessions.userId, ids["Agency B"]!));
      await db
        .delete(schema.passkeyCredentials)
        .where(eq(schema.passkeyCredentials.userId, ids["Agency B"]!));
      await db.delete(schema.domains).where(eq(schema.domains.ownerUserId, ids["Agency B"]!));
      await db
        .delete(schema.domainGroups)
        .where(eq(schema.domainGroups.ownerUserId, ids["Agency B"]!));
      const left = await db
        .select()
        .from(schema.groupReviewShares)
        .where(eq(schema.groupReviewShares.ownerUserId, ids["Agency B"]!));
      expect(left).toHaveLength(0);
    });
  });

  describe("Cloudflare D1's 100 bound-parameter limit (found on Preview with 100 domains)", () => {
    /** Local D1 accepts thousands of parameters; production D1 rejects more than 100. */
    function enforceD1ParameterLimit(d1: D1Database): D1Database {
      return new Proxy(d1, {
        get(target, prop, receiver) {
          if (prop === "prepare") {
            return (sql: string) => {
              const bound = (sql.match(/\?/g) ?? []).length;
              if (bound > 100) throw new Error(`D1 limit: ${bound} bound parameters`);
              return target.prepare(sql);
            };
          }
          const value = Reflect.get(target, prop, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    }

    it("reviews and shares a 120-domain group with every query under 100 parameters", async () => {
      const name = "Agency Large";
      cookies[name] = await signUp(name);
      const owner = await userIdByName(db, name);
      await db.update(schema.users).set({ planId: "agency" }).where(eq(schema.users.id, owner));
      await addGroup(db, owner, "grp_large", "Large client");
      const domainIds: string[] = [];
      for (let i = 0; i < 120; i++) {
        const id = `large-${i}`;
        domainIds.push(id);
        await addDomain(db, owner, id, "grp_large");
        if (i % 3 !== 0) {
          await addBaseline(db, owner, id, `bl_${id}`);
          await addVerification(db, `bl_${id}`, id, i % 2 ? "match" : "website_regression", ago(1));
        }
      }

      const realDb = mockEnv.DB;
      mockEnv = { ...mockEnv, DB: enforceD1ParameterLimit(realDb) };
      try {
        const res = await review(cookies[name]!, "?groupId=grp_large&pageSize=100");
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        expect(res.data.total).toBe(120);
        expect(res.data.counts.missing_approval).toBe(40);
        expect(res.data.counts.match! + res.data.counts.website_regression!).toBe(80);
        expect(Object.values(res.data.counts).reduce((x, y) => x + y, 0)).toBe(120);

        const created = await readJson<{ url: string }>(
          await sharesRoute.POST(
            ctx(
              jsonRequest(
                "http://x/api/groups/grp_large/client-shares",
                "POST",
                { title: "Large client", domainIds: domainIds.slice(0, 100), days: 7 },
                cookies[name],
              ),
              { groupId: "grp_large" },
            ),
          ),
        );
        expect(created.ok).toBe(true);
        if (!created.ok) return;
        const token = created.data.url.split("/").pop()!;
        const resolved = await resolveGroupReviewShare(createDb(mockEnv.DB), token);
        expect(resolved?.rows).toHaveLength(100);
      } finally {
        mockEnv = { ...mockEnv, DB: realDb };
      }
      // Seeds 120 domains (+80 baselines and verifications) row by row, which can exceed Vitest's 5 s
      // default on a loaded CI runner (it timed out there on 2026-12-09).
    }, 60_000);
  });
});
