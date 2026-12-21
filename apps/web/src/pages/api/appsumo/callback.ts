import { appSumoReady } from "@crawlpact/config";
import type { APIRoute } from "astro";
import { ok, appsumoCallbackSchema } from "@crawlpact/core";
import {
  ActivationError,
  CLAIM_COOKIE,
  exchangeLicense,
  issueClaim,
} from "../../../lib/billing/appsumo";
import { getEnv } from "../../../lib/env";
import { getAppOrigin, getPublicOrigin } from "../../../lib/origin";

export const prerender = false;
export const GET: APIRoute = async ({ request, cookies }) => {
  const query = new URL(request.url).searchParams;
  const requestId = crypto.randomUUID();
  const env = getEnv();
  const ready = appSumoReady(env);
  if (!query.size)
    return Response.json(
      ok({ service: "AppSumo activation", stage: env.APPSUMO_STAGE ?? "setup", ready }, requestId),
      { headers: { "Cache-Control": "no-store" } },
    );

  const options = {
    httpOnly: true,
    secure: env.PUBLIC_APP_ENV !== "local",
    sameSite: "lax" as const,
    path: "/app/appsumo",
  };
  const code = appsumoCallbackSchema.safeParse(query.get("code"));
  // Marketplace-initiated OAuth carries a single-use code. This callback issues a
  // browser-local pending proof only. The customer confirms the separate account link.
  try {
    if (!ready || !code.success || query.has("error") || query.getAll("code").length !== 1)
      throw new ActivationError("invalid_callback");
    const key = await exchangeLicense(
      code.data,
      (getAppOrigin() ?? getPublicOrigin()) + "/api/appsumo/callback",
      env,
    );
    const claim = await issueClaim(env.DB, key);
    cookies.set(CLAIM_COOKIE, claim, { ...options, maxAge: 900 });
  } catch (error) {
    console.error("AppSumo activation callback failed", {
      requestId,
      reason: error instanceof ActivationError ? error.message : "unexpected",
    });
    cookies.delete(CLAIM_COOKIE, options);
    return new Response(null, {
      status: 303,
      headers: { Location: "/app/appsumo?recovery=1", "Referrer-Policy": "no-referrer" },
    });
  }
  return new Response(null, {
    status: 303,
    headers: { Location: "/app/appsumo", "Referrer-Policy": "no-referrer" },
  });
};
