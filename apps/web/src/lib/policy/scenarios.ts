import { and, count, desc, eq, gt, isNull } from "drizzle-orm";
import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { ScenarioInputError, canonicalJson, evaluateScenario, sha256Hex } from "@crawlpact/policy";
import type {
  PolicyPreset,
  RegistryCrawlerInput,
  ScenarioInput,
  ScenarioResult,
} from "@crawlpact/policy";
import { getRegistryVersionSnapshotMap } from "../registry-snapshot";
import { resolveEvaluationRows } from "../registry-data";
import { bytesToBase64Url } from "../base64url";

/** The retained snapshot cap in persist-scan.ts — a snapshot this long may be truncated. */
export const RETAINED_SNAPSHOT_CHARS = 100_000;

export type RetainedRobots =
  | { usable: true; text: string; statusCode: number; hash: string | null; fetchedAt: string }
  | { usable: false; reason: string; statusCode: number | null };

/**
 * The robots.txt a scan actually retained, classified honestly. A 4xx (not
 * 429) means "no robots.txt" (RFC 9309 §2.3.1.3) and is usable as an empty
 * policy; anything that is an error, an HTML body, or possibly truncated by
 * the retention cap is not usable — it is never evaluated as a policy.
 */
export async function loadRetainedRobots(db: Database, scanId: string): Promise<RetainedRobots> {
  const [row] = await db
    .select()
    .from(schema.scanResources)
    .where(
      and(
        eq(schema.scanResources.scanId, scanId),
        eq(schema.scanResources.resourceType, "robots_txt"),
      ),
    )
    .limit(1);
  if (!row)
    return {
      usable: false,
      reason: "this scan has no retained robots.txt observation.",
      statusCode: null,
    };
  const status = row.statusCode;
  if (status === null) {
    return {
      usable: false,
      reason: "robots.txt could not be fetched in this scan.",
      statusCode: null,
    };
  }
  if (status === 429 || status >= 500) {
    return {
      usable: false,
      reason: `robots.txt returned ${status} in this scan.`,
      statusCode: status,
    };
  }
  if (status >= 400) {
    return {
      usable: true,
      text: "",
      statusCode: status,
      hash: row.resourceHash,
      fetchedAt: row.fetchedAt,
    };
  }
  if (status >= 300) {
    return {
      usable: false,
      reason: `robots.txt ended on a ${status} redirect.`,
      statusCode: status,
    };
  }
  const text = row.snapshotText ?? "";
  if (row.truncated || text.length >= RETAINED_SNAPSHOT_CHARS) {
    return {
      usable: false,
      reason: `the retained snapshot is capped at ${RETAINED_SNAPSHOT_CHARS.toLocaleString("en-US")} characters and this file may be longer. Paste the full file instead.`,
      statusCode: status,
    };
  }
  const head = text.trimStart().toLowerCase();
  if (head.startsWith("<!doctype html") || head.startsWith("<html")) {
    return {
      usable: false,
      reason: "robots.txt returned an HTML page in this scan.",
      statusCode: status,
    };
  }
  return {
    usable: true,
    text,
    statusCode: status,
    hash: row.resourceHash,
    fetchedAt: row.fetchedAt,
  };
}

export type PinnedRegistry = {
  registryVersionId: string;
  registryVersionLabel: string;
  rulesetVersionId: string;
  rulesetVersionLabel: string;
  crawlers: RegistryCrawlerInput[];
};

/** Resolves a registry release + ruleset into the crawler rows they pinned. */
export async function loadPinnedRegistry(
  db: Database,
  registryVersionId: string,
  rulesetVersionId: string,
): Promise<PinnedRegistry | null> {
  const [registry] = await db
    .select({ id: schema.registryVersions.id, label: schema.registryVersions.versionLabel })
    .from(schema.registryVersions)
    .where(eq(schema.registryVersions.id, registryVersionId))
    .limit(1);
  const [ruleset] = await db
    .select({ id: schema.rulesetVersions.id, label: schema.rulesetVersions.versionLabel })
    .from(schema.rulesetVersions)
    .where(eq(schema.rulesetVersions.id, rulesetVersionId))
    .limit(1);
  if (!registry || !ruleset) return null;
  const snapshot = await getRegistryVersionSnapshotMap(db, registry.id);
  return {
    registryVersionId: registry.id,
    registryVersionLabel: registry.label,
    rulesetVersionId: ruleset.id,
    rulesetVersionLabel: ruleset.label,
    crawlers: resolveEvaluationRows(snapshot),
  };
}

export async function loadActivePinnedRegistry(db: Database): Promise<PinnedRegistry | null> {
  const [registry] = await db
    .select({ id: schema.registryVersions.id })
    .from(schema.registryVersions)
    .where(eq(schema.registryVersions.isActive, true))
    .limit(1);
  const [ruleset] = await db
    .select({ id: schema.rulesetVersions.id })
    .from(schema.rulesetVersions)
    .where(eq(schema.rulesetVersions.isActive, true))
    .limit(1);
  if (!registry || !ruleset) return null;
  return loadPinnedRegistry(db, registry.id, ruleset.id);
}

