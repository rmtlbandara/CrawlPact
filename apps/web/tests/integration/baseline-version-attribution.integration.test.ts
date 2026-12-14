import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { BASELINE_APPROVAL_STATEMENT, sha256Hex } from "@crawlpact/policy";
import { createD1TestHarness } from "./d1-harness";
import {
  createRegistryRelease,
  publishRegistryVersion,
  publishRulesetVersion,
  rollbackRegistryVersion,
} from "../../src/lib/admin/registry";
import { getActiveRegistry } from "../../src/lib/registry-data";
import { approveBaseline, verifyActiveBaselineAfterScan } from "../../src/lib/policy/baselines";

/**
 * Registry-only, ruleset-only and mixed Policy Baseline outcomes, end to end against real D1.
 *
 * In production, Approve and Verify live both read the globally active registry release and
 * ruleset (`getActiveRegistry`), so these outcomes only occur when a real release changes one of
 * them between approval and verification. This test drives that exact path: the active versions
 * are changed only through the governance functions the admin release routes call
 * (`createRegistryRelease` → `publishRegistryVersion`, `rollbackRegistryVersion`,
 * `publishRulesetVersion`), and every verification reads its versions from
 * `getActiveRegistry`, as `runManualRescan` and the monitoring sweep do. Only the robots.txt
 * fetch is simulated. The crawlers below exist only in this throwaway test database.
 */

const OWNER = "usr_attr_owner";
const ADMIN = "usr_attr_admin";
const INTENT = "User-agent: TestBot\nDisallow: /private/\n\nUser-agent: *\nAllow: /\n";

let db: Database;
let dispose: () => Promise<void>;
let scanSeq = 0;

async function insertDomain(id: string) {
  const now = new Date().toISOString();
  await db.insert(schema.domains).values({
    id,
    ownerUserId: OWNER,
    displayName: `${id}.example`,
    canonicalOrigin: `https://${id}.example`,
    originalInput: `${id}.example`,
    preset: "allow_search_block_training",
    monitoringState: "active",
    monitoringFrequency: "weekly",
    createdAt: now,
    updatedAt: now,
  });
}

async function insertScenario(id: string, domainId: string, text: string) {
  const now = new Date().toISOString();
  const active = (await getActiveRegistry(db))!;
  await db.insert(schema.policyScenarios).values({
    id,
    userId: OWNER,
    domainId,
    name: id,
    preset: "allow_search_block_training",
    sourceKind: "pasted",
    currentText: null,
    currentHash: null,
    candidateText: text,
    candidateHash: await sha256Hex(text),
    candidateHeader: null,
    pathsJson: "[]",
    registryVersionId: active.registryVersionId,
    rulesetVersionId: active.rulesetVersionId,
    inputHash: await sha256Hex(`${id}:${text}`),
    summaryJson: "{}",
    createdAt: now,
    updatedAt: now,
  });
}

async function approve(domainId: string, scenarioId: string, paths: string[]) {
  const { id } = await approveBaseline(db, {
    userId: OWNER,
    planId: "pro",
    domain: { id: domainId, ownerUserId: OWNER },
    reference: { kind: "scenario", id: scenarioId },
    paths,
    reason: "integration: version attribution",
    confirmation: BASELINE_APPROVAL_STATEMENT,
    expectedActiveBaselineId: null,
  });
  const [row] = await db
    .select()
    .from(schema.policyBaselines)
    .where(eq(schema.policyBaselines.id, id));
  return row!;
}

/** One completed scan of `domainId` serving `robots`, stamped and evaluated with whatever
 * registry release and ruleset are active right now. */
