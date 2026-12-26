import { sql } from "drizzle-orm";
import type { Database } from "@crawlpact/database";
import { CHECKS } from "@crawlpact/readiness";
import type { CheckId, ReadinessAssessment } from "@crawlpact/readiness";
import { createNotificationOnce } from "../notifications";
import { unpackJson } from "../packed";
import { getBoolConfig } from "../runtime-config";

const DAY = 86_400_000;
export const DIGEST_DAYS = 7;
const since = (now: Date) => new Date(now.getTime() - DIGEST_DAYS * DAY).toISOString();

export type DigestIssue = { domainId: string; site: string; label: string; at: string };
export type AccountDigest = {
  from: string;
  sitesChecked: number;
  opened: DigestIssue[];
  resolved: DigestIssue[];
  registry: { label: string; summary: string; publishedAt: string } | null;
};

/** A problem that was fixed and came back is a problem now, so older episodes do not count. */
const latestEpisode = sql`NOT EXISTS (SELECT 1 FROM readiness_issues o WHERE o.domain_id=i.domain_id
          AND o.check_id=i.check_id AND o.episode>i.episode)`;

/** What changed on this account's sites in the last seven days. Saved evidence only. */
export async function accountDigest(
  db: Database,
  userId: string,
  now = new Date(),
): Promise<AccountDigest> {
  const from = since(now);
  const [issues, checked, registry] = await Promise.all([
    db.all<{
      domainId: string;
      site: string;
      checkId: CheckId;
      state: string;
      firstSeenAt: string;
      resolvedAt: string | null;
    }>(sql`SELECT d.id AS domainId, d.display_name AS site, i.check_id AS checkId, i.state,
        i.first_seen_at AS firstSeenAt, i.resolved_at AS resolvedAt
      FROM readiness_issues i JOIN domains d ON d.id=i.domain_id
      WHERE d.owner_user_id=${userId} AND d.deleted_at IS NULL
        AND (i.first_seen_at>=${from} OR i.resolved_at>=${from})
        AND ${latestEpisode}
      ORDER BY max(i.first_seen_at, coalesce(i.resolved_at,'')) DESC LIMIT 200`),
    db.get<{ n: number }>(sql`SELECT count(DISTINCT s.domain_id) AS n
      FROM domains d JOIN scans s ON s.domain_id=d.id JOIN readiness_assessments a ON a.scan_id=s.id
      WHERE d.owner_user_id=${userId} AND d.deleted_at IS NULL AND a.observed_at>=${from}`),
    db.get<{
      label: string;
      summary: string;
      publishedAt: string;
    }>(sql`SELECT version_label AS label,
        changelog AS summary, published_at AS publishedAt
      FROM registry_versions WHERE is_active=1 AND published_at>=${from} LIMIT 1`),
  ]);
  const row = (i: (typeof issues)[number], at: string): DigestIssue => ({
    domainId: i.domainId,
    site: i.site,
    label: CHECKS[i.checkId]?.label ?? i.checkId,
    at,
  });
  return {
    from,
    sitesChecked: checked?.n ?? 0,
    opened: issues
      .filter((i) => i.state !== "resolved" && i.firstSeenAt >= from)
      .map((i) => row(i, i.firstSeenAt)),
    resolved: issues
      .filter((i) => i.state === "resolved" && i.resolvedAt)
      .map((i) => row(i, i.resolvedAt!)),
    registry: registry ?? null,
  };
}

export type WatchedPage = {
  domainId: string;
  site: string;
  url: string;
  state: "ok" | "problem" | "unknown";
  detail: string;
};
const MAX_WATCHED_SITES = 100;
const path = (url: string) => new URL(url).pathname + new URL(url).search;

