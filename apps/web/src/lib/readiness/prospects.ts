import { and, desc, eq, gt, isNotNull, sql } from "drizzle-orm";
import { ApiError, normalizeTarget } from "@crawlpact/core";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import type { ReadinessAssessment } from "@crawlpact/readiness";
import { compareToPeer } from "@crawlpact/readiness";
import type { PeerComparison } from "@crawlpact/readiness";
import { createDomain, findOwnedDomainByOrigin } from "../domains";
import { getEnv } from "../env";
import { chargeOnce } from "../feature-usage";
import { unpackJson } from "../packed";
import { sha256Hex } from "../persist-scan";
import type { Plan } from "../plan";
import { getBlockedTargetPatterns } from "../blocked-targets";
import { getActiveRegistry } from "../registry-data";
import { getBoolConfig, getIntConfig } from "../runtime-config";
import { runAudit } from "../run-audit";
import { hashToken, newToken } from "../secret-token";
import { UNDECLARED, assessAudit, readinessBlob } from "./service";

const DAY = 86_400_000;
export const PROSPECT_RETENTION_DAYS = 180;
export const PROSPECT_SHARE_DAYS = 30;
/** Pages sampled besides the homepage. Equal for every one-time audit, so results compare. */
export const PUBLIC_SAMPLE_PAGES = 5;

const later = (days: number) => new Date(Date.now() + days * DAY).toISOString();

export function parseTarget(raw: string): string {
  const target = normalizeTarget(raw);
  if (!target.ok)
    throw new ApiError("AUDIT_TARGET_INVALID", "Enter a public website, such as example.com.");
  return target.normalizedOrigin;
}

type Blob = Awaited<ReturnType<typeof readinessBlob>>;
export type AuditOrigin = (db: Database, origin: string) => Promise<Blob>;

/** One bounded audit of a public site. A site we could not read is an error, never a result. */
export const auditOrigin: AuditOrigin = async (db, origin) => {
  if (getEnv().AUDIT_ENGINE_ENABLED !== "true")
    throw new ApiError("AUDIT_ENGINE_DISABLED", "The audit engine is not enabled here.");
  const registry = await getActiveRegistry(db);
  if (!registry) throw new ApiError("SERVICE_UNAVAILABLE", "No crawler registry is active.");
  const blocklist = await getBlockedTargetPatterns(db);
  const audit = await runAudit(
    origin,
    "maximum_ai_visibility",
    registry.crawlers,
    registry.rulesetVersionId,
    {
      blocklist,
      totalTimeoutMs: (await getIntConfig(db, "scan_total_timeout_seconds", 30)) * 1000,
    },
  );
  if (audit.status === "target_unavailable" || audit.status === "incomplete")
    throw new ApiError(
      "EVIDENCE_UNAVAILABLE",
      "We could not read robots.txt on that site, so there is no result. You were not charged.",
    );
  return readinessBlob(
    await assessAudit(audit, registry, {
      intent: UNDECLARED,
      importantUrls: [],
      pageLimit: PUBLIC_SAMPLE_PAGES,
      totalTimeoutMs: 15_000,
      blocklist,
    }),
  );
};

export async function assertProspectsEnabled(db: Database): Promise<void> {
  if (await getBoolConfig(db, "maintenance_mode", false))
    throw new ApiError("MAINTENANCE_MODE_ACTIVE", "New audits are paused for maintenance.");
  if (!(await getBoolConfig(db, "feature_prospects_enabled", true)))
    throw new ApiError("FEATURE_DISABLED", "New audits are paused. Saved results still open.");
}

const storeBlob = (db: Database, blob: Blob) =>
  db.insert(schema.readinessBlobs).values(blob).onConflictDoNothing();

export type ProspectInput = {
  userId: string;
  limit: number;
  target: string;
  label?: string;
  idempotencyKey: string;
  page?: typeof schema.prospectPages.$inferSelect;
};

/** One prospect audit, charged once when it completes. */
export async function createProspect(
  db: Database,
  input: ProspectInput,
  audit: AuditOrigin = auditOrigin,
): Promise<{ id: string; replayed: boolean }> {
  await assertProspectsEnabled(db);
  const origin = parseTarget(input.target);
  const { resultId, replayed } = await chargeOnce(
    db,
    {
      userId: input.userId,
      kind: "prospect_audit",
      limit: input.limit,
      idempotencyKey: input.idempotencyKey,
      payloadHash: await sha256Hex(JSON.stringify([origin, input.page?.id ?? null])),
    },
    async () => {
      const blob = await audit(db, origin);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await db.batch([
        storeBlob(db, blob),
        db.insert(schema.prospects).values({
          id,
          userId: input.userId,
          pageId: input.page?.id ?? null,
          origin,
          label: input.label?.trim() || new URL(origin).hostname,
          blobHash: blob.hash,
          observedAt: blob.createdAt,
          ctaLabel: input.page?.ctaLabel ?? null,
          ctaUrl: input.page?.ctaUrl ?? null,
          expiresAt: later(PROSPECT_RETENTION_DAYS),
          createdAt: now,
          updatedAt: now,
        }),
      ]);
      return id;
    },
  );
  return { id: resultId, replayed };
}

