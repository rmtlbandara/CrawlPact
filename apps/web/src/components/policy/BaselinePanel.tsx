import { useState } from "react";
import { Alert, Button, Checkbox, StatusChip, Textarea } from "@crawlpact/ui";
import type { StatusTone } from "@crawlpact/ui";

/**
 * Policy Baseline & Verify (December 2026 amendment §7). Approval is an
 * explicit, signed-in acknowledgement of the exact statement; Verify live
 * runs one normal manual rescan. Outcomes are evidence about what the site
 * served at scan time — a failed fetch is Inconclusive, never a match.
 */

export type BaselineSummary = {
  id: string;
  version: number;
  preset: string;
  paths: string[];
  tokens: Array<{ token: string; purpose: string; source: string }>;
  referenceKind: string;
  approvedAt: string;
  approvalReason: string | null;
};

export type BaselineHistory = {
  active: BaselineSummary | null;
  prior: Array<{
    id: string;
    version: number;
    status: string;
    approvedAt: string;
    approvalReason: string | null;
    supersededAt: string | null;
    payloadAvailable: boolean;
  }>;
  retainedRevisions: number;
  verifications: Array<{
    id: string;
    trigger: string;
    outcome: string;
    outcomeLabel: string;
    createdAt: string;
    notifiedAt: string | null;
    scanId: string | null;
    details: {
      summary?: string;
      nextActions?: string[];
      mismatchCount?: number;
      inconclusiveReason?: string | null;
    };
  }>;
  approvalStatement: string;
};

export type PendingApproval = {
  kind: "fix_pack" | "observed_scan" | "scenario";
  id: string;
  label: string;
} | null;

const OUTCOME_TONE: Record<string, StatusTone> = {
  match: "success",
  not_yet_matching: "info",
  website_regression: "error",
  user_approved_replacement: "info",
  registry_only_change: "info",
  ruleset_only_change: "info",
  mixed_change: "warning",
  inconclusive: "unknown",
};

const TRIGGER_LABEL: Record<string, string> = {
  manual: "Manual scan / Verify live",
  scheduled: "Scheduled monitoring",
  baseline_replaced: "Baseline approval",
};

