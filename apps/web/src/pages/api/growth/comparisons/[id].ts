import { ApiError } from "@crawlpact/core";
import { signedIn } from "../../../../lib/api-route";
import { deleteComparison } from "../../../../lib/readiness/prospects";

export const prerender = false;

export const DELETE = signedIn(async ({ db, user, params }) => {
  if (!(await deleteComparison(db, user.id, params.id!)))
    throw new ApiError("NOT_FOUND", "This comparison does not exist.");
});
