import { and, asc, desc, eq, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { safePost } from "@crawlpact/scanner";
import type { SafePostResult } from "@crawlpact/scanner";
import { getBlockedTargetPatterns } from "../blocked-targets";
import { toAppUrl } from "../origin";
import { getPlan } from "../plan";
import { getBoolConfig } from "../runtime-config";
import { derivedSecret, seal, unseal } from "../secret-token";

export const EVENT_TYPES = {
  policy_change: "A monitored policy changed",
  readiness_issue: "A readiness issue appeared or was resolved",
  pages_at_risk: "A page with AI search activity was blocked",
  report_ready: "A scheduled report is ready",
  test: "A test you sent",
} as const;
export type EventType = keyof typeof EVENT_TYPES;
export type EventData = { site: string; summary: string; path: string };

const MAX_ENDPOINTS = 10;
const MAX_ATTEMPTS = 6;
const LEASE_MS = 5 * 60_000;
export const WEBHOOK_GUARD_LEVEL = 3;

/** Slack, Discord and Teams URLs hold the credential, so each is pinned to its provider's host. */
const HOSTS: Record<Exclude<schema.WebhookFormat, "generic">, RegExp> = {
  slack: /^hooks\.slack\.com$/,
  discord: /^(?:ptb\.|canary\.)?discord(?:app)?\.com$/,
  teams: /^[a-z0-9.-]+\.(?:logic\.azure\.com|powerplatform\.com|webhook\.office\.com)$/,
};

export const webhookSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    format: z.enum(["generic", "slack", "discord", "teams"]),
    url: z.url({ protocol: /^https$/, message: "Use an https:// address." }).max(1_000),
  })
  .superRefine((v, ctx) => {
    const url = new URL(v.url);
    if (url.username || url.port)
      ctx.addIssue({ code: "custom", path: ["url"], message: "Remove the user name or port." });
    if (v.format !== "generic" && !HOSTS[v.format].test(url.hostname))
      ctx.addIssue({
        code: "custom",
        path: ["url"],
        message: "This address does not belong to the service you chose.",
      });
  });

const secretFor = async (id: string, version: number) =>
  `whsec_${await derivedSecret(`webhook:${id}:${version}`)}`;

export async function createWebhook(
  db: Database,
  userId: string,
  input: z.output<typeof webhookSchema>,
): Promise<{ id: string; secret: string }> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const added =
    await db.run(sql`INSERT INTO webhook_endpoints(id,user_id,name,format,url_ciphertext,url_host,created_at,updated_at)
    SELECT ${id},${userId},${input.name},${input.format},${await seal("webhook-url", input.url)},${new URL(input.url).hostname},${now},${now}
    WHERE (SELECT count(*) FROM webhook_endpoints WHERE user_id=${userId})<${MAX_ENDPOINTS}`);
  if (!added.meta.changes)
    throw new ApiError(
      "VALIDATION_FAILED",
      `Delete a webhook first. You can keep ${MAX_ENDPOINTS}.`,
    );
  return { id, secret: await secretFor(id, 1) };
}

const t = schema.webhookEndpoints;
const ownedBy = (userId: string, id: string) => and(eq(t.id, id), eq(t.userId, userId));

export async function listWebhooks(db: Database, userId: string) {
  return db
    .select({ id: t.id, name: t.name, format: t.format, urlHost: t.urlHost, state: t.state })
    .from(t)
    .where(eq(t.userId, userId))
    .orderBy(asc(t.createdAt));
}

export async function changeWebhook(
  db: Database,
  userId: string,
  id: string,
  action: "pause" | "resume" | "rotate" | "delete",
): Promise<{ secret: string | null }> {
  const now = new Date().toISOString();
  if (action === "delete") {
    const [gone] = await db.delete(t).where(ownedBy(userId, id)).returning({ id: t.id });
    if (!gone) throw new ApiError("NOT_FOUND", "This webhook does not exist.");
    await db
      .update(schema.outbox)
      .set({ state: "cancelled" })
      .where(and(eq(schema.outbox.targetId, id), eq(schema.outbox.state, "queued")));
    return { secret: null };
  }
  const [row] = await db
    .update(t)
    .set(
      action === "rotate"
        ? { secretVersion: sql`${t.secretVersion}+1`, updatedAt: now }
        : { state: action === "pause" ? "paused" : "active", updatedAt: now },
    )
    .where(ownedBy(userId, id))
    .returning({ version: t.secretVersion });
  if (!row) throw new ApiError("NOT_FOUND", "This webhook does not exist.");
  return { secret: action === "rotate" ? await secretFor(id, row.version) : null };
}

