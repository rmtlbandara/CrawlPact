import type { APIRoute } from "astro";
import { ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../../lib/env";
import { requireSession } from "../../../../lib/auth/require-session";
import { jsonErrorResponse, jsonResponse } from "../../../../lib/json-response";
import { listActiveReportShares } from "../../../../lib/sharing";

export const prerender = false;

/** GET /api/app/report-shares — the caller's private report links that still work. */
export const GET: APIRoute = async ({ request }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    return jsonResponse(ok(await listActiveReportShares(db, user.id), requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
