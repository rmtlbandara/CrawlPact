import type { APIRoute } from "astro";
import { ApiError, ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../../lib/env";
import { requireSession } from "../../../../lib/auth/require-session";
import { jsonErrorResponse, jsonResponse } from "../../../../lib/json-response";
import { revokeScenarioShare } from "../../../../lib/policy/scenarios";

export const prerender = false;

/** DELETE /api/app/scenario-shares/:shareId — revokes a share link immediately. */
export const DELETE: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const revoked = params.shareId ? await revokeScenarioShare(db, user.id, params.shareId) : false;
    if (!revoked)
      throw new ApiError("NOT_FOUND", "That share link does not exist or is already revoked.");
    return jsonResponse(ok({ revoked: true }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