/** Queues one event for each active webhook. Repeating a key queues nothing. */
export async function enqueueEvent(
  db: Database,
  userId: string,
  type: EventType,
  dedupeKey: string,
  data: EventData,
  onlyEndpoint?: string,
): Promise<number> {
  const endpoints = await db
    .select({ id: t.id })
    .from(t)
    .where(
      and(
        eq(t.userId, userId),
        eq(t.state, "active"),
        onlyEndpoint ? eq(t.id, onlyEndpoint) : undefined,
      ),
    );
  if (!endpoints.length) return 0;
  const now = new Date().toISOString();
  const rows = await db
    .insert(schema.outbox)
    .values(
      endpoints.map((e) => ({
        id: crypto.randomUUID(),
        userId,
        channel: "webhook" as const,
        targetId: e.id,
        dedupeKey,
        payload: JSON.stringify({ type, createdAt: now, data }),
        nextAttemptAt: now,
        createdAt: now,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: schema.outbox.id });
  return rows.length;
}

/** Text shown inside a chat service. Its control characters are removed, so a site name cannot
 * mention a channel or fake a link. */
const chatText = (text: string) => text.replace(/[<>@*_`~|[\]()#\\]/g, " ").replace(/\s+/g, " ");

export function renderBody(
  format: schema.WebhookFormat,
  id: string,
  payload: { type: EventType; createdAt: string; data: EventData },
): string {
  const url = toAppUrl(payload.data.path);
  const line = `CrawlPact: ${chatText(payload.data.site)} - ${chatText(payload.data.summary)}`;
  if (format === "slack") return JSON.stringify({ text: `${line}\n${url}` });
  if (format === "discord")
    return JSON.stringify({ content: `${line}\n${url}`, allowed_mentions: { parse: [] } });
  if (format === "teams")
    return JSON.stringify({
      type: "message",
      attachments: [
        {
          contentType: "application/vnd.microsoft.card.adaptive",
          content: {
            type: "AdaptiveCard",
            version: "1.4",
            body: [{ type: "TextBlock", text: line, wrap: true }],
            actions: [{ type: "Action.OpenUrl", title: "Open in CrawlPact", url }],
          },
        },
      ],
    });
  return JSON.stringify({
    id,
    type: payload.type,
    createdAt: payload.createdAt,
    data: { site: payload.data.site, summary: payload.data.summary, url },
  });
}

/** `t=<unix>,v1=<hex HMAC-SHA256 of "t.body">`. */
export async function signBody(secret: string, body: string, at = Date.now()): Promise<string> {
  const ts = Math.floor(at / 1000);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${body}`));
  const hex = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
  return `t=${ts},v1=${hex}`;
}

export type OutboxRow = typeof schema.outbox.$inferSelect;
export type Send = (
  url: string,
  body: string,
  headers: Record<string, string>,
) => Promise<SafePostResult>;

type Verdict =
  | { state: "sent"; receipt: string }
  | { state: "cancelled" | "uncertain" | "dead"; error: string }
  | { state: "retry"; error: string; afterSeconds: number | null };

/** Rights and state are read again here, because either may have changed since the event queued. */
export async function deliverWebhook(
  db: Database,
  row: OutboxRow,
  send: Send,
  interrupted = false,
): Promise<Verdict> {
  const [endpoint] = await db
    .select({ endpoint: t, planId: schema.users.planId })
    .from(t)
    .innerJoin(schema.users, eq(schema.users.id, t.userId))
    .where(and(eq(t.id, row.targetId), eq(t.userId, row.userId)))
    .limit(1);
  if (!endpoint) return { state: "cancelled", error: "webhook deleted" };
  const { endpoint: e, planId } = endpoint;
  if (e.state !== "active") return { state: "cancelled", error: "webhook paused" };
  if ((await getPlan(db, planId, row.userId)).guardLevel < WEBHOOK_GUARD_LEVEL)
    return { state: "cancelled", error: "plan no longer includes webhooks" };
  if (interrupted && e.format !== "generic")
    return { state: "uncertain", error: "worker stopped during send" };
  const body = renderBody(e.format, row.id, JSON.parse(row.payload));
  const headers: Record<string, string> =
    e.format === "generic"
      ? {
          "CrawlPact-Event-Id": row.id,
          "CrawlPact-Signature": await signBody(await secretFor(e.id, e.secretVersion), body),
        }
      : {};
  const r = await send(await unseal("webhook-url", e.urlCiphertext), body, headers);
  if (r.outcome === "not_sent") return { state: "dead", error: r.reason };
  // A generic receiver can drop a repeated event id. A chat service cannot, so an uncertain post
  // there is held for a person instead of risking a second message.
  if (r.outcome === "uncertain")
    return e.format === "generic"
      ? { state: "retry", error: r.reason, afterSeconds: null }
      : { state: "uncertain", error: r.reason };
  if (r.status >= 200 && r.status < 300) return { state: "sent", receipt: `HTTP ${r.status}` };
  if (r.status === 408 || r.status === 429 || r.status >= 500)
    return { state: "retry", error: `HTTP ${r.status}`, afterSeconds: r.retryAfterSeconds };
  return { state: "dead", error: `HTTP ${r.status}` };
}

export type Deliver = (db: Database, row: OutboxRow, interrupted: boolean) => Promise<Verdict>;

/** Claims due rows under a lease and delivers them. An expired lease means a worker stopped
 * mid-send, so the row is treated as an uncertain send rather than a fresh one. */
export async function dispatchOutbox(
  db: Database,
  deliver: Record<"email" | "webhook", Deliver>,
  options: { limit?: number; only?: string; now?: Date } = {},
): Promise<{ sent: number; retried: number; stopped: number }> {
  const o = schema.outbox;
  const now = options.now ?? new Date();
  const at = now.toISOString();
  const totals = { sent: 0, retried: 0, stopped: 0 };
  const channels = (
    [
      ["webhook", "feature_webhooks_enabled"],
      ["email", "feature_report_email_enabled"],
    ] as const
  ).map(async ([c, flag]) => ((await getBoolConfig(db, flag, false)) ? c : null));
  const open = (await Promise.all(channels)).filter((c) => c !== null);
  if (!open.length) return totals;

  const due = await db
    .select()
    .from(o)
    .where(
      and(
        options.only ? eq(o.id, options.only) : undefined,
        or(...open.map((c) => eq(o.channel, c))),
        or(
          and(eq(o.state, "queued"), lte(o.nextAttemptAt, at)),
          and(eq(o.state, "sending"), lte(o.leaseUntil, at)),
        ),
      ),
    )
    .orderBy(asc(o.nextAttemptAt))
    .limit(options.limit ?? 100);

  for (const row of due) {
    const [claimed] = await db
      .update(o)
      .set({
        state: "sending",
        attempts: row.attempts + 1,
        leaseUntil: new Date(now.getTime() + LEASE_MS).toISOString(),
      })
      .where(and(eq(o.id, row.id), eq(o.state, row.state), eq(o.attempts, row.attempts)))
      .returning();
    if (!claimed) continue;
    let verdict: Verdict;
    try {
      verdict = await deliver[row.channel](db, claimed, row.state === "sending");
    } catch (error) {
      console.error("Outbox delivery failed", { id: row.id, error });
      verdict = { state: "retry", error: "internal error", afterSeconds: null };
    }
    if (verdict.state === "retry" && claimed.attempts >= MAX_ATTEMPTS)
      verdict = { state: "dead", error: verdict.error };
    const done = eq(o.id, row.id);
    if (verdict.state === "sent") {
      totals.sent += 1;
      await db
        .update(o)
        .set({
          state: "sent",
          sentAt: at,
          receipt: verdict.receipt,
          lastError: null,
          leaseUntil: null,
        })
        .where(done);
    } else if (verdict.state === "retry") {
      totals.retried += 1;
      const wait = Math.max(verdict.afterSeconds ?? 0, 60 * 2 ** claimed.attempts * 5);
      await db
        .update(o)
        .set({
          state: "queued",
          lastError: verdict.error,
          leaseUntil: null,
          nextAttemptAt: new Date(now.getTime() + wait * 1000).toISOString(),
        })
        .where(done);
    } else {
      totals.stopped += 1;
      await db
        .update(o)
        .set({ state: verdict.state, lastError: verdict.error, leaseUntil: null })
        .where(done);
    }
  }
  return totals;
}

export function liveSend(db: Database): Send {
  return async (url, body, headers) =>
    safePost(url, body, headers, { blocklist: await getBlockedTargetPatterns(db) });
}

/** Sends one test event now and reports what happened. */
export async function sendTestEvent(
  db: Database,
  userId: string,
  endpointId: string,
  send: Send = liveSend(db),
): Promise<{ state: OutboxRow["state"]; detail: string | null }> {
  const key = `test:${crypto.randomUUID()}`;
  const queued = await enqueueEvent(
    db,
    userId,
    "test",
    key,
    { site: "example.com", summary: "This is a test event.", path: "/app/settings/integrations/" },
    endpointId,
  );
  if (!queued) throw new ApiError("NOT_FOUND", "This webhook does not exist or is paused.");
  const o = schema.outbox;
  const mine = and(eq(o.targetId, endpointId), eq(o.dedupeKey, key));
  const [row] = await db.select({ id: o.id }).from(o).where(mine);
  const never: Deliver = async () => ({ state: "cancelled", error: "wrong channel" });
  await dispatchOutbox(
    db,
    { webhook: (d, r, i) => deliverWebhook(d, r, send, i), email: never },
    { only: row!.id },
  );
  const [after] = await db.select().from(o).where(mine);
  return { state: after!.state, detail: after!.receipt ?? after!.lastError };
}

export async function recentDeliveries(db: Database, userId: string) {
  const o = schema.outbox;
  return db
    .select({
      id: o.id,
      channel: o.channel,
      state: o.state,
      attempts: o.attempts,
      lastError: o.lastError,
      createdAt: o.createdAt,
      sentAt: o.sentAt,
    })
    .from(o)
    .where(eq(o.userId, userId))
    .orderBy(desc(o.createdAt))
    .limit(50);
}
