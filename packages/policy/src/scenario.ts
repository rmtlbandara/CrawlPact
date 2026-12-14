import {
  evaluateRobots,
  selectApplicableGroups,
  parseRobotsTxt,
  utf8ByteLength,
} from "@crawlpact/robots";
import type { ParsedRobots, RobotsIssue, RobotsSemantics } from "@crawlpact/robots";
import { contentSignalsForToken, evaluateRobotsContentSignals } from "@crawlpact/scanner";
import type { ContentSignalIssue, TokenContentSignals } from "@crawlpact/scanner";
import type { CrawlerPurpose, LifecycleStatus } from "@crawlpact/registry";
import { evaluateAlignment, expectationFor } from "./presets";
import type { AlignmentResult, PolicyPreset, PresetExpectation } from "./presets";
import { robotsSemanticsFor } from "./ruleset";

/**
 * AI Policy Scenario Engine (December 2026 amendment, Feature B). One pure,
 * deterministic, offline simulation shared by the public Scenario Lab, the
 * in-app Scenario Lab, Smart Policy Fix Packs and Policy Baselines.
 *
 * It never fetches anything: every input is text already in hand (a
 * retained scan snapshot or text the user pasted). Identical inputs, paths,
 * registry release and ruleset always produce the identical result and
 * input hash. A simulated result is never a deployment, a live
 * verification, a crawler-behaviour claim or a ranking claim.
 */

export const SCENARIO_ENGINE_VERSION = "scenario-engine/2026.12.1";

export const SCENARIO_LIMITS = {
  /** RFC 9309 §2.5 minimum processing guarantee. */
  maxPolicyBytes: 512_000,
  maxHeaderBytes: 8_192,
  maxPathLength: 2_048,
  /** Hard ceiling regardless of plan (Agency = 50). */
  maxPathsAbsolute: 50,
  /** Tokens discovered in the input beyond the registry. */
  maxInputTokens: 50,
  /** Coverage paths used by Fix Pack validation. */
  maxCoveragePaths: 160,
  maxDiffCells: 4_000_000,
} as const;

export type ScenarioCrawler = {
  crawlerId: string | null;
  name: string;
  operatorName: string | null;
  userAgentToken: string;
  purpose: CrawlerPurpose;
  lifecycleStatus: LifecycleStatus | "unlisted";
  /** `registry` = pinned registry release; `input_token` = named in the
   * policy text but not in the registry; `wildcard_fallback` = any crawler
   * with no group of its own. */
  source: "registry" | "input_token" | "wildcard_fallback";
};

export type RegistryCrawlerInput = {
  id: string;
  name: string;
  operatorName: string;
  userAgentToken: string;
  purpose: CrawlerPurpose;
  lifecycleStatus: LifecycleStatus;
};

export type InputLabel = "live_observed" | "user_supplied" | "missing" | "unknown";

export type ScenarioInput = {
  current: {
    /** null when no usable current policy exists (missing/unknown). */
    text: string | null;
    label: InputLabel;
    /** HTTP status of the retained observation, when observed. */
    statusCode?: number | null;
  };
  candidate: { text: string };
  /** Optional candidate `Content-Signal` response header value (undocumented transport). */
  candidateHeader?: string | null;
  preset: PolicyPreset;
  /** User-selected same-origin paths; `/` is always added and counts toward the limit. */
  paths: string[];
  crawlers: RegistryCrawlerInput[];
  registryVersion: string;
  rulesetVersion: string;
  /** Plan path limit (3/10/25/50); anonymous runs use the Free limit. */
  maxPaths: number;
};

export type OutcomeCell = {
  result: "allowed" | "blocked" | "no_explicit_rule" | "unknown";
  matchedLine: number | null;
  matchedRule: string | null;
  groupUserAgents: string[] | null;
  explanation: string;
};

export type ChangeKind =
  "unchanged" | "newly_allowed" | "newly_blocked" | "changed_other" | "unknown_baseline";

export type ScenarioRow = {
  crawler: ScenarioCrawler;
  path: string;
  current: OutcomeCell;
  candidate: OutcomeCell;
  change: ChangeKind;
  expectation: PresetExpectation;
  alignmentCurrent: AlignmentResult | "unknown";
  alignmentCandidate: AlignmentResult;
};

export type TokenSignalRow = {
  crawler: ScenarioCrawler;
  current: TokenContentSignals | null;
  candidate: TokenContentSignals;
};