export type ScenarioRequest = {
  preset: PolicyPreset;
  currentText: string | null;
  currentSource: "pasted" | "none" | "illustration";
  candidateText: string;
  candidateHeader: string | null;
  paths: string[];
};

/** Payload hash for idempotency (what the user asked for, not the result). */
export async function scenarioPayloadHash(payload: Record<string, unknown>) {
  return sha256Hex(canonicalJson(payload));
}

export async function runScenario(
  pinned: PinnedRegistry,
  request: ScenarioRequest,
  current: {
    text: string | null;
    label: ScenarioInput["current"]["label"];
    statusCode?: number | null;
  },
  maxPaths: number,
): Promise<ScenarioResult> {
  try {
    return await evaluateScenario({
      current,
      candidate: { text: request.candidateText },
      candidateHeader: request.candidateHeader,
      preset: request.preset,
      paths: request.paths,
      crawlers: pinned.crawlers,
      registryVersion: pinned.registryVersionId,
      rulesetVersion: pinned.rulesetVersionId,
      maxPaths,
    });
  } catch (error) {
    if (error instanceof ScenarioInputError) {
      throw new ApiError("SCENARIO_INPUT_INVALID", error.message, { reason: error.code });
    }
    throw error;
  }
}

/** Response shape: the full result plus human-readable version labels. */
export function presentScenario(result: ScenarioResult, pinned: PinnedRegistry) {
  return {
    ...result,
    registryVersionLabel: pinned.registryVersionLabel,
    rulesetVersionLabel: pinned.rulesetVersionLabel,
  };
}

// ---------------------------------------------------------------------------
// Saved scenarios
// ---------------------------------------------------------------------------

export async function countSavedScenarios(db: Database, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(schema.policyScenarios)
    .where(eq(schema.policyScenarios.userId, userId));
  return row?.n ?? 0;
}

