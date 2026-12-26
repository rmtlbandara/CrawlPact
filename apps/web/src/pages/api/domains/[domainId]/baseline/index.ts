import type { APIRoute } from "astro";
import { ApiError, baselineApproveRequestSchema, ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../../../lib/env";
import { requireSession } from "../../../../../lib/auth/require-session";
import { getOwnedDomain } from "../../../../../lib/domains";
import { jsonErrorResponse, jsonResponse } from "../../../../../lib/json-response";
import {
  BASELINE_APPROVAL_STATEMENT,
  approveBaseline,
  listBaselineHistory,
} from "../../../../../lib/policy/baselines";

export const prerender = false;

/** GET /api/domains/:domainId/baseline — active baseline, retained prior versions, verification history. */
export const GET: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const domain = params.domainId ? await getOwnedDomain(db, user.id, params.domainId) : null;
    if (!domain) throw new ApiError("NOT_FOUND", "This domain does not exist.");
    const history = await listBaselineHistory(db, domain.id, user.planId, user.id);
    return jsonResponse(
      ok({ ...history, approvalStatement: BASELINE_APPROVAL_STATEMENT }, requestId),
      200,
    );
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};

/**
 * POST /api/domains/:domainId/baseline — explicit approval of the owner's
 * intended policy (one active baseline per domain). CSRF-protected by
 * requireSession's same-origin check; requires the exact approval
 * statement and the active baseline id the user saw (optimistic
 * concurrency). Records intent only — CrawlPact changes nothing on the site.
 */
export const POST: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const domain = params.domainId ? await getOwnedDomain(db, user.id, params.domainId) : null;
    if (!domain) throw new ApiError("NOT_FOUND", "This domain does not exist.");
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ApiError("VALIDATION_FAILED", "Request body must be valid JSON.");
    }
    const parsed = baselineApproveRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError("BASELINE_APPROVAL_INVALID", "Check the approval details and try again.", {
        issues: parsed.error.issues.slice(0, 5),
      });
    }
    const approved = await approveBaseline(db, {
      history: getEnv().HISTORY_ARCHIVE,
      userId: user.id,
      planId: user.planId,
      domain: { id: domain.id, ownerUserId: domain.ownerUserId },
      reference: { kind: parsed.data.referenceKind, id: parsed.data.referenceId },
      paths: parsed.data.paths,
      reason: parsed.data.reason ?? null,
      confirmation: parsed.data.statement,
      expectedActiveBaselineId: parsed.data.expectedActiveBaselineId,
    });
    return jsonResponse(ok(approved, requestId), 201);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
