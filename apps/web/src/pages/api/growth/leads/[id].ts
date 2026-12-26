import { ApiError } from "@crawlpact/core";
import { signedIn } from "../../../../lib/api-route";
import { deleteLead } from "../../../../lib/readiness/prospect-pages";

export const prerender = false;

export const DELETE = signedIn(async ({ db, user, params }) => {
  if (!(await deleteLead(db, user.id, params.id!)))
    throw new ApiError("NOT_FOUND", "This contact does not exist.");
});