export async function saveScenario(
  db: Database,
  params: {
    userId: string;
    limit: number;
    domainId: string | null;
    name: string;
    sourceKind: "pasted" | "scan_snapshot" | "illustration";
    sourceScanId: string | null;
    request: ScenarioRequest;
    currentText: string | null;
    result: ScenarioResult;
  },
) {
  const existing = await countSavedScenarios(db, params.userId);
  if (existing >= params.limit) {
    throw new ApiError(
      "SCENARIO_LIMIT_REACHED",
      `Your plan keeps up to ${params.limit} saved scenario${params.limit === 1 ? "" : "s"}. Delete one to save another — existing scenarios stay readable and exportable.`,
      { limit: params.limit, saved: existing },
    );
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await db.insert(schema.policyScenarios).values({
    id,
    userId: params.userId,
    domainId: params.domainId,
    name: params.name.trim().slice(0, 120) || "Untitled scenario",
    preset: params.request.preset,
    sourceKind: params.sourceKind,
    sourceScanId: params.sourceScanId,
    currentText: params.currentText,
    currentHash: params.result.currentHash,
    candidateText: params.request.candidateText,
    candidateHash: params.result.candidateHash,
    candidateHeader: params.request.candidateHeader,
    pathsJson: JSON.stringify(params.result.paths),
    registryVersionId: params.result.registryVersion,
    rulesetVersionId: params.result.rulesetVersion,
    inputHash: params.result.inputHash,
    summaryJson: JSON.stringify({ summary: params.result.summary, impact: params.result.impact }),
    createdAt: now,
    updatedAt: now,
  });
  return { id, createdAt: now };
}

export async function listScenarios(db: Database, userId: string, domainId?: string | null) {
  const conditions = [eq(schema.policyScenarios.userId, userId)];
  if (domainId) conditions.push(eq(schema.policyScenarios.domainId, domainId));
  const rows = await db
    .select({
      id: schema.policyScenarios.id,
      name: schema.policyScenarios.name,
      preset: schema.policyScenarios.preset,
      domainId: schema.policyScenarios.domainId,
      sourceKind: schema.policyScenarios.sourceKind,
      inputHash: schema.policyScenarios.inputHash,
      summaryJson: schema.policyScenarios.summaryJson,
      registryVersionId: schema.policyScenarios.registryVersionId,
      rulesetVersionId: schema.policyScenarios.rulesetVersionId,
      createdAt: schema.policyScenarios.createdAt,
    })
    .from(schema.policyScenarios)
    .where(and(...conditions))
    .orderBy(desc(schema.policyScenarios.updatedAt))
    .limit(500);
  return rows.map((row) => ({
    ...row,
    summary: JSON.parse(row.summaryJson) as unknown,
    summaryJson: undefined,
  }));
}

export async function getOwnedScenario(db: Database, userId: string, scenarioId: string) {
  const [row] = await db
    .select()
    .from(schema.policyScenarios)
    .where(
      and(eq(schema.policyScenarios.id, scenarioId), eq(schema.policyScenarios.userId, userId)),
    )
    .limit(1);
  return row ?? null;
}

/** Re-runs a saved scenario offline under its own pinned registry + ruleset (no quota). */
export async function replaySavedScenario(
  db: Database,
  row: typeof schema.policyScenarios.$inferSelect,
): Promise<{ result: ScenarioResult; pinned: PinnedRegistry }> {
  const pinned = await loadPinnedRegistry(db, row.registryVersionId, row.rulesetVersionId);
  if (!pinned)
    throw new ApiError(
      "SERVICE_UNAVAILABLE",
      "The registry release this scenario pinned is unavailable.",
    );
  const paths = JSON.parse(row.pathsJson) as string[];
  const result = await runScenario(
    pinned,
    {
      preset: row.preset,
      currentText: row.currentText,
      currentSource: row.currentText === null ? "none" : "pasted",
      candidateText: row.candidateText,
      candidateHeader: row.candidateHeader,
      paths,
    },
    {
      text: row.currentText,
      label:
        row.currentText === null
          ? "missing"
          : row.sourceKind === "scan_snapshot"
            ? "live_observed"
            : "user_supplied",
    },
    Math.max(paths.length, 1),
  );
  return { result, pinned };
}

export async function deleteScenario(
  db: Database,
  userId: string,
  scenarioId: string,
): Promise<boolean> {
  const deleted = await db
    .delete(schema.policyScenarios)
    .where(
      and(eq(schema.policyScenarios.id, scenarioId), eq(schema.policyScenarios.userId, userId)),
    )
    .returning({ id: schema.policyScenarios.id });
  return deleted.length > 0;
}

// ---------------------------------------------------------------------------
// Shares: opt-in, time-limited (≤ 30 days), revocable; only the token hash is stored.
// ---------------------------------------------------------------------------

export const MAX_SHARE_DAYS = 30;

export async function createScenarioShare(
  db: Database,
  userId: string,
  scenarioId: string,
  days: number,
) {
  const scenario = await getOwnedScenario(db, userId, scenarioId);
  if (!scenario) throw new ApiError("NOT_FOUND", "That scenario does not exist.");
  const lifetime = Math.min(Math.max(Math.round(days), 1), MAX_SHARE_DAYS);
  const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + lifetime * 86_400_000).toISOString();
  const id = crypto.randomUUID();
  await db.insert(schema.scenarioShares).values({
    id,
    scenarioId,
    userId,
    tokenHash: await sha256Hex(token),
    expiresAt,
    createdAt: now.toISOString(),
  });
  return { id, token, expiresAt };
}

export async function listScenarioShares(db: Database, userId: string, scenarioId: string) {
  return db
    .select({
      id: schema.scenarioShares.id,
      expiresAt: schema.scenarioShares.expiresAt,
      revokedAt: schema.scenarioShares.revokedAt,
      createdAt: schema.scenarioShares.createdAt,
    })
    .from(schema.scenarioShares)
    .where(
      and(
        eq(schema.scenarioShares.scenarioId, scenarioId),
        eq(schema.scenarioShares.userId, userId),
      ),
    )
    .orderBy(desc(schema.scenarioShares.createdAt));
}

export async function revokeScenarioShare(
  db: Database,
  userId: string,
  shareId: string,
): Promise<boolean> {
  const updated = await db
    .update(schema.scenarioShares)
    .set({ revokedAt: new Date().toISOString() })
    .where(
      and(
        eq(schema.scenarioShares.id, shareId),
        eq(schema.scenarioShares.userId, userId),
        isNull(schema.scenarioShares.revokedAt),
      ),
    )
    .returning({ id: schema.scenarioShares.id });
  return updated.length > 0;
}

const SHARE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Resolves a share token to its scenario; null for unknown, expired or revoked (indistinguishable). */
export async function resolveScenarioShare(db: Database, token: string) {
  if (!SHARE_TOKEN.test(token)) return null;
  const [row] = await db
    .select({ scenario: schema.policyScenarios, expiresAt: schema.scenarioShares.expiresAt })
    .from(schema.scenarioShares)
    .innerJoin(
      schema.policyScenarios,
      eq(schema.scenarioShares.scenarioId, schema.policyScenarios.id),
    )
    .where(
      and(
        eq(schema.scenarioShares.tokenHash, await sha256Hex(token)),
        isNull(schema.scenarioShares.revokedAt),
        gt(schema.scenarioShares.expiresAt, new Date().toISOString()),
      ),
    )
    .limit(1);
  return row ?? null;
}
