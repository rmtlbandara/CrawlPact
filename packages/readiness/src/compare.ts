import { DIMENSIONS } from "./assess";
import type { CheckId, CheckOutcome, DimensionId, ReadinessAssessment } from "./types";

export type Comparability = { comparable: boolean; reasons: string[] };

/** Scores are ranked only when both sides were measured the same way. */
export function comparability(a: ReadinessAssessment, b: ReadinessAssessment): Comparability {
  const reasons: string[] = [];
  if (a.modelVersion !== b.modelVersion) reasons.push("Different scoring versions.");
  if (a.versions.registry !== b.versions.registry || a.versions.ruleset !== b.versions.ruleset)
    reasons.push("Different crawler registry or ruleset versions.");
  if (a.score.state === "withheld" || b.score.state === "withheld")
    reasons.push("At least one score is withheld because evidence is missing.");
  const mix = (r: ReadinessAssessment) => r.sample.pages.filter((p) => p.source !== "homepage");
  const [sizeA, sizeB] = [mix(a).length, mix(b).length];
  if (Math.min(sizeA, sizeB) * 2 < Math.max(sizeA, sizeB))
    reasons.push(`Different sample sizes (${sizeA} and ${sizeB} pages).`);
  return { comparable: reasons.length === 0, reasons };
}

export type ComparisonRow = {
  id: CheckId;
  label: string;
  dimension: DimensionId;
  target: CheckOutcome;
  peer: CheckOutcome;
};

export type PeerComparison = {
  comparability: Comparability;
  /** Points ahead (+) or behind (−). Null when the two sides are not comparable. */
  scoreGap: number | null;
  dimensions: { id: DimensionId; label: string; target: number | null; peer: number | null }[];
  rows: ComparisonRow[];
  /** Checks the peer passes and the target does not, heaviest first. */
  opportunities: { id: CheckId; label: string; summary: string; weight: number }[];
  strengths: { id: CheckId; label: string }[];
  missingEvidence: { side: "target" | "peer"; id: CheckId; label: string }[];
  /** Training policy side by side. A different choice is a difference, never a failure. */
  training: { target: string; peer: string };
};

function trainingStance(a: ReadinessAssessment): string {
  const crawlers = a.purposes.find((p) => p.purpose === "training")?.crawlers ?? [];
  if (!crawlers.length || crawlers.every((c) => c.access === "unknown")) return "Unknown";
  const blocked = crawlers.filter((c) => c.access === "blocked").length;
  if (blocked === 0) return `Allows all ${crawlers.length} training crawlers`;
  if (blocked === crawlers.length) return `Blocks all ${crawlers.length} training crawlers`;
  return `Blocks ${blocked} of ${crawlers.length} training crawlers`;
}

export function compareToPeer(
  target: ReadinessAssessment,
  peer: ReadinessAssessment,
): PeerComparison {
  const status = comparability(target, peer);
  // Intent is the owner's own choice, so it never takes part in a peer comparison.
  const rows: ComparisonRow[] = target.checks
    .filter((c) => c.dimension !== "intent")
    .map((c) => ({
      id: c.id,
      label: c.label,
      dimension: c.dimension,
      target: c.outcome,
      peer: peer.checks.find((p) => p.id === c.id)?.outcome ?? "unknown",
    }));
  const percent = (a: ReadinessAssessment, id: DimensionId) => {
    const d = a.dimensions.find((x) => x.id === id);
    return d && d.evaluated > 0 ? Math.round((100 * d.earned) / d.evaluated) : null;
  };
  const isGap = (o: CheckOutcome) => o === "fail" || o === "partial";
  return {
    comparability: status,
    scoreGap:
      status.comparable && target.score.state === "scored" && peer.score.state === "scored"
        ? target.score.value - peer.score.value
        : null,
    dimensions: DIMENSIONS.filter((d) => d.id !== "intent").map((d) => ({
      id: d.id,
      label: d.label,
      target: percent(target, d.id),
      peer: percent(peer, d.id),
    })),
    rows,
    opportunities: rows
      .filter((r) => isGap(r.target) && r.peer === "pass")
      .map((r) => {
        const check = target.checks.find((c) => c.id === r.id)!;
        return { id: r.id, label: r.label, summary: check.summary, weight: check.weight };
      })
      .sort((a, b) => b.weight - a.weight),
    strengths: rows
      .filter((r) => r.target === "pass" && isGap(r.peer))
      .map(({ id, label }) => ({ id, label })),
    missingEvidence: rows.flatMap((r) => [
      ...(r.target === "unknown" ? [{ side: "target" as const, id: r.id, label: r.label }] : []),
      ...(r.peer === "unknown" ? [{ side: "peer" as const, id: r.id, label: r.label }] : []),
    ]),
    training: { target: trainingStance(target), peer: trainingStance(peer) },
  };
}

export type IssueChange = {
  id: CheckId;
  label: string;
  state: "new" | "resolved" | "still_open" | "inconclusive" | "no_longer_applies";
  summary: string;
};

/**
 * Issue lifecycle between two assessments of the same site. Missing evidence never closes an
 * issue: a check that failed and is now unknown is `inconclusive`, not `resolved`. Only a pass resolves
 * an issue; a check that stopped applying is reported as that.
 */
export function issueChanges(
  before: ReadinessAssessment | null,
  after: ReadinessAssessment,
): IssueChange[] {
  const open = (o: CheckOutcome | undefined) => o === "fail" || o === "partial";
  return after.checks.flatMap((check): IssueChange[] => {
    const was = before?.checks.find((c) => c.id === check.id);
    const base = { id: check.id, label: check.label, summary: check.summary };
    if (open(check.outcome)) return [{ ...base, state: open(was?.outcome) ? "still_open" : "new" }];
    if (!open(was?.outcome)) return [];
    if (check.outcome === "unknown")
      return [
        {
          ...base,
          state: "inconclusive",
          summary: `${check.summary} The earlier issue stays open.`,
        },
      ];
    return [{ ...base, state: check.outcome === "pass" ? "resolved" : "no_longer_applies" }];
  });
}
