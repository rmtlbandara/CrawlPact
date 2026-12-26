import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { signedIn, readBody } from "../../../../lib/api-route";
import { trackEvent } from "../../../../lib/analytics";
import { getOwnedDomain } from "../../../../lib/domains";
import { createComparison } from "../../../../lib/readiness/prospects";

export const prerender = false;

const body = z.object({
  domainId: z.string().max(64),
  peer: z.string().trim().min(3).max(300),
  idempotencyKey: z.string().min(8).max(80),
});

export const POST = signedIn(async ({ db, user, plan, request }) => {
  const input = await readBody(request, body);
  const domain = await getOwnedDomain(db, user.id, input.domainId);
  if (!domain) throw new ApiError("NOT_FOUND", "This site is not in your account.");
  const result = await createComparison(db, {
    ...input,
    userId: user.id,
    limit: plan.peerComparisonsPerMonth,
    targetOrigin: domain.canonicalOrigin,
  });
  if (!result.replayed) await trackEvent(db, "comparison_created", { userId: user.id });
  return result;
}, 201);
