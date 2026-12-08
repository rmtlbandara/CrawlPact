import type { APIRoute } from "astro";
import { ApiError, ok, scenarioShareCreateSchema } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../../../lib/env";
import { requireSession } from "../../../../../lib/auth/require-session";
import { jsonErrorResponse, jsonResponse } from "../../../../../lib/json-response";
import { createScenarioShare } from "../../../../../lib/policy/scenarios";

export const prerender = false;

/**
 * POST /api/app/scenarios/:id/shares — opt-in, time-limited (1–30 days)
 * read-only share link. The raw token is returned exactly once; only its
 * SHA-256 hash is stored. Shared pages are noindex and no-store.
 */
export const POST: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ApiError("VALIDATION_FAILED", "Request body must be valid JSON.");
    }
    const parsed = scenarioShareCreateSchema.safeParse(body);
    if (!parsed.success)
      throw new ApiError("VALIDATION_FAILED", "Choose a share lifetime of 1 to 30 days.");
    if (!params.scenarioId) throw new ApiError("NOT_FOUND", "That scenario does not exist.");
    const share = await createScenarioShare(db, user.id, params.scenarioId, parsed.data.days);
    const url = new URL(`/shared/scenario/${share.token}`, getEnv().PUBLIC_SITE_URL).toString();
    return jsonResponse(ok({ ...share, url }, requestId), 201);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
