import { useState } from "react";
import { Alert, DiffViewer, StatusChip } from "@crawlpact/ui";
import type { StatusTone } from "@crawlpact/ui";
import type { OutcomeCell, ScenarioResult, ScenarioRow, TokenSignalRow } from "@crawlpact/policy";

/**
 * Renders a Scenario Lab result (public lab, app workspace and read-only
 * share page). Every value carries its provenance label — Live observed,
 * User supplied, Missing, Unknown, Simulated, Unchanged (assumed) — and the
 * copy never claims a deployment, a crawler's real behaviour, a ranking
 * effect or live verification.
 */

export type PresentedScenario = ScenarioResult & {
  registryVersionLabel?: string;
  rulesetVersionLabel?: string;
};

const INPUT_LABELS: Record<
  ScenarioResult["labels"]["current"],
  { label: string; tone: StatusTone }
> = {
  live_observed: { label: "Live observed (retained scan)", tone: "info" },
  user_supplied: { label: "User supplied", tone: "info" },
  missing: { label: "Missing", tone: "warning" },
  unknown: { label: "Unknown", tone: "unknown" },
};

const RESULT_LABEL: Record<OutcomeCell["result"], string> = {
  allowed: "Allowed",
  blocked: "Blocked",
  no_explicit_rule: "No rule (allowed)",
  unknown: "Unknown",
};

const CHANGE_LABEL: Record<ScenarioRow["change"], { label: string; tone: StatusTone }> = {
  unchanged: { label: "Unchanged", tone: "unknown" },
  newly_allowed: { label: "Newly allowed", tone: "success" },
  newly_blocked: { label: "Newly blocked", tone: "warning" },
  changed_other: { label: "Rule changed", tone: "info" },
  unknown_baseline: { label: "No current baseline", tone: "unknown" },
};

const PURPOSE_LABEL: Record<string, string> = {
  search: "Search",
  training: "Training",
  user_triggered: "User-triggered",
  agent: "Agent",
  advertising_validation: "Ad validation",
  research: "Research",
  mixed: "Mixed",
  unknown: "Unknown",
};

function signalText(row: TokenSignalRow["candidate"] | null): string {
  if (!row) return "Unknown";
  if (row.scope === "not_declared") return "Not declared";
  const parts = (["search", "ai-input", "ai-train"] as const)
    .filter((key) => row.signals[key])
    .map((key) => `${key}=${row.signals[key]}`);
  const base = parts.length > 0 ? parts.join(", ") : "Not declared";
  const scope =
    row.scope === "ambiguous"
      ? " (ambiguous: own group has none, wildcard group does)"
      : row.scope === "wildcard_group"
        ? " (from User-agent: *)"
        : "";
  const use = row.useExtension ? `; use=${row.useExtension.value} (experimental)` : "";
  return `${base}${scope}${use}`;
}

function crawlerName(row: { crawler: ScenarioRow["crawler"] }) {
  const c = row.crawler;
  if (c.source === "wildcard_fallback") return "Any other crawler (User-agent: *)";
  if (c.source === "input_token") return `${c.userAgentToken} (not in registry)`;
  return c.name;
}

