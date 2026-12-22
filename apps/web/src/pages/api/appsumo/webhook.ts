import type { APIRoute } from "astro";
import { appsumoEventSchema } from "@crawlpact/core";
import { applyDelivery, verifyDelivery } from "../../../lib/billing/appsumo";
import { getEnv } from "../../../lib/env";

export const prerender = false;
export const POST: APIRoute = async ({ request }) => {
  const requestId = crypto.randomUUID();
  const reply = (success: boolean, status: number) =>
    Response.json({ success, requestId }, { status });
  const env = getEnv();
  if (!request.headers.has("X-Appsumo-Signature")) return reply(false, 401);
  if (!env.APPSUMO_PRIVATE_KEY || (env.APPSUMO_STAGE !== "test" && env.APPSUMO_STAGE !== "live"))
    return reply(false, 503);
  // Buffer only the small signed JSON envelope, including for chunked transfers.
  const reader = request.body?.getReader();
  if (!reader) return reply(false, 400);
  const bytes = new Uint8Array(65536);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > bytes.length) {
      await reader.cancel();
      return reply(false, 413);
    }
    bytes.set(value, length);
    length += value.length;
  }
  const raw = bytes.buffer.slice(0, length);
  if (!(await verifyDelivery(request, raw, env.APPSUMO_PRIVATE_KEY))) return reply(false, 401);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return reply(false, 400);
  }
  const event = appsumoEventSchema.safeParse(body);
  if (!event.success) return reply(false, 422);
  // The portal's free "Test as a customer" orders are signed like real sales, without a test flag.
  // While the stage is test (sales closed) every delivery stays in the QA namespace. An internal test
  // account can redeem it, and so can an ordinary account (an AppSumo reviewer) for the bounded
  // APPSUMO_REVIEWER_ACCESS_DAYS window. No live row can be written before the live stage.
  const delivery =
    env.APPSUMO_STAGE === "test" ? { ...event.data, test: true as const } : event.data;
  try {
    await applyDelivery(env.DB, delivery, env.APPSUMO_PLAN_NAMES);
    return Response.json({ success: true, event: event.data.event, requestId });
  } catch {
    return reply(false, 503);
  }
};
