import { parseRobotsTxt } from "@crawlpact/robots";
import type { ParsedRobots } from "@crawlpact/robots";
import type { CrawlerPurpose } from "@crawlpact/registry";
import type { PolicyPreset } from "./presets";
import { robotsSemanticsFor } from "./ruleset";
import {
  buildScenarioCrawlers,
  evaluateCell,
  isAccessAllowed,
  normalizeScenarioPaths,
} from "./scenario";
import type { RegistryCrawlerInput } from "./scenario";

/**
 * Policy Baseline & Verify (December 2026 amendment, Feature D).
 *
 * A baseline is the owner's approved *intent*: a bounded set of expected
 * per-crawler, per-path outcomes, pinned to the registry release and
 * ruleset in force at approval. Approval records intent only — CrawlPact has
 * not changed or verified the site. Verification compares a fresh, real
 * observation against that intent:
 *
 * - the website comparison re-evaluates the observed robots.txt with the
 *   baseline's own pinned tokens, purposes and ruleset semantics, so a
 *   registry or ruleset release can never look like a website change;
 * - the current-registry and current-ruleset evaluations are computed
 *   separately and only attributed when they actually differ;
 * - a failed, error or unusable observation is always Inconclusive.
 */

export type BaselineToken = {
  token: string;
  crawlerId: string | null;
  purpose: CrawlerPurpose;
  source: "registry" | "input_token" | "wildcard_fallback";
};

export type BaselineExpectations = {
  schemaVersion: 1;
  tokens: BaselineToken[];
  paths: string[];
  /** Row-major (token × path) string of "A" (allowed) / "B" (blocked). */
  expected: string;
};

export type BaselineOutcome =
  | "match"
  | "not_yet_matching"
  | "website_regression"
  | "user_approved_replacement"
  | "registry_only_change"
  | "ruleset_only_change"
  | "mixed_change"
  | "inconclusive";

export const BASELINE_OUTCOME_LABELS: Record<BaselineOutcome, string> = {
  match: "Match",
  not_yet_matching: "Not yet matching",
  website_regression: "Website regression",
  user_approved_replacement: "User-approved replacement",
  registry_only_change: "Registry-only change",
  ruleset_only_change: "Ruleset-only change",
  mixed_change: "Mixed change",
  inconclusive: "Inconclusive",
};

export const BASELINE_APPROVAL_STATEMENT =
  "This records my intended policy. CrawlPact has not changed or verified my site's configuration.";

export type BuildExpectationsInput = {
  referenceText: string;
  crawlers: RegistryCrawlerInput[];
  paths: string[];
  maxPaths: number;
  rulesetVersion: string;
};

export function buildBaselineExpectations(input: BuildExpectationsInput): BaselineExpectations {
  const semantics = robotsSemanticsFor(input.rulesetVersion);
  const paths = normalizeScenarioPaths(input.paths, input.maxPaths);
  const parsed = parseRobotsTxt(input.referenceText);
  const { crawlers } = buildScenarioCrawlers(input.crawlers, [parsed]);
  let expected = "";
  for (const crawler of crawlers) {
    for (const path of paths) {
      const cell = evaluateCell(parsed, crawler.userAgentToken, path, semantics);
      expected += isAccessAllowed(cell) === false ? "B" : "A";
    }
  }
  return {
    schemaVersion: 1,
    tokens: crawlers.map((crawler) => ({
      token: crawler.userAgentToken,
      crawlerId: crawler.crawlerId,
      purpose: crawler.purpose,
      source: crawler.source,
    })),
    paths,
    expected,
  };
}

export type BaselineObservation =
  | {
      kind: "observed";
      /** Text of the retained robots.txt observation. */
      robotsText: string;
      statusCode: number;
      robotsHash: string;
      registryCrawlers: RegistryCrawlerInput[];
      registryVersion: string;
      rulesetVersion: string;
    }
  | {
      kind: "inconclusive";
      reason: string;
      registryVersion: string | null;
      rulesetVersion: string | null;
    };

