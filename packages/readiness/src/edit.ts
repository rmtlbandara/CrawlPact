import { evaluateRobots, parseRobotsTxt, selectApplicableGroups } from "@crawlpact/robots";
import type { ParsedRobots, RobotsGroup } from "@crawlpact/robots";

/**
 * Safe edits for the visual robots.txt editor. An edit changes one crawler only. Every other line,
 * comment and rule stays as it was, and path rules the crawler followed before are carried over.
 */

const SEMANTICS = "rfc9309_2026_12b" as const;

function spanEnd(parsed: ParsedRobots, group: RobotsGroup): number {
  const next = parsed.groups.find((g) => g.startLine > group.startLine);
  return next ? next.startLine - 1 : parsed.lines.length;
}

/** Directive lines that belong to a group, without its User-agent and any Sitemap lines. */
function bodyLines(parsed: ParsedRobots, group: RobotsGroup) {
  return parsed.lines.filter(
    (l) =>
      l.kind === "directive" &&
      l.lineNumber >= group.startLine &&
      l.lineNumber <= spanEnd(parsed, group) &&
      l.fieldType !== "user-agent" &&
      l.fieldType !== "sitemap",
  );
}

/** Whole-site rules: `/`, `/*` and `*`. */
const wholeSite = (pattern: string) => /^\/?\**$/.test(pattern) && pattern !== "";

export function setCrawlerAccess(text: string, token: string, access: "allow" | "block"): string {
  const parsed = parseRobotsTxt(text);
  const lines = text.split(/\r?\n/);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const same = (agent: string) => agent.trim().toLowerCase() === token.toLowerCase();
  const { groups, via } = selectApplicableGroups(parsed.groups, token, SEMANTICS);
  const own = via === "token" && groups.every((g) => g.userAgents.every(same));

  if (!own) {
    const rules = groups.flatMap((g) => bodyLines(parsed, g).map((l) => l.raw.trim()));
    const dropped = new Set(
      via === "token"
        ? groups.flatMap((g) =>
            parsed.lines
              .filter(
                (l) =>
                  l.kind === "directive" &&
                  l.fieldType === "user-agent" &&
                  same(l.value) &&
                  l.lineNumber >= g.startLine &&
                  l.lineNumber <= spanEnd(parsed, g),
              )
              .map((l) => l.lineNumber),
          )
        : [],
    );
    const kept = lines.filter((_, i) => !dropped.has(i + 1));
    while (kept.length && kept.at(-1)!.trim() === "") kept.pop();
    const next = [...kept, ...(kept.length ? [""] : []), `User-agent: ${token}`, ...rules, ""];
    return setCrawlerAccess(next.join(eol), token, access);
  }

  const remove = new Set(
    groups.flatMap((g) =>
      g.rules
        .filter((r) => r.type === (access === "block" ? "allow" : "disallow"))
        .filter((r) => wholeSite(r.pattern))
        .map((r) => r.lineNumber),
    ),
  );
  const wanted = access === "block" ? "disallow" : "allow";
  const present = groups.some((g) => g.rules.some((r) => r.type === wanted && r.pattern === "/"));
  const first = groups[0]!;
  const agentLines = parsed.lines.filter(
    (l) =>
      l.kind === "directive" &&
      l.fieldType === "user-agent" &&
      l.lineNumber >= first.startLine &&
      l.lineNumber <= spanEnd(parsed, first),
  );
  const insertAfter = agentLines.at(-1)!.lineNumber;
  const out: string[] = [];
  lines.forEach((line, i) => {
    if (!remove.has(i + 1)) out.push(line);
    if (i + 1 === insertAfter && !present)
      out.push(access === "block" ? "Disallow: /" : "Allow: /");
  });
  return out.join(eol);
}

export function crawlerAccess(text: string, token: string): "allow" | "block" {
  return evaluateRobots(parseRobotsTxt(text), token, "/", { semantics: SEMANTICS }).result ===
    "blocked"
    ? "block"
    : "allow";
}

export type LineChange = { type: "added" | "removed" | "unchanged"; text: string };

/** Line diff by longest common subsequence. Input is limited to a robots.txt, so this stays small. */
export function diffLines(before: string, after: string): LineChange[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end += 1;
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  const same = (text: string): LineChange => ({ type: "unchanged", text });
  const head = a.slice(0, start).map(same);
  const tail = a.slice(a.length - end).map(same);
  // A full rewrite of a very long file: show it as one replacement instead of a large table.
  if (x.length * y.length > 4_000_000)
    return [
      ...head,
      ...x.map((text): LineChange => ({ type: "removed", text })),
      ...y.map((text): LineChange => ({ type: "added", text })),
      ...tail,
    ];
  const table = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i -= 1)
    for (let j = y.length - 1; j >= 0; j -= 1)
      table[i]![j] =
        x[i] === y[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const middle: LineChange[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      middle.push(same(x[i]!));
      i += 1;
      j += 1;
    } else if (i < x.length && (j >= y.length || table[i + 1]![j]! >= table[i]![j + 1]!)) {
      middle.push({ type: "removed", text: x[i]! });
      i += 1;
    } else {
      middle.push({ type: "added", text: y[j]! });
      j += 1;
    }
  }
  return [...head, ...middle, ...tail];
}
