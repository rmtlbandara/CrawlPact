import { ApiError } from "@crawlpact/core";
import { openIssues } from "@crawlpact/readiness";
import { getOwnedDomain } from "../../../../lib/domains";
import { runManualRescan } from "../../../../lib/manual-scan";
import { tokenRoute } from "../../../../lib/readiness/api-tokens";
import type { TokenContext } from "../../../../lib/readiness/api-tokens";
import { verifyActiveBaselineAfterScan } from "../../../../lib/policy/baselines";
import { latestReadiness, readinessForScan } from "../../../../lib/readiness/service";
import type { StoredReadiness } from "../../../../lib/readiness/service";

export const prerender = false;

async function site({ db, userId, params }: TokenContext) {
  const domain = await getOwnedDomain(db, userId, params.id!);
  if (!domain) throw new ApiError("NOT_FOUND", "This site is not in the token owner's account.");
  return domain;
}

const present = (stored: StoredReadiness | null) =>
  stored && {
    observedAt: stored.observedAt,
    modelVersion: stored.assessment.modelVersion,
    score: stored.assessment.score,
    issues: openIssues(stored.assessment).map(({ id, label, outcome, summary }) => ({
      id,
      label,
      outcome,
      summary,
    })),
    limitations: stored.assessment.limitations,
  };

/** GET /api/v1/sites/:id: the latest saved result. It never starts a scan. */
export const GET = tokenRoute("read", async (ctx) => {
  const domain = await site(ctx);
  return {
    id: domain.id,
    name: domain.displayName,
    origin: domain.canonicalOrigin,
    policyScore: domain.currentScore,
    readiness: present(await latestReadiness(ctx.db, domain.id)),
  };
});

/** POST /api/v1/sites/:id: scans now, within the plan's normal manual scan allowance. */
export const POST = tokenRoute("scan", async (ctx) => {
  const domain = await site(ctx);
  const result = await runManualRescan(ctx.db, ctx.userId, ctx.plan.id, domain);
  // A token scan compares with the approved baseline, exactly like a scan from the app.
  await verifyActiveBaselineAfterScan(ctx.db, {
    domainId: domain.id,
    userId: ctx.userId,
    planId: ctx.plan.id,
    trigger: "manual",
    outcome: result,
  }).catch((error) => console.error("Baseline comparison after token scan failed", { error }));
  return {
    scanId: result.scanId,
    status: result.status,
    readiness: present(await readinessForScan(ctx.db, result.scanId)),
  };
});
