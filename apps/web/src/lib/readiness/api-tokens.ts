import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError, ok } from "@crawlpact/core";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import type { APIContext, APIRoute } from "astro";
import { isRateLimited, recordSecurityEvent } from "../auth/rate-limit";
import { getEnv } from "../env";
import { jsonErrorResponse, jsonResponse } from "../json-response";
import { getPlan } from "../plan";
import type { Plan } from "../plan";
import { hashToken, newToken } from "../secret-token";

/**
 * Tokens for the read-only integration and CI. A token reads the owner's saved results, and with
 * the `scan` scope may start a scan of a saved site. It cannot change account, billing, admin,
 * baseline, sharing or token settings, because only the /api/v1/ routes accept one.
 */
export const TOKEN_SCOPES = ["read", "scan"] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];
const MAX_TOKENS = 10;
/** Starting a live scan from a build is the "CI" guard level. Reading results is on every plan. */
export const CI_GUARD_LEVEL = 2;
export const CI_PLAN_MESSAGE = "Starting scans with a token needs the Pro plan or above.";

export const tokenSchema = z.object({
  name: z.string().trim().min(2).max(60),
  scopes: z.array(z.enum(TOKEN_SCOPES)).min(1),
  days: z.number().int().min(1).max(365),
});

const t = schema.apiTokens;

export async function createApiToken(
  db: Database,
  userId: string,
  input: z.output<typeof tokenSchema>,
): Promise<{ id: string; token: string; expiresAt: string }> {
  const { token, hash } = await newToken("cpk_");
  const id = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + input.days * 86_400_000).toISOString();
  const scopes = [...new Set(input.scopes)].join(" ");
  const added =
    await db.run(sql`INSERT INTO api_tokens(id,user_id,name,token_hash,scopes,expires_at,created_at)
    SELECT ${id},${userId},${input.name},${hash},${scopes},${expiresAt},${now.toISOString()}
    WHERE (SELECT count(*) FROM api_tokens WHERE user_id=${userId} AND revoked_at IS NULL
      AND expires_at>${now.toISOString()})<${MAX_TOKENS}`);
  if (!added.meta.changes)
    throw new ApiError("VALIDATION_FAILED", `Revoke a token first. You can keep ${MAX_TOKENS}.`);
  return { id, token, expiresAt };
}

export async function listApiTokens(db: Database, userId: string) {
  return db
    .select({
      id: t.id,
      name: t.name,
      scopes: t.scopes,
      expiresAt: t.expiresAt,
      lastUsedAt: t.lastUsedAt,
      revokedAt: t.revokedAt,
    })
    .from(t)
    .where(eq(t.userId, userId))
    .orderBy(desc(t.createdAt));
}

export async function revokeApiToken(db: Database, userId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(t)
    .set({ revokedAt: new Date().toISOString() })
    .where(and(eq(t.id, id), eq(t.userId, userId), isNull(t.revokedAt)))
    .returning({ id: t.id });
  return rows.length > 0;
}

export type TokenContext = {
  db: Database;
  userId: string;
  /** The account's own plan. `plan` below also counts lifetime licenses. */
  planId: string;
  plan: Plan;
  request: Request;
  params: APIContext["params"];
};

export async function authenticateToken(
  db: Database,
  request: Request,
  scope: TokenScope,
): Promise<{ id: string; userId: string; planId: string }> {
  const token = /^Bearer (cpk_[\w-]{40,64})$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  const [row] = token
    ? await db
        .select({
          id: t.id,
          userId: t.userId,
          scopes: t.scopes,
          lastUsedAt: t.lastUsedAt,
          planId: schema.users.planId,
        })
        .from(t)
        .innerJoin(schema.users, eq(schema.users.id, t.userId))
        .where(
          and(
            eq(t.tokenHash, await hashToken(token)),
            isNull(t.revokedAt),
            gt(t.expiresAt, new Date().toISOString()),
            eq(schema.users.status, "active"),
          ),
        )
        .limit(1)
    : [];
  if (!row) throw new ApiError("UNAUTHENTICATED", "This token is missing, expired or revoked.");
  if (!row.scopes.split(" ").includes(scope))
    throw new ApiError("FORBIDDEN", `This token does not have the ${scope} scope.`);
  // Hourly precision is enough to spot an unused token, and avoids a write per request.
  const hour = new Date().toISOString().slice(0, 13);
  if (row.lastUsedAt?.slice(0, 13) !== hour)
    await db.update(t).set({ lastUsedAt: new Date().toISOString() }).where(eq(t.id, row.id));
  return row;
}

/** A /api/v1/ route. Cookies are never read here, so a browser session cannot be borrowed. */
export function tokenRoute(
  scope: TokenScope,
  run: (ctx: TokenContext) => Promise<unknown>,
): APIRoute {
  return async ({ request, params }) => {
    const requestId = crypto.randomUUID();
    try {
      const db = createDb(getEnv().DB);
      const who = await authenticateToken(db, request, scope);
      const limited = await isRateLimited(db, "rate_limit", `token:${who.id}`, {
        max: 300,
        windowMs: 3_600_000,
        scope: "api_token",
      });
      if (limited) throw new ApiError("RATE_LIMITED", "This token allows 300 requests an hour.");
      await recordSecurityEvent(db, "rate_limit", {
        ipHash: `token:${who.id}`,
        target: "api_token",
      });
      const plan = await getPlan(db, who.planId, who.userId);
      return jsonResponse(
        ok(
          await run({ db, userId: who.userId, planId: who.planId, plan, request, params }),
          requestId,
        ),
        200,
      );
    } catch (error) {
      return jsonErrorResponse(error, requestId);
    }
  };
}
