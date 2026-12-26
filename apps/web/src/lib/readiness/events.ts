import { and, eq } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";

/** Producing an event is only a database write, so any job or route can call this module. */
export const EVENT_TYPES = {
  policy_change: "A monitored policy changed",
  readiness_issue: "A readiness issue appeared or was resolved",
  pages_at_risk: "A page with AI search activity was blocked",
  report_ready: "A scheduled report is ready",
  test: "A test you sent",
} as const;
export type EventType = keyof typeof EVENT_TYPES;
export type EventData = { site: string; summary: string; path: string };

const t = schema.webhookEndpoints;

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
