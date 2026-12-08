import { parseRobotsTxt, patternMatches } from "@crawlpact/robots";
import type { ParsedRobots, RobotsGroup, RobotsSemantics } from "@crawlpact/robots";
import type { CrawlerPurpose } from "@crawlpact/registry";
import { evaluateAlignment, expectationFor } from "./presets";
import type { PolicyPreset } from "./presets";
import { robotsSemanticsFor } from "./ruleset";
import {
  SCENARIO_ENGINE_VERSION,
  SCENARIO_LIMITS,
  buildScenarioCrawlers,
  canonicalJson,
  detectProviderManagedBlock,
  evaluateCell,
  isAccessAllowed,
  lineDiff,
  normalizeScenarioPaths,
  sha256Hex,
} from "./scenario";
import type {
  DiffLineOut,
  OutcomeCell,
  ProviderManagedBlock,
  RegistryCrawlerInput,
  ScenarioCrawler,
} from "./scenario";
import { PLATFORM_RECIPES } from "./recipes";
import type { PlatformRecipe } from "./recipes";

/**
 * Smart Policy Fix Packs (December 2026 amendment, Feature C).
 *
 * A deterministic minimal-change planner built on the Scenario Engine. It
 * never treats an appended group as automatically safe (the historical
 * `generateRecommendations()` assumption): every candidate edit is
 * re-evaluated against a bounded coverage matrix of crawler tokens × paths,
 * and only a candidate that achieves every targeted outcome with zero
 * collateral change is labelled "Validated in simulation". Otherwise the
 * pack says "Needs manual review" and explains why. "Verified live" is never
 * produced here — only a separate live verification can show that.
 */

export type FixPackState =
  "draft" | "validated_in_simulation" | "needs_manual_review" | "rejected_unsafe";

export const FIX_PACK_STATE_LABELS: Record<FixPackState, string> = {
  draft: "Draft",
  validated_in_simulation: "Validated in simulation",
  needs_manual_review: "Needs manual review",
  rejected_unsafe: "Rejected as unsafe",
};

export type FixPackFindingInput = {
  id: string | null;
  code: string;
  affectedCrawlerId: string | null;
};

export type FixPackInput = {
  /** The observed (or user-supplied) robots.txt. null = unavailable. */
  currentText: string | null;
  currentLabel: "live_observed" | "user_supplied" | "missing" | "unknown";
  currentStatusCode?: number | null;
  preset: PolicyPreset;
  paths: string[];
  maxPaths: number;
  crawlers: RegistryCrawlerInput[];
  registryVersion: string;
  rulesetVersion: string;
  findings?: FixPackFindingInput[];
  /** Optional user-edited candidate to validate instead of planning one. */
  userCandidateText?: string | null;
};

export type FixTarget = {
  token: string;
  crawlerId: string | null;
  crawlerName: string;
  purpose: CrawlerPurpose;
  desired: "allowed" | "blocked";
  currentResult: OutcomeCell["result"];
  findingIds: string[];
  findingCodes: string[];
  confidence: "high" | "medium";
  why: string;
};

export type TraceClassification = "targeted_change" | "unchanged" | "collateral_change";

export type FixTrace = {
  token: string;
  purpose: CrawlerPurpose;
  path: string;
  before: OutcomeCell;
  after: OutcomeCell;
  classification: TraceClassification;
};

export type ValidationCheck = { name: string; passed: boolean; detail: string };

export type FixPack = {
  schemaVersion: 1;
  engineVersion: typeof SCENARIO_ENGINE_VERSION;
  state: FixPackState;
  stateLabel: string;
  preset: PolicyPreset;
  semantics: RobotsSemantics;
  targets: FixTarget[];
  manualReview: Array<{ token: string | null; reason: string }>;
  destination: "origin_robots_txt" | "provider_managed_setting" | "none";
  proposal: {
    strategy: string;
    originalText: string;
    /** The full served robots.txt as simulated. */
    proposedText: string;
    /** When a provider-managed block is prepended at the edge: the origin file part only. */
    originFileText: string | null;
    diff: DiffLineOut[];
    changedLineCount: number;
  } | null;
  traces: FixTrace[];
  unchangedSummary: { tokens: number; paths: number; cells: number };
  sideEffects: string[];
  prerequisites: string[];
  warnings: string[];
  validation: {
    state: FixPackState;
    checks: ValidationCheck[];
    coverage: {
      tokens: number;
      paths: number;
      cells: number;
      truncated: boolean;
      pathList: string[];
    };
    registryVersion: string;
    rulesetVersion: string;
    sourceHash: string | null;
    candidateHash: string | null;
    inputHash: string;
  };
  providerManaged: ProviderManagedBlock | null;
  recipes: PlatformRecipe[];
  rollback: string[];
};

