import { ApiError } from "@crawlpact/core";
import type { PolicyPreset } from "@crawlpact/policy";
import type { Database } from "@crawlpact/database";
import { getEnv } from "./env";
import { countManualScansThisMonth, recordScanOnDomain, domainWithinLicenseLimit } from "./domains";
import type { getOwnedDomain } from "./domains";
import { getPlan } from "./plan";
import { getActiveRegistry } from "./registry-data";
import type { ActiveRegistry } from "./registry-data";
import { runAudit } from "./run-audit";
import type { AuditResult } from "./run-audit";
import { persistScan } from "./persist-scan";
import { recordReadiness } from "./readiness/service";
import { computeNextScanAt } from "./scan-scheduling";
import { trackEvent } from "./analytics";
import { getBlockedTargetPatterns } from "./blocked-targets";
import { getIntConfig } from "./runtime-config";
import { releaseScanLock, tryClaimScanLock } from "./scan-lock";
import { generateTimelineEvent } from "./domain-timeline";

type OwnedDomain = NonNullable<Awaited<ReturnType<typeof getOwnedDomain>>>;

export type ManualScanOutcome = {
  scanId: string;
  status: AuditResult["status"];
  auditResult: AuditResult;
  registry: ActiveRegistry;
};

/**
 * The one manual-rescan pipeline (SRS §25), shared by
 * `POST /api/domains/:id/scan` and Policy Baseline "Verify live"
 * (December 2026 amendment §6). Capped per domain per UTC calendar month by
 * the plan's `manualRescansPerDomainPerMonth`, serialised by the domain scan
 * lock, bounded by the safe-fetch chokepoint. There is deliberately no
 * second scan path: Verify live consumes exactly one manual rescan.
 */
export async function runManualRescan(
  db: Database,
  userId: string,
  planId: string,
  domain: OwnedDomain,
): Promise<ManualScanOutcome> {
  const plan = await getPlan(db, planId, userId);
  if (!(await domainWithinLicenseLimit(db, domain.id)))
    throw new ApiError(
      "AUDIT_QUOTA_EXCEEDED",
      "This saved domain exceeds your current plan limit.",
    );
  const checkQuota = async () => {
    const usedThisMonth = await countManualScansThisMonth(db, domain.id);
    if (usedThisMonth >= plan.manualRescansPerDomainPerMonth) {
      throw new ApiError(
        "AUDIT_QUOTA_EXCEEDED",
        `Your plan allows ${plan.manualRescansPerDomainPerMonth} manual re-scan${plan.manualRescansPerDomainPerMonth === 1 ? "" : "s"} of this domain per month.`,
      );
    }
  };
  await checkQuota();

  if (getEnv().AUDIT_ENGINE_ENABLED !== "true") {
    throw new ApiError(
      "AUDIT_ENGINE_DISABLED",
      "The audit engine is not enabled in this environment.",
    );
  }

  const registry = await getActiveRegistry(db);
  if (!registry) {
    throw new ApiError("SERVICE_UNAVAILABLE", "No active crawler registry release is configured.");
  }

  // Prevents two concurrent rescans (or a rescan racing the scheduled sweep)
  // from both running against this domain. A request that loses this claim
  // never consumes its monthly allowance. Released in `finally`.
  const claimed = await tryClaimScanLock(db, domain.id);
  if (!claimed) {
    throw new ApiError(
      "SCAN_ALREADY_RUNNING",
      "A scan is already in progress for this domain. Try again shortly.",
    );
  }

  try {
    await checkQuota();
    await trackEvent(db, "audit_started", { userId, properties: { trigger: "manual" } });
    await trackEvent(db, "domain_rescan_started", { userId });

    const blocklist = await getBlockedTargetPatterns(db);
    const totalTimeoutMs = (await getIntConfig(db, "scan_total_timeout_seconds", 30)) * 1000;
    const auditResult = await runAudit(
      domain.canonicalOrigin,
      domain.preset as PolicyPreset,
      registry.crawlers,
      registry.rulesetVersionId,
      { blocklist, totalTimeoutMs },
    );

    const scanId = crypto.randomUUID();
    await persistScan(
      db,
      {
        scanId,
        targetInput: domain.canonicalOrigin,
        preset: domain.preset,
        registryVersionId: registry.registryVersionId,
        rulesetVersionId: registry.rulesetVersionId,
        domainId: domain.id,
        triggeredBy: "manual",
        triggeredByUserId: userId,
      },
      auditResult,
    );

    // Timeline-event generation must never block the response.
    try {
      await generateTimelineEvent(db, {
        domainId: domain.id,
        previousScanId: domain.lastScanId,
        currentScanId: scanId,
      });
    } catch (error) {
      console.error("Timeline event generation failed", { domainId: domain.id, scanId, error });
    }

    await recordScanOnDomain(db, domain.id, {
      scanId,
      score: auditResult.score.state === "scored" ? auditResult.score.value : null,
      nextScanAt: computeNextScanAt(domain.monitoringFrequency),
    });

    await recordReadiness(db, {
      scanId,
      domainId: domain.id,
      audit: auditResult,
      registry,
      pageLimit: plan.importantUrlsPerDomain,
      totalTimeoutMs: 20_000,
    });

    const succeeded =
      auditResult.status === "completed" || auditResult.status === "completed_with_warnings";
    await trackEvent(db, succeeded ? "audit_completed" : "audit_failed", {
      userId,
      properties: { status: auditResult.status, trigger: "manual" },
    });
    await trackEvent(db, succeeded ? "domain_rescan_completed" : "domain_rescan_failed", {
      userId,
    });

    return { scanId, status: auditResult.status, auditResult, registry };
  } finally {
    await releaseScanLock(db, domain.id);
  }
}
