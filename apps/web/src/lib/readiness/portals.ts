import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { openIssues } from "@crawlpact/readiness";
import type { Plan } from "../plan";
import { hashToken, newToken } from "../secret-token";
import { latestReadiness } from "./service";

const DAY = 86_400_000;
export const PORTAL_DAYS = 180;
export const PORTAL_LEVEL = 2;
const MAX_PORTALS = 100;

/** Questions a client answers once. The answers never change a policy or a site's settings. */
export const QUESTIONS = {
  search: "Do you want your content to appear in AI search answers?",
  training: "Do you allow AI companies to train on your content?",
  pages: "Which pages matter most to your business?",
  approver: "Who approves website changes?",
  restrictions: "Is there anything that must never be crawled?",
} as const;
export const CHOICES = ["yes", "no", "not_sure"] as const;

const answer = z.string().trim().max(1_000).default("");
export const questionnaireSchema = z.object({
  search: z.enum(CHOICES),
  training: z.enum(CHOICES),
  pages: answer,
  approver: z.string().trim().max(120).default(""),
  restrictions: answer,
});
export type Questionnaire = z.output<typeof questionnaireSchema>;

export const portalSchema = z.object({
  name: z.string().trim().min(2).max(80),
  domainIds: z.array(z.string().max(64)).min(1).max(50),
  message: z.string().trim().max(600).default(""),
});

const t = schema.clientPortals;
const later = () => new Date(Date.now() + PORTAL_DAYS * DAY).toISOString();

/** Keeps only sites this person owns now, in one query. */
async function ownedSites(db: Database, userId: string, ids: readonly string[]) {
  return db
    .select({ id: schema.domains.id })
    .from(schema.domains)
    .where(
      and(
        inArray(schema.domains.id, [...ids]),
        eq(schema.domains.ownerUserId, userId),
        isNull(schema.domains.deletedAt),
      ),
    );
}

export async function createPortal(
  db: Database,
  userId: string,
  input: z.output<typeof portalSchema>,
): Promise<{ id: string; token: string; expiresAt: string }> {
  const ids = [...new Set(input.domainIds)];
  if ((await ownedSites(db, userId, ids)).length !== ids.length)
    throw new ApiError("NOT_FOUND", "One of these sites is not in your account.");
  const { token, hash } = await newToken();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const expiresAt = later();
  const added =
    await db.run(sql`INSERT INTO client_portals(id,user_id,name,domain_ids,message,token_hash,expires_at,created_at,updated_at)
    SELECT ${id},${userId},${input.name},${JSON.stringify(ids)},${input.message},${hash},${expiresAt},${now},${now}
    WHERE (SELECT count(*) FROM client_portals WHERE user_id=${userId} AND revoked_at IS NULL AND expires_at>${now})<${MAX_PORTALS}`);
  if (!added.meta.changes)
    throw new ApiError("VALIDATION_FAILED", `Close a portal first. You can keep ${MAX_PORTALS}.`);
  return { id, token, expiresAt };
}

export async function listPortals(db: Database, userId: string) {
  const rows = await db
    .select()
    .from(t)
    .where(eq(t.userId, userId))
    .orderBy(desc(t.createdAt))
    .limit(200);
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    message: p.message,
    domainIds: JSON.parse(p.domainIds) as string[],
    expiresAt: p.expiresAt,
    revokedAt: p.revokedAt,
    questionnaire: p.questionnaire ? (JSON.parse(p.questionnaire) as Questionnaire) : null,
    questionnaireAt: p.questionnaireAt,
  }));
}

/** `renew` replaces the link, so the old one stops working. */
export async function changePortal(
  db: Database,
  userId: string,
  id: string,
  action: "revoke" | "renew",
): Promise<{ token: string | null } | null> {
  const mine = and(eq(t.id, id), eq(t.userId, userId));
  const now = new Date().toISOString();
  const { token, hash } = await newToken();
  const rows = await db
    .update(t)
    .set(
      action === "revoke"
        ? { revokedAt: now, updatedAt: now }
        : { tokenHash: hash, expiresAt: later(), revokedAt: null, updatedAt: now },
    )
    .where(mine)
    .returning({ id: t.id });
  return rows.length ? { token: action === "renew" ? token : null } : null;
}

/** The live portal, or null for an unknown, expired, revoked or no longer included link. */
export async function portalByToken(
  db: Database,
  token: string,
  planFor: (userId: string) => Promise<Plan>,
) {
  const [row] = await db
    .select({ portal: t })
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
    .limit(1);
  if (!row) return null;
  const plan = await planFor(row.portal.userId);
  return plan.clientPortalLevel < PORTAL_LEVEL ? null : { portal: row.portal, plan };
}

/** What the client sees: results and open issues only, never account or billing data. */
export async function portalSites(db: Database, userId: string, domainIds: readonly string[]) {
  const sites = await db
    .select()
    .from(schema.domains)
    .where(
      and(
        inArray(schema.domains.id, [...domainIds]),
        eq(schema.domains.ownerUserId, userId),
        isNull(schema.domains.deletedAt),
      ),
    )
    .orderBy(schema.domains.displayName);
  return Promise.all(
    sites.map(async (site) => {
      const latest = await latestReadiness(db, site.id);
      return {
        name: site.displayName,
        origin: site.canonicalOrigin,
        policyScore: site.currentScore,
        observedAt: latest?.observedAt ?? null,
        score: latest?.assessment.score ?? null,
        issues: latest
          ? openIssues(latest.assessment).map((c) => ({ label: c.label, summary: c.summary }))
          : [],
      };
    }),
  );
}

export async function saveQuestionnaire(
  db: Database,
  portalId: string,
  answers: Questionnaire,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .update(t)
    .set({ questionnaire: JSON.stringify(answers), questionnaireAt: now, updatedAt: now })
    .where(eq(t.id, portalId));
}
