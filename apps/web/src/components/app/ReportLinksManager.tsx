import { useEffect, useState } from "react";
import { Alert, Button, ConfirmDialog } from "@crawlpact/ui";
import type { ReportShareLink } from "@crawlpact/core";
import { formatDateTimeUtc, formatDateUtc } from "../../lib/format-date";

type ListBody = { ok: boolean; data?: ReportShareLink[] };

/** Lists the customer's working private report links and revokes them (SRS §23, §10.36). */
export function ReportLinksManager() {
  const [links, setLinks] = useState<ReportShareLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<ReportShareLink | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      const body = (await (await fetch("/api/app/report-shares")).json()) as ListBody;
      if (!body.ok || !body.data) throw new Error("list failed");
      setLinks(body.data);
    } catch {
      setError("Your shared report links could not be loaded. Reload the page to try again.");
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function revoke(link: ReportShareLink) {
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      const response = await fetch(`/api/app/report-shares/${link.shareId}`, { method: "DELETE" });
      // 404 means the link already stopped working, for example from another tab.
      if (!response.ok && response.status !== 404) throw new Error("revoke failed");
      setLinks((current) => current?.filter((l) => l.shareId !== link.shareId) ?? null);
      setNotice(`The link to the ${link.origin} report no longer works.`);
    } catch {
      setError("The link was not revoked and still works. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <Alert tone="error" title="Something went wrong">
          {error}
        </Alert>
      )}
      <p role="status" className="text-body text-neutral-700">
        {notice}
      </p>
      {links?.length === 0 && (
        <p className="text-body text-neutral-700">You have no working report links.</p>
      )}
      {links && links.length > 0 && (
        <ul className="divide-y divide-neutral-200 rounded-card border border-neutral-200 bg-white">
          {links.map((link) => (
            <li
              key={link.shareId}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="text-body break-all text-neutral-900">{link.origin}</p>
                <p className="text-supporting text-neutral-600">
                  Report from {formatDateTimeUtc(link.scannedAt)}
                </p>
                <p className="text-supporting text-neutral-600">
                  Link created {formatDateTimeUtc(link.createdAt)}.{" "}
                  {link.expiresAt ? `Expires ${formatDateUtc(link.expiresAt)}.` : "Never expires."}
                </p>
              </div>
              <Button
                variant="secondary"
                disabled={busy}
                aria-label={`Revoke the ${link.origin} link created ${formatDateTimeUtc(link.createdAt)}`}
                onClick={() => setSelected(link)}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={selected !== null}
        onOpenChange={(open) => !open && setSelected(null)}
        title="Revoke this report link?"
        description="Anyone who has the link loses access straight away. This cannot be undone, but you can create a new link."
        confirmLabel="Revoke link"
        destructive
        onConfirm={() => selected && void revoke(selected)}
      />
    </div>
  );
}
