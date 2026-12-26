import { and, eq, sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { toPublicUrl } from "../origin";
import { getPlan } from "../plan";
import type { Plan } from "../plan";
import { hashToken, seal, unseal } from "../secret-token";
import type { Deliver } from "./webhooks";

/** The Cloudflare Email Sending binding. Only the calls used here are described. */
export type EmailBinding = {
  send(message: {
    from: { email: string; name: string };
    to: string;
    subject: string;
    text: string;
    html: string;
    headers?: Record<string, string>;
  }): Promise<{ messageId: string }>;
};

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** One plain layout for every message: a sentence, one button, and why the person got it. */
export function renderEmail(parts: {
  lines: string[];
  action: { label: string; url: string };
  footer: string;
  stopUrl: string;
}): { text: string; html: string } {
  const { lines, action, footer, stopUrl } = parts;
  return {
    text: [
      ...lines,
      `${action.label}: ${action.url}`,
      footer,
      `Stop these emails: ${stopUrl}`,
    ].join("\n\n"),
    html: `<!doctype html><html lang="en"><body style="font:16px/1.5 system-ui,sans-serif;color:#17202e;max-width:560px;margin:24px auto;padding:0 16px">${lines
      .map((l) => `<p>${escapeHtml(l)}</p>`)
      .join(
        "",
      )}<p><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:12px 18px;background:#1f4fd8;color:#fff;border-radius:6px;text-decoration:none">${escapeHtml(action.label)}</a></p><p style="font-size:13px;color:#4a5568">${escapeHtml(footer)} <a href="${escapeHtml(stopUrl)}">Stop these emails</a>.</p></body></html>`,
  };
}

/** Header-safe single line. */
const line = (s: string) => s.replace(/[\r\n]+/g, " ").slice(0, 120);

type EmailPayload =
  | { kind: "confirm"; sealedToken: string }
  | { kind: "report"; reportId: string; sealedToken: string; sealedStop: string };

type Schedule = typeof schema.reportSchedules.$inferSelect;

/** After a downgrade the oldest active schedules keep running, up to the new limit. */
export async function withinScheduleLimit(
  db: Database,
  schedule: Schedule,
  plan: Plan,
): Promise<boolean> {
  const older = await db.get<{ n: number }>(
    sql`SELECT count(*) AS n FROM report_schedules WHERE user_id=${schedule.userId} AND state='active'
      AND (created_at,id)<(${schedule.createdAt},${schedule.id})`,
  );
  return (older?.n ?? 0) < plan.reportDestinationsLimit;
}

export async function queueConfirmation(
  db: Database,
  userId: string,
  scheduleId: string,
  token: string,
): Promise<void> {
  const row = emailRow(userId, scheduleId, "confirm", {
    kind: "confirm",
    sealedToken: await seal("email", token),
  });
  await db.insert(schema.outbox).values(row).onConflictDoNothing();
}

/** The queue row of a scheduled report, saved in the same batch as the report. Null when nobody
 * confirmed the address. */
export async function reportEmailRow(
  schedule: Schedule,
  periodKey: string,
  report: { id: string; token: string },
) {
  if (schedule.emailState !== "verified" || !schedule.recipientToken) return null;
  return emailRow(schedule.userId, schedule.id, periodKey, {
    kind: "report",
    reportId: report.id,
    sealedToken: await seal("email", report.token),
    sealedStop: schedule.recipientToken,
  });
}

function emailRow(userId: string, targetId: string, dedupeKey: string, payload: EmailPayload) {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    userId,
    channel: "email" as const,
    targetId,
    dedupeKey,
    payload: JSON.stringify(payload),
    nextAttemptAt: now,
    createdAt: now,
  };
}

/** The address never received the message, so nobody can have been emailed twice. */
const NOT_ACCEPTED = /E_(?:RATE_LIMIT|DAILY_LIMIT|DAILY_LIMIT_EXCEEDED|RATE_LIMIT_EXCEEDED)/;
const REFUSED = /E_[A-Z_]+/;