export type DiffLineOut = { type: "added" | "removed" | "unchanged"; text: string };

export type ScenarioSummary = {
  crawlers: number;
  paths: number;
  cells: number;
  unchanged: number;
  newlyAllowed: number;
  newlyBlocked: number;
  changedOther: number;
  unknownBaseline: number;
  misalignedBefore: number | null;
  misalignedAfter: number;
  reviewAfter: number;
  /** Crawlers with at least one changed path. */
  crawlersChanged: number;
};

export type ProviderManagedBlock = {
  provider: "cloudflare";
  startLine: number;
  endLine: number;
};

export type ScenarioResult = {
  engineVersion: typeof SCENARIO_ENGINE_VERSION;
  semantics: RobotsSemantics;
  registryVersion: string;
  rulesetVersion: string;
  preset: PolicyPreset;
  inputHash: string;
  currentHash: string | null;
  candidateHash: string;
  labels: {
    current: InputLabel;
    candidate: "simulated";
    candidateHeader: "simulated" | "not_supplied";
    crawlerOutcomes: "simulated";
  };
  paths: string[];
  rows: ScenarioRow[];
  contentSignals: TokenSignalRow[];
  candidateHeaderSignals: { raw: string; note: string } | null;
  summary: ScenarioSummary;
  impact: string[];
  warnings: string[];
  syntax: { current: RobotsIssue[]; candidate: RobotsIssue[] };
  contentSignalIssues: { current: ContentSignalIssue[]; candidate: ContentSignalIssue[] };
  providerManaged: { current: ProviderManagedBlock | null; candidate: ProviderManagedBlock | null };
  diff: DiffLineOut[];
  coverageTruncated: boolean;
};

export class ScenarioInputError extends Error {
  constructor(
    public readonly code:
      | "POLICY_TOO_LARGE"
      | "HEADER_TOO_LARGE"
      | "INVALID_PATH"
      | "TOO_MANY_PATHS"
      | "CANDIDATE_NOT_ROBOTS"
      | "EMPTY_CANDIDATE",
    message: string,
  ) {
    super(message);
    this.name = "ScenarioInputError";
  }
}

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

// eslint-disable-next-line no-control-regex -- rejecting control characters is the point.
const CONTROL_OR_SPACE = /[\u0000- \u007f]/;

/**
 * Validates and normalises user paths: same-origin absolute paths only (no
 * scheme, host, `//` authority, whitespace or control characters), bounded
 * length, de-duplicated, with `/` always first. `/` counts toward `maxPaths`.
 */
export function normalizeScenarioPaths(paths: string[], maxPaths: number): string[] {
  const limit = Math.max(1, Math.min(maxPaths, SCENARIO_LIMITS.maxPathsAbsolute));
  const out: string[] = ["/"];
  for (const raw of paths) {
    const path = raw.trim();
    if (path.length === 0) continue;
    if (!path.startsWith("/") || path.startsWith("//")) {
      throw new ScenarioInputError(
        "INVALID_PATH",
        `"${truncate(path, 80)}" is not a same-origin path. Paths must start with a single "/" (for example /blog/).`,
      );
    }
    if (path.length > SCENARIO_LIMITS.maxPathLength) {
      throw new ScenarioInputError(
        "INVALID_PATH",
        `A path is longer than ${SCENARIO_LIMITS.maxPathLength} characters.`,
      );
    }
    if (CONTROL_OR_SPACE.test(path) || path.includes("#")) {
      throw new ScenarioInputError(
        "INVALID_PATH",
        `"${truncate(path, 80)}" contains whitespace, a control character or a fragment (#).`,
      );
    }
    if (!out.includes(path)) out.push(path);
  }
  if (out.length > limit) {
    throw new ScenarioInputError(
      "TOO_MANY_PATHS",
      `This run allows ${limit} test path${limit === 1 ? "" : "s"} including the mandatory root (/); ${out.length} were supplied.`,
    );
  }
  return out;
}

function assertPolicySize(text: string, label: string): void {
  if (utf8ByteLength(text) > SCENARIO_LIMITS.maxPolicyBytes) {
    throw new ScenarioInputError(
      "POLICY_TOO_LARGE",
      `The ${label} policy is larger than ${SCENARIO_LIMITS.maxPolicyBytes.toLocaleString("en-US")} bytes (the RFC 9309 processing minimum).`,
    );
  }
}

