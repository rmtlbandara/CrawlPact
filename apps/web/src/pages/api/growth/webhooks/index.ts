import { signedIn, readBody, requirePlan } from "../../../../lib/api-route";
import { trackEvent } from "../../../../lib/analytics";
import {
  WEBHOOK_GUARD_LEVEL,
  createWebhook,
  webhookSchema,
} from "../../../../lib/readiness/webhooks";

export const prerender = false;

export const POST = signedIn(async ({ db, user, plan, request }) => {
  requirePlan(plan.guardLevel >= WEBHOOK_GUARD_LEVEL, "Webhooks need the Agency plan.");
  const input = await readBody(request, webhookSchema);
  const created = await createWebhook(db, user.id, input);
  await trackEvent(db, "integration_connected", {
    userId: user.id,
    properties: { kind: input.format },
  });
  return created;
}, 201);