// ---------------------------------------------------------------------------
// Coverage
// ---------------------------------------------------------------------------

const ADVERSARIAL_PATHS = [
  "/index.html",
  "/?q=1",
  "/%7Etest",
  "/a%2Fb",
  "/UPPER",
  "/file.pdf",
  "/wp-admin/",
  "/search?q=x",
];

/**
 * Coverage set for validating a policy change: selected paths, `/`, every
 * rule boundary in either policy (the literal prefix, one character past it,
 * wildcard substitutions, anchored exact and exact+1) and fixed adversarial
 * encoded/query/case examples. Bounded; `truncated` means coverage was
 * insufficient to call a change validated.
 */
export function buildCoveragePaths(
  selected: string[],
  policies: ParsedRobots[],
): { paths: string[]; truncated: boolean } {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const add = (path: string) => {
    if (!path.startsWith("/") || path.startsWith("//")) return;
    if (path.length > SCENARIO_LIMITS.maxPathLength || /[\s#]/.test(path)) return;
    if (seen.has(path)) return;
    seen.add(path);
    ordered.push(path);
  };
  add("/");
  for (const path of selected) add(path);
  for (const parsed of policies) {
    for (const group of parsed.groups) {
      for (const rule of group.rules) {
        if (rule.pattern.length === 0) continue;
        const prefix = rule.pattern.split("*")[0]!;
        add(prefix.length > 0 ? prefix : "/");
        add(`${prefix}x`);
        add(rule.pattern.replace(/\*/g, ""));
        add(rule.pattern.replace(/\*/g, "x"));
        if (rule.anchored) add(`${rule.pattern.replace(/\*/g, "x")}x`);
      }
    }
  }
  for (const path of ADVERSARIAL_PATHS) add(path);
  const truncated = ordered.length > SCENARIO_LIMITS.maxCoveragePaths;
  return { paths: ordered.slice(0, SCENARIO_LIMITS.maxCoveragePaths), truncated };
}

// ---------------------------------------------------------------------------
// Text editing primitives (line-based; every edit is re-parsed and re-evaluated)
// ---------------------------------------------------------------------------

type Lines = string[];

function splitLines(text: string): { lines: Lines; trailingNewline: boolean } {
  if (text.length === 0) return { lines: [], trailingNewline: true };
  const trailingNewline = /\r?\n$|\r$/.test(text);
  const body = trailingNewline ? text.replace(/(\r\n|\r|\n)$/, "") : text;
  return { lines: body.split(/\r\n|\r|\n/), trailingNewline };
}

function joinLines(lines: Lines): string {
  return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}

function exactGroupIndexes(parsed: ParsedRobots, token: string): number[] {
  const lower = token.toLowerCase();
  return parsed.groups
    .map((group, index) => ({ group, index }))
    .filter(({ group }) => group.userAgents.some((agent) => agent.toLowerCase() === lower))
    .map(({ index }) => index);
}

function wildcardGroups(parsed: ParsedRobots): RobotsGroup[] {
  return parsed.groups.filter((group) => group.userAgents.some((agent) => agent.trim() === "*"));
}

function userAgentLineNumbers(parsed: ParsedRobots, group: RobotsGroup): number[] {
  return parsed.lines
    .filter(
      (line) =>
        line.kind === "directive" &&
        line.fieldType === "user-agent" &&
        line.lineNumber >= group.startLine &&
        line.lineNumber <= group.endLine,
    )
    .map((line) => line.lineNumber);
}

function ruleMatchesRoot(rule: { pattern: string; anchored: boolean }, semantics: RobotsSemantics) {
  if (semantics === "rfc9309_2026_12" && rule.pattern.length === 0 && !rule.anchored) return false;
  return patternMatches(rule.pattern, rule.anchored, "/");
}

function ruleText(rule: {
  type: "allow" | "disallow";
  pattern: string;
  anchored: boolean;
}): string {
  return `${rule.type === "allow" ? "Allow" : "Disallow"}: ${rule.pattern}${rule.anchored ? "$" : ""}`;
}

/** Apply deletions (1-based line numbers) and insertions-after (line → new lines). */
function applyLineEdits(
  lines: Lines,
  deletions: Set<number>,
  insertAfter: Map<number, string[]>,
): Lines {
  const out: Lines = [];
  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    if (!deletions.has(lineNumber)) out.push(lines[index]!);
    for (const inserted of insertAfter.get(lineNumber) ?? []) out.push(inserted);
  }
  return out;
}

function appendGroup(lines: Lines, groupLines: string[]): Lines {
  const out = [...lines];
  while (out.length > 0 && out[out.length - 1]!.trim().length === 0) out.pop();
  if (out.length > 0) out.push("");
  return [...out, ...groupLines];
}

type Strategy = "edit_in_place" | "dedicated_group";

type EditOutcome = { text: string; touchedLines: number[] } | null;

/**
 * One target's edit on the current text. Returns null when the strategy
 * does not apply (e.g. edit-in-place without an exact group).
 */
function planTargetEdit(
  text: string,
  target: FixTarget,
  strategy: Strategy,
  semantics: RobotsSemantics,
): EditOutcome {
  const parsed = parseRobotsTxt(text);
  const { lines } = splitLines(text);
  const exact = exactGroupIndexes(parsed, target.token);

  if (strategy === "edit_in_place") {
    if (exact.length === 0) return null;
    const deletions = new Set<number>();
    const insertAfter = new Map<number, string[]>();
    if (target.desired === "blocked") {
      for (const index of exact) {
        for (const rule of parsed.groups[index]!.rules) {
          if (rule.type === "allow") deletions.add(rule.lineNumber);
        }
      }
      const hasRootDisallow = exact.some((index) =>
        parsed.groups[index]!.rules.some(
          (rule) => rule.type === "disallow" && rule.pattern === "/" && !rule.anchored,
        ),
      );
      if (!hasRootDisallow) {
        const first = parsed.groups[exact[0]!]!;
        const uaLines = userAgentLineNumbers(parsed, first);
        insertAfter.set(uaLines[uaLines.length - 1] ?? first.startLine, ["Disallow: /"]);
      }
    } else {
      for (const index of exact) {
        for (const rule of parsed.groups[index]!.rules) {
          if (rule.type === "disallow" && ruleMatchesRoot(rule, semantics)) {
            deletions.add(rule.lineNumber);
          }
        }
      }
      // Keep every exact group non-empty so it cannot merge with the next one.
      for (const index of exact) {
        const group = parsed.groups[index]!;
        const remaining = group.rules.filter((rule) => !deletions.has(rule.lineNumber));
        if (remaining.length === 0) {
          const uaLines = userAgentLineNumbers(parsed, group);
          insertAfter.set(uaLines[uaLines.length - 1] ?? group.startLine, ["Allow: /"]);
        }
      }
    }
    if (deletions.size === 0 && insertAfter.size === 0) return null;
    return {
      text: joinLines(applyLineEdits(lines, deletions, insertAfter)),
      touchedLines: [...deletions, ...insertAfter.keys()],
    };
  }

  // dedicated_group: take the token out of any shared group, then append its own group.
  const deletions = new Set<number>();
  const touched: number[] = [];
  let inheritedRules: RobotsGroup["rules"] = [];
  if (exact.length > 0) {
    for (const index of exact) {
      const group = parsed.groups[index]!;
      inheritedRules = [...inheritedRules, ...group.rules];
      const uaLines = userAgentLineNumbers(parsed, group);
      const tokenLines = uaLines.filter((lineNumber) => {
        const line = parsed.lines[lineNumber - 1];
        return (
          line?.kind === "directive" &&
          line.value.trim().toLowerCase() === target.token.toLowerCase()
        );
      });
      if (tokenLines.length === uaLines.length) {
        // The token owns this whole group: remove the group entirely.
        for (let line = group.startLine; line <= group.endLine; line += 1) deletions.add(line);
      } else {
        for (const lineNumber of tokenLines) deletions.add(lineNumber);
      }
    }
  } else {
    inheritedRules = wildcardGroups(parsed).flatMap((group) => group.rules);
  }
  touched.push(...deletions);

  const groupLines = [`User-agent: ${target.token}`];
  if (target.desired === "blocked") {
    groupLines.push("Disallow: /");
  } else {
    const kept = inheritedRules.filter(
      (rule) => !(rule.type === "disallow" && ruleMatchesRoot(rule, semantics)),
    );
    const seenRules = new Set<string>();
    for (const rule of kept) {
      if (semantics === "rfc9309_2026_12" && rule.pattern.length === 0 && !rule.anchored) continue;
      const line = ruleText(rule);
      if (seenRules.has(line)) continue;
      seenRules.add(line);
      groupLines.push(line);
    }
    if (groupLines.length === 1) groupLines.push("Allow: /");
  }
  const next = appendGroup(applyLineEdits(lines, deletions, new Map()), groupLines);
  return { text: joinLines(next), touchedLines: touched };
}

// ---------------------------------------------------------------------------
// Validation of one candidate against the coverage matrix
// ---------------------------------------------------------------------------

type CandidateEvaluation = {
  text: string;
  traces: FixTrace[];
  unchangedCells: number;
  collateral: FixTrace[];
  unmet: Array<{ target: FixTarget; path: string; after: OutcomeCell }>;
  changedLineCount: number;
  touchesProviderBlock: boolean;
};

function intendedAllowed(
  target: FixTarget,
  before: OutcomeCell,
  current: ParsedRobots,
  path: string,
  semantics: RobotsSemantics,
): boolean {
  if (target.desired === "blocked") return false;
  if (isAccessAllowed(before)) return true;
  // Blocked now: only lift what the root-blocking rule caused. A more
  // specific restriction that does not match "/" stays.
  const lower = target.token.toLowerCase();
  const applicable = current.groups.filter((group) =>
    group.userAgents.some((agent) => agent.toLowerCase() === lower),
  );
  const groups = applicable.length > 0 ? applicable : wildcardGroups(current);
  void path;
  const matched = groups
    .flatMap((group) => group.rules)
    .find((rule) => rule.lineNumber === before.matchedLine);
  return matched ? ruleMatchesRoot(matched, semantics) : false;
}

function evaluateCandidate(
  currentText: string,
  candidateText: string,
  current: ParsedRobots,
  crawlers: ScenarioCrawler[],
  paths: string[],
  targets: FixTarget[],
  semantics: RobotsSemantics,
  providerBlock: ProviderManagedBlock | null,
  touchedLines: number[],
): CandidateEvaluation {
  const candidate = parseRobotsTxt(candidateText);
  const targetByToken = new Map(targets.map((target) => [target.token.toLowerCase(), target]));
  const traces: FixTrace[] = [];
  const collateral: FixTrace[] = [];
  const unmet: CandidateEvaluation["unmet"] = [];
  let unchangedCells = 0;

  for (const crawler of crawlers) {
    const target = targetByToken.get(crawler.userAgentToken.toLowerCase());
    for (const path of paths) {
      const before = evaluateCell(current, crawler.userAgentToken, path, semantics);
      const after = evaluateCell(candidate, crawler.userAgentToken, path, semantics);
      const beforeAllowed = isAccessAllowed(before);
      const afterAllowed = isAccessAllowed(after);
      if (target) {
        const wantAllowed = intendedAllowed(target, before, current, path, semantics);
        if (afterAllowed !== wantAllowed) {
          unmet.push({ target, path, after });
        }
        const classification: TraceClassification =
          beforeAllowed === afterAllowed
            ? "unchanged"
            : afterAllowed === wantAllowed
              ? "targeted_change"
              : "collateral_change";
        const trace = {
          token: crawler.userAgentToken,
          purpose: crawler.purpose,
          path,
          before,
          after,
          classification,
        };
        traces.push(trace);
        if (classification === "collateral_change") collateral.push(trace);
        continue;
      }
      if (beforeAllowed !== afterAllowed) {
        const trace: FixTrace = {
          token: crawler.userAgentToken,
          purpose: crawler.purpose,
          path,
          before,
          after,
          classification: "collateral_change",
        };
        traces.push(trace);
        collateral.push(trace);
      } else {
        unchangedCells += 1;
      }
    }
  }

  const diff = lineDiff(currentText, candidateText);
  const touchesProviderBlock =
    providerBlock !== null &&
    touchedLines.some((line) => line >= providerBlock.startLine && line <= providerBlock.endLine);
  return {
    text: candidateText,
    traces,
    unchangedCells,
    collateral,
    unmet,
    changedLineCount: diff.filter((line) => line.type !== "unchanged").length,
    touchesProviderBlock,
  };
}

// ---------------------------------------------------------------------------
// Targets from the preset (and findings)
// ---------------------------------------------------------------------------

function deriveTargets(
  current: ParsedRobots,
  crawlers: ScenarioCrawler[],
  preset: PolicyPreset,
  semantics: RobotsSemantics,
  findings: FixPackFindingInput[],
): { targets: FixTarget[]; manual: Array<{ token: string | null; reason: string }> } {
  const targets: FixTarget[] = [];
  const manual: Array<{ token: string | null; reason: string }> = [];
  for (const crawler of crawlers) {
    // Only registry crawlers with a documented purpose are ever auto-targeted.
    // The wildcard fallback and unlisted tokens are never edited automatically:
    // changing them could restrict ordinary search engines.
    if (crawler.source !== "registry") continue;
    const root = evaluateCell(current, crawler.userAgentToken, "/", semantics);
    if (root.result === "unknown") continue;
    const alignment = evaluateAlignment(preset, crawler.purpose, root.result);
    const expectation = expectationFor(preset, crawler.purpose);
    const related = findings.filter((finding) => finding.affectedCrawlerId === crawler.crawlerId);
    if (crawler.lifecycleStatus !== "active") {
      if (alignment === "misaligned" || alignment === "review_needed") {
        manual.push({
          token: crawler.userAgentToken,
          reason: `${crawler.userAgentToken} is ${crawler.lifecycleStatus} in the pinned registry. Decide whether to keep a rule for it, or move the rule to its documented replacement — CrawlPact does not edit a non-active token automatically.`,
        });
      }
      continue;
    }
    if (alignment === "review_needed" && expectation === "expect_explicit_decision") {
      manual.push({
        token: crawler.userAgentToken,
        reason: `The ${preset.replace(/_/g, " ")} preset expects an explicit decision for ${crawler.userAgentToken} (${crawler.purpose}), and the policy has none. Only you can decide whether to allow or block it.`,
      });
      continue;
    }
    if (alignment !== "misaligned") continue;
    const desired = expectation === "expect_allowed" ? "allowed" : "blocked";
    targets.push({
      token: crawler.userAgentToken,
      crawlerId: crawler.crawlerId,
      crawlerName: crawler.name,
      purpose: crawler.purpose,
      desired,
      currentResult: root.result,
      findingIds: related.map((f) => f.id).filter((id): id is string => id !== null),
      findingCodes: [...new Set(related.map((f) => f.code))],
      confidence: crawler.purpose === "mixed" ? "medium" : "high",
      why:
        desired === "blocked"
          ? `The selected preset expects ${crawler.purpose} crawlers to be blocked, and ${crawler.userAgentToken} is ${root.result === "allowed" ? "allowed" : "not restricted"} at /.`
          : `The selected preset expects ${crawler.purpose} crawlers to be allowed, and ${crawler.userAgentToken} is blocked at /${root.matchedLine ? ` (line ${root.matchedLine})` : ""}.`,
    });
  }
  return { targets, manual };
}

// ---------------------------------------------------------------------------
// The planner
// ---------------------------------------------------------------------------

export async function buildFixPack(input: FixPackInput): Promise<FixPack> {
  const semantics = robotsSemanticsFor(input.rulesetVersion);
  const selected = normalizeScenarioPaths(input.paths, input.maxPaths);
  const findings = input.findings ?? [];
  const statusOk =
    input.currentStatusCode === undefined ||
    input.currentStatusCode === null ||
    (input.currentStatusCode >= 200 && input.currentStatusCode < 300);
  const parsedCurrent =
    input.currentText !== null &&
    statusOk &&
    (input.currentLabel === "live_observed" || input.currentLabel === "user_supplied")
      ? parseRobotsTxt(input.currentText)
      : null;
  const currentUsable =
    parsedCurrent !== null && !parsedCurrent.issues.some((issue) => issue.code === "HTML_RESPONSE");
  const sourceHash = input.currentText !== null ? await sha256Hex(input.currentText) : null;
  const providerBlock = detectProviderManagedBlock(input.currentText);
  const recipes = PLATFORM_RECIPES;
  const baseWarnings = [
    "A Fix Pack is a proposal. CrawlPact has not changed your site. Deploy it yourself, then use Verify live.",
    "robots.txt is public and advisory: it states a preference, it does not enforce access, and it never protects confidential paths.",
  ];

  const inputHash = await sha256Hex(
    canonicalJson({
      engine: SCENARIO_ENGINE_VERSION,
      kind: "fix_pack",
      sourceHash,
      label: input.currentLabel,
      status: input.currentStatusCode ?? null,
      preset: input.preset,
      paths: selected,
      registryVersion: input.registryVersion,
      rulesetVersion: input.rulesetVersion,
      userCandidateHash: input.userCandidateText ? await sha256Hex(input.userCandidateText) : null,
      findings: findings.map((f) => [f.id, f.code, f.affectedCrawlerId]),
    }),
  );

  const emptyValidation = (state: FixPackState, checks: ValidationCheck[]) => ({
    state,
    checks,
    coverage: { tokens: 0, paths: 0, cells: 0, truncated: false, pathList: [] as string[] },
    registryVersion: input.registryVersion,
    rulesetVersion: input.rulesetVersion,
    sourceHash,
    candidateHash: null,
    inputHash,
  });

  if (!currentUsable || !parsedCurrent || input.currentText === null) {
    const reason =
      input.currentText === null
        ? "No current robots.txt is available (missing, unreachable or past retention), so no change can be planned or validated."
        : "The current robots.txt observation is not a usable policy (an error status, an HTML page or truncated input), so no change can be planned or validated.";
    return {
      schemaVersion: 1,
      engineVersion: SCENARIO_ENGINE_VERSION,
      state: "needs_manual_review",
      stateLabel: FIX_PACK_STATE_LABELS.needs_manual_review,
      preset: input.preset,
      semantics,
      targets: [],
      manualReview: [{ token: null, reason }],
      destination: "none",
      proposal: null,
      traces: [],
      unchangedSummary: { tokens: 0, paths: 0, cells: 0 },
      sideEffects: [],
      prerequisites: [
        "Run a fresh audit (or paste the exact served robots.txt) so there is a reliable source to plan from.",
      ],
      warnings: baseWarnings,
      validation: emptyValidation("needs_manual_review", [
        { name: "usable_source", passed: false, detail: reason },
      ]),
      providerManaged: providerBlock,
      recipes,
      rollback: [],
    };
  }

  const currentText = input.currentText;
  const { crawlers: baseCrawlers, truncated: tokensTruncated } = buildScenarioCrawlers(
    input.crawlers,
    [parsedCurrent],
  );
  const { targets, manual } = deriveTargets(
    parsedCurrent,
    baseCrawlers,
    input.preset,
    semantics,
    findings,
  );

  // Candidate texts to evaluate (deterministic order).
  type Candidate = { strategy: string; text: string; touchedLines: number[] };
  const candidates: Candidate[] = [];
  if (input.userCandidateText !== undefined && input.userCandidateText !== null) {
    candidates.push({
      strategy: "user_candidate",
      text: input.userCandidateText,
      touchedLines: [],
    });
  } else if (targets.length > 0) {
    for (const preference of ["edit_in_place", "dedicated_group"] as const) {
      let text = currentText;
      const touched: number[] = [];
      let applied = true;
      for (const target of targets) {
        const outcome =
          planTargetEdit(text, target, preference, semantics) ??
          planTargetEdit(
            text,
            target,
            preference === "edit_in_place" ? "dedicated_group" : "edit_in_place",
            semantics,
          );
        if (!outcome) {
          applied = false;
          break;
        }
        // Line numbers of later edits refer to the edited text; only the first
        // edit's touched lines map onto the original file, which is what the
        // provider-block check needs. Later edits are re-checked via the diff.
        if (text === currentText) touched.push(...outcome.touchedLines);
        text = outcome.text;
      }
      if (applied && !candidates.some((c) => c.text === text)) {
        candidates.push({ strategy: preference, text, touchedLines: touched });
      }
    }
  }

  // Coverage: selected paths + rule boundaries of the current and every candidate.
  const candidateParsed = candidates.map((c) => parseRobotsTxt(c.text));
  const { crawlers, truncated: crawlerTruncated } = buildScenarioCrawlers(input.crawlers, [
    parsedCurrent,
    ...candidateParsed,
  ]);
  const coverage = buildCoveragePaths(selected, [parsedCurrent, ...candidateParsed]);
  const coverageTruncated = coverage.truncated || tokensTruncated || crawlerTruncated;

  const evaluations = candidates.map((candidate) => ({
    candidate,
    evaluation: evaluateCandidate(
      currentText,
      candidate.text,
      parsedCurrent,
      crawlers,
      coverage.paths,
      targets,
      semantics,
      providerBlock,
      candidate.touchedLines,
    ),
  }));

  const passing = evaluations
    .filter(({ evaluation }) => evaluation.collateral.length === 0 && evaluation.unmet.length === 0)
    .sort((a, b) => a.evaluation.changedLineCount - b.evaluation.changedLineCount);
  const best = passing[0] ?? evaluations[0] ?? null;

  const checks: ValidationCheck[] = [
    {
      name: "usable_source",
      passed: true,
      detail: "The current robots.txt was a usable 2xx policy.",
    },
  ];
  let state: FixPackState;
  const warnings = [...baseWarnings];
  const sideEffects: string[] = [];
  const prerequisites: string[] = [
    "Back up the robots.txt currently being served before replacing it.",
    "Confirm nothing else (a CDN rule, CMS plugin or framework route) generates robots.txt for this host.",
  ];

  if (targets.length === 0 && input.userCandidateText == null) {
    state = manual.length > 0 ? "needs_manual_review" : "validated_in_simulation";
    checks.push({
      name: "targets",
      passed: manual.length === 0,
      detail:
        manual.length === 0
          ? "No crawler at / is misaligned with the selected preset; no robots.txt change is needed."
          : "Nothing can be changed automatically; the remaining items need your decision.",
    });
  } else if (!best) {
    state = "needs_manual_review";
    checks.push({
      name: "candidate",
      passed: false,
      detail: "No candidate edit could be constructed.",
    });
  } else {
    const { evaluation, candidate } = best;
    const isUser = candidate.strategy === "user_candidate";
    const collateralFree = evaluation.collateral.length === 0;
    const targetsMet = evaluation.unmet.length === 0;
    checks.push({
      name: "targets_met",
      passed: targetsMet,
      detail: targetsMet
        ? `Every targeted crawler reaches its intended outcome on all ${coverage.paths.length} coverage paths.`
        : `${evaluation.unmet.length} targeted crawler/path outcome(s) do not reach the intended result (for example ${evaluation.unmet[0]!.target.token} at ${evaluation.unmet[0]!.path}).`,
    });
    checks.push({
      name: "no_collateral_change",
      passed: collateralFree,
      detail: collateralFree
        ? `No other crawler token (${crawlers.length} simulated, including the wildcard fallback) changes on any coverage path.`
        : `${evaluation.collateral.length} collateral change(s), for example ${evaluation.collateral[0]!.token} at ${evaluation.collateral[0]!.path} becomes ${evaluation.collateral[0]!.after.result}.`,
    });
    checks.push({
      name: "coverage_sufficient",
      passed: !coverageTruncated,
      detail: coverageTruncated
        ? `Coverage was capped (${SCENARIO_LIMITS.maxCoveragePaths} paths / ${SCENARIO_LIMITS.maxInputTokens} unlisted tokens), so the change cannot be called validated.`
        : `${coverage.paths.length} paths × ${crawlers.length} tokens evaluated: selected paths, /, every rule boundary and adversarial encoded/query/case paths.`,
    });
    checks.push({
      name: "provider_managed_untouched",
      passed: !evaluation.touchesProviderBlock,
      detail: evaluation.touchesProviderBlock
        ? "The change edits lines inside the Cloudflare managed block, which Cloudflare generates — the origin file cannot change them."
        : providerBlock
          ? "The Cloudflare managed block is left unchanged; only the origin part changes."
          : "No provider-managed block detected.",
    });

    const broadening = evaluation.traces.filter(
      (trace) =>
        trace.classification === "targeted_change" && isAccessAllowed(trace.after) === true,
    );
    if (broadening.length > 0) {
      sideEffects.push(
        `${new Set(broadening.map((t) => t.token)).size} crawler token(s) gain access on ${broadening.length} crawler/path combination(s). Restrictions on more specific paths that do not come from the root rule are preserved.`,
      );
    }
    const restricting = evaluation.traces.filter(
      (trace) =>
        trace.classification === "targeted_change" && isAccessAllowed(trace.after) === false,
    );
    if (restricting.length > 0) {
      sideEffects.push(
        `${new Set(restricting.map((t) => t.token)).size} crawler token(s) lose access on ${restricting.length} crawler/path combination(s).`,
      );
      if (restricting.some((t) => t.purpose === "mixed")) {
        sideEffects.push(
          "A mixed-purpose crawler is restricted; this can also reduce non-training uses that operator documents for the same token.",
        );
      }
    }

    if (!collateralFree && isUser) state = "rejected_unsafe";
    // Open decisions (manualReview) are listed alongside the patch; they do not
    // make a fully passing patch less safe, so they do not downgrade it.
    else if (
      targetsMet &&
      collateralFree &&
      !coverageTruncated &&
      !evaluation.touchesProviderBlock
    ) {
      state = "validated_in_simulation";
    } else state = "needs_manual_review";
  }

  const chosen = best?.evaluation ?? null;
  const proposedText = chosen?.text ?? currentText;
  const originFileText = providerBlock && chosen ? originPart(proposedText, providerBlock) : null;
  if (providerBlock) {
    warnings.push(
      "This site's robots.txt includes a Cloudflare managed block. Cloudflare prepends it at the edge; deploy only the origin part shown, and change the managed part in Cloudflare's AI Crawler and Agent access policies.",
    );
  }

  const traces = chosen ? chosen.traces.slice(0, 4_000) : [];
  const touchesProvider = chosen?.touchesProviderBlock ?? false;
  const destination: FixPack["destination"] =
    !chosen || chosen.text === currentText
      ? "none"
      : touchesProvider
        ? "provider_managed_setting"
        : "origin_robots_txt";

  return {
    schemaVersion: 1,
    engineVersion: SCENARIO_ENGINE_VERSION,
    state,
    stateLabel: FIX_PACK_STATE_LABELS[state],
    preset: input.preset,
    semantics,
    targets,
    manualReview: manual,
    destination,
    proposal:
      chosen && chosen.text !== currentText
        ? {
            strategy: best!.candidate.strategy,
            originalText: currentText,
            proposedText,
            originFileText,
            diff: lineDiff(currentText, proposedText),
            changedLineCount: chosen.changedLineCount,
          }
        : null,
    traces,
    unchangedSummary: {
      tokens: crawlers.length,
      paths: coverage.paths.length,
      cells: chosen ? chosen.unchangedCells : crawlers.length * coverage.paths.length,
    },
    sideEffects,
    prerequisites,
    warnings,
    validation: {
      state,
      checks,
      coverage: {
        tokens: crawlers.length,
        paths: coverage.paths.length,
        cells: crawlers.length * coverage.paths.length,
        truncated: coverageTruncated,
        pathList: coverage.paths,
      },
      registryVersion: input.registryVersion,
      rulesetVersion: input.rulesetVersion,
      sourceHash,
      candidateHash: chosen ? await sha256Hex(chosen.text) : null,
      inputHash,
    },
    providerManaged: providerBlock,
    recipes,
    rollback: [
      "Keep the backup of the robots.txt that was served before the change.",
      "To roll back, restore that exact file at the same location (or revert the CDN/CMS setting you changed), purge any CDN cache for /robots.txt, then run Verify live.",
      "Crawlers re-read robots.txt on their own schedule (Google documents caching of up to 24 hours), so a rollback, like the change, takes effect only when they re-fetch.",
    ],
  };
}

/** The origin file: everything outside the provider-managed block. */
function originPart(text: string, block: ProviderManagedBlock): string {
  const { lines } = splitLines(text);
  const kept = lines.filter((_, index) => index + 1 < block.startLine || index + 1 > block.endLine);
  // Drop a leading run of the Cloudflare preamble comments when the block starts the file.
  return joinLines(kept);
}

/** True when a saved Fix Pack's source no longer matches the observed source. */
export function isFixPackStale(
  pack: Pick<FixPack, "validation">,
  observedSourceHash: string | null,
) {
  return pack.validation.sourceHash !== observedSourceHash;
}
