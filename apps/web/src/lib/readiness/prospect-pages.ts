import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { safeFetch } from "@crawlpact/scanner";
import { getBlockedTargetPatterns } from "../blocked-targets";
import { bytesToBase64Url } from "../base64url";
import type { Plan } from "../plan";
import { hashToken, newToken } from "../secret-token";
import { PROSPECT_RETENTION_DAYS } from "./prospects";

/** Bump when the wording below changes. Each lead keeps the exact text it agreed to. */
export const CONSENT_VERSION = "2026-12-26";
export const consentText = (provider: string) =>
  `${provider} may contact me about this website check.`;
export const marketingText = (provider: string) =>
  `${provider} may also send me news and offers. This is optional.`;

const httpsUrl = z
  .url({ protocol: /^https$/, message: "Use a full https:// address." })
  .max(300)
  .refine((u) => !new URL(u).username, "Remove the user name from the address.");

/** Contrast of white text on the accent must meet WCAG AA, so a theme cannot hide the button. */
function whiteContrast(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

export const prospectPageSchema = z
  .object({
    title: z.string().trim().min(3).max(80),
    intro: z.string().trim().max(400).default(""),
    providerName: z.string().trim().min(2).max(80),
    accent: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i, "Use a colour such as #1f4fd8.")
      .refine((c) => whiteContrast(c) >= 4.5, "Choose a darker colour so white text is readable.")
      .default("#1f4fd8"),
    ctaLabel: z.string().trim().max(40).nullish(),
    ctaUrl: httpsUrl.nullish(),
    privacyUrl: httpsUrl.nullish(),
    collectContact: z.boolean().default(false),
    allowedOrigins: z
      .array(httpsUrl.transform((u) => new URL(u).origin))
      .max(5)
      .default([]),
    state: z.enum(["active", "paused"]).default("active"),
  })
  .refine((p) => !p.ctaUrl === !p.ctaLabel, {
    path: ["ctaLabel"],
    message: "Give the consultation button both a label and an address.",
  })
  .refine((p) => !p.collectContact || p.privacyUrl, {
    path: ["privacyUrl"],
    message: "Add your privacy notice before you collect contact details.",
  });
export type ProspectPageInput = z.output<typeof prospectPageSchema>;
export type ProspectPage = typeof schema.prospectPages.$inferSelect;

async function checkCta(db: Database, url: string | null | undefined): Promise<void> {
  if (!url) return;
  const r = await safeFetch(url, {
    blocklist: await getBlockedTargetPatterns(db),
    timeoutMs: 8_000,
    maxBodyBytes: 1_024,
  });
  if (!r.ok || r.statusCode >= 400)
    throw new ApiError(
      "VALIDATION_FAILED",
      "The consultation address did not load. Check it and try again.",
    );
}

const values = (input: ProspectPageInput) => ({
  title: input.title,
  intro: input.intro,
  providerName: input.providerName,
  accent: input.accent,
  ctaLabel: input.ctaLabel || null,
  ctaUrl: input.ctaUrl || null,
  privacyUrl: input.privacyUrl || null,
  collectContact: input.collectContact,
  allowedOrigins: JSON.stringify([...new Set(input.allowedOrigins)]),
  state: input.state,
  updatedAt: new Date().toISOString(),
});

const limitFor = (plan: Plan, kind: "hosted" | "widget") =>
  kind === "hosted" ? plan.hostedPagesLimit : plan.widgetsLimit;

export async function createProspectPage(
  db: Database,
  userId: string,
  plan: Plan,
  kind: "hosted" | "widget",
  input: ProspectPageInput,
): Promise<string> {
  const limit = limitFor(plan, kind);
  const noun = kind === "hosted" ? "hosted pages" : "widgets";
  if (limit === 0)
    throw new ApiError("PLAN_FEATURE_REQUIRED", `Your plan does not include ${noun}.`);
  if (kind === "widget" && input.allowedOrigins.length === 0)
    throw new ApiError("VALIDATION_FAILED", "Add the website that will show the widget.");
  await checkCta(db, input.ctaUrl);
  const id = crypto.randomUUID();
  const v = values(input);
  const slug = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(12)));
  const added =
    await db.run(sql`INSERT INTO prospect_pages(id,user_id,kind,slug,title,intro,provider_name,accent,cta_label,cta_url,
      privacy_url,allowed_origins,collect_contact,state,created_at,updated_at)
    SELECT ${id},${userId},${kind},${slug},${v.title},${v.intro},${v.providerName},${v.accent},${v.ctaLabel},${v.ctaUrl},
      ${v.privacyUrl},${v.allowedOrigins},${v.collectContact ? 1 : 0},${v.state},${v.updatedAt},${v.updatedAt}
    WHERE (SELECT count(*) FROM prospect_pages WHERE user_id=${userId} AND kind=${kind})<${limit}`);
  if (!added.meta.changes)
    throw new ApiError("PLAN_FEATURE_REQUIRED", `Your plan includes ${limit} ${noun}.`);
  return id;
}

export async function updateProspectPage(
  db: Database,
  userId: string,
  id: string,
  input: ProspectPageInput,
): Promise<boolean> {
  await checkCta(db, input.state === "active" ? input.ctaUrl : null);
  const rows = await db
    .update(schema.prospectPages)
    .set(values(input))
    .where(and(eq(schema.prospectPages.id, id), eq(schema.prospectPages.userId, userId)))
    .returning({ kind: schema.prospectPages.kind });
  return rows.length > 0;
}

