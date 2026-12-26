import { ApiError } from "@crawlpact/core";
import { signedIn } from "../../../../lib/api-route";
import { revokeApiToken } from "../../../../lib/readiness/api-tokens";

export const prerender = false;

export const DELETE = signedIn(async ({ db, user, params }) => {
  if (!(await revokeApiToken(db, user.id, params.id!)))
    throw new ApiError("NOT_FOUND", "This token does not exist or is already revoked.");
});
