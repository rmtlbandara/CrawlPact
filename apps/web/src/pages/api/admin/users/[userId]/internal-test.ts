import type { APIRoute } from "astro";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ApiError, ok } from "@crawlpact/core";
import { createDb, schema } from "@crawlpact/database";
import { getEnv } from "../../../../../lib/env";
import { requireAdminAction, requireAdminSession } from "../../../../../lib/auth/require-admin";
import {
  internalTestEligibility,
  setInternalTestClassification,
} from "../../../../../lib/admin/users";
import { jsonErrorResponse, jsonResponse } from "../../../../../lib/json-response";

export const prerender = false;

const bodySchema = z.object({
  internalTest: z.boolean(),
  reason: z.string().trim().min(10).max(500),
});

/**
 * POST /api/admin/users/:userId/internal-test — classify (or unclassify) a dedicated QA account
 * as an internal test account, which excludes it from external-customer and commercial metrics.
 *
 * Super Admin only, step-up required, reason required, audited (all via `requireAdminAction`).
 * Classifying is refused for anything that could be a real customer or a privileged account
 * (`internalTestEligibility`); removing the classification is always allowed because it can only
 * make the metrics more inclusive. See docs/operations/INTERNAL_TEST_ACCOUNTS.md.
 */
export const POST: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  const db = createDb(getEnv().DB);
  try {
    const userId = params.userId;
    if (!userId) throw new ApiError("VALIDATION_FAILED", "Missing user id.");

    const admin = await requireAdminSession(request, db, { role: "super_admin" });

    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      throw new ApiError(
        "ADMIN_REASON_REQUIRED",
        "A classification (true or false) and a reason of at least 10 characters are required.",
      );
    }

    const [target] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);
    if (!target) throw new ApiError("NOT_FOUND", "This user does not exist.");

    if (target.isInternalTest === parsed.data.internalTest) {
      throw new ApiError(
        "VALIDATION_FAILED",
        parsed.data.internalTest
          ? "This account is already classified as an internal test account."
          : "This account is not classified as an internal test account.",
      );
    }

    if (parsed.data.internalTest) {
      const eligibility = await internalTestEligibility(db, {
        userId,
        adminUserId: admin.user.id,
      });
      if (!eligibility.eligible) throw new ApiError("ADMIN_ACTION_FORBIDDEN", eligibility.reason);
    }

    await requireAdminAction(request, db, {
      action: parsed.data.internalTest
        ? "user.classify_internal_test"
        : "user.unclassify_internal_test",
      target: userId,
      reason: parsed.data.reason,
      requestId,
      role: "super_admin",
      previousState: { isInternalTest: target.isInternalTest },
      newState: { isInternalTest: parsed.data.internalTest },
    });

    await setInternalTestClassification(db, userId, parsed.data.internalTest);
    return jsonResponse(ok({ userId, isInternalTest: parsed.data.internalTest }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
