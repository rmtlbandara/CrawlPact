import { useState } from "react";
import { Alert, Button, StatusChip } from "@crawlpact/ui";
import { AdminActionDialog } from "./AdminActionDialog";
import { formatDateTimeUtc } from "../../lib/format-date";

type Row = {
  id: string;
  channel: string;
  state: string;
  error: string | null;
  attempts: number;
  createdAt: string;
};

export function StoppedDeliveries({ rows }: { rows: Row[] }) {
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function replay(reason: string) {
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/admin/deliveries/${target}/replay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as {
      ok: boolean;
      error?: { message: string };
    } | null;
    setBusy(false);
    if (body?.ok) return window.location.reload();
    setTarget(null);
    setError(body?.error?.message ?? "The request did not reach CrawlPact. Try again.");
  }
  if (!rows.length) return <p className="mt-2 text-body text-neutral-700">Nothing is stopped.</p>;
  return (
    <>
      {error && (
        <Alert tone="error" title="Not queued">
          {error}
        </Alert>
      )}
      <ul className="mt-3 divide-y divide-neutral-200 rounded-card border border-neutral-200 bg-white">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-body text-neutral-950">
                {r.channel}: {r.error ?? "no detail"}
                <StatusChip tone={r.state === "dead" ? "error" : "warning"} label={r.state} />
              </p>
              <p className="break-all font-mono text-metadata text-neutral-600">
                {r.id} · {r.attempts} tries · {formatDateTimeUtc(r.createdAt)}
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setTarget(r.id)}>
              Send again
            </Button>
          </li>
        ))}
      </ul>
      <AdminActionDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Send this delivery again"
        description="It goes back in the queue. The next hourly run checks consent, plan and destination again before it sends. An uncertain delivery may already have arrived."
        confirmLabel="Send again"
        busy={busy}
        onConfirm={replay}
      />
    </>
  );
}
