import { readBody, requirePlan, signedIn } from "../../../../lib/api-route";
import { trackEvent } from "../../../../lib/analytics";
import {
  CI_GUARD_LEVEL,
  CI_PLAN_MESSAGE,
  createApiToken,
  tokenSchema,
} from "../../../../lib/readiness/api-tokens";

export const prerender = false;

/** The token is in this response only. It is stored as a hash and cannot be shown again. */
export const POST = signedIn(async ({ db, user, plan, request }) => {
  const input = await readBody(request, tokenSchema);
  requirePlan(!input.scopes.includes("scan") || plan.guardLevel >= CI_GUARD_LEVEL, CI_PLAN_MESSAGE);
  const created = await createApiToken(db, user.id, input);
  await trackEvent(db, "integration_connected", {
    userId: user.id,
    properties: { kind: "api" },
  });
  return created;
}, 201);
