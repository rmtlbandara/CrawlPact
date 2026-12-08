import type { APIRoute } from "astro";
import { ApiError, ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../../../lib/env";
import { requireSession } from "../../../../../lib/auth/require-session";
import { jsonErrorResponse, jsonResponse } from "../../../../../lib/json-response";
import {
  deleteScenario,
  getOwnedScenario,
  listScenarioShares,
  presentScenario,
  replaySavedScenario,
} from "../../../../../lib/policy/scenarios";
import { trackEvent } from "../../../../../lib/analytics";

export const prerender = false;

/**
 * GET /api/app/scenarios/:id — opens a saved scenario. The result is
 * re-derived offline under the scenario's own pinned registry release and
 * ruleset (so it never silently changes meaning) and is never charged.
 */
export const GET: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const row = params.scenarioId ? await getOwnedScenario(db, user.id, params.scenarioId) : null;
    if (!row) throw new ApiError("NOT_FOUND", "That scenario does not exist.");
    const { result, pinned } = await replaySavedScenario(db, row);
    const shares = await listScenarioShares(db, user.id, row.id);
    await trackEvent(db, "scenario_opened", {
      userId: user.id,
      properties: { surface: "app", preset: row.preset },
    });
    return jsonResponse(
      ok(
        {
          scenario: {
            id: row.id,
            name: row.name,
            domainId: row.domainId,
            sourceKind: row.sourceKind,
            sourceScanId: row.sourceScanId,
            currentText: row.currentText,
            candidateText: row.candidateText,
            candidateHeader: row.candidateHeader,
            createdAt: row.createdAt,
          },
          result: presentScenario(result, pinned),
          shares,
        },
        requestId,
      ),
      200,
    );
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};

/** DELETE /api/app/scenarios/:id — deletes the scenario and (by cascade) its shares. */
export const DELETE: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const deleted = params.scenarioId
      ? await deleteScenario(db, user.id, params.scenarioId)
      : false;
    if (!deleted) throw new ApiError("NOT_FOUND", "That scenario does not exist.");
    return jsonResponse(ok({ deleted: true }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
