import { findExtensionDirectives, isWildcardGroup } from "@crawlpact/robots";
import type { ParsedRobots } from "@crawlpact/robots";

/**
 * Content Signals parsing (SRS §19.3).
 *
 * Content Signals is Cloudflare's robots.txt extension (Content Signals
 * Policy, 24 Sep 2025; https://blog.cloudflare.com/content-signals-policy/,
 * https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/,
 * both re-read 2026-10-15). The documented form is a `Content-Signal`
 * line inside a robots.txt User-agent group, e.g.
 * `Content-Signal: search=yes, ai-train=no`, with three signals:
 *
 * - `search`   — building a search index and providing search results
 *                (not AI-generated search summaries)
 * - `ai-input` — inputting content into AI models (RAG, grounding,
 *                generative AI search answers)
 * - `ai-train` — training or fine-tuning AI models
 *
 * Each takes `yes` or `no`. An omitted signal means the operator "neither
 * grants nor restricts permission via content signal" for that use — it is
 * never reported as a block or as consent. Cloudflare's AI Audit API models
 * signals per user-agent group, so they are evaluated per group here.
 *
 * Cloudflare is also *testing* an optional `use` extension
 * (`immediate` | `reference` | `full`). It is recognised and reported as a
 * testing-stage extension, never folded into the three core signals.
 *
 * Cloudflare documents no HTTP response-header form. CrawlPact has read a
 * homepage `Content-Signal` response header since launch; that reading is
 * preserved (`parseContentSignals`) but is labelled as an undocumented
 * transport wherever it is shown.
 *
 * Content Signals express preferences. They are not technical enforcement,
 * and not every bot reads them.
 */

export const CONTENT_SIGNAL_KEYS = ["search", "ai-input", "ai-train"] as const;
export type ContentSignalKey = (typeof CONTENT_SIGNAL_KEYS)[number];

/** Legacy shape: `unknown` covers any value other than yes/no. */
export type ContentSignalValue = "yes" | "no" | "unknown";

export type ContentSignalsResult = {
  recognised: Partial<Record<ContentSignalKey, ContentSignalValue>>;
  unknownFields: Record<string, string>;
  raw: string;
};

const KNOWN_KEYS = new Set<string>(CONTENT_SIGNAL_KEYS);

/**
 * Parses one comma-separated `key=value` list (the shape of both a robots.txt
 * `Content-Signal` value and the legacy response header). Kept unchanged for
 * scans evaluated under ruleset 2026.07.2 and for the header transport.
 */
export function parseContentSignals(rawValue: string): ContentSignalsResult {
  const recognised: ContentSignalsResult["recognised"] = {};
  const unknownFields: Record<string, string> = {};

  const pairs = rawValue
    .split(",")
    .map((pair) => pair.trim())
    .filter((pair) => pair.length > 0);

  for (const pair of pairs) {
    const [rawKey, rawVal] = pair.split("=").map((part) => part?.trim());
    if (!rawKey) continue;
    const key = rawKey.toLowerCase();
    const value = (rawVal ?? "").toLowerCase();

    if (KNOWN_KEYS.has(key)) {
      const normalizedValue: ContentSignalValue =
        value === "yes" || value === "no" ? value : "unknown";
      recognised[key as ContentSignalKey] = normalizedValue;
    } else {
      unknownFields[rawKey] = rawVal ?? "";
    }
  }

  return { recognised, unknownFields, raw: rawValue };
}

// ---------------------------------------------------------------------------
// robots.txt Content-Signal evaluation (ruleset 2026.10.1+)
// ---------------------------------------------------------------------------

export type ContentSignalIssueCode =
  | "MALFORMED_PAIR"
  | "INVALID_VALUE"
  | "NON_CANONICAL_CASE"
  | "UNKNOWN_KEY"
  | "DUPLICATE_KEY"
  | "CONFLICTING_VALUES"
  | "EMPTY_DIRECTIVE"
  | "OUTSIDE_GROUP"
  | "DETACHED_FROM_GROUP"
  | "TESTING_EXTENSION";

export type ContentSignalIssue = {
  code: ContentSignalIssueCode;
  severity: "info" | "warning" | "error";
  lineNumber: number | null;
  message: string;
};

/** `conflicting` = the same group declares both yes and no for one signal. */
export type ResolvedSignalValue = "yes" | "no" | "conflicting";

