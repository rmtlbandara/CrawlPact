import { useState } from "react";
import type { ReactNode } from "react";
import { Alert, Button } from "@crawlpact/ui";
import type { StatusTone } from "@crawlpact/ui";
import type { CheckOutcome } from "@crawlpact/readiness";

type Envelope<T> = { ok: boolean; data?: T; error?: { message?: string } };

/** One request at a time, with the server's own message on failure. */
export function useRequest() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send<T = null>(
    method: "POST" | "PUT" | "PATCH" | "DELETE",
    url: string,
    body?: unknown,
  ): Promise<{ data: T } | null> {
    if (busy) return null;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as Envelope<T> | null;
      if (json?.ok) return { data: json.data as T };
      setError(json?.error?.message ?? "This did not work. Try again.");
    } catch {
      setError("We could not reach CrawlPact. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
    return null;
  }
  return { busy, error, setError, send };
}

export function ErrorNote({ error }: { error: string | null }) {
  return error ? (
    <div role="alert">
      <Alert tone="error" title={error} />
    </div>
  ) : null;
}

export function CopyButton({
  text,
  label,
  onCopied,
}: {
  text: string | (() => string);
  label: string;
  onCopied?: () => void;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(typeof text === "string" ? text : text());
          setState("copied");
          onCopied?.();
        } catch {
          setState("failed");
        }
        setTimeout(() => setState("idle"), 2_000);
      }}
    >
      <span aria-live="polite">
        {state === "copied" ? "Copied" : state === "failed" ? "Could not copy" : label}
      </span>
    </Button>
  );
}

/** A private link or secret that the server cannot show again. */
export function OneTimeValue({
  title,
  value,
  note,
}: {
  title: string;
  value: string;
  note: string;
}) {
  return (
    <div role="status" className="rounded-card border border-brand-600 bg-brand-50 p-4">
      <p className="text-body font-medium text-neutral-950">{title}</p>
      <p className="mt-2 break-all rounded-control bg-white p-3 font-mono text-supporting text-neutral-800">
        {value}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <CopyButton text={value} label="Copy" />
        <p className="text-supporting text-neutral-700">{note}</p>
      </div>
    </div>
  );
}

export function Panel({
  title,
  description,
  children,
  id,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="rounded-card border border-neutral-200 bg-white p-5">
      <h2 className="text-h3 text-neutral-950">{title}</h2>
      {description && <p className="mt-1 text-body text-neutral-700">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export const OUTCOME: Record<CheckOutcome, { label: string; tone: StatusTone }> = {
  pass: { label: "Pass", tone: "success" },
  partial: { label: "Partly", tone: "warning" },
  fail: { label: "Fix", tone: "error" },
  unknown: { label: "Unknown", tone: "unknown" },
  not_applicable: { label: "Does not apply", tone: "unknown" },
};

export const day = (iso: string) => iso.slice(0, 10);

/** Same key for a repeat of the same click, so a retry never uses the allowance twice. */
export function useIdempotencyKey() {
  const [key, setKey] = useState(() => crypto.randomUUID());
  return { key, renew: () => setKey(crypto.randomUUID()) };
}