function truncate(value: string, length: number): string {
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

// ---------------------------------------------------------------------------
// Hashing (stable, order-independent where it should be)
// ---------------------------------------------------------------------------

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Canonical JSON (sorted object keys) for hashing. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

// ---------------------------------------------------------------------------
// Crawler token set
// ---------------------------------------------------------------------------

export const WILDCARD_FALLBACK_TOKEN = "*";

/**
 * Every registry crawler, plus every token named in either policy that the
 * registry does not list (purpose `unknown`), plus the wildcard fallback
 * ("any crawler without its own group"). Sorted deterministically.
 */
export function buildScenarioCrawlers(
  crawlers: RegistryCrawlerInput[],
  parsedPolicies: ParsedRobots[],
): { crawlers: ScenarioCrawler[]; truncated: boolean } {
  const registry: ScenarioCrawler[] = [...crawlers]
    .sort((a, b) => a.userAgentToken.localeCompare(b.userAgentToken, "en"))
    .map((crawler) => ({
      crawlerId: crawler.id,
      name: crawler.name,
      operatorName: crawler.operatorName,
      userAgentToken: crawler.userAgentToken,
      purpose: crawler.purpose,
      lifecycleStatus: crawler.lifecycleStatus,
      source: "registry" as const,
    }));
  const known = new Set(registry.map((c) => c.userAgentToken.toLowerCase()));
  const discovered = new Map<string, string>();
  for (const parsed of parsedPolicies) {
    for (const group of parsed.groups) {
      for (const agent of group.userAgents) {
        const trimmed = agent.trim();
        const key = trimmed.toLowerCase();
        if (trimmed === "*" || trimmed.length === 0 || trimmed.length > 200) continue;
        if (known.has(key) || discovered.has(key)) continue;
        discovered.set(key, trimmed);
      }
    }
  }
  const sortedDiscovered = [...discovered.values()].sort((a, b) => a.localeCompare(b, "en"));
  const truncated = sortedDiscovered.length > SCENARIO_LIMITS.maxInputTokens;
  const inputTokens: ScenarioCrawler[] = sortedDiscovered
    .slice(0, SCENARIO_LIMITS.maxInputTokens)
    .map((token) => ({
      crawlerId: null,
      name: token,
      operatorName: null,
      userAgentToken: token,
      purpose: "unknown" as const,
      lifecycleStatus: "unlisted" as const,
      source: "input_token" as const,
    }));
  const fallback: ScenarioCrawler = {
    crawlerId: null,
    name: "Any other crawler (wildcard fallback)",
    operatorName: null,
    userAgentToken: WILDCARD_FALLBACK_TOKEN,
    purpose: "unknown",
    lifecycleStatus: "unlisted",
    source: "wildcard_fallback",
  };
  return { crawlers: [...registry, ...inputTokens, fallback], truncated };
}

// ---------------------------------------------------------------------------
// Evaluation primitives (synchronous, shared with fix-pack.ts / baseline.ts)
// ---------------------------------------------------------------------------

const UNKNOWN_CELL: OutcomeCell = {
  result: "unknown",
  matchedLine: null,
  matchedRule: null,
  groupUserAgents: null,
  explanation:
    "No usable current policy is available, so the current outcome is unknown — it is never assumed to be allowed.",
};

/**
 * Per-policy memo. A cell's outcome depends only on the semantics, the set
 * of groups that apply to the token and the path (RFC 9309 §2.2.1 group
 * selection, then longest match), so every token that falls through to the
 * same group — typically `User-agent: *` — shares one evaluation per path.
 * Two cases are token-specific and never shared: the "no applicable group"
 * explanation (cheap, never cached), and a group reached through an
 * operator-documented User-agent fallback (ruleset 2026.12.2, e.g. Applebot
 * following a Googlebot group), whose explanation names the fallback — its
 * key carries the crawler token, so Googlebot's own cell and Applebot's
 * fallback cell are always separate. Group selection itself depends on the
 * semantics, so the token → group-key memo is keyed by semantics too.
 * Weakly keyed, so nothing outlives the request.
 */
const cellMemo = new WeakMap<
  ParsedRobots,
  { groupKeyByToken: Map<string, string>; cells: Map<string, OutcomeCell> }
>();

function groupKeyFor(parsed: ParsedRobots, token: string, semantics: RobotsSemantics): string {
  let memo = cellMemo.get(parsed);
  if (!memo) {
    memo = { groupKeyByToken: new Map(), cells: new Map() };
    cellMemo.set(parsed, memo);
  }
  const tokenKey = `${semantics}\u0000${token}`;
  let key = memo.groupKeyByToken.get(tokenKey);
  if (key === undefined) {
    const selection = selectApplicableGroups(parsed.groups, token, semantics);
    const indexes = selection.groups.map((group) => parsed.groups.indexOf(group)).join(",");
    key =
      selection.via === "fallback" && indexes !== ""
        ? `fallback:${token}\u0001${indexes}`
        : indexes;
    memo.groupKeyByToken.set(tokenKey, key);
  }
  return key;
}

export function evaluateCell(
  parsed: ParsedRobots | null,
  token: string,
  path: string,
  semantics: RobotsSemantics,
): OutcomeCell {
  if (!parsed) return UNKNOWN_CELL;
  const groupKey = groupKeyFor(parsed, token, semantics);
  if (groupKey === "") return computeCell(parsed, token, path, semantics);
  const memo = cellMemo.get(parsed)!;
  const cacheKey = `${semantics}\u0000${groupKey}\u0000${path}`;
  const cached = memo.cells.get(cacheKey);
  if (cached) return cached;
  const cell = computeCell(parsed, token, path, semantics);
  memo.cells.set(cacheKey, cell);
  return cell;
}

function computeCell(
  parsed: ParsedRobots,
  token: string,
  path: string,
  semantics: RobotsSemantics,
): OutcomeCell {
  const trace = evaluateRobots(parsed, token, path, { semantics });
  const result = trace.result === "mixed" ? "unknown" : trace.result;
  return {
    result,
    matchedLine: trace.lineNumber,
    matchedRule: trace.matchedRule
      ? `${trace.matchedRule.type === "allow" ? "Allow" : "Disallow"}: ${trace.matchedRule.pattern}${trace.matchedRule.anchored ? "$" : ""}`
      : null,
    groupUserAgents: trace.applicableGroupUserAgents,
    explanation: trace.explanation,
  };
}

/** Allowed-equivalent: robots.txt allows when no rule or no group applies. */
export function isAccessAllowed(cell: OutcomeCell): boolean | null {
  if (cell.result === "unknown") return null;
  return cell.result !== "blocked";
}

export function classifyChange(current: OutcomeCell, candidate: OutcomeCell): ChangeKind {
  const before = isAccessAllowed(current);
  const after = isAccessAllowed(candidate);
  if (before === null) return "unknown_baseline";
  if (after === null) return "changed_other";
  if (before === after) {
    return current.result === candidate.result ? "unchanged" : "changed_other";
  }
  return after ? "newly_allowed" : "newly_blocked";
}

function alignmentOf(preset: PolicyPreset, purpose: CrawlerPurpose, cell: OutcomeCell) {
  if (cell.result === "unknown") return "review_needed" as const;
  return evaluateAlignment(preset, purpose, cell.result);
}

/**
 * Lines inside a Cloudflare managed block (`# BEGIN Cloudflare Managed
 * content` … `# END Cloudflare Managed Content`, documented at
 * developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/,
 * re-read 2026-12-08). That content is prepended by Cloudflare's Bot
 * Preference Sync, not served from the origin file.
 */
export function detectProviderManagedBlock(text: string | null): ProviderManagedBlock | null {
  if (!text) return null;
  const lines = text.split(/\r\n|\r|\n/);
  let start = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!.trim().toLowerCase();
    if (start < 0 && line.startsWith("# begin cloudflare managed content")) start = index + 1;
    else if (start >= 0 && line.startsWith("# end cloudflare managed content")) {
      return { provider: "cloudflare", startLine: start, endLine: index + 1 };
    }
  }
  return start >= 0 ? { provider: "cloudflare", startLine: start, endLine: lines.length } : null;
}

