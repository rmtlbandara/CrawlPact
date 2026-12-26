import { ApiError } from "@crawlpact/core";
import { signedIn, readBody } from "../../../../lib/api-route";
import { trackEvent } from "../../../../lib/analytics";
import { getOwnedDomain } from "../../../../lib/domains";
import { createSchedule, scheduleSchema } from "../../../../lib/readiness/reports";

export const prerender = false;

export const POST = signedIn(async ({ db, user, plan, request }) => {
  const input = await readBody(request, scheduleSchema);
  if (!(await getOwnedDomain(db, user.id, input.domainId)))
    throw new ApiError("NOT_FOUND", "This site is not in your account.");
  const schedule = await createSchedule(db, user.id, plan, input);
  await trackEvent(db, "report_schedule_created", {
    userId: user.id,
    properties: { frequency: input.frequency },
  });
  return schedule;
}, 201);
