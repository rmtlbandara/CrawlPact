import type { APIRoute } from "astro";
import { ApiError, ok, scenarioEvaluateRequestSchema } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../lib/env";
import { hashIp } from "../../../lib/ip-hash";
import { getIntConfig } from "../../../lib/runtime-config";
import {
  isRateLimited,
  recordSecurityEvent,
  SCENARIO_LAB_RATE_LIMIT_SCOPE,
} from "../../../lib/auth/rate-limit";
import { trackEvent } from "../../../lib/analytics";
import { getPlan } from "../../../lib/plan";
import { jsonErrorResponse, jsonResponse } from "../../../lib/json-response";
import { assertFeatureEnabled } from "../../../lib/policy/quota";
import {
  loadActivePinnedRegistry,
  presentScenario,
  runScenario,
} from "../../../lib/policy/scenarios";
import { ILLUSTRATION_CURRENT } from "../../../lib/policy/illustration";

export const prerender = false;

/**
 * POST /api/scenario-lab/evaluate — the public, anonymous Scenario Lab
 * (December 2026 amendment §5). Offline and deterministic: it evaluates
 * the pasted text only and never fetches a URL, starts a scan or stores the
 * policy text. Anonymous use is capped per network per UTC day (default 3,
 * runtime-configurable) and nothing is saved — sign in to save results.
 */
export const POST: APIRoute = async ({ request }) => {
  const requestId = crypto.randomUUID();
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ApiError("VALIDATION_FAILED", "Request body must be valid JSON.");
    }
    const parsed = scenarioEvaluateRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError("SCENARIO_INPUT_INVALID", "Check the policy text, header and paths.", {
        issues: parsed.error.issues.slice(0, 5),
      });
    }
    const input = parsed.data;

    const db = createDb(getEnv().DB);
    await assertFeatureEnabled(db, "feature_scenario_lab_enabled");

    const pinned = await loadActivePinnedRegistry(db);
    if (!pinned)
      throw new ApiError(
        "SERVICE_UNAVAILABLE",
        "No active crawler registry release is configured.",
      );

    const ipHash = await hashIp(request);
    const dailyLimit = await getIntConfig(db, "scenario_anonymous_daily_limit", 3);
    if (ipHash) {
      const now = new Date();
      const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
      const limited = await isRateLimited(db, "rate_limit", ipHash, {
        max: dailyLimit,
        windowMs: Math.max(1, now.getTime() - midnight),
        scope: SCENARIO_LAB_RATE_LIMIT_SCOPE,
      });
      if (limited) {
        throw new ApiError(
          "RATE_LIMITED",
          `Anonymous use includes ${dailyLimit} scenario runs per day (UTC). Sign in to keep going — every plan, including Free, includes monthly scenario evaluations and saved results.`,
          { limit: dailyLimit },
        );
      }
    }

    const free = await getPlan(db, "free");
    const currentText =
      input.currentSource === "illustration"
        ? ILLUSTRATION_CURRENT
        : input.currentSource === "none"
          ? null
          : input.currentText;
    const result = await runScenario(
      pinned,
      { ...input, candidateHeader: input.candidateHeader ?? null, currentText, paths: input.paths },
      { text: currentText, label: currentText === null ? "missing" : "user_supplied" },
      free.scenarioPathsPerRun,
    );

    // Charge only completed evaluations.
    if (ipHash)
      await recordSecurityEvent(db, "rate_limit", {
        ipHash,
        target: SCENARIO_LAB_RATE_LIMIT_SCOPE,
      });
    await trackEvent(db, "scenario_executed", {
      properties: { surface: "public", preset: input.preset, source: input.currentSource },
    });
    return jsonResponse(
      ok({ result: presentScenario(result, pinned), saved: false }, requestId),
      200,
    );
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
