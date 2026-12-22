import { desc, eq, gte, sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";

/**
 * SRS §28.12 finding/ruleset analytics. One SRS item — "findings frequently
 * marked accepted"/"high dismissal or dispute rates" — has no real data
 * behind it: there is no dismiss/accept/dispute mechanism anywhere in the
 * product (no such column on `findings`, no customer-facing UI for it).
 * Rather than invent a plausible-looking rate, `dismissalTrackingAvailable`
 * is always `false` here so the UI can say so honestly. See
 * docs/status/KNOWN_RISKS.md.
 */
export async function getFindingAnalytics(db: Database, sinceIso: string) {
  const [mostFrequent, bySeverity, byCrawler, byPreset, byPlan, newlyIntroduced] =
    await Promise.all([
      db
        .select({ code: schema.findingsAll.findingCode, count: sql<number>`count(*)` })
        .from(schema.findingsAll)
        .where(gte(schema.findingsAll.createdAt, sinceIso))
        .groupBy(schema.findingsAll.findingCode)
        .orderBy(desc(sql`count(*)`))
        .limit(20),
      db
        .select({ severity: schema.findingsAll.severity, count: sql<number>`count(*)` })
        .from(schema.findingsAll)
        .where(gte(schema.findingsAll.createdAt, sinceIso))
        .groupBy(schema.findingsAll.severity),
      db
        .select({
          crawlerId: schema.findingsAll.affectedCrawlerId,
          crawlerName: schema.crawlers.name,
          count: sql<number>`count(*)`,
        })
        .from(schema.findingsAll)
        .leftJoin(schema.crawlers, eq(schema.findingsAll.affectedCrawlerId, schema.crawlers.id))
        .where(gte(schema.findingsAll.createdAt, sinceIso))
        .groupBy(schema.findingsAll.affectedCrawlerId)
        .orderBy(desc(sql`count(*)`))
        .limit(20),
      db
        .select({ preset: schema.scans.preset, count: sql<number>`count(*)` })
        .from(schema.findingsAll)
        .innerJoin(schema.scans, eq(schema.findingsAll.scanId, schema.scans.id))
        .where(gte(schema.findingsAll.createdAt, sinceIso))
        .groupBy(schema.scans.preset),
      db
        .select({ planId: schema.users.planId, count: sql<number>`count(*)` })
        .from(schema.findingsAll)
        .innerJoin(schema.scans, eq(schema.findingsAll.scanId, schema.scans.id))
        .innerJoin(schema.domains, eq(schema.scans.domainId, schema.domains.id))
        .innerJoin(schema.users, eq(schema.domains.ownerUserId, schema.users.id))
        .where(gte(schema.findingsAll.createdAt, sinceIso))
        .groupBy(schema.users.planId),
      db
        .select({
          code: schema.findingsAll.findingCode,
          firstSeenAt: sql<string>`min(${schema.findingsAll.createdAt})`,
        })
        .from(schema.findingsAll)
        .groupBy(schema.findingsAll.findingCode)
        .having(sql`min(${schema.findingsAll.createdAt}) >= ${sinceIso}`),
    ]);

  return {
    mostFrequent,
    bySeverity,
    byCrawler,
    byPreset,
    byPlan,
    newlyIntroduced,
    dismissalTrackingAvailable: false,
    dismissalTrackingNote:
      "No dismiss/accept/dispute mechanism exists in the product yet — this metric cannot be computed honestly and is intentionally omitted rather than estimated.",
  };
}
