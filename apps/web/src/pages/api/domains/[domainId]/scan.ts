import type { APIRoute } from "astro";
import { ApiError, ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../../lib/env";
import { requireSession } from "../../../../lib/auth/require-session";
import { getOwnedDomain } from "../../../../lib/domains";
import { runManualRescan } from "../../../../lib/manual-scan";
import { verifyActiveBaselineAfterScan } from "../../../../lib/policy/baselines";
import { jsonErrorResponse, jsonResponse } from "../../../../lib/json-response";

export const prerender = false;

/**
 * POST /api/domains/:domainId/scan — manual re-scan (SRS §25). Capped per
 * domain per calendar month by the plan's `manualRescansPerDomainPerMonth`
 * — scheduled monitoring (Step 15) runs independently of this quota. The
 * pipeline itself lives in lib/manual-scan.ts, shared with Policy Baseline
 * "Verify live" so there is exactly one manual scan path.
 */
export const POST: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);

    const domainId = params.domainId;
    if (!domainId) throw new ApiError("VALIDATION_FAILED", "Missing domain id.");

    const domain = await getOwnedDomain(db, user.id, domainId);
    if (!domain) throw new ApiError("NOT_FOUND", "This domain does not exist.");

    const outcome = await runManualRescan(db, user.id, user.planId, domain);
    // Any manual rescan of a domain with an approved baseline is also a
    // comparison against it — never blocks the response on failure.
    try {
      await verifyActiveBaselineAfterScan(db, {
        domainId: domain.id,
        userId: user.id,
        planId: user.planId,
        trigger: "manual",
        outcome,
      });
    } catch (error) {
      console.error("Baseline comparison after manual scan failed", { domainId: domain.id, error });
    }
    return jsonResponse(ok({ scanId: outcome.scanId, status: outcome.status }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
