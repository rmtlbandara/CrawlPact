import { and, asc, desc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { FIX_GUIDES, PERFORMANCE_SOURCES, openIssues } from "@crawlpact/readiness";
import type { CheckId, ReadinessAssessment } from "@crawlpact/readiness";
import { getAgencyBrandProfile } from "../agency-brand-profile";
import { createNotificationOnce } from "../notifications";
import { getPlan } from "../plan";
import type { Plan } from "../plan";
import { hashToken, newToken, seal } from "../secret-token";
import { listIssues, latestReadiness, readinessHistory } from "./service";
import { getComparison, listComparisons } from "./prospects";
import { currentPagesAtRisk, loadImports, summarizeImports } from "./performance";
import type { PdfBlock } from "./pdf";
import { queueConfirmation, reportEmailRow, withinScheduleLimit } from "./email";
import { enqueueEvent } from "./events";
import { isTimeZone, nextRun, periodKey } from "./schedule";

export const REPORT_LINK_DAYS = 90;
const DAY = 86_400_000;

type Metrics = { label: string; value: string }[];

/** A frozen report version. It holds only what the page prints, never a key to live data. */
export type ReportSnapshot = {
  version: 1;
  site: string;
  origin: string;
  preparedAt: string;
  observedAt: string | null;
  brand: { agencyName: string | null; logoUrl: string | null } | null;
  message: string;
  score: number | null;
  scoreNote: string;
  coveragePercent: number | null;
  modelVersion: string | null;
  policyScore: number | null;
  dimensions: { label: string; percent: number | null }[];
  history: { observedAt: string; score: number | null; modelVersion: string }[];
  issues: { label: string; summary: string; firstSeenAt: string | null; actions: string[] }[];
  resolved: { label: string; resolvedAt: string }[];
  performance: {
    source: string;
    period: string;
    metrics: Metrics;
    previous: { period: string; metrics: Metrics } | null;
  }[];
  pagesAtRisk: number;
  comparison: { peer: string; createdAt: string; gap: number | null; note: string } | null;
  limitations: string[];
};

const number = (n: number) => n.toLocaleString("en-US");
function metricRows(totals: ReturnType<typeof summarizeImports>[number]["totals"]): Metrics {
  const rows: Metrics = [];
  const add = (label: string, value: number | null) => {
    if (value !== null) rows.push({ label, value: number(value) });
  };
  add("Clicks", totals.clicks);
  add("Impressions", totals.impressions);
  add("Citations", totals.citations);
  add("Sessions", totals.sessions);
  if (totals.clicks !== null)
    rows.push({
      label: "CTR",
      value: totals.ctr === null ? "Unavailable" : `${(totals.ctr * 100).toFixed(1)}%`,
    });
  return rows;
}

type DomainRow = typeof schema.domains.$inferSelect;

/** Builds a report from saved evidence only. It never starts a scan. */
export async function buildReport(
  db: Database,
  domain: DomainRow,
  plan: Plan,
  message = "",
): Promise<ReportSnapshot> {
  const [latest, history, issues, imports, comparisons, brand] = await Promise.all([
    latestReadiness(db, domain.id),
    readinessHistory(db, domain.id, 12),
    listIssues(db, domain.id),
    loadImports(db, domain.id),
    listComparisons(db, domain.ownerUserId, domain.id),
    plan.agencyBrandingEnabled ? getAgencyBrandProfile(db, domain.ownerUserId) : null,
  ]);
  const a: ReadinessAssessment | null = latest?.assessment ?? null;
  const risks = await currentPagesAtRisk(db, domain.id, imports);
  const last = comparisons[0]
    ? await getComparison(db, domain.ownerUserId, comparisons[0].id)
    : null;
  const label = (id: string) => a?.checks.find((c) => c.id === id)?.label ?? id;
  return {
    version: 1,
    site: domain.displayName,
    origin: domain.canonicalOrigin,
    preparedAt: new Date().toISOString(),
    observedAt: latest?.observedAt ?? null,
    brand,
    message,
    score: a?.score.state === "scored" ? a.score.value : null,
    scoreNote: !a
      ? "This site has no readiness result yet."
      : a.score.state === "withheld"
        ? `No score. ${a.score.reasons.join(" ")}`
        : `Based on ${a.score.coveragePercent}% of the checks that apply.`,
    coveragePercent: a?.score.coveragePercent ?? null,
    modelVersion: a?.modelVersion ?? null,
    policyScore: domain.currentScore,
    dimensions: (a?.dimensions ?? [])
      .filter((d) => d.applicable > 0)
      .map((d) => ({
        label: d.label,
        percent: d.evaluated ? Math.round((100 * d.earned) / d.evaluated) : null,
      })),
    history: history
      .map(({ observedAt, score, modelVersion }) => ({ observedAt, score, modelVersion }))
      .reverse(),
    issues: a
      ? openIssues(a).map((c) => ({
          label: c.label,
          summary: c.summary,
          firstSeenAt:
            issues.find((i) => i.checkId === c.id && i.state !== "resolved")?.firstSeenAt ?? null,
          actions: FIX_GUIDES[c.id].correction,
        }))
      : [],
    resolved: issues
      .filter((i) => i.resolvedAt && Date.now() - Date.parse(i.resolvedAt) < 92 * DAY)
      // A problem that came back is in the list above, not in the list of fixes.
      .filter((i) => !issues.some((o) => o.checkId === i.checkId && o.episode > i.episode))
      .map((i) => ({ label: label(i.checkId as CheckId), resolvedAt: i.resolvedAt! })),
    performance: summarizeImports(imports).map((p) => ({
      source: PERFORMANCE_SOURCES[p.source].label,
      period: `${p.periodStart} to ${p.periodEnd}`,
      metrics: metricRows(p.totals),
      previous: p.previous
        ? {
            period: `${p.previous.periodStart} to ${p.previous.periodEnd}`,
            metrics: metricRows(p.previous.totals),
          }
        : null,
    })),
    pagesAtRisk: new Set(risks.map((r) => r.page)).size,
    comparison: last
      ? {
          peer: new URL(last.peerOrigin).hostname,
          createdAt: last.createdAt,
          gap: last.comparison.scoreGap,
          note: last.comparison.comparability.comparable
            ? "Both sites were checked the same way."
            : `Not ranked. ${last.comparison.comparability.reasons.join(" ")}`,
        }
      : null,
    limitations: [
      ...(a?.limitations ?? []),
      ...(imports.length
        ? ["Performance figures come from files you imported. Sources are never added together."]
        : []),
    ],
  };
}

const date = (iso: string) => iso.slice(0, 10);

export function reportBlocks(r: ReportSnapshot): PdfBlock[] {
  const out: PdfBlock[] = [];
  const add = (kind: PdfBlock["kind"], text: string) => out.push({ kind, text });
  add("title", `AI search readiness: ${r.site}`);
  if (r.brand?.agencyName) add("text", `Prepared by ${r.brand.agencyName}`);
  add(
    "text",
    `${r.origin}. Prepared ${date(r.preparedAt)}. ${r.observedAt ? `Checked ${date(r.observedAt)}.` : ""}`,
  );
  if (r.message) add("text", r.message);
  add("heading", "Result");
  add("text", r.score === null ? r.scoreNote : `Score: ${r.score} of 100. ${r.scoreNote}`);
  for (const d of r.dimensions)
    add("bullet", `${d.label}: ${d.percent === null ? "not enough evidence" : `${d.percent}%`}`);
  if (r.policyScore !== null) add("text", `Crawler policy score: ${r.policyScore} of 100.`);
  add("heading", "What to fix first");
  if (!r.issues.length) add("text", "No open issue was found in the checks we could make.");
  for (const i of r.issues) {
    add("text", `${i.label}${i.firstSeenAt ? ` (first seen ${date(i.firstSeenAt)})` : ""}`);
    add("bullet", i.summary);
    for (const step of i.actions) add("bullet", step);
  }
  if (r.resolved.length) {
    add("heading", "Resolved in the last 90 days");
    for (const i of r.resolved) add("bullet", `${i.label}: ${date(i.resolvedAt)}`);
  }
  if (r.performance.length) {
    add("heading", "AI search activity");
    const line = (m: Metrics) => m.map((x) => `${x.label} ${x.value}`).join(", ");
    for (const p of r.performance) {
      add("text", `${p.source}, ${p.period}: ${line(p.metrics)}`);
      if (p.previous) add("bullet", `Previous, ${p.previous.period}: ${line(p.previous.metrics)}`);
    }
    if (r.pagesAtRisk) add("text", `Pages at risk: ${r.pagesAtRisk}.`);
  }
  if (r.comparison) {
    add("heading", "Comparison");
    const gap = r.comparison.gap;
    add(
      "text",
      `${r.comparison.peer}, ${date(r.comparison.createdAt)}. ${gap === null ? "" : `${Math.abs(gap)} points ${gap < 0 ? "behind" : "ahead"}. `}${r.comparison.note}`,
    );
  }
  add("heading", "How to read this");
  for (const l of r.limitations) add("bullet", l);
  if (r.modelVersion) add("text", `Scoring version ${r.modelVersion}.`);
  return out;
}

// --- Report links ------------------------------------------------------------------------------

/** Private reports start at client portal level 1. */
export const REPORT_LEVEL = 1;
export const REPORT_PLAN_MESSAGE =
  "Client reports need a paid plan. You can still print your own result.";

/** Saves a frozen report. For a schedule, the report and its email are saved together or not at
 * all, and a second run for the same date returns null. */
export async function publishReport(
  db: Database,
  domain: DomainRow,
  snapshot: ReportSnapshot,
  schedule?: { row: typeof schema.reportSchedules.$inferSelect; periodKey: string },
): Promise<{ id: string; token: string; expiresAt: string } | null> {
  const { token, hash } = await newToken();
  const id = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + REPORT_LINK_DAYS * DAY).toISOString();
  const insert = db
    .insert(schema.reportDeliveries)
    .values({
      id,
      userId: domain.ownerUserId,
      domainId: domain.id,
      scheduleId: schedule?.row.id ?? null,
      periodKey: schedule?.periodKey ?? now.toISOString(),
      snapshot: JSON.stringify(snapshot),
      tokenHash: hash,
      expiresAt,
      createdAt: now.toISOString(),
    })
    .onConflictDoNothing()
    .returning({ id: schema.reportDeliveries.id });
  const email = schedule && (await reportEmailRow(schedule.row, schedule.periodKey, { id, token }));
  const [rows] = email
    ? await db.batch([insert, db.insert(schema.outbox).values(email).onConflictDoNothing()])
    : [await insert];
  return rows.length ? { id, token, expiresAt } : null;
}

