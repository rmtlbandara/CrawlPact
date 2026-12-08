import type { APIRoute } from "astro";
import { createDb } from "@crawlpact/database";
import { ApiError, ok } from "@crawlpact/core";
import { getEnv } from "../../../../../lib/env";
import { requireSession } from "../../../../../lib/auth/require-session";
import { revokeGroupReviewShare } from "../../../../../lib/policy/group-review";
import { jsonErrorResponse, jsonResponse } from "../../../../../lib/json-response";

export const prerender = false;

/** DELETE /api/groups/:groupId/client-shares/:shareId revokes a client link. Owner only; any plan. */
export const DELETE: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    if (!params.groupId || !params.shareId) {
      throw new ApiError("VALIDATION_FAILED", "Missing id.");
    }
    const revoked = await revokeGroupReviewShare(db, user.id, params.groupId, params.shareId);
    if (!revoked)
      throw new ApiError("NOT_FOUND", "This link does not exist or is already revoked.");
    return jsonResponse(ok({ revoked: true }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