export function emailDelivery(
  binding: EmailBinding | undefined,
  from: string | undefined,
): Deliver {
  return async (db, row, interrupted) => {
    if (!binding || !from) return { state: "dead", error: "email is not configured" };
    // Mail has no idempotency key, so a send with an unknown outcome is never repeated.
    if (interrupted) return { state: "uncertain", error: "worker stopped during send" };
    const s = schema.reportSchedules;
    const [found] = await db
      .select({
        schedule: s,
        domain: schema.domains,
        planId: schema.users.planId,
        account: schema.users.status,
      })
      .from(s)
      .innerJoin(schema.domains, eq(schema.domains.id, s.domainId))
      .innerJoin(schema.users, eq(schema.users.id, s.userId))
      .where(and(eq(s.id, row.targetId), eq(s.userId, row.userId)))
      .limit(1);
    if (!found?.schedule.email) return { state: "cancelled", error: "schedule deleted" };
    const { schedule, domain, planId, account } = found;
    if (domain.deletedAt || account !== "active")
      return { state: "cancelled", error: "site or account closed" };
    const to = found.schedule.email;
    const payload = JSON.parse(row.payload) as EmailPayload;
    const needs = payload.kind === "confirm" ? "unverified" : "verified";
    if (schedule.emailState !== needs)
      return { state: "cancelled", error: `recipient is ${schedule.emailState}` };
    const token = await unseal("email", payload.sealedToken);
    if (payload.kind === "report") {
      const plan = await getPlan(db, planId, row.userId);
      if (schedule.state !== "active" || !(await withinScheduleLimit(db, schedule, plan)))
        return { state: "cancelled", error: "schedule paused or not in plan" };
      const [report] = await db
        .select()
        .from(schema.reportDeliveries)
        .where(eq(schema.reportDeliveries.id, payload.reportId));
      // A renewed report has a new link, which its owner shares. The old one would not open.
      if (
        !report ||
        report.revokedAt ||
        report.expiresAt <= new Date().toISOString() ||
        report.tokenHash !== (await hashToken(token))
      )
        return { state: "cancelled", error: "report link ended or replaced" };
    }
    const stop = payload.kind === "confirm" ? token : await unseal("email", payload.sealedStop);
    const recipientUrl = toPublicUrl(`/shared/recipient/${stop}/`);
    const message =
      payload.kind === "confirm"
        ? {
            subject: line(`Confirm reports for ${domain.displayName}`),
            ...renderEmail({
              lines: [
                `Someone asked CrawlPact to send you website reports for ${domain.displayName}.`,
                "Confirm only if you expected this. If you do nothing, you will not get any reports.",
              ],
              action: { label: "Confirm reports", url: recipientUrl },
              footer: "You got this one message because your address was entered as a recipient.",
              stopUrl: recipientUrl,
            }),
          }
        : {
            subject: line(`Website report for ${domain.displayName}`),
            ...renderEmail({
              lines: [`Your latest report for ${domain.displayName} is ready.`],
              action: {
                label: "Open the report",
                url: toPublicUrl(`/shared/report/${token}/`),
              },
              footer: "You confirmed that you want these reports. The link is private.",
              stopUrl: recipientUrl,
            }),
          };
    try {
      const sent = await binding.send({
        from: { email: from, name: "CrawlPact reports" },
        to,
        ...message,
      });
      return { state: "sent", receipt: `accepted ${sent.messageId}` };
    } catch (error) {
      const text = `${(error as { code?: string }).code ?? ""} ${error instanceof Error ? error.message : ""}`;
      const code = REFUSED.exec(text)?.[0];
      if (NOT_ACCEPTED.test(text)) return { state: "retry", error: code!, afterSeconds: 3600 };
      if (/SUPPRESS/.test(text))
        await db.update(s).set({ emailState: "suppressed" }).where(eq(s.id, schedule.id));
      return code
        ? { state: "dead", error: code }
        : { state: "uncertain", error: "no clear answer" };
    }
  };
}
