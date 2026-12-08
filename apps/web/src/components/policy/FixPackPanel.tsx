import { useRef, useState } from "react";
import { Alert, Button, CodeBlock, DiffViewer, StatusChip, Textarea } from "@crawlpact/ui";
import type { StatusTone } from "@crawlpact/ui";
import type { FixPack, FixPackState } from "@crawlpact/policy";

/**
 * Smart Policy Fix Packs (December 2026 amendment §6). States are Draft /
 * Validated in simulation / Needs manual review / Rejected as unsafe —
 * never "Verified live": only a fresh scan (Approved baseline → Verify
 * live) can say what the site serves. Copy and download are available on
 * every plan, always with the pack's warnings.
 */

export type SavedFixPack = {
  id: string;
  version: number;
  createdAt: string;
  state: FixPackState;
  stale: boolean;
  pack: FixPack;
};

const STATE: Record<FixPackState, { label: string; tone: StatusTone }> = {
  draft: { label: "Draft", tone: "unknown" },
  validated_in_simulation: { label: "Validated in simulation", tone: "success" },
  needs_manual_review: { label: "Needs manual review", tone: "warning" },
  rejected_unsafe: { label: "Rejected as unsafe", tone: "error" },
};

function download(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function beacon(eventName: string, properties: Record<string, string | boolean>) {
  void fetch("/api/analytics/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventName, properties }),
  }).catch(() => undefined);
}

