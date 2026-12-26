import { ApiError } from "@crawlpact/core";
import { z } from "zod";
import { openRoute, readBody } from "../../../lib/api-route";
import { trackEvent } from "../../../lib/analytics";
import { getPlanForUser } from "../../../lib/plan";
import {
  leadSchema,
  pageForLead,
  saveLead,
  withdrawLead,
} from "../../../lib/readiness/prospect-pages";
import { prospectByToken } from "../../../lib/readiness/prospects";

export const prerender = false;

/** POST: contact details the visitor chose to give after seeing the result. */
export const POST = openRoute(
  { scope: "public_form", perDay: 20 },
  async ({ db, request, charge }) => {
    const { token, ...input } = await readBody(
      request,
      leadSchema.extend({ token: z.string().max(80) }),
    );
    const found = await prospectByToken(db, token);
    const page = found?.prospect.pageId
      ? await pageForLead(db, found.prospect.pageId, (id) => getPlanForUser(db, id))
      : null;
    if (!found || !page) throw new ApiError("NOT_FOUND", "This form is no longer available.");
    await charge();
    const saved = await saveLead(db, page, found.prospect.id, input);
    await trackEvent(db, "lead_saved", { userId: page.userId });
    return { withdrawPath: `/shared/withdraw/${saved.withdrawToken}/` };
  },
);

/** DELETE: withdraws consent and deletes the details at once. */
export const DELETE = openRoute(
  { scope: "public_form", perDay: 20 },
  async ({ db, request, charge }) => {
    const { token } = await readBody(request, z.object({ token: z.string().max(80) }));
    await charge();
    if (!(await withdrawLead(db, token)))
      throw new ApiError("NOT_FOUND", "These details were already deleted.");
  },
);
