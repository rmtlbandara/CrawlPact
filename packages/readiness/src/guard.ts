import { evaluateRobots, parseRobotsTxt } from "@crawlpact/robots";
import { extractPageSignals } from "./page-signals";
import { readPreferences } from "./preferences";
import type { PageSignals, ReadinessCrawler } from "./types";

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

  const training = input.crawlers.filter((c) => c.purpose === "training");
  const conflict = training.filter((c) => {
    const reading = readPreferences({ robots: input.after, crawler: c.token, path: paths[0]! });
    const wanted = reading.preferences["train-ai"];
    return wanted !== "unknown" && (wanted === "allowed") !== (reading.crawl === "allowed");
  });
  if (conflict.length)
    notes.push(
      `The training preference and the access rules disagree for ${conflict.map((c) => c.name).join(", ")}.`,
    );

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

export type PageGuardFinding = { level: GuardLevel; path: string; message: string };

/** One saved answer of a page. `status` and `location` are known only when headers were saved. */
export type PageVersion = {
  html: string;
  xRobotsTag?: string | null;
  status?: number | null;
  location?: string | null;
};

/**
 * Reads a saved page. The text is plain HTML, or a full answer from `curl -si` that starts with a
 * header block. An interim or proxy header block before the last one is skipped.
 */
export function readPageVersion(text: string): PageVersion {
  let html = text;
  let block: string | null = null;
  for (let head = /^HTTP\/[\d.]+ \d{3}/.test(html); head; head = /^HTTP\/[\d.]+ \d{3}/.test(html)) {
    const end = /\r?\n\r?\n/.exec(html);
    block = end ? html.slice(0, end.index) : html;
    html = end ? html.slice(end.index + end[0].length) : "";
  }
  if (block === null) return { html };
  const values = (name: string) =>
    block
      .split(/\r?\n/)
      .slice(1)
      .filter((line) => line.toLowerCase().startsWith(`${name}:`))
      .map((line) => line.slice(name.length + 1).trim());
  return {
    html,
    status: Number(/^\S+ (\d{3})/.exec(block)![1]),
    location: values("location")[0] ?? null,
    xRobotsTag: values("x-robots-tag").join(", ") || null,
  };
}

const answered = (v: PageVersion) => (v.status ?? 200) < 400;

/** True when neither version is a real answer, so nothing can be said about the page. */
export const pagesUnavailable = (before: PageVersion, after: PageVersion) =>
  !answered(before) && !answered(after);

const NOINDEX = ["noindex", "none"];
const NOSNIPPET = ["nosnippet", "max-snippet:0"];

/** The rules each named crawler must follow: the general ones and its own. "" is any other one. */
function effectiveDirectives(s: PageSignals, agent: string): Set<string> {
  return new Set([
    ...s.metaRobots,
    ...s.xRobots,
    ...(s.metaByAgent[agent] ?? []),
    ...(s.xRobotsByAgent[agent] ?? []),
  ]);
}

/**
 * Compares two versions of one page. It looks only at what decides whether a search engine may
 * reach, index, quote or read the page.
 */
export function comparePages(input: {
  path: string;
  before: PageVersion;
  after: PageVersion;
}): PageGuardFinding[] {
  const out: PageGuardFinding[] = [];
  const add = (level: GuardLevel, message: string) =>
    out.push({ level, path: input.path, message: `${input.path} ${message}` });
  const [from, to] = [input.before.status ?? 200, input.after.status ?? 200];
  if (to >= 400) {
    if (from < 400) add("critical", `now answers with HTTP ${to}.`);
    // An error page says nothing about the real page, so its text is not compared.
    return out;
  }
  if (to >= 300) {
    if (from < 300 || input.before.location !== input.after.location)
      add("warning", `now redirects to ${input.after.location ?? "an unknown address"}.`);
    return out;
  }
  const was = extractPageSignals(input.before.html, input.before.xRobotsTag ?? null);
  const now = extractPageSignals(input.after.html, input.after.xRobotsTag ?? null);
  // Each crawler is compared on its own. A rule that grows from one crawler to all of them is new
  // for the others.
  const agents = [
    "",
    ...new Set([was, now].flatMap((s) => Object.keys({ ...s.metaByAgent, ...s.xRobotsByAgent }))),
  ];
  const changed = (names: string[], after: boolean): string | null => {
    const hit = agents.filter((agent) => {
      const [a, b] = [was, now].map((s) => {
        const rules = effectiveDirectives(s, agent);
        return names.some((n) => rules.has(n));
      });
      return a !== b && b === after;
    });
    if (hit.length === 0) return null;
    return hit.includes("") ? "search engines" : hit.join(", ");
  };
  const hidden = changed(NOINDEX, true);
  if (hidden) add("critical", `now asks ${hidden} not to index it.`);
  const shown = changed(NOINDEX, false);
  if (shown) add("info", `no longer asks ${shown} to leave it out.`);
  const quiet = changed(NOSNIPPET, true);
  if (quiet) add("warning", `now asks ${quiet} not to show its text.`);
  // The old version was an error or a redirect, so there is no earlier text to compare with.
  if (from >= 300) return out;
  if (now.canonical !== was.canonical)
    add(
      "warning",
      now.canonical ? `now names ${now.canonical} as its main address.` : "lost its canonical tag.",
    );
  if (was.title && !now.title) add("warning", "lost its title.");
  if (was.textLength >= 200 && now.textLength < was.textLength / 4)
    add("warning", "lost most of its readable text.");
  if (now.jsonLdInvalid > was.jsonLdInvalid)
    add("warning", "has new structured data that is not valid.");
  return out;
}

/** Compares two sitemap files. A lost important page or a large drop needs a person to look. */
export function compareSitemaps(input: {
  before: string;
  after: string;
  paths: readonly string[];
}): PageGuardFinding[] {
  const read = (xml: string) =>
    new Set(
      [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(([, loc]) => {
        const raw = loc!.replace(/&amp;/g, "&");
        return URL.canParse(raw) ? new URL(raw).pathname + new URL(raw).search : raw;
      }),
    );
  const [was, now] = [read(input.before), read(input.after)];
  const out: PageGuardFinding[] = [];
  if (was.size > 0 && now.size === 0)
    return [{ level: "warning", path: "/", message: "The new sitemap has no addresses." }];
  for (const path of input.paths)
    if (was.has(path) && !now.has(path))
      out.push({ level: "warning", path, message: `${path} is no longer in the sitemap.` });
  const lost = [...was].filter((path) => !now.has(path)).length;
  if (lost > 0)
    out.push({
      level: lost > was.size / 5 ? "warning" : "info",
      path: "/",
      message: `The new sitemap lost ${lost} of ${was.size} addresses.`,
    });
  return out;
}
