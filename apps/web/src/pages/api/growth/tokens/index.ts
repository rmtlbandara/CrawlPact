import { signedIn, readBody } from "../../../../lib/api-route";
import { trackEvent } from "../../../../lib/analytics";
import { createApiToken, tokenSchema } from "../../../../lib/readiness/api-tokens";

export const prerender = false;

/** The token is in this response only. It is stored as a hash and cannot be shown again. */
export const POST = signedIn(async ({ db, user, request }) => {
  const created = await createApiToken(db, user.id, await readBody(request, tokenSchema));
  await trackEvent(db, "integration_connected", {
    userId: user.id,
    properties: { kind: "api" },
  });
  return created;
}, 201);
