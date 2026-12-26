import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { signedIn, readBody, requirePlan } from "../../../../lib/api-route";
import { toPublicUrl } from "../../../../lib/origin";
import { renderPdf } from "../../../../lib/readiness/pdf";
import {
  REPORT_LEVEL,
  REPORT_PLAN_MESSAGE,
  ownedReport,
  renewReport,
  reportBlocks,
  revokeReport,
} from "../../../../lib/readiness/reports";

export const prerender = false;

const missing = () => new ApiError("NOT_FOUND", "This report does not exist.");

/** GET: the report as a PDF. */
export const GET = signedIn(async ({ db, user, plan, params }) => {
  requirePlan(
    plan.executivePdfEnabled,
    "The PDF report needs a paid plan. You can still print the web report.",
  );
  const found = await ownedReport(db, user.id, params.id!);
  if (!found) throw missing();
  return new Response(
    renderPdf(`AI search readiness: ${found.snapshot.site}`, reportBlocks(found.snapshot)),
    {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="crawlpact-report.pdf"',
        "Cache-Control": "private, no-store",
      },
    },
  );
});

const body = z.object({ action: z.enum(["revoke", "renew"]) });
export const POST = signedIn(async ({ db, user, plan, request, params }) => {
  const { action } = await readBody(request, body);
  if (action === "revoke") {
    if (!(await revokeReport(db, user.id, params.id!))) throw missing();
    return null;
  }
  // Ending a link always works. A new one needs the plan.
  requirePlan(plan.clientPortalLevel >= REPORT_LEVEL, REPORT_PLAN_MESSAGE);
  const renewed = await renewReport(db, user.id, params.id!);
  if (!renewed) throw missing();
  return {
    link: toPublicUrl(`/shared/report/${renewed.token}/`),
    expiresAt: renewed.expiresAt,
  };
});