const withBlob = { prospect: schema.prospects, json: schema.readinessBlobs.json };
const blobJoin = eq(schema.readinessBlobs.hash, schema.prospects.blobHash);

export type ProspectView = {
  prospect: typeof schema.prospects.$inferSelect;
  assessment: ReadinessAssessment;
};

export async function getProspect(
  db: Database,
  userId: string,
  id: string,
): Promise<ProspectView | null> {
  const [row] = await db
    .select(withBlob)
    .from(schema.prospects)
    .innerJoin(schema.readinessBlobs, blobJoin)
    .where(and(eq(schema.prospects.id, id), eq(schema.prospects.userId, userId)))
    .limit(1);
  return row ? { prospect: row.prospect, assessment: await unpackJson(row.json) } : null;
}

export async function listProspects(db: Database, userId: string, limit = 200) {
  return db
    .select({
      prospect: schema.prospects,
      pageTitle: schema.prospectPages.title,
      lead: schema.leads,
    })
    .from(schema.prospects)
    .leftJoin(schema.prospectPages, eq(schema.prospectPages.id, schema.prospects.pageId))
    .leftJoin(schema.leads, eq(schema.leads.prospectId, schema.prospects.id))
    .where(eq(schema.prospects.userId, userId))
    .orderBy(desc(schema.prospects.createdAt))
    .limit(limit);
}

const owned = (userId: string, id: string) =>
  and(eq(schema.prospects.id, id), eq(schema.prospects.userId, userId));

export async function updateProspect(
  db: Database,
  userId: string,
  id: string,
  change: Partial<Pick<typeof schema.prospects.$inferInsert, "status" | "notes" | "label">>,
): Promise<boolean> {
  const rows = await db
    .update(schema.prospects)
    .set({ ...change, updatedAt: new Date().toISOString() })
    .where(owned(userId, id))
    .returning({ id: schema.prospects.id });
  return rows.length > 0;
}

/** Deletes the prospect, its share link and any contact details with it. */
export async function deleteProspect(db: Database, userId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(schema.prospects)
    .where(owned(userId, id))
    .returning({ id: schema.prospects.id });
  return rows.length > 0;
}

/** Turns a won prospect into a saved site, using the normal saved-site limit. */
export async function convertProspect(
  db: Database,
  userId: string,
  plan: Plan,
  id: string,
): Promise<string> {
  const found = await getProspect(db, userId, id);
  if (!found) throw new ApiError("NOT_FOUND", "This prospect does not exist.");
  const { origin, label } = found.prospect;
  const existing = await findOwnedDomainByOrigin(db, userId, origin);
  let domainId = existing?.id;
  if (!domainId) {
    const created = await createDomain(db, userId, {
      canonicalOrigin: origin,
      originalInput: origin,
      displayName: label,
      groupId: null,
      preset: undefined,
      savedDomainLimit: plan.savedDomainLimit,
      monitoringFrequency: plan.monitoringFrequency,
    });
    if (!created.ok)
      throw new ApiError(
        "DOMAIN_LIMIT_REACHED",
        `Your plan allows up to ${plan.savedDomainLimit} saved sites.`,
      );
    domainId = created.domain.id;
  }
  await db
    .update(schema.prospects)
    .set({ status: "won", convertedDomainId: domainId, updatedAt: new Date().toISOString() })
    .where(owned(userId, id));
  return domainId;
}

/** A new link replaces the old one, so a prospect never has two live links. */
export async function shareProspect(
  db: Database,
  userId: string,
  id: string,
): Promise<{ token: string; expiresAt: string } | null> {
  const { token, hash } = await newToken();
  const expiresAt = later(PROSPECT_SHARE_DAYS);
  const rows = await db
    .update(schema.prospects)
    .set({ shareHash: hash, shareExpiresAt: expiresAt, updatedAt: new Date().toISOString() })
    .where(owned(userId, id))
    .returning({ id: schema.prospects.id });
  return rows.length ? { token, expiresAt } : null;
}

export async function revokeProspectShare(db: Database, userId: string, id: string) {
  const rows = await db
    .update(schema.prospects)
    .set({ shareHash: null, shareExpiresAt: null, updatedAt: new Date().toISOString() })
    .where(and(owned(userId, id), isNotNull(schema.prospects.shareHash)))
    .returning({ id: schema.prospects.id });
  return rows.length > 0;
}