export async function deleteProspectPage(db: Database, userId: string, id: string) {
  const rows = await db
    .delete(schema.prospectPages)
    .where(and(eq(schema.prospectPages.id, id), eq(schema.prospectPages.userId, userId)))
    .returning({ id: schema.prospectPages.id });
  return rows.length > 0;
}

export async function listProspectPages(db: Database, userId: string): Promise<ProspectPage[]> {
  return db
    .select()
    .from(schema.prospectPages)
    .where(eq(schema.prospectPages.userId, userId))
    .orderBy(desc(schema.prospectPages.createdAt));
}

type PlanFor = (userId: string) => Promise<Plan>;

/** The page while it is on and its owner's plan still covers it. After a downgrade the oldest pages
 * stay active, up to the new limit. */
async function covered(db: Database, page: ProspectPage | undefined, planFor: PlanFor) {
  if (!page || page.state !== "active") return null;
  const plan = await planFor(page.userId);
  const older = await db.get<{ n: number }>(
    sql`SELECT count(*) AS n FROM prospect_pages WHERE user_id=${page.userId} AND kind=${page.kind}
      AND state='active' AND (created_at,id)<(${page.createdAt},${page.id})`,
  );
  return (older?.n ?? 0) < limitFor(plan, page.kind) ? { page, plan } : null;
}

/** The page behind a public slug. */
export async function livePage(
  db: Database,
  slug: string,
  kind: "hosted" | "widget",
  planFor: PlanFor,
): Promise<{ page: ProspectPage; plan: Plan } | null> {
  const [page] = await db
    .select()
    .from(schema.prospectPages)
    .where(and(eq(schema.prospectPages.slug, slug), eq(schema.prospectPages.kind, kind)))
    .limit(1);
  return covered(db, page, planFor);
}

// --- Leads -------------------------------------------------------------------------------------

export const leadSchema = z.object({
  email: z.email("Enter an email address, such as name@example.com.").max(200),
  name: z.string().trim().max(100).optional(),
  contactConsent: z.literal(true, "Tick the box to share your contact details."),
  marketingConsent: z.boolean().default(false),
});

/** Saves details a visitor chose to give. Nothing is emailed: the address is unconfirmed. */
export async function saveLead(
  db: Database,
  page: ProspectPage,
  prospectId: string,
  input: z.output<typeof leadSchema>,
): Promise<{ withdrawToken: string }> {
  const { token, hash } = await newToken();
  const now = new Date();
  const text = [
    consentText(page.providerName),
    ...(input.marketingConsent ? [marketingText(page.providerName)] : []),
  ].join(" ");
  const rows = await db
    .insert(schema.leads)
    .values({
      id: crypto.randomUUID(),
      userId: page.userId,
      prospectId,
      name: input.name || null,
      email: input.email.toLowerCase(),
      contactConsent: true,
      marketingConsent: input.marketingConsent,
      consentVersion: CONSENT_VERSION,
      consentText: text,
      withdrawHash: hash,
      expiresAt: new Date(now.getTime() + PROSPECT_RETENTION_DAYS * 86_400_000).toISOString(),
      createdAt: now.toISOString(),
    })
    .onConflictDoNothing()
    .returning({ id: schema.leads.id });
  if (!rows.length)
    throw new ApiError("IDEMPOTENCY_CONFLICT", "Contact details were already sent for this check.");
  return { withdrawToken: token };
}

/** Withdrawal deletes the contact details at once. */
export async function withdrawLead(db: Database, token: string): Promise<boolean> {
  const rows = await db
    .delete(schema.leads)
    .where(eq(schema.leads.withdrawHash, await hashToken(token)))
    .returning({ id: schema.leads.id });
  return rows.length > 0;
}

export async function deleteLead(db: Database, userId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(schema.leads)
    .where(and(eq(schema.leads.id, id), eq(schema.leads.userId, userId)))
    .returning({ id: schema.leads.id });
  return rows.length > 0;
}

export async function listLeads(db: Database, userId: string) {
  const l = schema.leads;
  return db
    .select({
      createdAt: l.createdAt,
      origin: schema.prospects.origin,
      name: l.name,
      email: l.email,
      marketingConsent: l.marketingConsent,
      consentText: l.consentText,
    })
    .from(l)
    .innerJoin(schema.prospects, eq(schema.prospects.id, l.prospectId))
    .where(eq(l.userId, userId))
    .orderBy(desc(l.createdAt))
    .limit(5_000);
}

/** The page a visitor's check came from, while it still collects contact details. An old result
 * link must not collect contacts for a page that no longer works. */
export async function pageForLead(
  db: Database,
  pageId: string,
  planFor: PlanFor,
): Promise<ProspectPage | null> {
  const t = schema.prospectPages;
  const [page] = await db
    .select()
    .from(t)
    .where(and(eq(t.id, pageId), eq(t.collectContact, true)))
    .limit(1);
  return (await covered(db, page, planFor))?.page ?? null;
}

export async function leadForProspect(db: Database, userId: string, prospectId: string) {
  const [lead] = await db
    .select()
    .from(schema.leads)
    .where(and(eq(schema.leads.userId, userId), eq(schema.leads.prospectId, prospectId)))
    .limit(1);
  return lead ?? null;
}