/** Bounded line diff: common prefix/suffix trimmed, LCS on the middle when small enough. */
export function lineDiff(before: string, after: string): DiffLineOut[] {
  const a = before.length > 0 ? before.split(/\r\n|\r|\n/) : [];
  const b = after.length > 0 ? after.split(/\r\n|\r|\n/) : [];
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);
  const out: DiffLineOut[] = a.slice(0, prefix).map((text) => ({ type: "unchanged", text }));

  if (midA.length * midB.length <= SCENARIO_LIMITS.maxDiffCells) {
    const n = midA.length;
    const m = midB.length;
    const table: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        table[i]![j] =
          midA[i] === midB[j]
            ? table[i + 1]![j + 1]! + 1
            : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        out.push({ type: "unchanged", text: midA[i]! });
        i += 1;
        j += 1;
      } else if (table[i + 1]![j]! >= table[i]![j + 1]!) {
        out.push({ type: "removed", text: midA[i]! });
        i += 1;
      } else {
        out.push({ type: "added", text: midB[j]! });
        j += 1;
      }
    }
    while (i < n) out.push({ type: "removed", text: midA[i++]! });
    while (j < m) out.push({ type: "added", text: midB[j++]! });
  } else {
    for (const text of midA) out.push({ type: "removed", text });
    for (const text of midB) out.push({ type: "added", text });
  }
  for (const text of a.slice(a.length - suffix)) out.push({ type: "unchanged", text });
  return out;
}

