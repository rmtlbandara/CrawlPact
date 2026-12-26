import type { APIRoute } from "astro";
import { ApiError, adminActionRequestSchema, ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../../../lib/env";
import { requireAdminAction } from "../../../../../lib/auth/require-admin";
import { replayDelivery } from "../../../../../lib/admin/deliveries";
import { jsonErrorResponse, jsonResponse } from "../../../../../lib/json-response";

export const prerender = false;

/** POST /api/admin/deliveries/:id/replay queues one stopped delivery again. */
export const POST: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  const db = createDb(getEnv().DB);
  try {
    const id = params.deliveryId;
    if (!id) throw new ApiError("VALIDATION_FAILED", "Missing delivery id.");
    const body = adminActionRequestSchema.safeParse(await request.json().catch(() => ({})));
    if (!body.success) throw new ApiError("ADMIN_REASON_REQUIRED", "A reason is required.");
    await requireAdminAction(request, db, {
      action: "delivery.replay",
      target: id,
      reason: body.data.reason,
      requestId,
    });
    if (!(await replayDelivery(db, id)))
      throw new ApiError("NOT_FOUND", "This delivery is not stopped, or it does not exist.");
    return jsonResponse(ok({ deliveryId: id }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