export type PriorVerification = {
  outcome: BaselineOutcome;
  observedRobotsHash: string | null;
};

export type BaselineMismatch = {
  token: string;
  purpose: CrawlerPurpose;
  path: string;
  expected: "allowed" | "blocked";
  observed: "allowed" | "blocked";
  matchedLine: number | null;
  matchedRule: string | null;
};

export type BaselineVerificationDetails = {
  schemaVersion: 1;
  coverage: { tokens: number; paths: number; cells: number };
  mismatches: BaselineMismatch[];
  mismatchCount: number;
  registry: {
    baselineVersion: string;
    observedVersion: string | null;
    added: string[];
    removed: string[];
    purposeChanged: Array<{ token: string; from: CrawlerPurpose; to: CrawlerPurpose }>;
  };
  ruleset: {
    baselineVersion: string;
    observedVersion: string | null;
    cellsChangedBySemantics: number;
  };
  observedHashChangedSinceReference: boolean | null;
  observedHashChangedSincePrevious: boolean | null;
  inconclusiveReason: string | null;
  causes: Array<"website" | "registry" | "ruleset">;
  summary: string;
  nextActions: string[];
};

export type BaselineForComparison = {
  expectations: BaselineExpectations;
  registryVersion: string;
  rulesetVersion: string;
  referenceRobotsHash: string | null;
  preset: PolicyPreset;
};

const MAX_REPORTED_MISMATCHES = 200;

/**
 * Turns a robots.txt fetch result into an observation. A 4xx (except 429)
 * means "no robots.txt" — RFC 9309 §2.3.1.3 lets crawlers access
 * everything, so it is evaluated as an empty policy. 5xx, 429, network
 * failure, HTML bodies and truncated input are inconclusive.
 */
export function classifyObservation(input: {
  ok: boolean;
  statusCode: number | null;
  body: string | null;
  truncated?: boolean;
}): { usable: true; text: string } | { usable: false; reason: string } {
  if (!input.ok || input.statusCode === null) {
    return {
      usable: false,
      reason: "robots.txt could not be fetched (network, DNS, timeout or safety refusal).",
    };
  }
  if (input.statusCode === 429) {
    return {
      usable: false,
      reason: "robots.txt returned 429 (rate limited); crawlers treat this as unreachable.",
    };
  }
  if (input.statusCode >= 500) {
    return {
      usable: false,
      reason: `robots.txt returned ${input.statusCode}; RFC 9309 crawlers assume complete disallow, so the declared policy is not observable.`,
    };
  }
  if (input.statusCode >= 400) return { usable: true, text: "" };
  if (input.statusCode >= 300) {
    return {
      usable: false,
      reason: `robots.txt ended on a ${input.statusCode} redirect without a final response.`,
    };
  }
  if (input.truncated) {
    return {
      usable: false,
      reason: "The robots.txt response was truncated, so the full policy was not observed.",
    };
  }
  const body = input.body ?? "";
  const head = body.trimStart().toLowerCase();
  if (head.startsWith("<!doctype html") || head.startsWith("<html")) {
    return { usable: false, reason: "robots.txt returned an HTML page, not a policy file." };
  }
  return { usable: true, text: body };
}

function evaluateAgainst(
  parsed: ParsedRobots,
  expectations: BaselineExpectations,
  rulesetVersion: string,
): Array<{ allowed: boolean; matchedLine: number | null; matchedRule: string | null }> {
  const semantics = robotsSemanticsFor(rulesetVersion);
  const out: Array<{ allowed: boolean; matchedLine: number | null; matchedRule: string | null }> =
    [];
  for (const token of expectations.tokens) {
    for (const path of expectations.paths) {
      const cell = evaluateCell(parsed, token.token, path, semantics);
      out.push({
        allowed: isAccessAllowed(cell) !== false,
        matchedLine: cell.matchedLine,
        matchedRule: cell.matchedRule,
      });
    }
  }
  return out;
}