export type ContentUseExtension = {
  value: string;
  recognised: boolean;
  lineNumber: number;
};

export type ContentSignalDeclaration = {
  lineNumber: number;
  raw: string;
  value: string;
  scope: "group" | "global";
  userAgents: string[];
};

export type ContentSignalGroupResult = {
  userAgents: string[];
  groupStartLine: number;
  isWildcard: boolean;
  signals: Partial<Record<ContentSignalKey, ResolvedSignalValue>>;
  /** Signal → line numbers that declared it, for evidence. */
  evidenceLines: Partial<Record<ContentSignalKey, number[]>>;
  useExtension: ContentUseExtension | null;
  unknownKeys: Record<string, string>;
};

export type RobotsContentSignals = {
  declarations: ContentSignalDeclaration[];
  groups: ContentSignalGroupResult[];
  /** The `User-agent: *` group's resolved signals — what a crawler with no
   * more specific group would read — or null when no wildcard group
   * declares any Content-Signal. */
  wildcard: ContentSignalGroupResult | null;
  issues: ContentSignalIssue[];
};

const USE_EXTENSION_VALUES = new Set(["immediate", "reference", "full"]);

type PairResult = {
  signals: Array<{ key: ContentSignalKey; value: "yes" | "no" }>;
  use: string | null;
  unknown: Record<string, string>;
  issues: ContentSignalIssue[];
};

function parseDirectiveValue(value: string, lineNumber: number): PairResult {
  const result: PairResult = { signals: [], use: null, unknown: {}, issues: [] };
  const seenKeys = new Set<string>();
  const pairs = value
    .split(",")
    .map((pair) => pair.trim())
    .filter((pair) => pair.length > 0);

  if (pairs.length === 0) {
    result.issues.push({
      code: "EMPTY_DIRECTIVE",
      severity: "warning",
      lineNumber,
      message: `Line ${lineNumber} has a Content-Signal directive with no signals.`,
    });
    return result;
  }

  for (const pair of pairs) {
    const eq = pair.indexOf("=");
    if (eq <= 0 || eq === pair.length - 1) {
      result.issues.push({
        code: "MALFORMED_PAIR",
        severity: "warning",
        lineNumber,
        message: `Line ${lineNumber}: "${pair}" is not a key=value pair, so it is ignored.`,
      });
      continue;
    }
    const rawKey = pair.slice(0, eq).trim();
    const rawVal = pair.slice(eq + 1).trim();
    const key = rawKey.toLowerCase();
    const val = rawVal.toLowerCase();

    if (seenKeys.has(key)) {
      result.issues.push({
        code: "DUPLICATE_KEY",
        severity: "warning",
        lineNumber,
        message: `Line ${lineNumber} declares "${key}" more than once.`,
      });
    }
    seenKeys.add(key);

    if (KNOWN_KEYS.has(key)) {
      if (val !== "yes" && val !== "no") {
        result.issues.push({
          code: "INVALID_VALUE",
          severity: "warning",
          lineNumber,
          message: `Line ${lineNumber}: "${rawKey}=${rawVal}" — Content Signals accepts only "yes" or "no", so this signal is treated as unspecified.`,
        });
        continue;
      }
      if (rawKey !== key || rawVal !== val) {
        result.issues.push({
          code: "NON_CANONICAL_CASE",
          severity: "info",
          lineNumber,
          message: `Line ${lineNumber}: "${rawKey}=${rawVal}" is read case-insensitively; the documented form is lowercase ("${key}=${val}").`,
        });
      }
      result.signals.push({ key: key as ContentSignalKey, value: val });
      continue;
    }

    if (key === "use") {
      result.use = val;
      result.issues.push({
        code: "TESTING_EXTENSION",
        severity: "info",
        lineNumber,
        message: USE_EXTENSION_VALUES.has(val)
          ? `Line ${lineNumber}: "use=${val}" is Cloudflare's content-use extension, which Cloudflare describes as being tested. It is reported, not evaluated.`
          : `Line ${lineNumber}: "use=${rawVal}" is not one of the values Cloudflare documents for its testing-stage content-use extension (immediate, reference, full).`,
      });
      continue;
    }

    result.unknown[rawKey] = rawVal;
    result.issues.push({
      code: "UNKNOWN_KEY",
      severity: "info",
      lineNumber,
      message: `Line ${lineNumber}: "${rawKey}" is not a documented Content Signals key; it is preserved but not interpreted.`,
    });
  }
  return result;
}

