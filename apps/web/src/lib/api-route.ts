import type { APIContext, APIRoute } from "astro";
import type { z } from "zod";
import { ApiError, ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { getEnv } from "./env";
import { releaseRateLimitSlot, takeRateLimitSlot } from "./auth/rate-limit";
import { requireSession } from "./auth/require-session";
import { assertSameOrigin } from "./auth/same-origin";
import type { AuthenticatedContext } from "./auth/require-session";
import { hashIp } from "./ip-hash";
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

export type OpenContext = {
  db: Database;
  request: Request;
  /** Counts this request against the visitor's daily limit, or refuses it. Call it before any
   * expensive work. The returned function gives the slot back when no work was done. */
  charge: () => Promise<() => Promise<void>>;
};

/** Public JSON route for a visitor without an account: same-origin only, with a daily limit for
 * each network address. The address itself is never stored, only its keyed hash. */
export function openRoute(
  limit: { scope: "public_check" | "public_form"; perDay: number },
  run: (ctx: OpenContext) => Promise<unknown>,
): APIRoute {
  return async ({ request }) => {
    const requestId = crypto.randomUUID();
    try {
      assertSameOrigin(request);
      const db = createDb(getEnv().DB);
      const ipHash = await hashIp(request);
      const charge = async () => {
        if (!ipHash) return async () => {};
        const slot = await takeRateLimitSlot(db, ipHash, {
          scope: limit.scope,
          max: limit.perDay,
          windowMs: 86_400_000,
        });
        if (slot === null)
          throw new ApiError("RATE_LIMITED", "You have reached today's limit. Try again tomorrow.");
        return () => releaseRateLimitSlot(db, slot);
      };
      return jsonResponse(ok((await run({ db, request, charge })) ?? null, requestId), 200);
    } catch (error) {
      return jsonErrorResponse(error, requestId);
    }
  };
}
