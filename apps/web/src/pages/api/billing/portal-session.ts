import type { APIRoute } from "astro";
import { eq } from "drizzle-orm";
import { ApiError, ok } from "@crawlpact/core";
import { createDb, schema } from "@crawlpact/database";
import { getEnv } from "../../../lib/env";
import { requireSession } from "../../../lib/auth/require-session";
import { createCustomerPortalSession, paddleErrorCode } from "../../../lib/billing/paddle-api";
import { jsonErrorResponse, jsonResponse } from "../../../lib/json-response";
import { isPaddleBillingConfigured } from "../../../lib/admin/environment";

export const prerender = false;

/**
 * POST /api/billing/portal-session — a Paddle-hosted customer portal URL
 * for managing payment methods/invoices/cancellation (SRS §10.40: "The
 * user shall be directed to Paddle's portal for supported billing
 * actions"). Calls Paddle's real API — see lib/billing/paddle-api.ts for
 * why that call is unverified in this environment.
 */
export const POST: APIRoute = async ({ request }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);

    if (!isPaddleBillingConfigured()) {
      throw new ApiError("SERVICE_UNAVAILABLE", "Billing is not available in this environment.");
    }

    const [billingCustomer] = await db
      .select()
      .from(schema.billingCustomers)
      .where(eq(schema.billingCustomers.userId, user.id))
      .limit(1);
    if (!billingCustomer) {
      throw new ApiError("NOT_FOUND", "No billing account exists yet — subscribe to a plan first.");
    }

    const env = getEnv();
    const result = await createCustomerPortalSession(
      { PADDLE_API_KEY: env.PADDLE_API_KEY, PADDLE_ENVIRONMENT: env.PADDLE_ENVIRONMENT },
      billingCustomer.paddleCustomerId,
    );

    if (!result.ok) {
      // Status + Paddle's error code only — never the body or the customer ID. 401s usually mean
      // an expired/revoked API key (RISK-060: the live key expired 2026-10-24), 403 `forbidden` a
      // key without `customer_portal_session.write`; see docs/deployment/PADDLE_LIVE_CONFIGURATION.md.
      console.error("Paddle customer portal session failed", {
        requestId,
        paddleStatus: result.status,
        paddleErrorCode: paddleErrorCode(result.message),
        paddleEnvironment: env.PADDLE_ENVIRONMENT,
      });
      throw new ApiError(
        "SERVICE_UNAVAILABLE",
        "The billing portal is temporarily unavailable. Please try again shortly.",
      );
    }

    return jsonResponse(ok({ url: result.url }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
