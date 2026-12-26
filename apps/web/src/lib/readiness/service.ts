import { and, desc, eq } from "drizzle-orm";
import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import {
  READINESS_MODEL_VERSION,
  assessReadiness,
  choosePages,
  classifyPage,
  extractPageSignals,
} from "@crawlpact/readiness";
import type {
  FetchOutcome,
  PageObservation,
  PlatformId,
  ReadinessAssessment,
  SiteIntent,
} from "@crawlpact/readiness";
import { fetchPageSample } from "@crawlpact/scanner";
import type { SafeFetchResult } from "@crawlpact/scanner";
import type { ActiveRegistry } from "../registry-data";
import { robotsTxtAvailability } from "../run-audit";
import type { AuditResult } from "../run-audit";
import { getBlockedTargetPatterns } from "../blocked-targets";
import { packJson, unpackJson } from "../packed";
import { sha256Hex } from "../persist-scan";
import { getBoolConfig } from "../runtime-config";
import { notifyPagesAtRisk } from "./performance";
import { enqueueEvent } from "./events";

export const UNDECLARED: SiteIntent = { search: "undeclared", training: "undeclared" };
export type DomainProfile = {
  intent: SiteIntent;
  importantUrls: string[];
  platform: string | null;
};

export async function getDomainProfile(db: Database, domainId: string): Promise<DomainProfile> {
  const [row] = await db
    .select()
    .from(schema.domainProfiles)
    .where(eq(schema.domainProfiles.domainId, domainId))
    .limit(1);
  return row
    ? {
        intent: { search: row.searchIntent, training: row.trainingIntent },
        importantUrls: JSON.parse(row.importantUrls) as string[],
        platform: row.platform,
      }
    : { intent: UNDECLARED, importantUrls: [], platform: null };
}

function outcomeOf(result: SafeFetchResult | null): FetchOutcome {
  if (!result) return { kind: "not_attempted", reason: "time limit" };
  if (!result.ok) return { kind: "error", category: result.errorCategory };
  return {
    kind: "response",
    status: result.statusCode,
    finalUrl: result.finalUrl,
    redirects: result.redirectCount,
    contentType: result.contentType,
  };
}

function observe(
  url: string,
  source: PageObservation["source"],
  result: SafeFetchResult | null,
): PageObservation {
  const readable = result?.ok && result.statusCode >= 200 && result.statusCode < 300;
  return {
    url,
    kind: source === "homepage" ? "homepage" : classifyPage(url),
    source,
    fetch: outcomeOf(result),
    signals: readable
      ? extractPageSignals(result.body, result.headers["x-robots-tag"] ?? null)
      : null,
  };
}

const bareHost = (origin: string) => new URL(origin).hostname.replace(/^www\./, "");

export type SampleOptions = {
  intent: SiteIntent;
  importantUrls: readonly string[];
  /** Most pages to fetch besides the homepage. */
  pageLimit: number;
  totalTimeoutMs?: number;
  blocklist: string[];
};

/** Turns a finished audit into a readiness assessment. Reuses the audit's own responses and adds
 * only the page sample, which goes through the scanner like every other request. */
export async function assessAudit(
  audit: AuditResult,
  registry: ActiveRegistry,
  options: SampleOptions,
): Promise<ReadinessAssessment> {
  const { robotsTxt, sitemap, homepage } = audit.scanSignals;
  // A site that answers on www is sampled there; another domain is never followed.
  const landed = homepage.fetch?.ok ? new URL(homepage.fetch.finalUrl).origin : null;
  const origin =
    landed && bareHost(landed) === bareHost(audit.canonicalOrigin) ? landed : audit.canonicalOrigin;
  const home = observe(`${origin}/`, "homepage", homepage.fetch);

  const { chosen, skipped } = choosePages({
    origin,
    nominated: options.importantUrls.map((url) => {
      try {
        const u = new URL(url, `${origin}/`);
        return bareHost(u.origin) === bareHost(origin) ? `${origin}${u.pathname}${u.search}` : url;
      } catch {
        return url;
      }
    }),
    sitemapUrls: sitemap.parsed && !sitemap.parsed.isIndex ? sitemap.parsed.sampledUrls : [],
    internalLinks: home.signals?.links ?? [],
    limit: options.pageLimit,
  });
  const sampled = await fetchPageSample(
    chosen.map((c) => c.url),
    { blocklist: options.blocklist, totalTimeoutMs: options.totalTimeoutMs },
  );

  const availability = robotsTxtAvailability(robotsTxt.fetch);
  const sitemapFetch = sitemap.fetch;
  return assessReadiness({
    origin,
    observedAt: new Date().toISOString(),
    robots: {
      availability,
      status: robotsTxt.fetch?.ok ? robotsTxt.fetch.statusCode : null,
      text: availability === "found" && robotsTxt.fetch?.ok ? robotsTxt.fetch.body : null,
    },
    crawlers: registry.crawlers
      .filter((c) => c.lifecycleStatus === "active")
      .map((c) => ({
        token: c.userAgentToken,
        name: c.name,
        operator: c.operatorName,
        purpose: c.purpose,
      })),
    pages: [home, ...sampled.map((p, i) => observe(p.url, chosen[i]!.source, p.result))],
    skipped,
    sitemap: {
      declared: robotsTxt.parsed?.sitemaps.some((s) => s.valid) ?? false,
      outcome: !sitemapFetch
        ? "not_attempted"
        : !sitemapFetch.ok
          ? "failed"
          : sitemapFetch.statusCode >= 200 && sitemapFetch.statusCode < 300
            ? "found"
            : "non_2xx",
      valid: sitemap.parsed?.looksLikeSitemap ?? null,
    },
    intent: options.intent,
    versions: { registry: registry.registryVersionId, ruleset: registry.rulesetVersionId },
  });
}

