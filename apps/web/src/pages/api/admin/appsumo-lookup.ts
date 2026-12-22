import type { APIRoute } from "astro";
import { ApiError, appsumoLookupSchema, ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../lib/env";
import { digest } from "../../../lib/billing/appsumo";
import { requireAdminSession } from "../../../lib/auth/require-admin";
import { requireRecentAuthentication } from "../../../lib/auth/require-session";
import { jsonResponse, jsonErrorResponse } from "../../../lib/json-response";
export const prerender = false;
export const POST: APIRoute = async ({ request }) => {
  const requestId = crypto.randomUUID();
  try {
    const env = getEnv();
    const ctx = await requireAdminSession(request, createDb(env.DB), { role: "support_viewer" });
    requireRecentAuthentication(ctx.session);
    const input = appsumoLookupSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new ApiError("VALIDATION_FAILED", "Enter a valid license key.");
    const key =
      (input.data.test ? "qa:" : "live:") + (await digest(input.data.licenseKey.toLowerCase()));
    const license = await env.DB.prepare(
      `SELECT state,tier,event_time AS eventTime,
 (SELECT min(w.reviewer_until) FROM appsumo_licenses w WHERE w.root_hash=l.root_hash) AS reviewerUntil,
 (SELECT a.state FROM appsumo_account_licenses a JOIN appsumo_licenses leaf ON leaf.key_hash=a.key_hash
  WHERE leaf.root_hash=l.root_hash) AS effectiveState,EXISTS(SELECT 1 FROM appsumo_licenses child WHERE child.predecessor=l.key_hash) AS replaced,
 EXISTS(SELECT 1 FROM appsumo_lineage c JOIN appsumo_bound_licenses b USING(root) WHERE c.key_hash=l.key_hash) AS linked
 FROM appsumo_licenses l WHERE key_hash=?`,
    )
      .bind(key)
      .first();
    if (!license) throw new ApiError("NOT_FOUND", "No matching license.");
    const history = await env.DB.prepare(
      "SELECT id,event,created_at AS createdAt,received_at AS receivedAt,tier,raw_tier AS rawTier,plan_name AS planName,hold_reason AS holdReason,resolution_ref AS resolutionRef FROM appsumo_receipts WHERE key_hash=? ORDER BY created_at DESC LIMIT 50",
    )
      .bind(key)
      .all();
    return jsonResponse(ok({ license, events: history.results }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
