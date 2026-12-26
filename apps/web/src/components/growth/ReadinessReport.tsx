import { useState } from "react";
import { FormField, Select, StatusChip } from "@crawlpact/ui";
import {
  buildAssistantPrompt,
  buildIssueMarkdown,
  FIX_GUIDES,
  openIssues,
  PLATFORM_IDS,
  PLATFORMS,
  PLATFORMS_CHECKED_ON,
} from "@crawlpact/readiness";
import type {
  AssistantTarget,
  CheckResult,
  PlatformId,
  ReadinessAssessment,
} from "@crawlpact/readiness";
import { CRAWLER_PURPOSE_LABELS } from "@crawlpact/registry";
import type { CrawlerPurpose } from "@crawlpact/registry";
import { track } from "../../lib/analytics-client";
import { CopyButton, day, OUTCOME } from "./shared";

const ASSISTANTS: [AssistantTarget, string][] = [
  ["claude-code", "Claude Code"],
  ["codex", "Codex"],
  ["cursor", "Cursor"],
];
const STANCE = { allow: "Allow", restrict: "Restrict", undeclared: "Not set" } as const;

function Issue({
  assessment,
  check,
  platform,
}: {
  assessment: ReadinessAssessment;
  check: CheckResult;
  platform: PlatformId;
}) {
  const guide = FIX_GUIDES[check.id];
  const steps = PLATFORMS[platform][guide.simulate ? "robots" : "indexing"];
  const copied = (format: string) => () => track("fix_copied", { check: check.id, format });
  return (
    <li className="rounded-card border border-neutral-200 bg-white p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-card-heading text-neutral-950">{check.summary}</h4>
        {check.blocker ? (
          <StatusChip tone="critical" label="Fix first" />
        ) : (
          <StatusChip {...OUTCOME[check.outcome]} />
        )}
      </div>
      <p className="mt-1 text-supporting text-neutral-600">Check: {check.label}</p>
      <details className="mt-3">
        <summary className="cursor-pointer text-body font-medium text-brand-700">
          How to fix this
        </summary>
        <div className="mt-3 space-y-4 text-body text-neutral-800">
          <p>{guide.whyItMatters}</p>
          <ol className="list-decimal space-y-1 pl-5">
            {guide.correction.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <div>
            <p className="font-medium text-neutral-950">On {PLATFORMS[platform].label}</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
            {PLATFORMS[platform].source && (
              <p className="mt-1 text-supporting text-neutral-600">
                Source:{" "}
                <a
                  href={PLATFORMS[platform].source.url}
                  rel="noopener noreferrer"
                  className="text-brand-700 underline underline-offset-2"
                >
                  {PLATFORMS[platform].source.title}
                </a>
                , read on {PLATFORMS_CHECKED_ON}
              </p>
            )}
          </div>
          <dl className="grid gap-3 sm:grid-cols-2">
            {[
              ["Expected effect", guide.expectedEffect],
              // This text also ships in the published change guard file, which never changes.
              ["Side effects", guide.sideEffects.replaceAll("`", "")],
              ["How to undo it", guide.rollback],
              ["How to check it", guide.verify],
            ].map(([term, text]) => (
              <div key={term}>
                <dt className="text-supporting font-medium text-neutral-950">{term}</dt>
                <dd className="text-supporting text-neutral-700">{text}</dd>
              </div>
            ))}
          </dl>
          <p className="text-supporting text-neutral-600">
            Risk: {guide.risk}. Difficulty: {guide.difficulty}. Confidence in this result:{" "}
            {check.confidence}.
          </p>
          <div className="flex flex-wrap gap-2 print:hidden">
            <CopyButton
              label="Copy as Markdown"
              text={() => buildIssueMarkdown(assessment, check)}
              onCopied={copied("markdown")}
            />
            {ASSISTANTS.map(([id, label]) => (
              <CopyButton
                key={id}
                label={`Copy for ${label}`}
                text={() => buildAssistantPrompt(assessment, check, id)}
                onCopied={copied(id)}
              />
            ))}
          </div>
          <p className="text-supporting text-neutral-600">
            The Markdown works as a GitHub issue. CrawlPact never changes your site.
          </p>
        </div>
      </details>
      <Evidence check={check} />
    </li>
  );
}

function Evidence({ check }: { check: CheckResult }) {
  if (!check.evidence.length && !check.affectedUrls.length) return null;
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-body font-medium text-brand-700">Evidence</summary>
      <ul className="mt-2 space-y-2">
        {check.evidence.map((e, i) => (
          <li key={i} className="text-supporting text-neutral-700">
            {e.source}
            {e.url && <span className="break-all"> · {e.url}</span>}
            <code className="mt-1 block whitespace-pre-wrap break-all rounded-control bg-neutral-50 p-2 font-mono text-neutral-800">
              {e.excerpt}
            </code>
          </li>
        ))}
        {check.affectedUrls.map((url) => (
          <li key={url} className="break-all text-supporting text-neutral-700">
            {url}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The whole readiness result. The same component serves the app, public audits and shared links. */
export function ReadinessReport({
  assessment: a,
  observedAt,
  platform: savedPlatform = null,
}: {
  assessment: ReadinessAssessment;
  observedAt: string;
  platform?: string | null;
}) {
  const [platform, setPlatform] = useState<PlatformId>(
    PLATFORM_IDS.find((id) => id === savedPlatform) ?? "custom",
  );
  const issues = openIssues(a);
  // A weighted score can stay high while one problem stops a page from appearing at all.
  const urgent = issues.filter((c) => c.blocker).length;
  const passed = a.checks.filter((c) => c.outcome === "pass");
  const unknown = a.checks.filter((c) => c.outcome === "unknown");
  const crawlers = a.purposes.flatMap((p) => p.crawlers.map((c) => ({ ...c, purpose: p.purpose })));
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="readiness-score">
        <div className="rounded-card border border-neutral-200 bg-white p-5 sm:flex sm:items-start sm:gap-8">
          <div className="sm:w-52 sm:shrink-0">
            <h2 id="readiness-score" className="text-supporting font-medium text-neutral-700">
              AI search readiness
            </h2>
            {a.score.state === "scored" ? (
              <p className="mt-1 text-neutral-950">
                <span className="text-h1 font-semibold">{a.score.value}</span>
                <span className="text-body text-neutral-600"> out of 100</span>
              </p>
            ) : (
              <p className="mt-1 text-h2 text-neutral-950">No score yet</p>
            )}
            <p className="mt-1 text-supporting text-neutral-600">
              {a.score.coveragePercent}% of the checks had evidence
            </p>
            {urgent > 0 && (
              <p className="mt-2">
                <StatusChip
                  tone="critical"
                  label={
                    urgent === 1 ? "1 problem to fix first" : `${urgent} problems to fix first`
                  }
                />
              </p>
            )}
          </div>
          <div className="mt-4 min-w-0 flex-1 sm:mt-0">
            {a.score.state === "withheld" && (
              <ul className="mb-4 list-disc space-y-1 pl-5 text-body text-neutral-800">
                {a.score.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
            <ul className="space-y-2">
              {a.dimensions.map((d) => {
                const percent = d.evaluated > 0 ? Math.round((100 * d.earned) / d.evaluated) : null;
                return (
                  <li key={d.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3">
                    <span className="text-supporting text-neutral-800">{d.label}</span>
                    <span className="text-supporting font-medium text-neutral-950">
                      {percent === null
                        ? d.applicable === 0
                          ? "Does not apply"
                          : "Unknown"
                        : `${percent}%`}
                    </span>
                    <span
                      aria-hidden="true"
                      className="col-span-2 mt-1 h-1.5 rounded-pill bg-neutral-100"
                    >
                      <span
                        className="block h-full rounded-pill bg-brand-600"
                        style={{ width: `${percent ?? 0}%` }}
                      />
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
        <p className="mt-2 text-supporting text-neutral-600">
          Checked {day(observedAt)} · Scoring version {a.modelVersion} · Your goals: AI search{" "}
          {STANCE[a.intent.search].toLowerCase()}, training{" "}
          {STANCE[a.intent.training].toLowerCase()}
        </p>
      </section>

      <section aria-labelledby="readiness-fixes">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id="readiness-fixes" className="text-h3 text-neutral-950">
              {issues.length ? `What to fix (${issues.length})` : "Nothing to fix"}
            </h3>
            <p className="mt-1 text-body text-neutral-700">
              {issues.length
                ? "The most important fix comes first."
                : "Every check with evidence passed."}
            </p>
          </div>
          {issues.length > 0 && (
            <div className="w-full sm:w-56 print:hidden">
              <FormField label="Your platform">
                <Select
                  value={platform}
                  onValueChange={(v) => setPlatform(v as PlatformId)}
                  options={PLATFORM_IDS.map((id) => ({ value: id, label: PLATFORMS[id].label }))}
                />
              </FormField>
            </div>
          )}
        </div>
        {issues.length > 0 && (
          <ul className="mt-4 space-y-3">
            {issues.map((check) => (
              <Issue key={check.id} assessment={a} check={check} platform={platform} />
            ))}
          </ul>
        )}
      </section>

      {[["Could not check", unknown] as const, ["Passed", passed] as const].map(
        ([title, checks]) =>
          checks.length > 0 && (
            <details key={title} className="rounded-card border border-neutral-200 bg-white p-5">
              <summary className="cursor-pointer text-card-heading text-neutral-950">
                {title} ({checks.length})
              </summary>
              <ul className="mt-3 divide-y divide-neutral-200">
                {checks.map((c) => (
                  <li key={c.id} className="py-3">
                    <p className="text-body font-medium text-neutral-950">{c.label}</p>
                    <p className="text-supporting text-neutral-700">{c.summary}</p>
                    <Evidence check={c} />
                  </li>
                ))}
              </ul>
            </details>
          ),
      )}

      <details className="rounded-card border border-neutral-200 bg-white p-5">
        <summary className="cursor-pointer text-card-heading text-neutral-950">
          Pages checked ({a.sample.pages.length})
        </summary>
        <Table
          label="Pages checked"
          head={["Page", "Status", "Can be indexed", "Search crawlers blocked"]}
          rows={a.sample.pages.map((p) => [
            p.url,
            p.problem ?? String(p.status ?? "Unknown"),
            p.indexable === null ? "Unknown" : p.indexable ? "Yes" : "No",
            p.blockedFor.join(", ") || "None",
          ])}
        />
        {a.sample.skipped.length > 0 && (
          <p className="mt-3 text-supporting text-neutral-600">
            {a.sample.skipped.length} listed pages were not checked, for example because they need a
            sign-in.
          </p>
        )}
      </details>

      <details className="rounded-card border border-neutral-200 bg-white p-5">
        <summary className="cursor-pointer text-card-heading text-neutral-950">
          Crawler access at the homepage ({crawlers.length})
        </summary>
        <Table
          label="Crawler access"
          head={["Crawler", "Purpose", "Access", "Rule"]}
          rows={crawlers.map((c) => [
            `${c.name} (${c.operator})`,
            CRAWLER_PURPOSE_LABELS[c.purpose as CrawlerPurpose] ?? c.purpose,
            c.access === "allowed" ? "Allowed" : c.access === "blocked" ? "Blocked" : "Unknown",
            c.rule ? `${c.rule}${c.line ? ` (line ${c.line})` : ""}` : "No matching rule",
          ])}
        />
      </details>

      <section aria-labelledby="readiness-limits" className="text-supporting text-neutral-600">
        <h3 id="readiness-limits" className="font-medium text-neutral-800">
          What this does not show
        </h3>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {a.limitations.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function Table({
  label,
  head,
  rows,
}: {
  label: string;
  head: string[];
  rows: (string | number)[][];
}) {
  return (
    <div
      className="mt-3 overflow-x-auto"
      role="region"
      aria-label={label}
      // A region that scrolls must be reachable by keyboard.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <table className="w-full min-w-[36rem] text-left text-supporting">
        <thead className="text-neutral-600">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="py-2 pr-4 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-200 text-neutral-800">
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} className="break-words py-2 pr-4 align-top [overflow-wrap:anywhere]">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