// ---------------------------------------------------------------------------
// The scenario evaluation
// ---------------------------------------------------------------------------

export type PreparedScenario = {
  semantics: RobotsSemantics;
  paths: string[];
  parsedCurrent: ParsedRobots | null;
  parsedCandidate: ParsedRobots;
  crawlers: ScenarioCrawler[];
  coverageTruncated: boolean;
  currentUsable: boolean;
};

/**
 * Parses and validates a scenario's inputs. A current policy that is
 * missing, unknown, an HTML body, or came from a non-2xx/4xx observation is
 * treated as *unknown* — never as an empty allow-all policy.
 */
export function prepareScenario(input: ScenarioInput): PreparedScenario {
  if (input.candidate.text.trim().length === 0) {
    throw new ScenarioInputError(
      "EMPTY_CANDIDATE",
      "The candidate robots.txt is empty. An empty file allows every crawler; type it explicitly (for example User-agent: * and Allow: /) if that is your intent.",
    );
  }
  assertPolicySize(input.candidate.text, "candidate");
  if (input.current.text !== null) assertPolicySize(input.current.text, "current");
  if (
    input.candidateHeader &&
    utf8ByteLength(input.candidateHeader) > SCENARIO_LIMITS.maxHeaderBytes
  ) {
    throw new ScenarioInputError(
      "HEADER_TOO_LARGE",
      `The candidate Content-Signal header is larger than ${SCENARIO_LIMITS.maxHeaderBytes} bytes.`,
    );
  }

  const semantics = robotsSemanticsFor(input.rulesetVersion);
  const paths = normalizeScenarioPaths(input.paths, input.maxPaths);
  const parsedCandidate = parseRobotsTxt(input.candidate.text);
  if (parsedCandidate.issues.some((issue) => issue.code === "HTML_RESPONSE")) {
    throw new ScenarioInputError(
      "CANDIDATE_NOT_ROBOTS",
      "The candidate looks like an HTML page, not a robots.txt file.",
    );
  }

  let parsedCurrent: ParsedRobots | null = null;
  const statusOk =
    input.current.statusCode === undefined ||
    input.current.statusCode === null ||
    (input.current.statusCode >= 200 && input.current.statusCode < 300);
  if (
    input.current.text !== null &&
    (input.current.label === "live_observed" || input.current.label === "user_supplied") &&
    statusOk
  ) {
    const parsed = parseRobotsTxt(input.current.text);
    if (!parsed.issues.some((issue) => issue.code === "HTML_RESPONSE")) parsedCurrent = parsed;
  }

  const { crawlers, truncated } = buildScenarioCrawlers(
    input.crawlers,
    parsedCurrent ? [parsedCurrent, parsedCandidate] : [parsedCandidate],
  );
  return {
    semantics,
    paths,
    parsedCurrent,
    parsedCandidate,
    crawlers,
    coverageTruncated: truncated,
    currentUsable: parsedCurrent !== null,
  };
}

