import type { APIRoute } from "astro";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../../lib/env";
import { isCrawlerUserAgent } from "../../../../lib/analytics";
import { privatePage } from "../../../../lib/readiness/private-page";
import { countProspect, prospectByToken } from "../../../../lib/readiness/prospects";

export const prerender = false;

/** Counts the click, then opens the address the report's owner chose. The address comes from the
 * database, never from the request, and `no-referrer` keeps the private link out of it. */
export const GET: APIRoute = async ({ params, request }) => {
  const db = createDb(getEnv().DB);
  const found = await prospectByToken(db, params.token!);
  const url = found?.prospect.ctaUrl;
  const headers = new Headers();
  privatePage(headers);
  if (!found || !url) return new Response("Not found", { status: 404, headers });
  if (!isCrawlerUserAgent(request.headers.get("user-agent")))
    await countProspect(db, found.prospect.id, "cta_clicks");
  headers.set("Location", url);
  return new Response(null, { status: 302, headers });
};
