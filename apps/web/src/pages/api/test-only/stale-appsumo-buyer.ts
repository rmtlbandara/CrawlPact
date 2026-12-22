import type { APIRoute } from "astro";
import { ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { requireSession } from "../../../lib/auth/require-session";
import { applyDelivery, CLAIM_COOKIE, issueClaim } from "../../../lib/billing/appsumo";
import { getEnv } from "../../../lib/env";
import { jsonErrorResponse, jsonResponse } from "../../../lib/json-response";
import { assertTestOnlyAccess } from "../../../lib/test-only";

export const prerender = false;
// Prepare a returning local QA buyer. Only the caller's session is aged.
// With ?reviewer=1 the caller stays an ordinary account with a fresh session, as an AppSumo
// reviewer would be, and receives a signed Tier 4 portal test order without a plan name.
export const POST: APIRoute = async ({ request, cookies }) => {
  const requestId = crypto.randomUUID();
  try {
    assertTestOnlyAccess(request);
    const { DB } = getEnv();
    const { session, user } = await requireSession(request, createDb(DB));
    const reviewer = new URL(request.url).searchParams.get("reviewer") === "1";
    const key = crypto.randomUUID(),
      now = Date.now();
    await applyDelivery(DB, {
      license_key: key,
      event: "activate",
      tier: reviewer ? 4 : 2,
      created_at: now,
      event_timestamp: now,
      test: true,
    });
    const proof = await issueClaim(DB, key);
    if (!reviewer)
      await DB.batch([
        DB.prepare("UPDATE users SET is_internal_test=1 WHERE id=?").bind(user.id),
        DB.prepare("UPDATE sessions SET last_authenticated_at=? WHERE id=?").bind(
          new Date(now - 360000).toISOString(),
          session.id,
        ),
      ]);
    cookies.set(CLAIM_COOKIE, proof, {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      path: "/app/appsumo",
      maxAge: 900,
    });
    return jsonResponse(ok({ prepared: true }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
