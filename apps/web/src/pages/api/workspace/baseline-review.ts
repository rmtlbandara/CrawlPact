import type { APIRoute } from "astro";
import { createDb } from "@crawlpact/database";
import { ApiError, baselineReviewQuerySchema, ok } from "@crawlpact/core";
import { getEnv } from "../../../lib/env";
import { requireSession } from "../../../lib/auth/require-session";
import { getPlan } from "../../../lib/plan";
import { getOwnedGroup } from "../../../lib/groups";
import { buildBaselineReviewRows, paginateBaselineReview } from "../../../lib/policy/group-review";
import { jsonErrorResponse, jsonResponse } from "../../../lib/json-response";

export const prerender = false;

/**
 * GET /api/workspace/baseline-review — grouped baseline review (SRS §41.6). Pro and Agency only,
 * enforced here from the plan catalog's `domain_groups_enabled`. Hiding it in the UI is not the
 * control. Read-only: it never approves, replaces or re-verifies a baseline or starts a scan.
 */
export const GET: APIRoute = async ({ request, url }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const plan = await getPlan(db, user.planId, user.id);
    if (!plan.domainGroupsEnabled) {
      throw new ApiError("FORBIDDEN", "Grouped baseline review is included in Pro and Agency.");
    }

    const parsed = baselineReviewQuerySchema.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) {
      throw new ApiError("VALIDATION_FAILED", "Invalid review filters.", {
        issues: parsed.error.issues,
      });
    }
    const { groupId, state, stale, page, pageSize } = parsed.data;
    if (groupId && groupId !== "ungrouped" && !(await getOwnedGroup(db, user.id, groupId))) {
      throw new ApiError("NOT_FOUND", "This group does not exist.");
    }

    const rows = await buildBaselineReviewRows(db, user.id, { groupId });
    const result = paginateBaselineReview(rows, {
      state,
      stale: stale === undefined ? undefined : stale === "true",
      page,
      pageSize,
    });
    return jsonResponse(ok(result, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
