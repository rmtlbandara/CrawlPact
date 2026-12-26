import type { APIRoute } from "astro";
import { ApiError, fail, ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../../lib/env";
import { jsonErrorResponse, jsonResponse } from "../../../../lib/json-response";
import { getScanReport } from "../../../../lib/get-scan-report";

export const prerender = false;

/** GET /api/audit/:auditId/report — full report (SRS §23). */
export const GET: APIRoute = async ({ params }) => {
  const requestId = crypto.randomUUID();
  const auditId = params.auditId;

  if (!auditId) {
    return jsonResponse(
      fail(new ApiError("VALIDATION_FAILED", "Missing audit id."), requestId),
      400,
    );
  }

  const db = createDb(getEnv().DB);
  let report;
  try {
    report = await getScanReport(db, auditId, getEnv().HISTORY_ARCHIVE);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }

  if (!report) {
    return jsonResponse(
      fail(new ApiError("AUDIT_NOT_FOUND", "This audit does not exist."), requestId),
      404,
    );
  }

  return jsonResponse(ok(report, requestId), 200);
};
