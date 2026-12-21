import { getPlan } from "../../../lib/plan";
import type { APIRoute } from "astro";
import { ApiError, policyExportQuerySchema } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../lib/env";
import { requireSession } from "../../../lib/auth/require-session";
import { isRateLimited, recordSecurityEvent } from "../../../lib/auth/rate-limit";
import { hashIp } from "../../../lib/ip-hash";
import { buildPolicyExport, policyExportToCsv } from "../../../lib/policy/export";
import { jsonErrorResponse } from "../../../lib/json-response";

export const prerender = false;

// Listed in NAMED_RATE_LIMIT_SCOPES so exports never count against the anonymous audit limit.
const POLICY_EXPORT_RATE_LIMIT_SCOPE = "policy_data_export";
const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

/**
 * GET /api/account/policy-export?format=json|csv. Owner self-service export of saved
 * scenarios, approved baselines (active and retained prior versions), their verifications
 * and Fix Pack metadata (closure order §5, RISK-059).
 *
 * - Available on every plan, and after a downgrade, for whatever is still retained.
 * - Never charges scenario or scan quota.
 * - The response is the file itself (an attachment, `private, no-store`, noindex).
 *   Errors use the standard JSON envelope.
 */
export const GET: APIRoute = async ({ request, url }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);

    const parsed = policyExportQuerySchema.safeParse({
      format: url.searchParams.get("format") ?? undefined,
    });
    if (!parsed.success) {
      throw new ApiError("VALIDATION_FAILED", "format must be json or csv.");
    }

    const ipHash = await hashIp(request);
    if (ipHash) {
      const limited = await isRateLimited(db, "rate_limit", ipHash, {
        max: RATE_LIMIT_MAX,
        windowMs: RATE_LIMIT_WINDOW_MS,
        scope: POLICY_EXPORT_RATE_LIMIT_SCOPE,
      });
      if (limited) throw new ApiError("RATE_LIMITED", "Too many exports — try again later.");
    }

    const now = new Date();
    const data = await buildPolicyExport(
      db,
      { id: user.id, planId: (await getPlan(db, user.planId, user.id)).id },
      now,
    );

    if (ipHash) {
      await recordSecurityEvent(db, "rate_limit", {
        ipHash,
        userId: user.id,
        target: POLICY_EXPORT_RATE_LIMIT_SCOPE,
      });
    }

    const date = now.toISOString().slice(0, 10);
    const format = parsed.data.format;
    const body = format === "csv" ? policyExportToCsv(data) : JSON.stringify(data, null, 2);
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type":
          format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="crawlpact-policy-export-${date}.${format}"`,
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
