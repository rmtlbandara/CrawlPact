import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { signedIn, readBody } from "../../../../lib/api-route";
import { changeSchedule } from "../../../../lib/readiness/reports";

export const prerender = false;

const body = z.object({ action: z.enum(["pause", "resume", "delete"]) });
export const POST = signedIn(async ({ db, user, request, params }) => {
  const { action } = await readBody(request, body);
  if (!(await changeSchedule(db, user.id, params.id!, action)))
    throw new ApiError("NOT_FOUND", "This schedule does not exist.");
});