const r = schema.reportDeliveries;
export async function reportByToken(db: Database, token: string) {
  const [row] = await db
    .select()
    .from(r)
    .where(
      and(
        eq(r.tokenHash, await hashToken(token)),
        isNull(r.revokedAt),
        gt(r.expiresAt, new Date().toISOString()),
      ),
    )
    .limit(1);
  return row ? { row, snapshot: JSON.parse(row.snapshot) as ReportSnapshot } : null;
}

export async function ownedReport(db: Database, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(r)
    .where(and(eq(r.id, id), eq(r.userId, userId)))
    .limit(1);
  return row ? { row, snapshot: JSON.parse(row.snapshot) as ReportSnapshot } : null;
}

export async function listReports(db: Database, userId: string, domainId?: string) {
  return db
    .select({
      id: r.id,
      domainId: r.domainId,
      site: schema.domains.displayName,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      revokedAt: r.revokedAt,
      views: r.views,
      acknowledgedAt: r.acknowledgedAt,
      acknowledgedBy: r.acknowledgedBy,
      scheduled: sql<number>`${r.scheduleId} IS NOT NULL`,
    })
    .from(r)
    .innerJoin(schema.domains, eq(schema.domains.id, r.domainId))
    .where(and(eq(r.userId, userId), domainId ? eq(r.domainId, domainId) : undefined))
    .orderBy(desc(r.createdAt))
    .limit(100);
}

