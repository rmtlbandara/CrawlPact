import { signedIn, readBody, requirePlan } from "../../../../lib/api-route";
import { trackEvent } from "../../../../lib/analytics";
import { toPublicUrl } from "../../../../lib/origin";
import { PORTAL_LEVEL, createPortal, portalSchema } from "../../../../lib/readiness/portals";

export const prerender = false;

export const POST = signedIn(async ({ db, user, plan, request }) => {
  requirePlan(plan.clientPortalLevel >= PORTAL_LEVEL, "Client portals need the Pro plan or above.");
  const portal = await createPortal(db, user.id, await readBody(request, portalSchema));
  await trackEvent(db, "client_portal_created", { userId: user.id });
  return {
    id: portal.id,
    link: toPublicUrl(`/shared/portal/${portal.token}/`),
    expiresAt: portal.expiresAt,
  };
}, 201);
