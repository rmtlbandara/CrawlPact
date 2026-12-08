import { useCallback, useEffect, useState } from "react";
import { EmptyState, ErrorState, MetricCard, Pagination, Select, StatusChip } from "@crawlpact/ui";
import type { BaselineReviewState } from "@crawlpact/core";
import {
  PRESET_LABELS,
  REVIEW_STATE_LABELS,
  REVIEW_STATE_ORDER,
  REVIEW_STATE_TONES,
  formatUtc,
} from "./baseline-review-format";

type ReviewRow = {
  domainId: string;
  displayName: string;
  canonicalOrigin: string;
  groupId: string | null;
  groupName: string | null;
  monitoringFrequency: "none" | "monthly" | "weekly";
  state: BaselineReviewState;
  baseline: {
    version: number;
    approvedAt: string;
    preset: string;
    coverage: { tokens: number; paths: number };
  } | null;
  latest: {
    outcome: string;
    trigger: "manual" | "scheduled";
    observedAt: string;
    mismatchCount: number;
    summary: string;
    inconclusiveReason: string | null;
  } | null;
  stale: boolean;
  actionPath: string;
};

type ReviewPage = {
  asOf: string;
  total: number;
  counts: Record<BaselineReviewState, number>;
  staleCount: number;
  filteredTotal: number;
  page: number;
  pageCount: number;
  rows: ReviewRow[];
};

type GroupOption = { id: string; name: string };

const ALL = "all";

/**
 * Grouped baseline review (SRS §41.6), for Pro and Agency. The server enforces the plan.
 * Read-only: every action links to the domain's own Policy workspace, so nothing is approved or
 * rescanned in bulk from here.
 */
export function BaselineReview({
  groupId,
  groups,
}: {
  /** Fixed scope (a group page). Omitted shows the group filter. */
  groupId?: string;
  groups?: GroupOption[];
}) {
  const [scope, setScope] = useState<string>(groupId ?? ALL);
  const [state, setState] = useState<string>(ALL);
  const [staleOnly, setStaleOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ReviewPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), pageSize: "25" });
    if (scope !== ALL) params.set("groupId", scope);
    if (state !== ALL) params.set("state", state);
    if (staleOnly) params.set("stale", "true");
    const res = await fetch(`/api/workspace/baseline-review?${params.toString()}`);
    const json = (await res.json().catch(() => null)) as {
      ok: boolean;
      data?: ReviewPage;
      error?: { message: string };
    } | null;
    if (json?.ok && json.data) {
      setData(json.data);
      setError(null);
    } else {
      setError(json?.error?.message ?? "The baseline review could not be loaded.");
    }
  }, [scope, state, staleOnly, page]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState title="Baseline review unavailable" description={error} />;
  if (!data) {
    return <div className="h-48 animate-pulse rounded-card bg-neutral-100" aria-hidden="true" />;
  }

  const needsAttention =
    data.counts.website_regression + data.counts.mixed_change + data.counts.inconclusive;

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetricCard label="Domains in scope" value={data.total} />
        <MetricCard label="Need attention" value={needsAttention} />
        <MetricCard label="No approved baseline" value={data.counts.missing_approval} />
        <MetricCard label="Stale evidence" value={data.staleCount} />
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {!groupId && groups && (
          <div className="flex flex-col gap-1 text-supporting text-neutral-700">
            <span aria-hidden="true">Group</span>
            <Select
              ariaLabel="Group"
              value={scope}
              onValueChange={(v) => {
                setScope(v);
                setPage(1);
              }}
              options={[
                { value: ALL, label: "All domains" },
                { value: "ungrouped", label: "Ungrouped domains" },
                ...groups.map((g) => ({ value: g.id, label: g.name })),
              ]}
            />
          </div>
        )}
        <div className="flex flex-col gap-1 text-supporting text-neutral-700">
          <span aria-hidden="true">Baseline state</span>
          <Select
            ariaLabel="Baseline state"
            value={state}
            onValueChange={(v) => {
              setState(v);
              setPage(1);
            }}
            options={[
              { value: ALL, label: `All states (${data.total})` },
              ...REVIEW_STATE_ORDER.map((s) => ({
                value: s,
                label: `${REVIEW_STATE_LABELS[s]} (${data.counts[s]})`,
              })),
            ]}
          />
        </div>
        <label className="flex items-center gap-2 pb-2 text-supporting text-neutral-700">
          <input
            type="checkbox"
            checked={staleOnly}
            onChange={(e) => {
              setStaleOnly(e.target.checked);
              setPage(1);
            }}
          />
          Stale evidence only
        </label>
      </div>

      <p className="text-supporting text-neutral-600" aria-live="polite">
        Showing {data.rows.length} of {data.filteredTotal} matching domain
        {data.filteredTotal === 1 ? "" : "s"} ({data.total} in scope). As of {formatUtc(data.asOf)}.
        Approval records intent. A verification compares what CrawlPact observed with that intent.
        It does not prove what any crawler does.
      </p>

      {data.rows.length === 0 ? (
        <EmptyState
          title={data.total === 0 ? "No domains in scope" : "No domains match these filters"}
          description={
            data.total === 0
              ? "Add or assign domains to see their baseline state here."
              : "Change the filters to see other domains."
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {data.rows.map((row) => (
            <li
              key={row.domainId}
              className="rounded-card border border-neutral-200 bg-white p-4"
              data-testid="baseline-review-row"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words text-body font-medium text-neutral-950">
                    {row.displayName}
                  </p>
                  <p className="break-all text-supporting text-neutral-600">
                    {row.canonicalOrigin}
                  </p>
                  {!groupId && (
                    <p className="text-supporting text-neutral-500">
                      {row.groupName ? `Group: ${row.groupName}` : "Ungrouped"}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusChip
                    tone={REVIEW_STATE_TONES[row.state]}
                    label={REVIEW_STATE_LABELS[row.state]}
                  />
                  {row.stale && <StatusChip tone="warning" label="Stale evidence" />}
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-supporting text-neutral-700 sm:grid-cols-3">
                <div>
                  <dt className="inline text-neutral-500">Baseline: </dt>
                  <dd className="inline">
                    {row.baseline
                      ? `v${row.baseline.version}, ${PRESET_LABELS[row.baseline.preset] ?? row.baseline.preset}, approved ${formatUtc(row.baseline.approvedAt)}`
                      : "none approved"}
                  </dd>
                </div>
                <div>
                  <dt className="inline text-neutral-500">Last comparable check: </dt>
                  <dd className="inline">
                    {row.latest
                      ? `${formatUtc(row.latest.observedAt)} (${row.latest.trigger === "manual" ? "Verify live" : "scheduled"})`
                      : "never"}
                  </dd>
                </div>
                <div>
                  <dt className="inline text-neutral-500">Monitoring: </dt>
                  <dd className="inline">
                    {row.monitoringFrequency === "none" ? "manual only" : row.monitoringFrequency}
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
              <a
                href={row.actionPath}
                className="mt-3 inline-block text-supporting font-medium text-brand-700 underline underline-offset-2"
              >
                {row.state === "missing_approval"
                  ? "Review and approve a baseline"
                  : "Open evidence and actions"}
              </a>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={data.page} pageCount={data.pageCount} onPageChange={setPage} />
    </div>
  );
}