async function verify(domainId: string, robots: string, trigger: "manual" | "scheduled") {
  const registry = (await getActiveRegistry(db))!;
  const scanId = `scan_attr_${++scanSeq}`;
  const now = new Date().toISOString();
  await db.insert(schema.scans).values({
    id: scanId,
    domainId,
    triggeredBy: trigger,
    targetInput: `https://${domainId}.example`,
    canonicalOrigin: `https://${domainId}.example`,
    status: "completed",
    preset: "allow_search_block_training",
    registryVersionId: registry.registryVersionId,
    rulesetVersionId: registry.rulesetVersionId,
    score: 80,
    scoreState: "scored",
    startedAt: now,
    completedAt: now,
  });
  const result = await verifyActiveBaselineAfterScan(db, {
    domainId,
    userId: OWNER,
    planId: "pro",
    trigger,
    outcome: {
      scanId,
      status: "completed",
      auditResult: {
        scanSignals: {
          robotsTxt: {
            attempted: true,
            parsed: null,
            fetch: { ok: true, statusCode: 200, body: robots, truncated: false },
          },
        },
      },
      registry,
    } as never,
  });
  if (!result) throw new Error("no active baseline");
  return result;
}

async function notificationsFor(verificationId: string) {
  return db
    .select()
    .from(schema.notifications)
    .where(
      and(
        eq(schema.notifications.sourceType, "baseline_verification"),
        eq(schema.notifications.sourceId, verificationId),
      ),
    );
}

async function addCrawler(id: string, token: string, purpose: "training" | "search") {
  const now = new Date().toISOString();
  await db.insert(schema.crawlers).values({
    id,
    operatorId: "op_test",
    name: token,
    userAgentToken: token,
    purpose,
    description: "Integration-test crawler (throwaway database only).",
    officialSourceUrl: `https://example.test/${token.toLowerCase()}`,
    lifecycleStatus: "active",
    firstVerifiedAt: now,
    lastVerifiedAt: now,
    createdAt: now,
    updatedAt: now,
  });
}

async function release(label: string): Promise<string> {
  const id = await createRegistryRelease(db, {
    versionLabel: label,
    changelog: `Integration-test release ${label}.`,
  });
  await publishRegistryVersion(db, id, ADMIN);
  return id;
}