export async function prospectByToken(
  db: Database,
  token: string,
): Promise<(ProspectView & { providerId: string }) | null> {
  const [row] = await db
    .select(withBlob)
    .from(schema.prospects)
    .innerJoin(schema.readinessBlobs, blobJoin)
    .where(
      and(
        eq(schema.prospects.shareHash, await hashToken(token)),
        gt(schema.prospects.shareExpiresAt, new Date().toISOString()),
      ),
    )
    .limit(1);
  return row
    ? {
        prospect: row.prospect,
        assessment: await unpackJson(row.json),
        providerId: row.prospect.userId,
      }
    : null;
}

export async function countProspect(
  db: Database,
  id: string,
  column: "report_views" | "cta_clicks",
): Promise<void> {
  const field = sql.raw(column);
  await db.run(sql`UPDATE prospects SET ${field}=${field}+1 WHERE id=${id}`);
}

// --- Peer comparisons --------------------------------------------------------------------------

/** One target-versus-peer result. The same pair within 24 hours reuses the saved result. */
export async function createComparison(
  db: Database,
  input: {
    userId: string;
    limit: number;
    domainId: string;
    targetOrigin: string;
    peer: string;
    idempotencyKey: string;
  },
  audit: AuditOrigin = auditOrigin,
): Promise<{ id: string; replayed: boolean }> {
  await assertProspectsEnabled(db);
  const peerOrigin = parseTarget(input.peer);
  const site = (o: string) => new URL(o).hostname.replace(/^www\./, "");
  if (site(peerOrigin) === site(input.targetOrigin))
    throw new ApiError("VALIDATION_FAILED", "Choose a different website to compare with.");
  const t = schema.peerComparisons;
  const [recent] = await db
    .select({ id: t.id })
    .from(t)
    .where(
      and(
        eq(t.userId, input.userId),
        eq(t.domainId, input.domainId),
        eq(t.peerOrigin, peerOrigin),
        gt(t.createdAt, new Date(Date.now() - DAY).toISOString()),
      ),
    )
    .orderBy(desc(t.createdAt))
    .limit(1);
  if (recent) return { id: recent.id, replayed: true };

  const { resultId, replayed } = await chargeOnce(
    db,
    {
      userId: input.userId,
      kind: "peer_comparison",
      limit: input.limit,
      idempotencyKey: input.idempotencyKey,
      payloadHash: await sha256Hex(JSON.stringify([input.domainId, peerOrigin])),
    },
    async () => {
      const [target, peer] = await Promise.all([
        audit(db, input.targetOrigin),
        audit(db, peerOrigin),
      ]);
      const id = crypto.randomUUID();
      await db.batch([
        storeBlob(db, target),
        storeBlob(db, peer),
        db.insert(t).values({
          id,
          userId: input.userId,
          domainId: input.domainId,
          peerOrigin,
          targetHash: target.hash,
          peerHash: peer.hash,
          createdAt: new Date().toISOString(),
        }),
      ]);
      return id;
    },
  );
  return { id: resultId, replayed };
}

export type ComparisonView = {
  id: string;
  domainId: string;
  peerOrigin: string;
  createdAt: string;
  target: ReadinessAssessment;
  peer: ReadinessAssessment;
  comparison: PeerComparison;
};

export async function getComparison(
  db: Database,
  userId: string,
  id: string,
): Promise<ComparisonView | null> {
  const row = await db.get<{
    id: string;
    domain_id: string;
    peer_origin: string;
    created_at: string;
    target: string;
    peer: string;
  }>(sql`SELECT c.id,c.domain_id,c.peer_origin,c.created_at,t.json AS target,p.json AS peer
    FROM peer_comparisons c JOIN readiness_blobs t ON t.hash=c.target_hash
    JOIN readiness_blobs p ON p.hash=c.peer_hash WHERE c.id=${id} AND c.user_id=${userId}`);
  if (!row) return null;
  const [target, peer] = await Promise.all([
    unpackJson<ReadinessAssessment>(row.target),
    unpackJson<ReadinessAssessment>(row.peer),
  ]);
  return {
    id: row.id,
    domainId: row.domain_id,
    peerOrigin: row.peer_origin,
    createdAt: row.created_at,
    target,
    peer,
    comparison: compareToPeer(target, peer),
  };
}

export async function listComparisons(db: Database, userId: string, domainId?: string) {
  const t = schema.peerComparisons;
  return db
    .select({
      id: t.id,
      domainId: t.domainId,
      peerOrigin: t.peerOrigin,
      createdAt: t.createdAt,
      displayName: schema.domains.displayName,
    })
    .from(t)
    .innerJoin(schema.domains, eq(schema.domains.id, t.domainId))
    .where(and(eq(t.userId, userId), domainId ? eq(t.domainId, domainId) : undefined))
    .orderBy(desc(t.createdAt))
    .limit(100);
}

export async function deleteComparison(db: Database, userId: string, id: string) {
  const t = schema.peerComparisons;
  const rows = await db
    .delete(t)
    .where(and(eq(t.id, id), eq(t.userId, userId)))
    .returning({ id: t.id });
  return rows.length > 0;
}
