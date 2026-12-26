import { ApiError } from "@crawlpact/core";
import { signedIn, readBody } from "../../../../lib/api-route";
import {
  deleteProspectPage,
  prospectPageSchema,
  updateProspectPage,
} from "../../../../lib/readiness/prospect-pages";

export const prerender = false;

const missing = () => new ApiError("NOT_FOUND", "This page does not exist.");

export const PUT = signedIn(async ({ db, user, request, params }) => {
  const page = await readBody(request, prospectPageSchema);
  if (!(await updateProspectPage(db, user.id, params.id!, page))) throw missing();
});

export const DELETE = signedIn(async ({ db, user, params }) => {
  if (!(await deleteProspectPage(db, user.id, params.id!))) throw missing();
});