/**
 * Reads every `Content-Signal` line from an already-parsed robots.txt and
 * resolves the declared signals per User-agent group. Pure: no fetching.
 */
export function evaluateRobotsContentSignals(parsed: ParsedRobots): RobotsContentSignals {
  const directives = findExtensionDirectives(parsed, "content-signal");
  const issues: ContentSignalIssue[] = [];
  const declarations: ContentSignalDeclaration[] = [];
  const byGroup = new Map<number, ContentSignalGroupResult>();
  const seenPerGroup = new Map<number, Map<ContentSignalKey, Set<string>>>();

  for (const directive of directives) {
    declarations.push({
      lineNumber: directive.lineNumber,
      raw: directive.raw,
      value: directive.value,
      scope: directive.scope.kind,
      userAgents: directive.scope.kind === "group" ? directive.scope.userAgents : [],
    });

    const parsedValue = parseDirectiveValue(directive.value, directive.lineNumber);
    issues.push(...parsedValue.issues);

    if (directive.scope.kind === "global") {
      issues.push({
        code: "OUTSIDE_GROUP",
        severity: "warning",
        lineNumber: directive.lineNumber,
        message: `Line ${directive.lineNumber} declares Content-Signal before any User-agent line. Content Signals are documented inside a User-agent group, so this line is not applied to any crawler.`,
      });
      continue;
    }

    const { groupIndex, userAgents, groupStartLine } = directive.scope;
    // A line after its group's last rule, separated from it by blank or comment lines, still
    // belongs to that group under RFC 9309 grouping — but it is often written meaning "all
    // crawlers" (Cloudflare's own robots.txt does this). Say so instead of silently scoping it.
    const groupEndLine = parsed.groups[groupIndex]!.endLine;
    if (directive.lineNumber > groupEndLine + 1) {
      const between = parsed.lines.slice(groupEndLine, directive.lineNumber - 1);
      if (between.some((line) => line.kind === "blank" || line.kind === "comment")) {
        issues.push({
          code: "DETACHED_FROM_GROUP",
          severity: "warning",
          lineNumber: directive.lineNumber,
          message: `Line ${directive.lineNumber} comes after the rules of the group for ${userAgents.join(", ")}, separated by blank or comment lines. Under RFC 9309 grouping it applies to that group only. If it is meant for every crawler, move it into the User-agent: * group.`,
        });
      }
    }
    let group = byGroup.get(groupIndex);
    if (!group) {
      group = {
        userAgents,
        groupStartLine,
        isWildcard: isWildcardGroup(userAgents),
        signals: {},
        evidenceLines: {},
        useExtension: null,
        unknownKeys: {},
      };
      byGroup.set(groupIndex, group);
      seenPerGroup.set(groupIndex, new Map());
    }
    const seen = seenPerGroup.get(groupIndex)!;

    for (const { key, value } of parsedValue.signals) {
      const values = seen.get(key) ?? new Set<string>();
      values.add(value);
      seen.set(key, values);
      group.signals[key] = values.size > 1 ? "conflicting" : value;
      group.evidenceLines[key] = [...(group.evidenceLines[key] ?? []), directive.lineNumber];
    }
    if (parsedValue.use !== null) {
      group.useExtension = {
        value: parsedValue.use,
        recognised: USE_EXTENSION_VALUES.has(parsedValue.use),
        lineNumber: directive.lineNumber,
      };
    }
    Object.assign(group.unknownKeys, parsedValue.unknown);
  }

  for (const group of byGroup.values()) {
    for (const key of CONTENT_SIGNAL_KEYS) {
      if (group.signals[key] === "conflicting") {
        issues.push({
          code: "CONFLICTING_VALUES",
          severity: "warning",
          lineNumber: group.evidenceLines[key]?.[0] ?? null,
          message: `The group for ${group.userAgents.join(", ")} declares both "${key}=yes" and "${key}=no" (lines ${(group.evidenceLines[key] ?? []).join(", ")}). The preference for ${key} is ambiguous.`,
        });
      }
    }
  }

  const groups = [...byGroup.entries()].sort(([a], [b]) => a - b).map(([, group]) => group);
  return {
    declarations,
    groups,
    wildcard: groups.find((group) => group.isWildcard) ?? null,
    issues,
  };
}

