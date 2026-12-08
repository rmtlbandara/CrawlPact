import type { APIRoute } from "astro";
import { ApiError, ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { BASELINE_OUTCOME_LABELS } from "@crawlpact/policy";
import { getEnv } from "../../../../../lib/env";
import { requireSession } from "../../../../../lib/auth/require-session";
import { getOwnedDomain } from "../../../../../lib/domains";
import { runManualRescan } from "../../../../../lib/manual-scan";
import { trackEvent } from "../../../../../lib/analytics";
import { jsonErrorResponse, jsonResponse } from "../../../../../lib/json-response";
import {
  getActiveBaseline,
  verifyActiveBaselineAfterScan,
} from "../../../../../lib/policy/baselines";

export const prerender = false;

/**
 * POST /api/domains/:domainId/baseline/verify — "Verify live". Runs the
 * existing manual rescan pipeline (same safe-fetch scanner, same monthly
 * manual-rescan quota — no new fetch path, no extra allowance) and then
 * compares the fresh observation with the active baseline. A failed or
 * unusable fetch is Inconclusive, never a match or a regression.
 */
export const POST: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const domain = params.domainId ? await getOwnedDomain(db, user.id, params.domainId) : null;
    if (!domain) throw new ApiError("NOT_FOUND", "This domain does not exist.");
    const baseline = await getActiveBaseline(db, domain.id);
    if (!baseline) {
      throw new ApiError(
        "BASELINE_APPROVAL_INVALID",
        "Approve a baseline for this domain before verifying it live.",
      );
    }
    await trackEvent(db, "baseline_live_verify_requested", {
      userId: user.id,
      properties: { plan: user.planId },
    });
    const outcome = await runManualRescan(db, user.id, user.planId, domain);
    const verified = await verifyActiveBaselineAfterScan(db, {
      domainId: domain.id,
      userId: user.id,
      planId: user.planId,
      trigger: "manual",
      outcome,
    });
    return jsonResponse(
      ok(
        {
          scanId: outcome.scanId,
          scanStatus: outcome.status,
          verification: verified
            ? {
                id: verified.verification.id,
                outcome: verified.verification.outcome,
                outcomeLabel: BASELINE_OUTCOME_LABELS[verified.verification.outcome],
                details: verified.details,
              }
            : null,
        },
        requestId,
      ),
      200,
    );
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
