import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { signedIn, readBody } from "../../../../lib/api-route";
import { trackEvent } from "../../../../lib/analytics";
import { toPublicUrl } from "../../../../lib/origin";
import {
  convertProspect,
  deleteProspect,
  revokeProspectShare,
  shareProspect,
  updateProspect,
} from "../../../../lib/readiness/prospects";

export const prerender = false;

const missing = () => new ApiError("NOT_FOUND", "This prospect does not exist.");

const patch = z.object({
  status: z.enum(["new", "contacted", "qualified", "won", "lost"]).optional(),
  notes: z.string().trim().max(2_000).optional(),
  label: z.string().trim().min(1).max(80).optional(),
});
export const PATCH = signedIn(async ({ db, user, request, params }) => {
  if (!(await updateProspect(db, user.id, params.id!, await readBody(request, patch))))
    throw missing();
});

const action = z.object({ action: z.enum(["share", "unshare", "convert"]) });
export const POST = signedIn(async ({ db, user, plan, request, params }) => {
  const input = await readBody(request, action);
  if (input.action === "unshare") {
    await revokeProspectShare(db, user.id, params.id!);
    return null;
  }
  if (input.action === "convert")
    return { domainId: await convertProspect(db, user.id, plan, params.id!) };
  const share = await shareProspect(db, user.id, params.id!);
  if (!share) throw missing();
  await trackEvent(db, "prospect_shared", { userId: user.id });
  return {
    link: toPublicUrl(`/shared/prospect/${share.token}/`),
    expiresAt: share.expiresAt,
  };
});

export const DELETE = signedIn(async ({ db, user, params }) => {
  if (!(await deleteProspect(db, user.id, params.id!))) throw missing();
});
