import { ApiError } from "@crawlpact/core";
import { signedIn } from "../../../../lib/api-route";
import { deleteImport } from "../../../../lib/readiness/performance";

export const prerender = false;

export const DELETE = signedIn(async ({ db, user, params }) => {
  if (!(await deleteImport(db, user.id, params.id!)))
    throw new ApiError("NOT_FOUND", "This import does not exist.");
});