describe("baseline outcome attribution across real registry and ruleset releases (real D1)", () => {
  let r1: string;
  let r2: string;

  beforeAll(async () => {
    const harness = await createD1TestHarness();
    dispose = harness.dispose;
    db = createDb(harness.db);
    const now = new Date().toISOString();
    for (const [id, isAdmin] of [
      [OWNER, false],
      [ADMIN, true],
    ] as const) {
      await db.insert(schema.users).values({
        id,
        displayName: id,
        status: "active",
        planId: isAdmin ? "free" : "pro",
        isAdmin,
        createdAt: now,
        updatedAt: now,
      });
    }
    // The two production ruleset ids whose robots semantics differ (packages/policy ruleset.ts):
    // 2026.10.1 = legacy matching, 2026.12.1 = RFC 9309 matching.
    for (const [id, label] of [
      ["rules_2026_10_1", "2026.10.1"],
      ["rules_2026_12_1", "2026.12.1"],
    ] as const) {
      await db.insert(schema.rulesetVersions).values({
        id,
        versionLabel: label,
        description: `Mirror of production ruleset ${label}.`,
        isActive: false,
        createdAt: now,
      });
    }
    await publishRulesetVersion(db, "rules_2026_12_1", ADMIN);
    await addCrawler("crw_attr_train", "TrainBot", "training");
    r1 = await release("attr-r1");
  });

  afterAll(async () => {
    await dispose();
  });

  it("registry-only: a new release is attributed to the registry, never to the website", async () => {
    await insertDomain("attr-registry");
    await insertScenario("scn_attr_registry", "attr-registry", INTENT);
    const baseline = await approve("attr-registry", "scn_attr_registry", ["/private/x"]);
    expect(baseline.registryVersionId).toBe(r1);

    const first = await verify("attr-registry", INTENT, "manual");
    expect(first.verification.outcome).toBe("match");

    await addCrawler("crw_attr_new", "NewBot", "training");
    r2 = await release("attr-r2");
    expect((await getActiveRegistry(db))!.registryVersionId).toBe(r2);

    const changed = await verify("attr-registry", INTENT, "scheduled");
    expect(changed.verification.outcome).toBe("registry_only_change");
    expect(changed.verification.registryVersionId).toBe(r2);
    expect(changed.details.causes).toEqual(["registry"]);
    expect(changed.details.mismatchCount).toBe(0);
    expect(changed.details.registry).toMatchObject({
      baselineVersion: r1,
      observedVersion: r2,
      added: ["NewBot"],
      removed: [],
    });
    expect(changed.details.summary).toContain("this is not a website change");
    // Not notifiable, even from a scheduled sweep.
    expect(await notificationsFor(changed.verification.id)).toHaveLength(0);

    // Rolling the registry back restores the approved comparison: match again.
    await rollbackRegistryVersion(db, r1, ADMIN, "integration: restore");
    const restored = await verify("attr-registry", INTENT, "manual");
    expect(restored.verification.outcome).toBe("match");

    // History is preserved, never rewritten.
    const history = await db
      .select({ outcome: schema.baselineVerifications.outcome })
      .from(schema.baselineVerifications)
      .where(eq(schema.baselineVerifications.baselineId, baseline.id));
    expect(history.map((h) => h.outcome).sort()).toEqual(
      ["match", "match", "registry_only_change"].sort(),
    );
  });

  it("ruleset-only: a ruleset change on an unchanged file is not a website regression", async () => {
    await publishRulesetVersion(db, "rules_2026_10_1", ADMIN);
    const text = "User-agent: *\nDisallow:\n";
    await insertDomain("attr-ruleset");
    await insertScenario("scn_attr_ruleset", "attr-ruleset", text);
    const baseline = await approve("attr-ruleset", "scn_attr_ruleset", []);
    expect(baseline.rulesetVersionId).toBe("rules_2026_10_1");
    expect((await verify("attr-ruleset", text, "manual")).verification.outcome).toBe("match");

    await publishRulesetVersion(db, "rules_2026_12_1", ADMIN);
    const changed = await verify("attr-ruleset", text, "scheduled");
    expect(changed.verification.outcome).toBe("ruleset_only_change");
    expect(changed.verification.rulesetVersionId).toBe("rules_2026_12_1");
    expect(changed.details.causes).toEqual(["ruleset"]);
    expect(changed.details.mismatchCount).toBe(0);
    expect(changed.details.ruleset.baselineVersion).toBe("rules_2026_10_1");
    expect(changed.details.ruleset.observedVersion).toBe("rules_2026_12_1");
    expect(changed.details.ruleset.cellsChangedBySemantics).toBeGreaterThan(0);
    expect(changed.details.summary).toContain("Your website did not change");
    expect(await notificationsFor(changed.verification.id)).toHaveLength(0);
  });

  it("mixed: website and registry changes are both attributed, notified once", async () => {
    expect((await getActiveRegistry(db))!.registryVersionId).toBe(r1);
    await insertDomain("attr-mixed");
    await insertScenario("scn_attr_mixed", "attr-mixed", INTENT);
    await approve("attr-mixed", "scn_attr_mixed", ["/private/x"]);
    expect((await verify("attr-mixed", INTENT, "manual")).verification.outcome).toBe("match");

    await publishRegistryVersion(db, r2, ADMIN);
    const served = "User-agent: *\nAllow: /\n"; // the TestBot block was removed from the site
    const mixed = await verify("attr-mixed", served, "scheduled");
    expect(mixed.verification.outcome).toBe("mixed_change");
    expect(mixed.details.causes).toEqual(["website", "registry"]);
    expect(mixed.details.mismatches).toEqual([
      expect.objectContaining({
        token: "TestBot",
        path: "/private/x",
        expected: "blocked",
        observed: "allowed",
      }),
    ]);
    expect(mixed.details.registry.added).toEqual(["NewBot"]);
    expect(await notificationsFor(mixed.verification.id)).toHaveLength(1);

    // The same observed file on the next sweep is deduplicated.
    const again = await verify("attr-mixed", served, "scheduled");
    expect(again.verification.outcome).toBe("mixed_change");
    expect(await notificationsFor(again.verification.id)).toHaveLength(0);

    await rollbackRegistryVersion(db, r1, ADMIN, "integration: restore");
  });
});
