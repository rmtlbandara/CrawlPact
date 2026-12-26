import { ApiError } from "@crawlpact/core";
import { z } from "zod";
import { openRoute, readBody } from "../../../lib/api-route";
import { getPlanForUser } from "../../../lib/plan";
import {
  portalByToken,
  questionnaireSchema,
  saveQuestionnaire,
} from "../../../lib/readiness/portals";
import { acknowledgeReport, setRecipient } from "../../../lib/readiness/reports";

export const prerender = false;

const token = z.string().max(80);
const body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("acknowledge"), token, name: z.string().trim().min(2).max(80) }),
  z.object({ kind: z.literal("questionnaire"), token, answers: questionnaireSchema }),
  z.object({ kind: z.literal("recipient"), token, choice: z.enum(["confirm", "unsubscribe"]) }),
]);

/** POST: a client's answer from a private link. None of these can change a policy or baseline. */
export const POST = openRoute(
  { scope: "public_form", perDay: 60 },
  async ({ db, request, charge }) => {
    const input = await readBody(request, body);
    await charge();
    const gone = () => new ApiError("NOT_FOUND", "This link is no longer available.");
    if (input.kind === "acknowledge") {
      const at = await acknowledgeReport(db, input.token, input.name);
      if (!at) throw gone();
      return { at };
    }
    if (input.kind === "recipient") {
      const result = await setRecipient(db, input.token, input.choice);
      if (!result) throw gone();
      return result;
    }
    const live = await portalByToken(db, input.token, (id) => getPlanForUser(db, id));
    if (!live) throw gone();
    await saveQuestionnaire(db, live.portal.id, input.answers);
    return null;
  },
);
