import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { openRoute, readBody } from "../../../lib/api-route";
import { trackEvent } from "../../../lib/analytics";
import { getPlanForUser } from "../../../lib/plan";
import { livePage } from "../../../lib/readiness/prospect-pages";
import { createProspect, shareProspect } from "../../../lib/readiness/prospects";

export const prerender = false;

const body = z.object({
  slug: z.string().max(40),
  kind: z.enum(["hosted", "widget"]),
  target: z.string().trim().min(3).max(300),
  idempotencyKey: z.string().min(8).max(80),
});

/** POST: one visitor check on a customer's hosted page or widget. It uses that customer's monthly
 * prospect allowance, and the visitor gets the result without giving any contact details. */
export const POST = openRoute(
  { scope: "public_check", perDay: 5 },
  async ({ db, request, charge }) => {
    const input = await readBody(request, body);
    const live = await livePage(db, input.slug, input.kind, (id) => getPlanForUser(db, id));
    if (!live) throw new ApiError("NOT_FOUND", "This check is no longer available.");
    const { page, plan } = live;
    const refund = await charge();
    let created: { id: string; replayed: boolean };
    try {
      created = await createProspect(db, {
        userId: page.userId,
        limit: plan.prospectAuditsPerMonth,
        target: input.target,
        idempotencyKey: `${page.id}:${input.idempotencyKey}`,
        page,
      });
    } catch (error) {
      // A site we could not read still used the network, so it counts. Any other refusal does not.
      if (error instanceof ApiError && error.code !== "EVIDENCE_UNAVAILABLE") await refund();
      // A visitor is not told about the owner's plan.
      if (error instanceof ApiError && error.code === "FEATURE_QUOTA_EXCEEDED")
        throw new ApiError("SERVICE_UNAVAILABLE", "This check is not available right now.");
      throw error;
    }
    if (created.replayed) await refund();
    else
      await trackEvent(db, "prospect_audit_created", {
        userId: page.userId,
        properties: { surface: input.kind },
      });
    const share = await shareProspect(db, page.userId, created.id);
    return { path: `/shared/prospect/${share!.token}/`, token: share!.token };
  },
);