export function FixPackView({
  saved,
  onApprove,
}: {
  saved: SavedFixPack;
  onApprove?: (packId: string) => void;
}) {
  const { pack } = saved;
  const state = STATE[saved.state];
  const [copied, setCopied] = useState(false);
  const deployText = pack.proposal
    ? (pack.proposal.originFileText ?? pack.proposal.proposedText)
    : null;

  async function copy() {
    if (!deployText) return;
    try {
      await navigator.clipboard.writeText(deployText);
      setCopied(true);
      beacon("fix_pack_copied", { state: saved.state, action: "copy" });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <article className="flex flex-col gap-4 rounded-card border border-neutral-200 bg-white p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="text-card-heading text-neutral-950">Fix Pack v{saved.version}</h3>
        <StatusChip tone={state.tone} label={state.label} />
        {saved.stale && (
          <StatusChip
            tone="warning"
            label="Stale — your robots.txt changed since this was planned"
          />
        )}
        <span className="text-supporting text-neutral-500">
          {saved.createdAt.slice(0, 16).replace("T", " ")} UTC
        </span>
      </header>

      <p className="text-supporting text-neutral-600">
        {saved.state === "validated_in_simulation"
          ? "Every check passed in an offline simulation against the pinned registry and ruleset. It is not verified on your live site until you deploy it and run Verify live."
          : saved.state === "rejected_unsafe"
            ? "This change would alter access for crawlers or paths it was not meant to touch. Do not deploy it as-is."
            : saved.state === "needs_manual_review"
              ? "Some targets need a decision CrawlPact cannot make for you. Review the items below before deploying."
              : "A starting point only — validation could not run on a usable current file."}
      </p>

      {saved.stale && (
        <Alert tone="warning" title="Re-plan before deploying">
          The latest scan saw a different robots.txt than the one this pack was planned against.
          Generate a new pack so the diff applies to the file you actually serve.
        </Alert>
      )}

      {pack.warnings.length > 0 && (
        <Alert tone="warning" title="Warnings">
          <ul className="list-disc space-y-1 pl-5">
            {pack.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Alert>
      )}

      {pack.targets.length > 0 && (
        <section>
          <h4 className="font-medium text-neutral-950">What this changes</h4>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-body text-neutral-800">
            {pack.targets.map((t, i) => (
              <li key={i}>
                <strong>{t.crawlerName}</strong> → {t.desired}. {t.why}
              </li>
            ))}
          </ul>
        </section>
      )}

      {pack.manualReview.length > 0 && (
        <section>
          <h4 className="font-medium text-neutral-950">Needs your decision</h4>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-body text-neutral-800">
            {pack.manualReview.map((m, i) => (
              <li key={i}>
                {m.token ? <code>{m.token}</code> : "General"}: {m.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h4 className="font-medium text-neutral-950">Validation checks</h4>
        <ul className="mt-2 space-y-1 text-supporting">
          {pack.validation.checks.map((c, i) => (
            <li key={i} className={c.passed ? "text-neutral-700" : "text-error"}>
              <span aria-hidden="true">{c.passed ? "✓ " : "✗ "}</span>
              <span className="sr-only">{c.passed ? "Passed: " : "Failed: "}</span>
              {c.detail}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-supporting text-neutral-500">
          Checked {pack.validation.coverage.cells.toLocaleString("en-US")} crawler × path
          combinations ({pack.validation.coverage.tokens} crawlers, {pack.validation.coverage.paths}{" "}
          paths
          {pack.validation.coverage.truncated ? ", coverage truncated" : ""}).{" "}
          {pack.unchangedSummary.cells.toLocaleString("en-US")} unchanged.
        </p>
      </section>

      {pack.proposal && (
        <section className="flex flex-col gap-2">
          <h4 className="font-medium text-neutral-950">Minimal diff</h4>
          <DiffViewer className="max-h-80" lines={pack.proposal.diff} />
          {pack.proposal.originFileText !== null && (
            <p className="text-supporting text-neutral-600">
              A provider-managed block (Cloudflare) is prepended at the edge. Copy only the origin
              file below; the managed block is left untouched.
            </p>
          )}
          <details>
            <summary className="cursor-pointer text-supporting font-medium text-brand-700">
              Full file to deploy
            </summary>
            <CodeBlock className="mt-2 max-h-96" code={deployText ?? ""} language="text" />
          </details>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy robots.txt"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                download(`robots.fix-pack-v${saved.version}.txt`, deployText ?? "");
                beacon("fix_pack_copied", { state: saved.state, action: "download" });
              }}
            >
              Download .txt
            </Button>
            {onApprove && saved.state !== "rejected_unsafe" && !saved.stale && (
              <Button type="button" onClick={() => onApprove(saved.id)}>
                Approve as intended baseline…
              </Button>
            )}
          </div>
        </section>
      )}

      {pack.prerequisites.length + pack.sideEffects.length > 0 && (
        <section>
          <h4 className="font-medium text-neutral-950">Before and after you deploy</h4>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-body text-neutral-800">
            {[...pack.prerequisites, ...pack.sideEffects].map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </section>
      )}

      <details>
        <summary className="cursor-pointer text-supporting font-medium text-brand-700">
          Platform recipes
        </summary>
        <div className="mt-2 flex flex-col gap-3">
          {pack.recipes.map((r) => (
            <div key={r.id} className="rounded-control border border-neutral-200 p-3">
              <p className="font-medium text-neutral-950">{r.name}</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5 text-supporting text-neutral-700">
                {r.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
              {r.limitations.length > 0 && (
                <p className="mt-1 text-supporting text-neutral-600">
                  Limits: {r.limitations.join(" ")}
                </p>
              )}
              <p className="mt-1 text-metadata text-neutral-500">
                Sources (checked {r.sources[0]?.verifiedAt}):{" "}
                {r.sources.map((s, i) => (
                  <a
                    key={i}
                    className="mr-2 underline underline-offset-2"
                    href={s.url}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {s.title}
                  </a>
                ))}
              </p>
            </div>
          ))}
        </div>
      </details>

      <details>
        <summary className="cursor-pointer text-supporting font-medium text-brand-700">
          Rollback
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-supporting text-neutral-700">
          {pack.rollback.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </details>
    </article>
  );
}

export function FixPackPanel({
  domainId,
  initialPacks,
  hasScan,
  onApprove,
}: {
  domainId: string;
  initialPacks: SavedFixPack[];
  hasScan: boolean;
  onApprove: (packId: string) => void;
}) {
  const [packs, setPacks] = useState(initialPacks);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [candidate, setCandidate] = useState("");
  const key = useRef<{ payload: string; key: string } | null>(null);

  async function generate(withCandidate: boolean) {
    setBusy(true);
    setError(null);
    const payload = JSON.stringify({
      userCandidateText: withCandidate ? candidate : null,
      paths: [],
    });
    const idem =
      key.current?.payload === payload ? key.current.key : crypto.randomUUID().replace(/-/g, "");
    key.current = { payload, key: idem };
    try {
      const response = await fetch(`/api/domains/${domainId}/fix-packs`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idem },
        body: payload,
      });
      const json = (await response.json().catch(() => null)) as {
        ok: boolean;
        data?: { id: string; version: number; createdAt: string; pack: FixPack };
        error?: { message: string };
      } | null;
      if (!json?.ok || !json.data) {
        setError(json?.error?.message ?? "The Fix Pack could not be generated.");
        return;
      }
      const d = json.data;
      setPacks((prev) => [
        {
          id: d.id,
          version: d.version,
          createdAt: d.createdAt,
          state: d.pack.state,
          stale: false,
          pack: d.pack,
        },
        ...prev,
      ]);
      key.current = null;
    } catch {
      setError("Network error. Try again — a retry is not charged twice.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-neutral-700">
        A Fix Pack is the smallest robots.txt change that brings documented crawlers in line with
        this domain's preset, validated offline against every rule boundary. Generating one uses one
        scenario evaluation. CrawlPact never applies it for you.
      </p>
      {!hasScan && (
        <Alert tone="info" title="Scan first">
          Run a scan of this domain so the pack is planned against the file you actually serve.
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          isLoading={busy}
          disabled={!hasScan}
          onClick={() => void generate(false)}
        >
          Generate Fix Pack
        </Button>
      </div>
      <details>
        <summary className="cursor-pointer text-supporting font-medium text-brand-700">
          Validate my own edited file instead
        </summary>
        <label
          htmlFor="fixpack-candidate"
          className="mt-2 block text-supporting font-medium text-neutral-800"
        >
          Your edited robots.txt
        </label>
        <Textarea
          id="fixpack-candidate"
          className="mt-1 min-h-40 font-mono text-code"
          value={candidate}
          onChange={(e) => setCandidate(e.target.value)}
          spellCheck={false}
        />
        <Button
          type="button"
          variant="secondary"
          className="mt-2"
          isLoading={busy}
          disabled={!hasScan || !candidate.trim()}
          onClick={() => void generate(true)}
        >
          Validate my file
        </Button>
      </details>
      <div aria-live="polite">
        {error && (
          <Alert tone="error" title="Not generated">
            {error}
          </Alert>
        )}
      </div>
      {packs.length === 0 ? (
        <p className="text-body text-neutral-600">No Fix Packs yet.</p>
      ) : (
        packs.map((p) => <FixPackView key={p.id} saved={p} onApprove={onApprove} />)
      )}
    </div>
  );
}
