import { evaluateRobots, parseRobotsTxt } from "@crawlpact/robots";
import type { ReadinessCrawler } from "./types";

/**
 * Offline deployment guard: compares two robots.txt texts for the crawlers and paths a team cares
 * about. Runs locally, needs no account, and never fetches anything.
 */

export type GuardLevel = "critical" | "warning" | "info";

export type GuardFinding = {
  level: GuardLevel;
  crawler: string;
  purpose: string;
  path: string;
  before: "allowed" | "blocked";
  after: "allowed" | "blocked";
  rule: string | null;
  line: number | null;
  message: string;
};

export type GuardReport = {
  status: "pass" | "warning" | "critical";
  findings: GuardFinding[];
  checked: { crawlers: number; paths: number };
  notes: string[];
};

/** Documented process exit codes. CI is advisory unless the caller opts into `--enforce`. */
export const GUARD_EXIT = {
  pass: 0,
  warning: 0,
  critical: 1,
  invalid_configuration: 2,
  unavailable_evidence: 3,
} as const;

export function comparePolicies(input: {
  before: string;
  after: string;
  crawlers: readonly ReadinessCrawler[];
  paths: readonly string[];
  /** Crawler tokens or purposes whose changes are intended, e.g. `training` or `GPTBot`. */
  intended?: readonly string[];
}): GuardReport {
  const semantics = { semantics: "rfc9309_2026_12b" } as const;
  const before = parseRobotsTxt(input.before);
  const after = parseRobotsTxt(input.after);
  const intended = new Set((input.intended ?? []).map((v) => v.toLowerCase()));
  const paths = [...new Set(input.paths.length ? input.paths : ["/"])];
  const findings: GuardFinding[] = [];

  for (const crawler of input.crawlers) {
    for (const path of paths) {
      const was = evaluateRobots(before, crawler.token, path, semantics);
      const now = evaluateRobots(after, crawler.token, path, semantics);
      const wasBlocked = was.result === "blocked";
      const nowBlocked = now.result === "blocked";
      if (wasBlocked === nowBlocked) continue;
      const isIntended =
        intended.has(crawler.token.toLowerCase()) || intended.has(crawler.purpose.toLowerCase());
      // Losing search access is critical. Losing any other access, or silently opening a site to
      // training crawlers it used to block, needs a person to look.
      const level: GuardLevel = isIntended
        ? "info"
        : nowBlocked
          ? crawler.purpose === "search"
            ? "critical"
            : "warning"
          : crawler.purpose === "training"
            ? "warning"
            : "info";
      findings.push({
        level,
        crawler: crawler.name,
        purpose: crawler.purpose,
        path,
        before: wasBlocked ? "blocked" : "allowed",
        after: nowBlocked ? "blocked" : "allowed",
        rule: now.matchedRule ? `${now.matchedRule.type} ${now.matchedRule.pattern}` : null,
        line: now.lineNumber,
        message: nowBlocked
          ? `${crawler.name} (${crawler.purpose}) can no longer fetch ${path}${isIntended ? ", as intended" : ""}.`
          : `${crawler.name} (${crawler.purpose}) can now fetch ${path}${isIntended ? ", as intended" : ""}.`,
      });
    }
  }

  const notes: string[] = [];
  const count = (p: typeof before) => p.sitemaps.filter((s) => s.valid).length;
  if (count(before) > 0 && count(after) === 0)
    notes.push("The new file no longer names a sitemap. A sitemap is optional.");
  const added = after.issues.length - before.issues.length;
  if (added > 0) notes.push(`The new file has ${added} more parser warning(s) than the old one.`);

  const rank: Record<GuardLevel, number> = { critical: 0, warning: 1, info: 2 };
  findings.sort((a, b) => rank[a.level] - rank[b.level]);
  return {
    status: findings.some((f) => f.level === "critical")
      ? "critical"
      : findings.some((f) => f.level === "warning")
        ? "warning"
        : "pass",
    findings,
    checked: { crawlers: input.crawlers.length, paths: paths.length },
    notes,
  };
}
