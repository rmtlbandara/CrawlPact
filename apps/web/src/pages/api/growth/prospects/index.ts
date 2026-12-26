import { z } from "zod";
import { signedIn, readBody } from "../../../../lib/api-route";
import { trackEvent } from "../../../../lib/analytics";
import { createProspect } from "../../../../lib/readiness/prospects";

export const prerender = false;

const body = z.object({
  target: z.string().trim().min(3).max(300),
  label: z.string().trim().max(80).optional(),
  idempotencyKey: z.string().min(8).max(80),
});

export const POST = signedIn(async ({ db, user, plan, request }) => {
  const input = await readBody(request, body);
  const result = await createProspect(db, {
    ...input,
    userId: user.id,
    limit: plan.prospectAuditsPerMonth,
  });
  if (!result.replayed)
    await trackEvent(db, "prospect_audit_created", {
      userId: user.id,
      properties: { surface: "studio" },
    });
  return result;
}, 201);
