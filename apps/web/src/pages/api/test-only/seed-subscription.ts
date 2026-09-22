import type { APIRoute } from "astro";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ApiError, ok } from "@crawlpact/core";
import { createDb, schema } from "@crawlpact/database";
import { getEnv } from "../../../lib/env";
import { assertTestOnlyAccess } from "../../../lib/test-only";
import { requireSession } from "../../../lib/auth/require-session";
import { jsonErrorResponse, jsonResponse } from "../../../lib/json-response";

export const prerender = false;

const subscriptionSchema = z.object({
  status: z.enum(["active", "trialing", "past_due", "paused", "cancelled", "expired"]),
  planId: z.enum(["free", "solo", "pro", "agency"]).default("agency"),
  billingInterval: z.enum(["month", "year"]).nullable().default("month"),
  cancelAtPeriodEnd: z.boolean().default(false),
});

const requestSchema = z.object({
  subscriptions: z.array(subscriptionSchema).min(1).max(5),
});

/**
 * e2e-only (Phase 3, Checkout & Paid Conversion Integrity): seeds one or more `subscriptions` rows
 * — with an accompanying `billing_customers` row created if the calling session doesn't have one
 * yet — for real-browser verification of the canonical-billing-state fix
 * (`lib/billing/subscription-state.ts`). Playwright journeys can otherwise only reach a *single*
 * clean subscription state through `set-plan.ts` (which only sets `users.plan_id`, never a real
 * `subscriptions` row), so there was no way to reproduce the exact live shape — two or more
 * simultaneously "active" rows for one billing customer — without this.
 */
export const POST: APIRoute = async ({ request }) => {
  const requestId = crypto.randomUUID();
  try {
    assertTestOnlyAccess(request);
    const db = createDb(getEnv().DB);
    const ctx = await requireSession(request, db);

    const body = await request.json().catch(() => {
      throw new ApiError("VALIDATION_FAILED", "Request body must be valid JSON.");
    });
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError("VALIDATION_FAILED", "Invalid seed-subscription request.", {
        issues: parsed.error.issues,
      });
    }

    const now = new Date().toISOString();
    let [billingCustomer] = await db
      .select()
      .from(schema.billingCustomers)
      .where(eq(schema.billingCustomers.userId, ctx.user.id))
      .limit(1);
    if (!billingCustomer) {
      const id = crypto.randomUUID();
      await db.insert(schema.billingCustomers).values({
        id,
        userId: ctx.user.id,
        paddleCustomerId: `ctm_e2e_${id}`,
        createdAt: now,
        updatedAt: now,
      });
      [billingCustomer] = await db
        .select()
        .from(schema.billingCustomers)
        .where(eq(schema.billingCustomers.id, id))
        .limit(1);
    }

    for (const sub of parsed.data.subscriptions) {
      const id = crypto.randomUUID();
      await db.insert(schema.subscriptions).values({
        id,
        billingCustomerId: billingCustomer!.id,
        paddleSubscriptionId: `sub_e2e_${id}`,
        planId: sub.planId,
        status: sub.status,
        currentPeriodEnd: "2027-01-01T00:00:00.000Z",
        paddlePriceId: sub.billingInterval ? `pri_e2e_${sub.planId}_${sub.billingInterval}` : null,
        billingInterval: sub.billingInterval,
        cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
        createdAt: now,
        updatedAt: now,
      });
    }

    return jsonResponse(ok({ seeded: true }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
