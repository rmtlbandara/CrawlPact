import { StatusChip } from "@crawlpact/ui";
import type { AgencyBranding, BaselineReviewState } from "@crawlpact/core";
import {
  PRESET_LABELS,
  REVIEW_STATE_LABELS,
  REVIEW_STATE_ORDER,
  REVIEW_STATE_TONES,
  formatUtc,
} from "./baseline-review-format";

export type ClientReportRow = {
  domainId: string;
  displayName: string;
  canonicalOrigin: string;
  monitoringFrequency: "none" | "monthly" | "weekly";
  state: BaselineReviewState;
  baseline: {
    version: number;
    approvedAt: string;
    preset: string;
    coverage: { tokens: number; paths: number };
  } | null;
  latest: {
    trigger: "manual" | "scheduled";
    observedAt: string;
    mismatchCount: number;
    summary: string;
    inconclusiveReason: string | null;
    registryVersionLabel: string | null;
    rulesetVersionLabel: string | null;
  } | null;
  stale: boolean;
};

export type ClientReportProps = {
  title: string;
  generatedAt: string;
  expiresAt: string | null;
  branding: AgencyBranding | null;
  /** Absolute or same-origin URL for the branding logo (CrawlPact-hosted upload only). */
  logoSrc: string | null;
  counts: Record<BaselineReviewState, number>;
  total: number;
  staleCount: number;
  rows: ClientReportRow[];
};

/**
 * Client-safe baseline review (SRS §41.6), used for both the Agency owner's preview and the
 * public client link. It shows only selected domains, their approved-intent reference and the
 * latest comparable observation. It never shows group names, internal notes, private paths,
 * the owner's identity or billing data. CrawlPact's limitations are always rendered and the
 * branding cannot remove them. Render it on the server: it has no client-side behaviour and
 * prints as-is.
 */
