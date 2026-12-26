import { z } from "zod";
import { signedIn, readBody } from "../../../../lib/api-route";
import { createProspectPage, prospectPageSchema } from "../../../../lib/readiness/prospect-pages";

export const prerender = false;

const body = z.object({ kind: z.enum(["hosted", "widget"]), page: prospectPageSchema });

export const POST = signedIn(async ({ db, user, plan, request }) => {
  const { kind, page } = await readBody(request, body);
  return { id: await createProspectPage(db, user.id, plan, kind, page) };
}, 201);