/** Human-readable meaning of each signal value, shared by the report and tool pages. */
export function describeSignalValue(value: ResolvedSignalValue | undefined): string {
  if (value === "yes") return "Declared yes (use permitted by this signal)";
  if (value === "no") return "Declared no (use not permitted by this signal)";
  if (value === "conflicting") return "Ambiguous — both yes and no declared";
  return "Unspecified — neither granted nor restricted by Content Signals";
}

// ---------------------------------------------------------------------------
// Per-crawler declared intent (ruleset 2026.12.1, Scenario Lab / Fix Packs /
// Baselines). Pure: reads an already-evaluated RobotsContentSignals.
// ---------------------------------------------------------------------------

/**
 * How a crawler token's Content Signals were resolved:
 *
 * - `exact_group`      — one or more groups naming this token declare signals.
 * - `wildcard_group`   — the token has no group of its own; the `*` group's
 *                        signals are what it reads under RFC 9309 grouping.
 * - `ambiguous`        — the token has its own group *without* signals while
 *                        the `*` group declares some. RFC 9309 says the
 *                        crawler reads only its own group; neither Cloudflare
 *                        nor contentsignals.org says whether wildcard
 *                        Content-Signal lines are meant to carry over. We do
 *                        not pick a side.
 * - `not_declared`     — nothing applies. Never a grant, never a restriction.
 */
export type TokenContentSignalScope =
  "exact_group" | "wildcard_group" | "ambiguous" | "not_declared";

export type TokenContentSignals = {
  token: string;
  scope: TokenContentSignalScope;
  signals: Partial<Record<ContentSignalKey, ResolvedSignalValue>>;
  /** Experimental, vendor-proposed `use=` ceiling (never folded into the three signals). */
  useExtension: ContentUseExtension | null;
  evidenceLines: number[];
  /** Present when scope is `ambiguous`: what the wildcard group declares. */
  wildcardSignals: Partial<Record<ContentSignalKey, ResolvedSignalValue>> | null;
};

export function contentSignalsForToken(
  parsed: ParsedRobots,
  evaluated: RobotsContentSignals,
  token: string,
): TokenContentSignals {
  const lower = token.toLowerCase();
  const tokenHasGroup = parsed.groups.some((group) =>
    group.userAgents.some((agent) => agent.toLowerCase() === lower),
  );
  const exactGroups = evaluated.groups.filter((group) =>
    group.userAgents.some((agent) => agent.toLowerCase() === lower),
  );

  const combine = (groups: ContentSignalGroupResult[]) => {
    const signals: Partial<Record<ContentSignalKey, ResolvedSignalValue>> = {};
    const lines = new Set<number>();
    let useExtension: ContentUseExtension | null = null;
    for (const group of groups) {
      for (const key of CONTENT_SIGNAL_KEYS) {
        const value = group.signals[key];
        if (value === undefined) continue;
        const existing = signals[key];
        signals[key] = existing === undefined || existing === value ? value : "conflicting";
        for (const line of group.evidenceLines[key] ?? []) lines.add(line);
      }
      if (group.useExtension) useExtension = group.useExtension;
    }
    return { signals, lines: [...lines].sort((a, b) => a - b), useExtension };
  };

  if (exactGroups.length > 0) {
    const { signals, lines, useExtension } = combine(exactGroups);
    return {
      token,
      scope: "exact_group",
      signals,
      useExtension,
      evidenceLines: lines,
      wildcardSignals: null,
    };
  }

  const wildcard = evaluated.groups.filter((group) => group.isWildcard);
  if (tokenHasGroup) {
    if (wildcard.length > 0) {
      return {
        token,
        scope: "ambiguous",
        signals: {},
        useExtension: null,
        evidenceLines: combine(wildcard).lines,
        wildcardSignals: combine(wildcard).signals,
      };
    }
    return emptyTokenSignals(token);
  }
  if (wildcard.length > 0) {
    const { signals, lines, useExtension } = combine(wildcard);
    return {
      token,
      scope: "wildcard_group",
      signals,
      useExtension,
      evidenceLines: lines,
      wildcardSignals: null,
    };
  }
  return emptyTokenSignals(token);
}

function emptyTokenSignals(token: string): TokenContentSignals {
  return {
    token,
    scope: "not_declared",
    signals: {},
    useExtension: null,
    evidenceLines: [],
    wildcardSignals: null,
  };
}
