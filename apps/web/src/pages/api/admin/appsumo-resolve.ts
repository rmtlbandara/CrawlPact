import type { APIRoute } from "astro";
import { ApiError, ok, appsumoResolutionSchema } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../lib/env";
import { requireAdminAction, requireAdminSession } from "../../../lib/auth/require-admin";
import { resolveReceipt, type HeldReceipt } from "../../../lib/billing/appsumo";
import { jsonErrorResponse, jsonResponse } from "../../../lib/json-response";

export const prerender = false;
export const POST: APIRoute = async ({ request }) => {
  const requestId = crypto.randomUUID();
  try {
    const env = getEnv(),
      db = createDb(env.DB);
    await requireAdminSession(request, db, { role: "super_admin" });
    const parsed = appsumoResolutionSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success)
      throw new ApiError(
        "VALIDATION_FAILED",
        "Enter a receipt and verified support case reference.",
      );
    const input = parsed.data;
    const receipt = await env.DB.prepare(
      "SELECT * FROM appsumo_receipts WHERE id=? AND hold_reason IS NOT NULL AND resolved_at IS NULL",
    )
      .bind(input.receiptId)
      .first<HeldReceipt>();
    if (!receipt) throw new ApiError("NOT_FOUND", "No open receipt.");
    await requireAdminAction(request, db, {
      role: "super_admin",
      action: "appsumo." + input.action,
      target: receipt.id,
      reason: input.caseReference,
      requestId,
      previousState: { hold: receipt.hold_reason, rawTier: receipt.raw_tier },
      newState: { requested: input.action, verifiedTier: input.verifiedTier ?? null },
    });
    const resolved = await resolveReceipt(
      env.DB,
      receipt,
      env.APPSUMO_PLAN_NAMES,
      input.action,
      requestId,
      input.verifiedTier,
    );
    if (!resolved)
      throw new ApiError(
        "VALIDATION_FAILED",
        "Receipt no longer current or verified mapping unavailable.",
      );
    return jsonResponse(ok({ resolved }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
