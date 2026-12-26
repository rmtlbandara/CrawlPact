import type { APIRoute } from "astro";
import { ApiError, appScenarioEvaluateRequestSchema, ok } from "@crawlpact/core";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { eq } from "drizzle-orm";
import { getEnv } from "../../../../lib/env";
import { requireSession } from "../../../../lib/auth/require-session";
import { getOwnedDomain } from "../../../../lib/domains";
import { getPlan } from "../../../../lib/plan";
import { trackEvent } from "../../../../lib/analytics";
import { jsonErrorResponse, jsonResponse } from "../../../../lib/json-response";
import {
  assertFeatureEnabled,
  countUsage,
  finalizeEvaluation,
  nextUtcPeriodStart,
  parseIdempotencyKey,
  releaseEvaluation,
  reserveEvaluation,
} from "../../../../lib/policy/quota";
import {
  countSavedScenarios,
  listScenarios,
  loadActivePinnedRegistry,
  loadRetainedRobots,
  presentScenario,
  runScenario,
  saveScenario,
  scenarioPayloadHash,
} from "../../../../lib/policy/scenarios";
import { currentFromRetained } from "../../../../lib/policy/fix-packs";
import { ILLUSTRATION_CURRENT } from "../../../../lib/policy/illustration";
import type { AppScenarioEvaluateRequest } from "@crawlpact/core";

export const prerender = false;

/** GET /api/app/scenarios?domainId= — saved scenarios plus this month's usage. */
export const GET: APIRoute = async ({ request, url }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const plan = await getPlan(db, user.planId, user.id);
    const domainId = url.searchParams.get("domainId");
    if (domainId && !(await getOwnedDomain(db, user.id, domainId))) {
      throw new ApiError("NOT_FOUND", "This domain does not exist.");
    }
    const [scenarios, used, saved] = await Promise.all([
      listScenarios(db, user.id, domainId),
      countUsage(db, user.id),
      countSavedScenarios(db, user.id),
    ]);
    return jsonResponse(
      ok(
        {
          scenarios,
          usage: {
            evaluationsUsed: used,
            evaluationsLimit: plan.scenarioEvaluationsPerMonth,
            resetsAt: nextUtcPeriodStart(),
            saved,
            savedLimit: plan.savedScenariosLimit,
            pathsPerRun: plan.scenarioPathsPerRun,
          },
        },
        requestId,
      ),
      200,
    );
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};

async function resolveCurrent(db: Database, userId: string, input: AppScenarioEvaluateRequest) {
  if (input.currentSource === "illustration") {
    return {
      text: ILLUSTRATION_CURRENT,
      label: "user_supplied" as const,
      statusCode: null,
      scanId: null,
      note: null,
    };
  }
  if (input.currentSource === "none") {
    return { text: null, label: "missing" as const, statusCode: null, scanId: null, note: null };
  }
  if (input.currentSource === "pasted") {
    return {
      text: input.currentText,
      label: "user_supplied" as const,
      statusCode: null,
      scanId: null,
      note: null,
    };
  }
  // scan_snapshot: a retained observation of a domain this account owns.
  if (!input.domainId || !input.scanId) {
    throw new ApiError("SCENARIO_INPUT_INVALID", "Choose a saved domain scan to start from.");
  }
  const domain = await getOwnedDomain(db, userId, input.domainId);
  if (!domain) throw new ApiError("NOT_FOUND", "This domain does not exist.");
  const [scan] = await db
    .select({ id: schema.scans.id, domainId: schema.scans.domainId })
    .from(schema.scans)
    .where(eq(schema.scans.id, input.scanId))
    .limit(1);
  if (!scan || scan.domainId !== domain.id)
    throw new ApiError("NOT_FOUND", "That scan does not exist.");
  const retained = await loadRetainedRobots(db, scan.id, getEnv().HISTORY_ARCHIVE);
  if (!retained.usable) {
    return {
      text: null,
      label: "unknown" as const,
      statusCode: retained.statusCode,
      scanId: scan.id,
      note: `The current policy is unknown: ${retained.reason}`,
    };
  }
  const current = currentFromRetained(scan.id, retained);
  return { ...current, scanId: scan.id };
}