export function compareBaseline(
  baseline: BaselineForComparison,
  observation: BaselineObservation,
  prior: PriorVerification[],
): { outcome: BaselineOutcome; details: BaselineVerificationDetails } {
  const { expectations } = baseline;
  const cells = expectations.tokens.length * expectations.paths.length;
  const coverage = { tokens: expectations.tokens.length, paths: expectations.paths.length, cells };
  const base: BaselineVerificationDetails = {
    schemaVersion: 1,
    coverage,
    mismatches: [],
    mismatchCount: 0,
    registry: {
      baselineVersion: baseline.registryVersion,
      observedVersion: observation.registryVersion,
      added: [],
      removed: [],
      purposeChanged: [],
    },
    ruleset: {
      baselineVersion: baseline.rulesetVersion,
      observedVersion: observation.rulesetVersion,
      cellsChangedBySemantics: 0,
    },
    observedHashChangedSinceReference: null,
    observedHashChangedSincePrevious: null,
    inconclusiveReason: null,
    causes: [],
    summary: "",
    nextActions: [],
  };

  if (expectations.expected.length !== cells || cells === 0) {
    return {
      outcome: "inconclusive",
      details: {
        ...base,
        inconclusiveReason:
          "The baseline's stored expectations are unavailable (pruned or corrupt).",
        summary: "Inconclusive: the approved expectations are not available to compare against.",
        nextActions: ["Approve a new baseline."],
      },
    };
  }

  if (observation.kind === "inconclusive") {
    return {
      outcome: "inconclusive",
      details: {
        ...base,
        inconclusiveReason: observation.reason,
        summary: `Inconclusive: ${observation.reason} Nothing was compared, so this is neither a pass nor a regression.`,
        nextActions: [
          "Check that https://<your-host>/robots.txt returns 200 with a plain-text body.",
          "Run Verify live again once the file is reachable.",
        ],
      },
    };
  }

  const parsed = parseRobotsTxt(observation.robotsText);
  // 1. Website: fixed-version evaluation (baseline tokens, purposes, ruleset).
  const fixed = evaluateAgainst(parsed, expectations, baseline.rulesetVersion);
  const mismatches: BaselineMismatch[] = [];
  let mismatchCount = 0;
  fixed.forEach((cell, index) => {
    const wantAllowed = expectations.expected[index] === "A";
    if (cell.allowed === wantAllowed) return;
    mismatchCount += 1;
    if (mismatches.length >= MAX_REPORTED_MISMATCHES) return;
    const token = expectations.tokens[Math.floor(index / expectations.paths.length)]!;
    mismatches.push({
      token: token.token,
      purpose: token.purpose,
      path: expectations.paths[index % expectations.paths.length]!,
      expected: wantAllowed ? "allowed" : "blocked",
      observed: cell.allowed ? "allowed" : "blocked",
      matchedLine: cell.matchedLine,
      matchedRule: cell.matchedRule,
    });
  });

  // 2. Ruleset: same text, same tokens, current semantics.
  let cellsChangedBySemantics = 0;
  if (
    robotsSemanticsFor(observation.rulesetVersion) !== robotsSemanticsFor(baseline.rulesetVersion)
  ) {
    const current = evaluateAgainst(parsed, expectations, observation.rulesetVersion);
    current.forEach((cell, index) => {
      if (cell.allowed !== fixed[index]!.allowed) cellsChangedBySemantics += 1;
    });
  }

  // 3. Registry: tokens and purposes now versus at approval (registry tokens only).
  const baselineRegistry = new Map(
    expectations.tokens
      .filter((t) => t.source === "registry")
      .map((t) => [t.token.toLowerCase(), t]),
  );
  const observedRegistry = new Map(
    observation.registryCrawlers.map((c) => [c.userAgentToken.toLowerCase(), c]),
  );
  const added = [...observedRegistry.values()]
    .filter((c) => !baselineRegistry.has(c.userAgentToken.toLowerCase()))
    .map((c) => c.userAgentToken)
    .sort();
  const removed = [...baselineRegistry.values()]
    .filter((t) => !observedRegistry.has(t.token.toLowerCase()))
    .map((t) => t.token)
    .sort();
  const purposeChanged = [...baselineRegistry.values()]
    .map((t) => ({ t, now: observedRegistry.get(t.token.toLowerCase()) }))
    .filter(({ t, now }) => now !== undefined && now.purpose !== t.purpose)
    .map(({ t, now }) => ({ token: t.token, from: t.purpose, to: now!.purpose }));
  const registryChanged =
    observation.registryVersion !== baseline.registryVersion &&
    (added.length > 0 || removed.length > 0 || purposeChanged.length > 0);

  const causes: BaselineVerificationDetails["causes"] = [];
  if (mismatchCount > 0) causes.push("website");
  if (registryChanged) causes.push("registry");
  if (cellsChangedBySemantics > 0) causes.push("ruleset");

  const previous = prior[0] ?? null;
  const everMatched = prior.some((p) =>
    ["match", "registry_only_change", "ruleset_only_change"].includes(p.outcome),
  );

  let outcome: BaselineOutcome;
  if (causes.length === 0) outcome = "match";
  else if (causes.length > 1) outcome = "mixed_change";
  else if (causes[0] === "registry") outcome = "registry_only_change";
  else if (causes[0] === "ruleset") outcome = "ruleset_only_change";
  else outcome = everMatched ? "website_regression" : "not_yet_matching";

  const nextActions: string[] = [];
  if (mismatchCount > 0) {
    nextActions.push(
      everMatched
        ? "The served robots.txt no longer matches your approved intent. Compare the mismatches below with your last deployment, then fix the file or approve a new baseline."
        : "Your approved intent has not been observed yet. Deploy the approved policy, then run Verify live again.",
    );
  }
  if (registryChanged) {
    nextActions.push(
      "The crawler registry changed since approval. Review new or changed crawlers; approve a new baseline if your intent covers them.",
    );
  }
  if (cellsChangedBySemantics > 0) {
    nextActions.push(
      "A newer ruleset interprets your file differently on some paths. Review the affected crawlers; your website did not change for this reason.",
    );
  }
  if (outcome === "match") nextActions.push("No action needed.");

  const summaryByOutcome: Record<BaselineOutcome, string> = {
    match: `The observed robots.txt matches your approved intent on all ${cells} crawler/path checks.`,
    not_yet_matching: `${mismatchCount} of ${cells} checks do not match your approved intent, and no earlier verification has matched it — the approved policy may not be deployed yet.`,
    website_regression: `${mismatchCount} of ${cells} checks no longer match your approved intent, after an earlier verification matched. The website's served policy changed.`,
    user_approved_replacement: "You approved a replacement baseline.",
    registry_only_change: `Your website still matches the approved intent. The crawler registry changed (${added.length} added, ${removed.length} removed, ${purposeChanged.length} purpose changes) — this is not a website change.`,
    ruleset_only_change: `Your website did not change. The current ruleset reads ${cellsChangedBySemantics} check(s) differently from the ruleset you approved under.`,
    mixed_change: `More than one cause: ${causes.join(", ")}. Only what each comparison proves is attributed.`,
    inconclusive: "",
  };

  return {
    outcome,
    details: {
      ...base,
      mismatches,
      mismatchCount,
      registry: { ...base.registry, added, removed, purposeChanged },
      ruleset: { ...base.ruleset, cellsChangedBySemantics },
      observedHashChangedSinceReference:
        baseline.referenceRobotsHash === null
          ? null
          : baseline.referenceRobotsHash !== observation.robotsHash,
      observedHashChangedSincePrevious: previous?.observedRobotsHash
        ? previous.observedRobotsHash !== observation.robotsHash
        : null,
      causes,
      summary: summaryByOutcome[outcome],
      nextActions,
    },
  };
}

/** Outcomes that warrant an interruptive notification (paid monitoring only). */
export function isNotifiableBaselineOutcome(outcome: BaselineOutcome): boolean {
  return outcome === "website_regression" || outcome === "mixed_change";
}