export async function evaluateScenario(input: ScenarioInput): Promise<ScenarioResult> {
  const prepared = prepareScenario(input);
  const { semantics, paths, parsedCurrent, parsedCandidate, crawlers } = prepared;

  const rows: ScenarioRow[] = [];
  for (const crawler of crawlers) {
    for (const path of paths) {
      const current = evaluateCell(parsedCurrent, crawler.userAgentToken, path, semantics);
      const candidate = evaluateCell(parsedCandidate, crawler.userAgentToken, path, semantics);
      const expectation = expectationFor(input.preset, crawler.purpose);
      rows.push({
        crawler,
        path,
        current,
        candidate,
        change: classifyChange(current, candidate),
        expectation,
        alignmentCurrent: parsedCurrent
          ? alignmentOf(input.preset, crawler.purpose, current)
          : "unknown",
        alignmentCandidate: alignmentOf(input.preset, crawler.purpose, candidate),
      });
    }
  }

  const candidateSignals = evaluateRobotsContentSignals(parsedCandidate);
  const currentSignals = parsedCurrent ? evaluateRobotsContentSignals(parsedCurrent) : null;
  const contentSignals: TokenSignalRow[] = crawlers.map((crawler) => ({
    crawler,
    current:
      parsedCurrent && currentSignals
        ? contentSignalsForToken(parsedCurrent, currentSignals, crawler.userAgentToken)
        : null,
    candidate: contentSignalsForToken(parsedCandidate, candidateSignals, crawler.userAgentToken),
  }));

  const summary = summarise(rows, crawlers.length, paths.length, prepared.currentUsable);
  const warnings = buildWarnings(input, prepared);
  const impact = buildImpact(rows, summary, prepared.currentUsable);

  const currentHash = input.current.text !== null ? await sha256Hex(input.current.text) : null;
  const candidateHash = await sha256Hex(input.candidate.text);
  const inputHash = await sha256Hex(
    canonicalJson({
      engine: SCENARIO_ENGINE_VERSION,
      currentHash,
      currentLabel: input.current.label,
      currentStatus: input.current.statusCode ?? null,
      candidateHash,
      candidateHeader: input.candidateHeader ?? null,
      preset: input.preset,
      paths,
      registryVersion: input.registryVersion,
      rulesetVersion: input.rulesetVersion,
      crawlers: crawlers.map((c) => [c.userAgentToken, c.purpose]),
    }),
  );

  return {
    engineVersion: SCENARIO_ENGINE_VERSION,
    semantics,
    registryVersion: input.registryVersion,
    rulesetVersion: input.rulesetVersion,
    preset: input.preset,
    inputHash,
    currentHash,
    candidateHash,
    labels: {
      current: prepared.currentUsable
        ? input.current.label
        : input.current.text === null
          ? input.current.label
          : "unknown",
      candidate: "simulated",
      candidateHeader: input.candidateHeader ? "simulated" : "not_supplied",
      crawlerOutcomes: "simulated",
    },
    paths,
    rows,
    contentSignals,
    candidateHeaderSignals: input.candidateHeader
      ? {
          raw: input.candidateHeader,
          note: "A Content-Signal HTTP response header is not a documented Content Signals transport, and a header seen on one page cannot be assumed to apply site-wide. It is shown for reference only and does not change any simulated outcome.",
        }
      : null,
    summary,
    impact,
    warnings,
    syntax: {
      current: parsedCurrent?.issues ?? [],
      candidate: parsedCandidate.issues,
    },
    contentSignalIssues: {
      current: currentSignals?.issues ?? [],
      candidate: candidateSignals.issues,
    },
    providerManaged: {
      current: detectProviderManagedBlock(input.current.text),
      candidate: detectProviderManagedBlock(input.candidate.text),
    },
    diff: lineDiff(input.current.text ?? "", input.candidate.text),
    coverageTruncated: prepared.coverageTruncated,
  };
}

function summarise(
  rows: ScenarioRow[],
  crawlerCount: number,
  pathCount: number,
  currentUsable: boolean,
): ScenarioSummary {
  const changedCrawlers = new Set<string>();
  const summary: ScenarioSummary = {
    crawlers: crawlerCount,
    paths: pathCount,
    cells: rows.length,
    unchanged: 0,
    newlyAllowed: 0,
    newlyBlocked: 0,
    changedOther: 0,
    unknownBaseline: 0,
    misalignedBefore: currentUsable ? 0 : null,
    misalignedAfter: 0,
    reviewAfter: 0,
    crawlersChanged: 0,
  };
  for (const row of rows) {
    if (row.change === "unchanged") summary.unchanged += 1;
    if (row.change === "newly_allowed") summary.newlyAllowed += 1;
    if (row.change === "newly_blocked") summary.newlyBlocked += 1;
    if (row.change === "changed_other") summary.changedOther += 1;
    if (row.change === "unknown_baseline") summary.unknownBaseline += 1;
    if (row.change !== "unchanged" && row.change !== "unknown_baseline") {
      changedCrawlers.add(row.crawler.userAgentToken.toLowerCase());
    }
    if (row.path === "/") {
      if (summary.misalignedBefore !== null && row.alignmentCurrent === "misaligned") {
        summary.misalignedBefore += 1;
      }
      if (row.alignmentCandidate === "misaligned") summary.misalignedAfter += 1;
      if (row.alignmentCandidate === "review_needed") summary.reviewAfter += 1;
    }
  }
  summary.crawlersChanged = changedCrawlers.size;
  return summary;
}