export function ClientReviewReport(props: ClientReportProps) {
  const { branding } = props;
  const presentStates = REVIEW_STATE_ORDER.filter((s) => props.counts[s] > 0);
  return (
    <article className="flex flex-col gap-6 print:gap-4" data-testid="client-review-report">
      {branding && (branding.agencyName || props.logoSrc || branding.clientName) && (
        <section className="rounded-panel border border-neutral-200 bg-neutral-50 p-6 print:border-neutral-400">
          <div className="flex flex-wrap items-center gap-4">
            {props.logoSrc && (
              <img
                src={props.logoSrc}
                alt={branding.agencyName ?? "Agency logo"}
                className="h-10 max-w-[200px] object-contain"
              />
            )}
            <div>
              {branding.agencyName && (
                <p className="text-h3 text-neutral-950">{branding.agencyName}</p>
              )}
              {branding.clientName && (
                <p className="text-supporting text-neutral-600">
                  Prepared for {branding.clientName}
                </p>
              )}
            </div>
          </div>
          {branding.introText && (
            <p className="mt-4 whitespace-pre-line text-body text-neutral-700">
              {branding.introText}
            </p>
          )}
          <p className="mt-3 text-supporting text-neutral-500">
            The sender added this branding. The evidence, outcomes and limitations below are
            CrawlPact's own and are not changed by it.
          </p>
        </section>
      )}

      <header>
        <p className="cp-eyebrow">Policy baseline review</p>
        <h1 className="mt-2 break-words text-h1 text-neutral-950">{props.title}</h1>
        <p className="mt-2 text-supporting text-neutral-600">
          Generated {formatUtc(props.generatedAt)}
          {props.expiresAt ? ` · Link expires ${formatUtc(props.expiresAt)}` : ""} · {props.total}{" "}
          domain{props.total === 1 ? "" : "s"}
          {props.staleCount > 0 ? ` · ${props.staleCount} with stale evidence` : ""}
        </p>
      </header>

      <section aria-labelledby="client-review-summary">
        <h2 id="client-review-summary" className="text-h3 text-neutral-950">
          Summary
        </h2>
        {presentStates.length === 0 ? (
          <p className="mt-2 text-body text-neutral-700">No domains are included.</p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {presentStates.map((s) => (
              <li key={s}>
                <StatusChip
                  tone={REVIEW_STATE_TONES[s]}
                  label={`${REVIEW_STATE_LABELS[s]}: ${props.counts[s]}`}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="client-review-domains" className="flex flex-col gap-3">
        <h2 id="client-review-domains" className="text-h3 text-neutral-950">
          Domains
        </h2>
        {props.rows.map((row) => (
          <div
            key={row.domainId}
            className="break-inside-avoid rounded-card border border-neutral-200 bg-white p-4 print:border-neutral-400"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words text-body font-medium text-neutral-950">
                  {row.displayName}
                </p>
                <p className="break-all text-supporting text-neutral-600">{row.canonicalOrigin}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <StatusChip
                  tone={REVIEW_STATE_TONES[row.state]}
                  label={REVIEW_STATE_LABELS[row.state]}
                />
                {row.stale && <StatusChip tone="warning" label="Stale evidence" />}
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-supporting text-neutral-700 sm:grid-cols-2">
              <div>
                <dt className="inline text-neutral-500">Approved intent: </dt>
                <dd className="inline">
                  {row.baseline
                    ? `revision ${row.baseline.version}, ${PRESET_LABELS[row.baseline.preset] ?? row.baseline.preset}, approved ${formatUtc(row.baseline.approvedAt)}`
                    : "no baseline approved"}
                </dd>
              </div>
              <div>
                <dt className="inline text-neutral-500">Coverage: </dt>
                <dd className="inline">
                  {row.baseline
                    ? `${row.baseline.coverage.tokens} crawler tokens × ${row.baseline.coverage.paths} paths`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="inline text-neutral-500">Latest observation: </dt>
                <dd className="inline">
                  {row.latest
                    ? `${formatUtc(row.latest.observedAt)} (${row.latest.trigger === "manual" ? "manual check" : "scheduled monitoring"})`
                    : "not yet observed"}
                </dd>
              </div>
              <div>
                <dt className="inline text-neutral-500">Versions: </dt>
                <dd className="inline">
                  {row.latest
                    ? `registry ${row.latest.registryVersionLabel ?? "unknown"}, ruleset ${row.latest.rulesetVersionLabel ?? "unknown"}`
                    : "—"}
                </dd>
              </div>
            </dl>
            {row.latest?.summary && (
              <p className="mt-2 text-supporting text-neutral-700">{row.latest.summary}</p>
            )}
            {row.latest?.inconclusiveReason && (
              <p className="mt-1 text-supporting text-neutral-700">
                Why inconclusive: {row.latest.inconclusiveReason}
              </p>
            )}
            {row.state === "unverified" && (
              <p className="mt-1 text-supporting text-neutral-700">
                An intended policy was approved but has not been compared with the live site yet.
              </p>
            )}
          </div>
        ))}
      </section>

      <section aria-labelledby="client-review-limits" className="rounded-card bg-neutral-50 p-4">
        <h2 id="client-review-limits" className="text-h3 text-neutral-950">
          What this shows, and what it does not
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-supporting text-neutral-700">
          <li>
            An approved baseline records someone's intended robots.txt policy. Approving it did not
            change or verify any website.
          </li>
          <li>
            Outcomes compare the publicly served robots.txt that CrawlPact observed with that
            intent, on the listed crawler tokens and paths only. Inconclusive means it could not be
            compared, and is neither a pass nor a failure.
          </li>
          <li>
            Registry-only and ruleset-only changes come from CrawlPact's crawler data or
            interpretation rules, not from the website.
          </li>
          <li>
            robots.txt is a public declaration of intent. This review does not show what any crawler
            actually does, does not enforce anything, and is not a legal, compliance or AI-ranking
            assessment.
          </li>
        </ul>
      </section>
    </article>
  );
}
