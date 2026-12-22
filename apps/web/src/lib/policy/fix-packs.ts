import { and, desc, eq, inArray, max } from "drizzle-orm";
import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { ScenarioInputError, buildFixPack, isFixPackStale } from "@crawlpact/policy";
import type { FixPack, PolicyPreset } from "@crawlpact/policy";
import { loadActivePinnedRegistry, loadRetainedRobots } from "./scenarios";

/** Versions kept per domain; older Fix Packs are deleted (they are regenerable). */
export const FIX_PACKS_RETAINED_PER_DOMAIN = 20;

export type DomainRowLike = { id: string; preset: string; lastScanId: string | null };

/**
 * The source a domain's Fix Pack is planned against: the latest scan's
 * retained robots.txt when it is usable, otherwise "unknown" — in which case
 * the planner can only produce a reviewed draft, never a validated pack.
 */
export async function loadDomainSource(db: Database, domain: DomainRowLike) {
  if (!domain.lastScanId) {
    return {
      scanId: null,
      text: null,
      label: "unknown" as const,
      statusCode: null,
      hash: null,
      note: "This domain has no completed scan yet — run a scan first.",
    };
  }
  const retained = await loadRetainedRobots(db, domain.lastScanId);
  if (!retained.usable) {
    return {
      scanId: domain.lastScanId,
      text: null,
      label: "unknown" as const,
      statusCode: retained.statusCode,
      hash: null,
      note: `The latest scan's robots.txt is not usable as a source: ${retained.reason}`,
    };
  }
  return currentFromRetained(domain.lastScanId, retained);
}

/**
 * A usable retained observation as a scenario/fix-pack "current" input. A
 * 4xx is "missing": RFC 9309 lets crawlers access everything, but the engine
 * never treats a missing file as an observed empty policy.
 */
export function currentFromRetained(
  scanId: string,
  retained: Extract<Awaited<ReturnType<typeof loadRetainedRobots>>, { usable: true }>,
) {
  if (retained.statusCode >= 400) {
    return {
      scanId,
      text: null,
      label: "missing" as const,
      statusCode: retained.statusCode,
      hash: retained.hash,
      note: `robots.txt returned ${retained.statusCode} in this scan, so there is no current file. Under RFC 9309 crawlers may then access any path.`,
    };
  }
  return {
    scanId,
    text: retained.text,
    label: "live_observed" as const,
    statusCode: retained.statusCode,
    hash: retained.hash,
    note: null,
  };
}

export async function generateFixPack(
  db: Database,
  params: {
    userId: string;
    domain: DomainRowLike;
    preset: PolicyPreset | null;
    paths: string[];
    maxPaths: number;
    userCandidateText: string | null;
  },
) {
  const pinned = await loadActivePinnedRegistry(db);
  if (!pinned)
    throw new ApiError("SERVICE_UNAVAILABLE", "No active crawler registry release is configured.");
  const source = await loadDomainSource(db, params.domain);
  const preset = (params.preset ?? params.domain.preset) as PolicyPreset;

  const findings = source.scanId
    ? await db
        .select({
          id: schema.findingsAll.id,
          code: schema.findingsAll.findingCode,
          affectedCrawlerId: schema.findingsAll.affectedCrawlerId,
        })
        .from(schema.findingsAll)
        .where(eq(schema.findingsAll.scanId, source.scanId))
        .limit(500)
    : [];

  let pack: FixPack;
  try {
    pack = await buildFixPack({
      currentText: source.text,
      currentLabel: source.label,
      currentStatusCode: source.statusCode,
      preset,
      paths: params.paths,
      maxPaths: params.maxPaths,
      crawlers: pinned.crawlers,
      registryVersion: pinned.registryVersionId,
      rulesetVersion: pinned.rulesetVersionId,
      findings,
      userCandidateText: params.userCandidateText,
    });
  } catch (error) {
    if (error instanceof ScenarioInputError) {
      throw new ApiError("SCENARIO_INPUT_INVALID", error.message, { reason: error.code });
    }
    throw error;
  }
  if (source.note) pack.warnings.unshift(source.note);

  const [versionRow] = await db
    .select({ v: max(schema.policyFixPacks.version) })
    .from(schema.policyFixPacks)
    .where(eq(schema.policyFixPacks.domainId, params.domain.id));
  const version = (versionRow?.v ?? 0) + 1;
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  await db.insert(schema.policyFixPacks).values({
    id,
    userId: params.userId,
    domainId: params.domain.id,
    scenarioId: null,
    sourceScanId: source.scanId,
    version,
    state: pack.state,
    preset,
    sourceHash: pack.validation.sourceHash,
    registryVersionId: pinned.registryVersionId,
    rulesetVersionId: pinned.rulesetVersionId,
    packJson: JSON.stringify(pack),
    createdAt,
  });
  await pruneFixPacks(db, params.domain.id);
  return { id, version, createdAt, pack, stale: false };
}

export async function pruneFixPacks(
  db: Database,
  domainId: string,
  keep = FIX_PACKS_RETAINED_PER_DOMAIN,
) {
  const rows = await db
    .select({ id: schema.policyFixPacks.id })
    .from(schema.policyFixPacks)
    .where(eq(schema.policyFixPacks.domainId, domainId))
    .orderBy(desc(schema.policyFixPacks.version));
  const doomed = rows.slice(keep).map((row) => row.id);
  if (doomed.length === 0) return 0;
  await db.delete(schema.policyFixPacks).where(inArray(schema.policyFixPacks.id, doomed));
  return doomed.length;
}

/**
 * Lists a domain's Fix Packs with staleness: a pack is stale when the
 * domain's latest observed robots.txt hash differs from the one it was
 * planned against (the pack is never silently re-planned).
 */
export async function listFixPacks(db: Database, userId: string, domain: DomainRowLike) {
  const rows = await db
    .select()
    .from(schema.policyFixPacks)
    .where(
      and(eq(schema.policyFixPacks.domainId, domain.id), eq(schema.policyFixPacks.userId, userId)),
    )
    .orderBy(desc(schema.policyFixPacks.version))
    .limit(FIX_PACKS_RETAINED_PER_DOMAIN);
  const source = await loadDomainSource(db, domain);
  return rows.map((row) => {
    const pack = JSON.parse(row.packJson) as FixPack;
    return {
      id: row.id,
      version: row.version,
      createdAt: row.createdAt,
      state: row.state,
      preset: row.preset,
      sourceScanId: row.sourceScanId,
      stale: isFixPackStale(pack, source.hash),
      pack,
    };
  });
}