/** Stores an assessment once per distinct content and returns its key. */
/** The hash is of the plain text, so equal results share one row. */
export async function readinessBlob(assessment: ReadinessAssessment) {
  const json = JSON.stringify(assessment);
  return {
    hash: await sha256Hex(json),
    json: await packJson(json),
    byteLength: new TextEncoder().encode(json).length,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Adds a readiness assessment to a scan that is already saved. The policy scan is the primary
 * result, so nothing that goes wrong here may fail it: the scan simply has no readiness record.
 */
export async function recordReadiness(
  db: Database,
  params: {
    scanId: string;
    domainId: string | null;
    audit: AuditResult;
    registry: ActiveRegistry;
    pageLimit: number;
    totalTimeoutMs?: number;
  },
): Promise<ReadinessAssessment | null> {
  try {
    if (!(await getBoolConfig(db, "feature_readiness_enabled", true))) return null;
    if (params.audit.status === "target_unavailable") return null;
    const profile = params.domainId
      ? await getDomainProfile(db, params.domainId)
      : { intent: UNDECLARED, importantUrls: [], platform: null };
    const assessment = await assessAudit(params.audit, params.registry, {
      intent: profile.intent,
      importantUrls: profile.importantUrls,
      pageLimit: params.pageLimit,
      totalTimeoutMs: params.totalTimeoutMs,
      blocklist: await getBlockedTargetPatterns(db),
    });
    const blob = await readinessBlob(assessment);
    await db.batch([
      db.insert(schema.readinessBlobs).values(blob).onConflictDoNothing(),
      db
        .insert(schema.readinessAssessments)
        .values({
          scanId: params.scanId,
          blobHash: blob.hash,
          modelVersion: READINESS_MODEL_VERSION,
          score: assessment.score.state === "scored" ? assessment.score.value : null,
          coveragePercent: assessment.score.coveragePercent,
          observedAt: blob.createdAt,
        })
        .onConflictDoNothing(),
    ]);
    if (params.domainId)
      await afterScan(db, params.domainId, { ...params, at: blob.createdAt, assessment });
    return assessment;
  } catch (error) {
    console.error("Readiness assessment failed", { scanId: params.scanId, error });
    return null;
  }
}

/** Starts issue tracking when an anonymous scan becomes a saved site's first scan. */
export async function adoptReadiness(
  db: Database,
  domainId: string,
  scanId: string,
): Promise<void> {
  try {
    const stored = await readinessForScan(db, scanId);
    if (stored) await updateIssues(db, domainId, stored.assessment, stored.observedAt);
  } catch (error) {
    console.error("Readiness issue adoption failed", { domainId, scanId, error });
  }
}

/** Issue states first, then the notices that depend on them. */
async function afterScan(
  db: Database,
  domainId: string,
  { scanId, at, assessment }: { scanId: string; at: string; assessment: ReadinessAssessment },
): Promise<void> {
  const { opened, resolved, first } = await updateIssues(db, domainId, assessment, at);
  const [domain] = await db
    .select()
    .from(schema.domains)
    .where(eq(schema.domains.id, domainId))
    .limit(1);
  if (!domain) return;
  // A site's first scan is its starting point, not a change.
  if (!first && opened + resolved > 0)
    await enqueueEvent(db, domain.ownerUserId, "readiness_issue", `readiness:${scanId}`, {
      site: domain.displayName,
      summary: `${opened} new and ${resolved} resolved readiness issue(s).`,
      path: `/app/domains/${domain.id}/readiness/`,
    });
  await notifyPagesAtRisk(db, domain);
}

/** Issue episodes. Missing evidence keeps an issue open as inconclusive; only a pass resolves it,
 * and a later failure starts a new episode. */
async function updateIssues(
  db: Database,
  domainId: string,
  assessment: ReadinessAssessment,
  at: string,
): Promise<{ opened: number; resolved: number; first: boolean }> {
  const rows = await db
    .select()
    .from(schema.readinessIssues)
    .where(eq(schema.readinessIssues.domainId, domainId));
  const t = schema.readinessIssues;
  const change = {
    opened: 0,
    resolved: 0,
    first: (await readinessHistory(db, domainId, 2)).length < 2,
  };
  for (const check of assessment.checks) {
    const latest = rows
      .filter((r) => r.checkId === check.id)
      .sort((a, b) => b.episode - a.episode)[0];
    const isOpen = latest && latest.state !== "resolved";
    const failing = check.outcome === "fail" || check.outcome === "partial";
    const key = latest
      ? and(eq(t.domainId, domainId), eq(t.checkId, check.id), eq(t.episode, latest.episode))
      : undefined;
    if (failing && !isOpen) {
      change.opened += 1;
      await db
        .insert(t)
        .values({
          domainId,
          checkId: check.id,
          episode: (latest?.episode ?? 0) + 1,
          state: "open",
          firstSeenAt: at,
          lastSeenAt: at,
        })
        .onConflictDoNothing();
    } else if (failing) await db.update(t).set({ state: "open", lastSeenAt: at }).where(key);
    else if (isOpen && check.outcome === "unknown")
      await db.update(t).set({ state: "inconclusive" }).where(key);
    else if (isOpen) {
      change.resolved += 1;
      await db.update(t).set({ state: "resolved", resolvedAt: at }).where(key);
    }
  }
  return change;
}

export type StoredReadiness = {
  scanId: string;
  observedAt: string;
  assessment: ReadinessAssessment;
};

export async function readinessForScan(
  db: Database,
  scanId: string,
): Promise<StoredReadiness | null> {
  const [row] = await db
    .select({
      scanId: schema.readinessAssessments.scanId,
      observedAt: schema.readinessAssessments.observedAt,
      json: schema.readinessBlobs.json,
    })
    .from(schema.readinessAssessments)
    .innerJoin(
      schema.readinessBlobs,
      eq(schema.readinessBlobs.hash, schema.readinessAssessments.blobHash),
    )
    .where(eq(schema.readinessAssessments.scanId, scanId))
    .limit(1);
  return row
    ? {
        scanId: row.scanId,
        observedAt: row.observedAt,
        assessment: await unpackJson<ReadinessAssessment>(row.json),
      }
    : null;
}

const ofDomain = (domainId: string) => eq(schema.scans.domainId, domainId);

/** Newest first. Rows only: the caller loads a full assessment when it shows one. */
export async function readinessHistory(db: Database, domainId: string, limit = 24) {
  return db
    .select({
      scanId: schema.readinessAssessments.scanId,
      observedAt: schema.readinessAssessments.observedAt,
      score: schema.readinessAssessments.score,
      coveragePercent: schema.readinessAssessments.coveragePercent,
      modelVersion: schema.readinessAssessments.modelVersion,
    })
    .from(schema.readinessAssessments)
    .innerJoin(schema.scans, eq(schema.scans.id, schema.readinessAssessments.scanId))
    .where(ofDomain(domainId))
    .orderBy(desc(schema.readinessAssessments.observedAt))
    .limit(limit);
}

export async function latestReadiness(
  db: Database,
  domainId: string,
): Promise<StoredReadiness | null> {
  const [row] = await readinessHistory(db, domainId, 1);
  return row ? readinessForScan(db, row.scanId) : null;
}

export async function listIssues(db: Database, domainId: string) {
  return db
    .select()
    .from(schema.readinessIssues)
    .where(eq(schema.readinessIssues.domainId, domainId))
    .orderBy(desc(schema.readinessIssues.lastSeenAt));
}

/** Saves the owner's goals. More pages than the plan allows, or another site's page, is refused. */
export async function saveDomainProfile(
  db: Database,
  domain: { id: string; canonicalOrigin: string },
  limit: number,
  input: {
    search: SiteIntent["search"];
    training: SiteIntent["training"];
    importantUrls: string[];
    platform: PlatformId | null;
  },
): Promise<{ importantUrls: string[] }> {
  const urls = [
    ...new Set(
      input.importantUrls.map((raw) => {
        const url = URL.canParse(raw, `${domain.canonicalOrigin}/`)
          ? new URL(raw, `${domain.canonicalOrigin}/`)
          : null;
        if (
          !url ||
          !/^https?:$/.test(url.protocol) ||
          bareHost(url.origin) !== bareHost(domain.canonicalOrigin)
        )
          throw new ApiError(
            "VALIDATION_FAILED",
            `${raw.slice(0, 80)} is not a page on this site.`,
          );
        url.hash = "";
        return url.href;
      }),
    ),
  ];
  if (urls.length > limit)
    throw new ApiError(
      "PLAN_FEATURE_REQUIRED",
      `Your plan checks ${limit} important page${limit === 1 ? "" : "s"} on each site.`,
    );
  const row = {
    searchIntent: input.search,
    trainingIntent: input.training,
    importantUrls: JSON.stringify(urls),
    platform: input.platform,
    updatedAt: new Date().toISOString(),
  };
  await db
    .insert(schema.domainProfiles)
    .values({ domainId: domain.id, ...row })
    .onConflictDoUpdate({ target: schema.domainProfiles.domainId, set: row });
  return { importantUrls: urls };
}
