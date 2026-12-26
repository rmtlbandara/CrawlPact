import { ApiError } from "@crawlpact/core";
import { signedIn } from "../../../../lib/api-route";
import { getOwnedDomain } from "../../../../lib/domains";
import { robotsTimeline } from "../../../../lib/readiness/performance";

export const prerender = false;

/** GET: saved robots.txt versions of one site. The log file they are compared with stays in the
 * browser. */
export const GET = signedIn(async ({ db, user, params }) => {
  const domain = await getOwnedDomain(db, user.id, params.domainId!);
  if (!domain) throw new ApiError("NOT_FOUND", "This site is not in your account.");
  return robotsTimeline(db, domain.id);
});