export function ScenarioResultView({ result }: { result: PresentedScenario }) {
  const [showAll, setShowAll] = useState(false);
  const changed = result.rows.filter((row) => row.change !== "unchanged");
  const rows = showAll ? result.rows : changed;
  const current = INPUT_LABELS[result.labels.current];
  const s = result.summary;

  return (
    <div className="flex flex-col gap-6">
      <Alert tone="info" title="Simulation only">
        This compares two robots.txt texts offline. Nothing was deployed or changed on any website,
        no crawler was contacted, and real crawler behaviour is not verified. Crawlers that do not
        follow robots.txt are not affected by any of these rules.
      </Alert>

      <div className="flex flex-wrap gap-2" aria-label="Input labels">
        <StatusChip tone={current.tone} label={`Current: ${current.label}`} />
        <StatusChip tone="info" label="Candidate: Simulated" />
        {result.labels.candidateHeader === "simulated" && (
          <StatusChip
            tone="info"
            label="Content-Signal header: Simulated (undocumented transport)"
          />
        )}
        <StatusChip tone="unknown" label="Everything else: Unchanged (assumed)" />
      </div>

      <section aria-labelledby="scenario-summary-heading">
        <h3 id="scenario-summary-heading" className="text-card-heading text-neutral-950">
          Summary
        </h3>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Crawler × path checks", s.cells],
            ["Newly allowed", s.newlyAllowed],
            ["Newly blocked", s.newlyBlocked],
            ["Unchanged", s.unchanged],
            ["Rule changed, same access", s.changedOther],
            ["No current baseline", s.unknownBaseline],
            ["Misaligned with preset (candidate)", s.misalignedAfter],
            ["Misaligned (current)", s.misalignedBefore ?? "Unknown"],
          ].map(([label, value]) => (
            <div
              key={String(label)}
              className="rounded-card border border-neutral-200 bg-white p-3"
            >
              <dt className="text-supporting text-neutral-600">{label}</dt>
              <dd className="mt-1 text-h3 font-semibold text-neutral-950">{String(value)}</dd>
            </div>
          ))}
        </dl>
        {result.impact.length > 0 && (
          <ul className="mt-4 list-disc space-y-1 pl-5 text-body text-neutral-800">
            {result.impact.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        )}
      </section>

      {result.warnings.length > 0 && (
        <Alert tone="warning" title="Check before relying on this">
          <ul className="list-disc space-y-1 pl-5">
            {result.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Alert>
      )}

      <section aria-labelledby="scenario-rows-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="scenario-rows-heading" className="text-card-heading text-neutral-950">
            {showAll ? "Every crawler and path" : `What changes (${changed.length})`}
          </h3>
          <button
            type="button"
            className="text-supporting font-medium text-brand-700 underline underline-offset-2"
            onClick={() => setShowAll((v) => !v)}
          >
            {showAll ? "Show changes only" : `Show all ${result.rows.length} checks`}
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="mt-3 text-body text-neutral-600">
            No crawler's access to the checked paths changes between the two policies.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-neutral-200 rounded-card border border-neutral-200 bg-white">
            {rows.slice(0, 400).map((row, i) => {
              const change = CHANGE_LABEL[row.change];
              return (
                <li
                  key={i}
                  className="grid gap-2 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-neutral-950">{crawlerName(row)}</p>
                    <p className="text-supporting text-neutral-600">
                      {PURPOSE_LABEL[row.crawler.purpose] ?? row.crawler.purpose} ·{" "}
                      <code className="break-all">{row.path}</code>
                    </p>
                  </div>
                  <p className="text-supporting text-neutral-700">
                    <span className="sm:hidden">Current: </span>
                    {RESULT_LABEL[row.current.result]}
                    {row.current.matchedLine !== null && ` (line ${row.current.matchedLine})`}
                  </p>
                  <p className="text-supporting text-neutral-700">
                    <span className="sm:hidden">Candidate: </span>
                    {RESULT_LABEL[row.candidate.result]}
                    {row.candidate.matchedLine !== null && ` (line ${row.candidate.matchedLine})`}
                  </p>
                  <p className="text-supporting text-neutral-600">
                    {row.alignmentCandidate === "misaligned"
                      ? "Misaligned with preset"
                      : row.alignmentCandidate === "aligned"
                        ? "Aligned with preset"
                        : row.alignmentCandidate === "review_needed"
                          ? "Needs a decision"
                          : "No preset expectation"}
                  </p>
                  <StatusChip tone={change.tone} label={change.label} />
                </li>
              );
            })}
          </ul>
        )}
        {rows.length > 400 && (
          <p className="mt-2 text-supporting text-neutral-600">
            Showing the first 400 of {rows.length}.
          </p>
        )}
      </section>

      <section aria-labelledby="scenario-signals-heading">
        <h3 id="scenario-signals-heading" className="text-card-heading text-neutral-950">
          Content Signals by crawler
        </h3>
        <p className="mt-1 text-supporting text-neutral-600">
          Content-signal lines in robots.txt declare search / ai-input / ai-train preferences. They
          are preferences, not access rules: they never change what robots.txt allows. Absence means
          “not declared”, never “no”.
        </p>
        <ul className="mt-3 divide-y divide-neutral-200 rounded-card border border-neutral-200 bg-white">
          {result.contentSignals.slice(0, 60).map((row, i) => (
            <li
              key={i}
              className="grid gap-1 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]"
            >
              <p className="font-medium text-neutral-950">{crawlerName(row)}</p>
              <p className="text-supporting text-neutral-700">Current: {signalText(row.current)}</p>
              <p className="text-supporting text-neutral-700">
                Candidate: {signalText(row.candidate)}
              </p>
            </li>
          ))}
        </ul>
        {result.candidateHeaderSignals && (
          <p className="mt-2 text-supporting text-neutral-600">
            {result.candidateHeaderSignals.note}
          </p>
        )}
      </section>

      <section aria-labelledby="scenario-diff-heading">
        <h3 id="scenario-diff-heading" className="text-card-heading text-neutral-950">
          Line changes
        </h3>
        <DiffViewer className="mt-3 max-h-96" lines={result.diff} />
      </section>

      <p className="text-supporting text-neutral-500">
        Engine {result.engineVersion} ·{" "}
        {result.semantics === "rfc9309_2026_12" ? "RFC 9309 semantics" : "legacy semantics"} ·
        registry {result.registryVersionLabel ?? result.registryVersion} · ruleset{" "}
        {result.rulesetVersionLabel ?? result.rulesetVersion} · input{" "}
        {result.inputHash.slice(0, 12)}
      </p>
    </div>
  );
}
