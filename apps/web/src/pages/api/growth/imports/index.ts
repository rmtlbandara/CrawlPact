import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { signedIn, readBody, requirePlan } from "../../../../lib/api-route";
import { trackEvent } from "../../../../lib/analytics";
import { getOwnedDomain } from "../../../../lib/domains";
import { saveImport } from "../../../../lib/readiness/performance";

export const prerender = false;

const date = z.iso.date("Use a date such as 2026-12-01.");
const column = z.number().int().min(0).max(200);
const body = z.object({
  domainId: z.string().max(64),
  source: z.enum(["gsc_ai", "bing_ai", "ga4_ai"]),
  text: z.string().min(1).max(2_000_000),
  mapping: z.record(z.string().max(40), column).optional(),
  periodStart: date,
  periodEnd: date,
});

export const POST = signedIn(async ({ db, user, plan, request }) => {
  requirePlan(
    plan.performanceImportsEnabled,
    "Saving imports needs a paid plan. You can still read a file in your browser for free.",
  );
  const input = await readBody(request, body);
  const domain = await getOwnedDomain(db, user.id, input.domainId);
  if (!domain) throw new ApiError("NOT_FOUND", "This site is not in your account.");
  const result = await saveImport(db, {
    ...input,
    userId: user.id,
    origin: domain.canonicalOrigin,
  });
  if (!result.duplicate)
    await trackEvent(db, "performance_imported", {
      userId: user.id,
      properties: { source: input.source },
    });
  return result;
}, 201);
