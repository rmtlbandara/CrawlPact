import type { APIRoute } from "astro";
import { eq } from "drizzle-orm";
import { ApiError, ok } from "@crawlpact/core";
import { createDb, schema } from "@crawlpact/database";
import { getEnv } from "../../../lib/env";
import { assertTestOnlyAccess } from "../../../lib/test-only";
import { jsonErrorResponse, jsonResponse } from "../../../lib/json-response";

export const prerender = false;

/**
 * e2e-only (Phase 3, activation continuity): pushes an audit continuation's `expires_at` into the
 * past, so a real browser can be taken through the "abandoned sign-up, came back later" journey
 * without waiting out the real 60-minute TTL. Only the *expiry* is touched — the record, its scan
 * and its single-use state are exactly as production would have them once the TTL elapses.
 *
 * Not user-scoped (an anonymous visitor holds the link before any account exists), so it needs
 * nothing beyond the shared `api/test-only` gate: `INTERNAL_ONLY` in route-ownership.ts, and
 * `assertTestOnlyAccess` refuses it everywhere except a local environment with the fixed
 * fixture secret.
 */
export const POST: APIRoute = async ({ request }) => {
  const requestId = crypto.randomUUID();
  try {
    assertTestOnlyAccess(request);
    const body = (await request.json().catch(() => null)) as { continuationId?: string } | null;
    const continuationId = body?.continuationId;
    if (!continuationId || continuationId.length === 0 || continuationId.length > 128) {
      throw new ApiError("VALIDATION_FAILED", "continuationId is required.");
    }

    const db = createDb(getEnv().DB);
    const updated = await db
      .update(schema.auditContinuations)
      .set({ expiresAt: new Date(Date.now() - 60_000).toISOString() })
      .where(eq(schema.auditContinuations.id, continuationId))
      .returning({ id: schema.auditContinuations.id });
    if (updated.length === 0) throw new ApiError("NOT_FOUND", "No such continuation.");

    return jsonResponse(ok({ expired: true }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
