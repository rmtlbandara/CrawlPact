import { z } from "zod";
import { signedIn, readBody, requirePlan } from "../../../../lib/api-route";
import {
  WEBHOOK_GUARD_LEVEL,
  changeWebhook,
  sendTestEvent,
} from "../../../../lib/readiness/webhooks";

export const prerender = false;

const body = z.object({ action: z.enum(["pause", "resume", "rotate", "delete", "test"]) });
export const POST = signedIn(async ({ db, user, plan, request, params }) => {
  const { action } = await readBody(request, body);
  if (action !== "test") return changeWebhook(db, user.id, params.id!, action);
  requirePlan(plan.guardLevel >= WEBHOOK_GUARD_LEVEL, "Webhooks need the Agency plan.");
  return sendTestEvent(db, user.id, params.id!);
});