/** The pages each owner named as important, with the result of the latest saved check. */
export async function watchedPages(db: Database, userId: string): Promise<WatchedPage[]> {
  const rows = await db.all<{ domainId: string; site: string; urls: string; json: string | null }>(
    sql`SELECT d.id AS domainId, d.display_name AS site, p.important_urls AS urls,
      (SELECT b.json FROM scans s JOIN readiness_assessments a ON a.scan_id=s.id
        JOIN readiness_blobs b ON b.hash=a.blob_hash
        WHERE s.domain_id=d.id ORDER BY a.observed_at DESC LIMIT 1) AS json
      FROM domains d JOIN domain_profiles p ON p.domain_id=d.id
      WHERE d.owner_user_id=${userId} AND d.deleted_at IS NULL AND p.important_urls<>'[]'
      ORDER BY d.display_name LIMIT ${MAX_WATCHED_SITES}`,
  );
  const latest = await Promise.all(
    rows.map((r) => (r.json ? unpackJson<ReadinessAssessment>(r.json) : null)),
  );
  return rows.flatMap(({ domainId, site, urls }, i) => {
    const pages = latest[i]?.sample.pages ?? [];
    return (JSON.parse(urls) as string[]).map((url): WatchedPage => {
      // A site may answer on www while the owner typed the bare name, so the path decides.
      const page = pages.find((p) => path(p.url) === path(url));
      const base = { domainId, site, url };
      if (!page)
        return { ...base, state: "unknown", detail: "Not checked yet. The next scan checks it." };
      if (page.blockedFor.length)
        return {
          ...base,
          state: "problem",
          detail: `robots.txt blocks ${page.blockedFor.join(", ")}`,
        };
      if (page.problem) return { ...base, state: "problem", detail: page.problem };
      if (page.indexable === false)
        return {
          ...base,
          state: "problem",
          detail: "The page asks search engines not to index it",
        };
      return page.indexable === null
        ? { ...base, state: "unknown", detail: "We could not read this page" }
        : { ...base, state: "ok", detail: "Search crawlers may read it" };
    });
  });
}

/**
 * One in-app notice each Monday for accounts where something changed. An unchanged week sends
 * nothing. The date key makes the later runs on the same Monday a no-op.
 */
export async function sendWeeklyDigests(db: Database, now = new Date(), limit = 300) {
  if (now.getUTCDay() !== 1 || now.getUTCHours() < 6) return { sent: 0 };
  if (!(await getBoolConfig(db, "feature_readiness_enabled", true))) return { sent: 0 };
  const from = since(now);
  const day = now.toISOString().slice(0, 10);
  const key = `weekly_digest:${day}`;
  const rows = await db.all<{ userId: string; opened: number; resolved: number; sites: number }>(
    sql`SELECT d.owner_user_id AS userId,
      sum(i.state<>'resolved' AND i.first_seen_at>=${from}) AS opened,
      sum(i.state='resolved') AS resolved,
      count(DISTINCT d.id) AS sites
      FROM readiness_issues i JOIN domains d ON d.id=i.domain_id JOIN users u ON u.id=d.owner_user_id
      WHERE d.deleted_at IS NULL AND u.status='active'
        AND (i.resolved_at>=${from} OR (i.state<>'resolved' AND i.first_seen_at>=${from}))
        AND ${latestEpisode}
        AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id=u.id AND n.dedupe_key=${key})
      GROUP BY d.owner_user_id LIMIT ${limit}`,
  );
  let sent = 0;
  for (const r of rows) {
    const parts = [
      r.opened ? `${r.opened} new problem${r.opened === 1 ? "" : "s"}` : "",
      r.resolved ? `${r.resolved} fixed` : "",
    ].filter(Boolean);
    const { created } = await createNotificationOnce(db, {
      userId: r.userId,
      domainId: null,
      type: "platform_notice",
      category: "monitoring_health",
      priority: "informational",
      title: "Your week in AI search readiness",
      body: `${parts.join(" and ")} on ${r.sites} site${r.sites === 1 ? "" : "s"}. See the list on your overview.`,
      sourceType: "system_notice",
      sourceId: key,
      dedupeKey: key,
      actionPath: "/app#week",
    });
    if (created) sent += 1;
  }
  return { sent };
}
