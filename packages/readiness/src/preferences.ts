import {
  evaluateRobots,
  findExtensionDirectives,
  normalizePathForMatching,
  parseRobotsTxt,
  patternMatches,
  selectApplicableGroups,
  utf8ByteLength,
} from "@crawlpact/robots";

/**
 * Reads proposed AI usage preferences: `Content-Usage` from the IETF AIPREF working group, and the
 * `__usage_ai-training` group from an individual draft. All are drafts without consensus, so a
 * result is a reading of a proposal and is never scored.
 */
export const PREFERENCE_DRAFTS = {
  vocabulary: {
    name: "draft-ietf-aipref-vocab-09",
    date: "2026-12-14",
    url: "https://datatracker.ietf.org/doc/draft-ietf-aipref-vocab/",
  },
  attachment: {
    name: "draft-ietf-aipref-attach-05",
    date: "2026-08-19",
    url: "https://datatracker.ietf.org/doc/draft-ietf-aipref-attach/",
  },
  trainingToken: {
    name: "draft-kelley-aipref-training-preference-signal-01",
    date: "2026-11-16",
    url: "https://datatracker.ietf.org/doc/draft-kelley-aipref-training-preference-signal/",
  },
  checkedOn: "2026-12-26",
} as const;

/** A robots.txt group name for a purpose, not for a crawler. Anthropic says it follows this one. */
export const TRAINING_TOKEN = "__usage_ai-training";

export const USAGE_CATEGORIES = {
  "train-ai": "Train AI models",
  "ai-use": "Use in AI answers and summaries",
  search: "Show in search, with a link",
} as const;
export type UsageCategory = keyof typeof USAGE_CATEGORIES;
export type UsagePreference = "allowed" | "disallowed" | "unknown";

export type PreferenceReading = {
  crawl: "allowed" | "blocked";
  preferences: Record<UsageCategory, UsagePreference>;
  /** Result of the separate `__usage_ai-training` group. The `*` group never sets it. */
  trainingToken: UsagePreference;
  /** Lines that set the result, so a person can find them. */
  lines: { line: number | null; text: string }[];
  problems: string[];
};

const CATEGORIES = Object.keys(USAGE_CATEGORIES) as UsageCategory[];

/** `train-ai=n, search=y`. A repeated key keeps its last value, as in RFC 9651 dictionaries. */
function parseStatement(text: string, where: string, problems: string[]) {
  const values = new Map<UsageCategory, "y" | "n">();
  for (const part of text.split(",")) {
    const item = part.trim();
    if (!item) continue;
    const m = /^([a-z*][a-z0-9_.*-]*)(?:=([^;\s]+))?(?:\s*;.*)?$/.exec(item);
    if (!m) {
      // One malformed member makes the whole field invalid.
      problems.push(`${where}: “${item.slice(0, 60)}” is not valid, so the whole line is ignored.`);
      return new Map<UsageCategory, "y" | "n">();
    }
    const category = CATEGORIES.find((c) => c === m[1]);
    if (!category) {
      problems.push(`${where}: “${m[1]}” is not a category in the draft.`);
      continue;
    }
    if (m[2] === "y" || m[2] === "n") values.set(category, m[2]);
    else {
      values.delete(category);
      problems.push(`${where}: use “y” or “n” for ${category}.`);
    }
  }
  return values;
}

function trainingTokenPreference(
  parsed: ReturnType<typeof parseRobotsTxt>,
  path: string,
): UsagePreference {
  const semantics = "rfc9309_2026_12b" as const;
  if (selectApplicableGroups(parsed.groups, TRAINING_TOKEN, semantics).via !== "token")
    return "unknown";
  return evaluateRobots(parsed, TRAINING_TOKEN, path, { semantics }).result === "blocked"
    ? "disallowed"
    : "allowed";
}

export function readPreferences(input: {
  robots: string;
  /** Value of the `Content-Usage` response header, if there is one. */
  header?: string;
  crawler: string;
  path: string;
}): PreferenceReading {
  const parsed = parseRobotsTxt(input.robots);
  const problems: string[] = [];
  const semantics = "rfc9309_2026_12b" as const;
  const { groups } = selectApplicableGroups(parsed.groups, input.crawler, semantics);
  const starts = new Set(groups.map((g) => g.startLine));
  const path = normalizePathForMatching(input.path);
  const all = findExtensionDirectives(parsed, "Content-Usage");
  if (all.some((d) => d.scope.kind === "global"))
    problems.push("A Content-Usage line comes before the first User-agent line, so it is ignored.");

  let longest = -1;
  let matched: { line: number; text: string; values: Map<UsageCategory, "y" | "n"> }[] = [];
  for (const d of all) {
    if (d.scope.kind !== "group" || !starts.has(d.scope.groupStartLine)) continue;
    const m = /^(\/\S*)(?:\s+(.*))?$/.exec(d.value);
    const raw = m ? m[1]! : "";
    const anchored = raw.endsWith("$");
    const pattern = normalizePathForMatching(anchored ? raw.slice(0, -1) : raw);
    const values = parseStatement(m ? (m[2] ?? "") : d.value, `Line ${d.lineNumber}`, problems);
    if (raw && !patternMatches(pattern, anchored, path)) continue;
    const length = utf8ByteLength(pattern);
    if (length < longest) continue;
    if (length > longest) matched = [];
    longest = length;
    matched.push({ line: d.lineNumber, text: d.raw.trim(), values });
  }

  const statements = matched.map((m) => m.values);
  const lines: PreferenceReading["lines"] = matched.map(({ line, text }) => ({ line, text }));
  if (input.header?.trim()) {
    const value = input.header.replace(/^content-usage\s*:/i, "").trim();
    statements.push(parseStatement(value, "Header", problems));
    lines.push({ line: null, text: `Content-Usage: ${value}` });
  }
  const crawl =
    evaluateRobots(parsed, input.crawler, input.path, { semantics }).result === "blocked"
      ? "blocked"
      : "allowed";
  // The draft gives no preference to a path that cannot be crawled. Otherwise any “n” wins.
  const read = (c: UsageCategory): UsagePreference => {
    if (crawl === "blocked") return "unknown";
    const values = statements.map((s) => s.get(c));
    return values.includes("n") ? "disallowed" : values.includes("y") ? "allowed" : "unknown";
  };
  return {
    crawl,
    preferences: { "train-ai": read("train-ai"), "ai-use": read("ai-use"), search: read("search") },
    trainingToken: trainingTokenPreference(parsed, input.path),
    lines,
    problems,
  };
}
