import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { signedIn, readBody } from "../../../../lib/api-route";
import { getOwnedDomain } from "../../../../lib/domains";
import { PLATFORM_IDS } from "@crawlpact/readiness";
import { saveDomainProfile } from "../../../../lib/readiness/service";

export const prerender = false;

const intent = z.enum(["allow", "restrict", "undeclared"]);
const body = z.object({
  search: intent,
  training: intent,
  importantUrls: z.array(z.string().trim().min(1).max(500)).max(50),
  platform: z.enum(PLATFORM_IDS).nullable(),
});

/** PUT: the owner's stated goals, most important pages and platform for one site. */
export const PUT = signedIn(async ({ db, user, plan, request, params }) => {
  const input = await readBody(request, body);
  const domain = await getOwnedDomain(db, user.id, params.domainId!);
  if (!domain) throw new ApiError("NOT_FOUND", "This site is not in your account.");
  return saveDomainProfile(db, domain, plan.importantUrlsPerDomain, input);
});