export async function revokeReport(db: Database, userId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(r)
    .set({ revokedAt: new Date().toISOString() })
    .where(and(eq(r.id, id), eq(r.userId, userId), isNull(r.revokedAt)))
    .returning({ id: r.id });
  return rows.length > 0;
}

/** A replacement link for a saved report. The old link stops working. */
export async function renewReport(db: Database, userId: string, id: string) {
  const { token, hash } = await newToken();
  const expiresAt = new Date(Date.now() + REPORT_LINK_DAYS * DAY).toISOString();
  const rows = await db
    .update(r)
    .set({ tokenHash: hash, expiresAt, revokedAt: null })
    .where(and(eq(r.id, id), eq(r.userId, userId)))
    .returning({ id: r.id });
  return rows.length ? { token, expiresAt } : null;
}

export const countReportView = (db: Database, id: string) =>
  db.run(sql`UPDATE report_deliveries SET views=views+1 WHERE id=${id}`);

/** Records that a client read this exact version. It never approves or changes a policy baseline. */
export async function acknowledgeReport(
  db: Database,
  token: string,
  name: string,
): Promise<string | null> {
  const found = await reportByToken(db, token);
  if (!found) return null;
  if (found.row.acknowledgedAt) return found.row.acknowledgedAt;
  const at = new Date().toISOString();
  await db
    .update(r)
    .set({ acknowledgedAt: at, acknowledgedBy: name })
    .where(and(eq(r.id, found.row.id), isNull(r.acknowledgedAt)));
  return at;
}