function buildWarnings(input: ScenarioInput, prepared: PreparedScenario): string[] {
  const warnings = [
    "This is a simulation of declared robots.txt rules. It does not deploy anything, does not verify your live site, and cannot show whether any crawler actually complies.",
  ];
  if (!prepared.currentUsable) {
    warnings.push(
      input.current.text === null
        ? "No current policy was supplied or retained, so every current outcome is unknown. Nothing is assumed allowed."
        : "The current policy could not be used (an error response, an HTML page or an unavailable snapshot), so every current outcome is unknown. Nothing is assumed allowed.",
    );
  }
  if (prepared.coverageTruncated) {
    warnings.push(
      `The policies name more than ${SCENARIO_LIMITS.maxInputTokens} unlisted user-agent tokens; only the first ${SCENARIO_LIMITS.maxInputTokens} (alphabetically) are simulated.`,
    );
  }
  if (
    detectProviderManagedBlock(input.current.text) ??
    detectProviderManagedBlock(input.candidate.text)
  ) {
    warnings.push(
      "A Cloudflare managed block (# BEGIN Cloudflare Managed content) is present. Cloudflare prepends that content at its edge, so editing your origin robots.txt does not change it — change it in Cloudflare's AI Crawler and Agent access policies instead.",
    );
  }
  warnings.push(
    "robots.txt rules are public and advisory. They never protect confidential paths — use authentication for anything private.",
  );
  return warnings;
}

function buildImpact(
  rows: ScenarioRow[],
  summary: ScenarioSummary,
  currentUsable: boolean,
): string[] {
  if (!currentUsable) {
    return [
      `Candidate outcomes were simulated for ${summary.crawlers} crawler tokens across ${summary.paths} path${summary.paths === 1 ? "" : "s"}; with no usable current policy, no before/after change can be stated.`,
    ];
  }
  const impact: string[] = [];
  if (summary.newlyAllowed + summary.newlyBlocked + summary.changedOther === 0) {
    impact.push(
      `No simulated outcome changes across ${summary.crawlers} crawler tokens and ${summary.paths} path${summary.paths === 1 ? "" : "s"}.`,
    );
    return impact;
  }
  const byChange = (kind: ChangeKind) => {
    const tokens = new Set(
      rows.filter((row) => row.change === kind).map((row) => row.crawler.userAgentToken),
    );
    return [...tokens];
  };
  const newlyBlocked = byChange("newly_blocked");
  const newlyAllowed = byChange("newly_allowed");
  if (newlyBlocked.length > 0) {
    impact.push(
      `${summary.newlyBlocked} crawler/path outcome${summary.newlyBlocked === 1 ? "" : "s"} would become blocked (${listTokens(newlyBlocked)}).`,
    );
  }
  if (newlyAllowed.length > 0) {
    impact.push(
      `${summary.newlyAllowed} crawler/path outcome${summary.newlyAllowed === 1 ? "" : "s"} would become allowed (${listTokens(newlyAllowed)}).`,
    );
  }
  const searchBlocked = rows.filter(
    (row) => row.change === "newly_blocked" && row.crawler.purpose === "search",
  );
  if (searchBlocked.length > 0) {
    impact.push(
      "At least one search-purpose crawler would lose access — check this is intended, because it can reduce visibility in that operator's search results.",
    );
  }
  if (summary.misalignedBefore !== null) {
    impact.push(
      `At the root path, preset misalignments go from ${summary.misalignedBefore} to ${summary.misalignedAfter} (simulated).`,
    );
  }
  return impact;
}

function listTokens(tokens: string[]): string {
  const shown = tokens
    .slice(0, 6)
    .map((t) => (t === WILDCARD_FALLBACK_TOKEN ? "any other crawler" : t));
  return tokens.length > 6 ? `${shown.join(", ")} and ${tokens.length - 6} more` : shown.join(", ");
}
