import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { signedIn, readBody, requirePlan } from "../../../../lib/api-route";
import { trackEvent } from "../../../../lib/analytics";
import { getOwnedDomain } from "../../../../lib/domains";
import { toPublicUrl } from "../../../../lib/origin";
import {
  REPORT_LEVEL,
  REPORT_PLAN_MESSAGE,
  buildReport,
  publishReport,
} from "../../../../lib/readiness/reports";

export const prerender = false;

const body = z.object({
  domainId: z.string().max(64),
  message: z.string().trim().max(600).default(""),
});

export const POST = signedIn(async ({ db, user, plan, request }) => {
  requirePlan(plan.clientPortalLevel >= REPORT_LEVEL, REPORT_PLAN_MESSAGE);
  const input = await readBody(request, body);
  const domain = await getOwnedDomain(db, user.id, input.domainId);
  if (!domain) throw new ApiError("NOT_FOUND", "This site is not in your account.");
  const report = await publishReport(
    db,
    domain,
    await buildReport(db, domain, plan, input.message),
  );
  await trackEvent(db, "client_report_created", { userId: user.id });
  return {
    id: report!.id,
    link: toPublicUrl(`/shared/report/${report!.token}/`),
    expiresAt: report!.expiresAt,
  };
}, 201);