// --- Schedules ---------------------------------------------------------------------------------

export const scheduleSchema = z
  .object({
    domainId: z.string().max(64),
    email: z.email("Enter an email address, such as name@example.com.").max(200).nullish(),
    frequency: z.enum(["weekly", "monthly"]),
    day: z.number().int().min(0).max(28),
    hour: z.number().int().min(0).max(23),
    timeZone: z.string().max(60).refine(isTimeZone, "Choose a time zone from the list."),
  })
  .refine((s) => (s.frequency === "weekly" ? s.day <= 6 : s.day >= 1), {
    path: ["day"],
    message: "Choose a valid day.",
  });

const s = schema.reportSchedules;

export async function createSchedule(
  db: Database,
  userId: string,
  plan: Plan,
  input: z.output<typeof scheduleSchema>,
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  const { token, hash } = await newToken();
  const now = new Date();
  const email = input.email?.toLowerCase() || null;
  const added =
    await db.run(sql`INSERT INTO report_schedules(id,user_id,domain_id,email,email_state,frequency,day,hour,time_zone,state,
      recipient_hash,recipient_token,next_run_at,created_at,updated_at)
    SELECT ${id},${userId},${input.domainId},${email},${email ? "unverified" : "none"},${input.frequency},${input.day},
      ${input.hour},${input.timeZone},'active',${hash},${email ? await seal("email", token) : null},${nextRun(input, now).toISOString()},${now.toISOString()},${now.toISOString()}
    WHERE (SELECT count(*) FROM report_schedules WHERE user_id=${userId})<${plan.reportDestinationsLimit}`);
  if (!added.meta.changes)
    throw new ApiError(
      "PLAN_FEATURE_REQUIRED",
      plan.reportDestinationsLimit
        ? `Your plan includes ${plan.reportDestinationsLimit} scheduled report${plan.reportDestinationsLimit === 1 ? "" : "s"}.`
        : "Your plan does not include scheduled reports. You can still create a report by hand.",
    );
  if (email) await queueConfirmation(db, userId, id, token);
  return { id };
}

export async function listSchedules(db: Database, userId: string) {
  return db
    .select({
      id: s.id,
      domainId: s.domainId,
      site: schema.domains.displayName,
      email: s.email,
      emailState: s.emailState,
      frequency: s.frequency,
      day: s.day,
      hour: s.hour,
      timeZone: s.timeZone,
      state: s.state,
      nextRunAt: s.nextRunAt,
    })
    .from(s)
    .innerJoin(schema.domains, eq(schema.domains.id, s.domainId))
    .where(eq(s.userId, userId))
    .orderBy(asc(s.createdAt));
}

