import type { APIContext, APIRoute } from "astro";
import type { z } from "zod";
import { ApiError, ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { getEnv } from "./env";
import { requireSession } from "./auth/require-session";
import type { AuthenticatedContext } from "./auth/require-session";
import { getPlan } from "./plan";
import type { Plan } from "./plan";
import { jsonErrorResponse, jsonResponse } from "./json-response";

export type SignedIn = {
  db: Database;
  user: AuthenticatedContext["user"];
  plan: Plan;
  request: Request;
  params: APIContext["params"];
  url: URL;
};

/** Signed-in JSON route: session and same-origin check, plan, envelope and errors in one place.
 * Return a Response to send something other than the JSON envelope. */
export function signedIn(run: (ctx: SignedIn) => Promise<unknown>, status = 200): APIRoute {
  return async ({ request, params, url }) => {
    const requestId = crypto.randomUUID();
    try {
      const db = createDb(getEnv().DB);
      const { user } = await requireSession(request, db);
      const plan = await getPlan(db, user.planId, user.id);
      const result = await run({ db, user, plan, request, params, url });
      return result instanceof Response
        ? result
        : jsonResponse(ok(result ?? null, requestId), status);
    } catch (error) {
      return jsonErrorResponse(error, requestId);
    }
  };
}

/** Reads and validates a JSON body. The first problem is shown to the person. */
export async function readBody<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<z.output<T>> {
  const body = await request.json().catch(() => {
    throw new ApiError("VALIDATION_FAILED", "Request body must be valid JSON.");
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ApiError(
      "VALIDATION_FAILED",
      issue ? `${issue.path.join(".") || "Request"}: ${issue.message}` : "Check the form.",
      { issues: parsed.error.issues },
    );
  }
  return parsed.data;
}

export function requirePlan(allowed: boolean, message: string): void {
  if (!allowed) throw new ApiError("PLAN_FEATURE_REQUIRED", message);
}
