import { ApiError } from "@crawlpact/core";
import { issueChanges, openIssues } from "@crawlpact/readiness";
import { getOwnedDomain } from "../../../../lib/domains";
import { requirePlan } from "../../../../lib/api-route";
import { runManualRescan } from "../../../../lib/manual-scan";
import { CI_GUARD_LEVEL, CI_PLAN_MESSAGE, tokenRoute } from "../../../../lib/readiness/api-tokens";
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
    issues: openIssues(stored.assessment).map(({ id, label, outcome, blocker, summary }) => ({
      id,
      label,
      outcome,
      blocker,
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

/** POST /api/v1/sites/:id: scans now, within the plan's normal manual scan allowance, and says what
 * changed since the scan before it. */
export const POST = tokenRoute("scan", async (ctx) => {
  requirePlan(ctx.plan.guardLevel >= CI_GUARD_LEVEL, CI_PLAN_MESSAGE);
  const domain = await site(ctx);
  const before = await latestReadiness(ctx.db, domain.id);
  const result = await runManualRescan(ctx.db, ctx.userId, ctx.planId, domain);
  // A token scan compares with the approved baseline, exactly like a scan from the app.
  await verifyActiveBaselineAfterScan(ctx.db, {
    domainId: domain.id,
    userId: ctx.userId,
    planId: ctx.planId,
    trigger: "manual",
    outcome: result,
  }).catch((error) => console.error("Baseline comparison after token scan failed", { error }));
  const after = await readinessForScan(ctx.db, result.scanId);
  return {
    scanId: result.scanId,
    status: result.status,
    readiness: present(after),
    // Null when there is nothing to compare. A build tool must not read that as "no change".
    changes:
      before && after
        ? issueChanges(before.assessment, after.assessment).map((c) => ({
            ...c,
            blocker: after.assessment.checks.find((x) => x.id === c.id)?.blocker ?? false,
          }))
        : null,
  };
});
