import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { signedIn, readBody } from "../../../../lib/api-route";
import { toPublicUrl } from "../../../../lib/origin";
import { changePortal } from "../../../../lib/readiness/portals";

export const prerender = false;

const body = z.object({ action: z.enum(["revoke", "renew"]) });
export const POST = signedIn(async ({ db, user, request, params }) => {
  const { action } = await readBody(request, body);
  const changed = await changePortal(db, user.id, params.id!, action);
  if (!changed) throw new ApiError("NOT_FOUND", "This portal does not exist.");
  return changed.token ? { link: toPublicUrl(`/shared/portal/${changed.token}/`) } : null;
});