export function BaselinePanel({
  domainId,
  initial,
  pending,
  latestScanId,
  monitoringIncluded,
  onCancelPending,
}: {
  domainId: string;
  initial: BaselineHistory;
  pending: PendingApproval;
  latestScanId: string | null;
  monitoringIncluded: boolean;
  onCancelPending: () => void;
}) {
  const [history, setHistory] = useState(initial);
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<null | "approve" | "verify">(null);
  const [message, setMessage] = useState<{ tone: StatusTone; title: string; text: string } | null>(
    null,
  );

  async function reload() {
    const res = await fetch(`/api/domains/${domainId}/baseline`);
    const json = (await res.json().catch(() => null)) as {
      ok: boolean;
      data?: BaselineHistory;
    } | null;
    if (json?.ok && json.data) setHistory(json.data);
  }

  async function approve(reference: NonNullable<PendingApproval>) {
    setBusy("approve");
    setMessage(null);
    try {
      const res = await fetch(`/api/domains/${domainId}/baseline`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          statement: history.approvalStatement,
          referenceKind: reference.kind,
          referenceId: reference.id,
          paths: [],
          expectedActiveBaselineId: history.active?.id ?? null,
          reason: reason.trim() || null,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok: boolean;
        data?: { version: number };
        error?: { message: string };
      } | null;
      if (!json?.ok) {
        setMessage({
          tone: "error",
          title: "Not approved",
          text: json?.error?.message ?? "The baseline could not be approved.",
        });
        return;
      }
      setMessage({
        tone: "success",
        title: `Baseline v${json.data?.version} approved`,
        text: "This records your intended policy only. Deploy the file yourself, then use Verify live to compare what your site serves.",
      });
      setConfirmed(false);
      setReason("");
      onCancelPending();
      await reload();
    } finally {
      setBusy(null);
    }
  }

  async function verify() {
    setBusy("verify");
    setMessage(null);
    try {
      const res = await fetch(`/api/domains/${domainId}/baseline/verify`, { method: "POST" });
      const json = (await res.json().catch(() => null)) as {
        ok: boolean;
        data?: {
          verification: {
            outcomeLabel: string;
            outcome: string;
            details: { summary: string };
          } | null;
        };
        error?: { message: string };
      } | null;
      if (!json?.ok) {
        setMessage({
          tone: "error",
          title: "Verify live did not run",
          text: json?.error?.message ?? "Try again later.",
        });
        return;
      }
      const v = json.data?.verification;
      setMessage(
        v
          ? {
              tone: OUTCOME_TONE[v.outcome] ?? "info",
              title: `Verify live: ${v.outcomeLabel}`,
              text: v.details.summary,
            }
          : {
              tone: "info",
              title: "Scan completed",
              text: "No active baseline was found to compare.",
            },
      );
      await reload();
    } finally {
      setBusy(null);
    }
  }

  const reference: PendingApproval =
    pending ??
    (latestScanId && !history.active
      ? { kind: "observed_scan", id: latestScanId, label: "the robots.txt from the latest scan" }
      : null);

  return (
    <div className="flex flex-col gap-5">
      <div aria-live="polite">
        {message && (
          <Alert tone={message.tone} title={message.title}>
            {message.text}
          </Alert>
        )}
      </div>

      <section className="rounded-card border border-neutral-200 bg-white p-4 sm:p-5">
        <h3 className="text-card-heading text-neutral-950">Approved baseline</h3>
        {history.active ? (
          <div className="mt-2 flex flex-col gap-2 text-body text-neutral-700">
            <p>
              Version {history.active.version}, approved{" "}
              {history.active.approvedAt.slice(0, 16).replace("T", " ")} UTC from{" "}
              {history.active.referenceKind === "fix_pack"
                ? "a Fix Pack"
                : history.active.referenceKind === "scenario"
                  ? "a saved scenario"
                  : "an observed scan"}
              .{history.active.approvalReason && ` Reason: ${history.active.approvalReason}`}
            </p>
            <p className="text-supporting text-neutral-600">
              Expects access for {history.active.tokens.length} crawlers on{" "}
              {history.active.paths.length} paths ({history.active.paths.slice(0, 5).join(", ")}
              {history.active.paths.length > 5 ? "…" : ""}).
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" isLoading={busy === "verify"} onClick={() => void verify()}>
                Verify live (uses 1 manual rescan)
              </Button>
            </div>
            <p className="text-supporting text-neutral-600">
              {monitoringIncluded
                ? "Scheduled monitoring also compares every scan with this baseline and notifies you of a website regression."
                : "Your plan has no scheduled monitoring, so comparisons happen only when you scan or Verify live."}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-body text-neutral-700">
            No baseline yet. Approve the policy you intend this site to serve — from a Fix Pack, a
            saved scenario or the latest scan — and CrawlPact will compare every later scan against
            it.
          </p>
        )}
      </section>

      {reference && (
        <section
          className="rounded-card border border-brand-200 bg-brand-50 p-4 sm:p-5"
          aria-labelledby="approve-heading"
        >
          <h3 id="approve-heading" className="text-card-heading text-neutral-950">
            {history.active ? "Replace the approved baseline" : "Approve a baseline"}
          </h3>
          <p className="mt-1 text-body text-neutral-700">Source: {reference.label}.</p>
          <label
            htmlFor="baseline-reason"
            className="mt-3 block text-supporting font-medium text-neutral-800"
          >
            Reason (optional)
          </label>
          <Textarea
            id="baseline-reason"
            className="mt-1"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="mt-3">
            <Checkbox
              label={history.approvalStatement}
              checked={confirmed}
              onCheckedChange={(v) => setConfirmed(v === true)}
              id="baseline-confirm"
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={!confirmed}
              isLoading={busy === "approve"}
              onClick={() => void approve(reference)}
            >
              Approve baseline
            </Button>
            {pending && (
              <Button type="button" variant="secondary" onClick={onCancelPending}>
                Cancel
              </Button>
            )}
          </div>
        </section>
      )}

      <section>
        <h3 className="text-card-heading text-neutral-950">Verification history</h3>
        {history.verifications.length === 0 ? (
          <p className="mt-2 text-body text-neutral-600">No comparisons yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-neutral-200 rounded-card border border-neutral-200 bg-white">
            {history.verifications.map((v) => (
              <li key={v.id} className="flex flex-col gap-1 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusChip tone={OUTCOME_TONE[v.outcome] ?? "info"} label={v.outcomeLabel} />
                  <span className="text-supporting text-neutral-600">
                    {TRIGGER_LABEL[v.trigger] ?? v.trigger} ·{" "}
                    {v.createdAt.slice(0, 16).replace("T", " ")} UTC
                    {v.notifiedAt ? " · notified" : ""}
                  </span>
                </div>
                {v.details.summary && (
                  <p className="text-body text-neutral-800">{v.details.summary}</p>
                )}
                {v.details.nextActions && v.details.nextActions.length > 0 && (
                  <ul className="list-disc pl-5 text-supporting text-neutral-700">
                    {v.details.nextActions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                )}
                {v.scanId && (
                  <a
                    className="text-supporting font-medium text-brand-700 underline underline-offset-2"
                    href={`/audit/${v.scanId}`}
                  >
                    View scan evidence
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="text-card-heading text-neutral-950">Earlier versions</h3>
        <p className="mt-1 text-supporting text-neutral-600">
          Your plan keeps the full expectations of {history.retainedRevisions} prior version
          {history.retainedRevisions === 1 ? "" : "s"}; older versions keep approval details only.
        </p>
        {history.prior.length > 0 && (
          <ul className="mt-2 space-y-1 text-supporting text-neutral-700">
            {history.prior.map((p) => (
              <li key={p.id}>
                v{p.version} — {p.status}, approved {p.approvedAt.slice(0, 10)}
                {p.supersededAt ? `, superseded ${p.supersededAt.slice(0, 10)}` : ""}
                {p.payloadAvailable ? "" : " (details not retained)"}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