export async function changeSchedule(
  db: Database,
  userId: string,
  id: string,
  action: "pause" | "resume" | "delete",
): Promise<boolean> {
  const mine = and(eq(s.id, id), eq(s.userId, userId));
  if (action === "delete")
    return (await db.delete(s).where(mine).returning({ id: s.id })).length > 0;
  const [row] = await db.select().from(s).where(mine).limit(1);
  if (!row) return false;
  await db
    .update(s)
    .set({
      state: action === "pause" ? "paused" : "active",
      // A long pause must not send every missed report on resume.
      nextRunAt: nextRun(row, new Date()).toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .where(mine);
  return true;
}

/** The recipient's own choice, made from their emailed link. */
export async function setRecipient(
  db: Database,
  token: string,
  choice: "confirm" | "unsubscribe",
): Promise<{ site: string } | null> {
  const hash = await hashToken(token);
  const [row] = await db
    .select({ id: s.id, state: s.emailState, site: schema.domains.displayName })
    .from(s)
    .innerJoin(schema.domains, eq(schema.domains.id, s.domainId))
    .where(eq(s.recipientHash, hash))
    .limit(1);
  if (!row || (choice === "confirm" && !["unverified", "verified"].includes(row.state)))
    return null;
  const now = new Date().toISOString();
  await db
    .update(s)
    .set(
      choice === "confirm"
        ? { emailState: "verified", verifiedAt: now, updatedAt: now }
        : { emailState: "unsubscribed", updatedAt: now },
    )
    .where(eq(s.id, row.id));
  return { site: row.site };
}

/** After this long, a report that cannot be made is skipped, so it cannot block later ones. */
const GIVE_UP_MS = DAY;

/**
 * Prepares due reports. The schedule moves to its next date only when every step is done, so a
 * failure is tried again in the next hour. Each step is safe to repeat: (schedule, date) is unique
 * for the report, and the email, the notice and the event each have a key.
 */
export async function runDueSchedules(db: Database, now = new Date(), limit = 200) {
  const at = now.toISOString();
  const due = await db
    .select({ schedule: s, domain: schema.domains, planId: schema.users.planId })
    .from(s)
    .innerJoin(schema.domains, eq(schema.domains.id, s.domainId))
    .innerJoin(schema.users, eq(schema.users.id, s.userId))
    .where(
      and(
        eq(s.state, "active"),
        lte(s.nextRunAt, at),
        isNull(schema.domains.deletedAt),
        eq(schema.users.status, "active"),
      ),
    )
    .orderBy(asc(s.nextRunAt))
    .limit(limit);
  let prepared = 0;
  for (const { schedule, domain, planId } of due) {
    const run = new Date(schedule.nextRunAt!);
    try {
      if (await prepareScheduled(db, schedule, domain, planId, periodKey(schedule, run)))
        prepared += 1;
    } catch (error) {
      console.error("Scheduled report failed", { scheduleId: schedule.id, error });
      if (now.getTime() - run.getTime() < GIVE_UP_MS) continue;
    }
    await db
      .update(s)
      .set({ nextRunAt: nextRun(schedule, now).toISOString(), updatedAt: at })
      .where(and(eq(s.id, schedule.id), eq(s.nextRunAt, schedule.nextRunAt!)));
  }
  return { due: due.length, prepared };
}

/** True when this run made the report. A later attempt finds it and finishes the other steps. */
async function prepareScheduled(
  db: Database,
  schedule: typeof schema.reportSchedules.$inferSelect,
  domain: DomainRow,
  planId: string,
  key: string,
): Promise<boolean> {
  const plan = await getPlan(db, planId, schedule.userId);
  if (!(await withinScheduleLimit(db, schedule, plan))) return false;
  const saved = async () =>
    (
      await db
        .select({ id: r.id })
        .from(r)
        .where(and(eq(r.scheduleId, schedule.id), eq(r.periodKey, key)))
        .limit(1)
    )[0]?.id;
  let id = await saved();
  let made = false;
  if (!id) {
    const report = await publishReport(db, domain, await buildReport(db, domain, plan), {
      row: schedule,
      periodKey: key,
    });
    made = report !== null;
    id = report?.id ?? (await saved());
  }
  if (!id) throw new Error("The report was not saved.");
  const dedupeKey = `report_ready:${schedule.id}:${key}`;
  const actionPath = `/app/reports/${id}/`;
  await createNotificationOnce(db, {
    userId: schedule.userId,
    domainId: domain.id,
    type: "platform_notice",
    category: "report_sharing",
    title: `Your report for ${domain.displayName} is ready`,
    body: "Review it, then share the private link with your client.",
    sourceType: "shared_report",
    sourceId: id,
    dedupeKey,
    actionPath,
  });
  await enqueueEvent(db, schedule.userId, "report_ready", dedupeKey, {
    site: domain.displayName,
    summary: "A scheduled report is ready.",
    path: actionPath,
  });
  return made;
}