/**
 * POST /api/app/scenarios — an authenticated Scenario Lab evaluation,
 * metered per account per UTC calendar month (reserve → evaluate →
 * finalize; released on failure). Requires an Idempotency-Key: a retry
 * with the same key and payload is never charged twice. Optionally saves
 * the result (saved-scenario limit checked before anything is charged).
 * Offline: never fetches the site or starts a scan.
 */
export const POST: APIRoute = async ({ request }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    await assertFeatureEnabled(db, "feature_scenario_lab_enabled");
    const idempotencyKey = parseIdempotencyKey(request);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ApiError("VALIDATION_FAILED", "Request body must be valid JSON.");
    }
    const parsed = appScenarioEvaluateRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError("SCENARIO_INPUT_INVALID", "Check the policy text, header and paths.", {
        issues: parsed.error.issues.slice(0, 5),
      });
    }
    const input = parsed.data;
    const plan = await getPlan(db, user.planId, user.id);
    if (input.domainId && !(await getOwnedDomain(db, user.id, input.domainId))) {
      throw new ApiError("NOT_FOUND", "This domain does not exist.");
    }
    if (input.save) {
      const saved = await countSavedScenarios(db, user.id);
      if (saved >= plan.savedScenariosLimit) {
        throw new ApiError(
          "SCENARIO_LIMIT_REACHED",
          `Your plan keeps up to ${plan.savedScenariosLimit} saved scenario${plan.savedScenariosLimit === 1 ? "" : "s"}. Delete one to save another, or run without saving.`,
          { limit: plan.savedScenariosLimit, saved },
        );
      }
    }

    const pinned = await loadActivePinnedRegistry(db);
    if (!pinned)
      throw new ApiError(
        "SERVICE_UNAVAILABLE",
        "No active crawler registry release is configured.",
      );
    const current = await resolveCurrent(db, user.id, input);
    const request_ = {
      preset: input.preset,
      currentText: current.text,
      currentSource:
        input.currentSource === "scan_snapshot" ? ("pasted" as const) : input.currentSource,
      candidateText: input.candidateText,
      candidateHeader: input.candidateHeader ?? null,
      paths: input.paths,
    };
    const payloadHash = await scenarioPayloadHash({
      ...request_,
      currentSource: input.currentSource,
      scanId: input.scanId ?? null,
      domainId: input.domainId ?? null,
      save: input.save?.name ?? null,
    });

    const reservation = await reserveEvaluation(db, {
      userId: user.id,
      idempotencyKey,
      payloadHash,
      limit: plan.scenarioEvaluationsPerMonth,
      kind: "evaluation",
    });

    let result;
    try {
      result = await runScenario(
        pinned,
        request_,
        { text: current.text, label: current.label, statusCode: current.statusCode },
        plan.scenarioPathsPerRun,
      );
      if (current.note) result.warnings.unshift(current.note);
    } catch (error) {
      if (reservation.kind === "reserved") await releaseEvaluation(db, reservation.usageId);
      throw error;
    }

    let saved: { id: string; createdAt: string } | null = null;
    if (reservation.kind === "reserved") {
      if (input.save) {
        try {
          saved = await saveScenario(db, {
            userId: user.id,
            limit: plan.savedScenariosLimit,
            domainId: input.domainId ?? null,
            name: input.save.name,
            sourceKind:
              input.currentSource === "scan_snapshot"
                ? "scan_snapshot"
                : input.currentSource === "illustration"
                  ? "illustration"
                  : "pasted",
            sourceScanId: current.scanId,
            request: request_,
            currentText: current.text,
            result,
          });
        } catch (error) {
          await releaseEvaluation(db, reservation.usageId);
          throw error;
        }
        await trackEvent(db, "scenario_saved", {
          userId: user.id,
          properties: { plan: plan.id, preset: input.preset },
        });
      }
      await finalizeEvaluation(db, reservation.usageId);
      await trackEvent(db, "scenario_executed", {
        userId: user.id,
        properties: {
          surface: "app",
          plan: plan.id,
          preset: input.preset,
          source: input.currentSource,
        },
      });
    }

    return jsonResponse(
      ok(
        {
          result: presentScenario(result, pinned),
          saved,
          replayed: reservation.kind === "replay",
          usage: {
            evaluationsUsed: await countUsage(db, user.id),
            evaluationsLimit: plan.scenarioEvaluationsPerMonth,
            resetsAt: nextUtcPeriodStart(),
          },
        },
        requestId,
      ),
      200,
    );
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
