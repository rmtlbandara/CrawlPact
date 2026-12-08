import { useCallback, useEffect, useState } from "react";
import { Alert, Button, EmptyState, StatusChip } from "@crawlpact/ui";
import { formatUtc } from "./baseline-review-format";

type ShareSummary = {
  id: string;
  title: string;
  domainCount: number;
  branded: boolean;
  expiresAt: string;
  createdAt: string;
  status: "active" | "expired" | "revoked";
};

type DomainOption = { id: string; displayName: string };

/**
 * Agency client links for one group (SRS §41.6). Agency only: the server rejects creation on
 * other plans. Listing and revoking still work after a downgrade.
 */
export function GroupClientShares({
  groupId,
  domains,
  canCreate,
  hasBrandProfile,
}: {
  groupId: string;
  domains: DomainOption[];
  canCreate: boolean;
  hasBrandProfile: boolean;
}) {
  const [shares, setShares] = useState<ShareSummary[] | null>(null);
  const [title, setTitle] = useState("");
  const [selected, setSelected] = useState<string[]>(domains.map((d) => d.id));
  const [days, setDays] = useState(30);
  const [branded, setBranded] = useState(hasBrandProfile);
  const [clientName, setClientName] = useState("");
  const [introText, setIntroText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/groups/${groupId}/client-shares`);
    const json = (await res.json().catch(() => null)) as {
      ok: boolean;
      data?: { shares: ShareSummary[] };
    } | null;
    setShares(json?.ok && json.data ? json.data.shares : []);
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  const previewParams = new URLSearchParams({ title: title || "Client baseline review" });
  if (branded) previewParams.set("branded", "1");
  if (clientName) previewParams.set("clientName", clientName);
  for (const id of selected) previewParams.append("d", id);

  async function create() {
    setBusy(true);
    setMessage(null);
    setCreatedUrl(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/client-shares`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          domainIds: selected,
          days,
          branded,
          ...(clientName.trim() ? { clientName: clientName.trim() } : {}),
          ...(introText.trim() ? { introText: introText.trim() } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok: boolean;
        data?: { url: string };
        error?: { message: string };
      } | null;
      if (json?.ok && json.data) {
        setCreatedUrl(json.data.url);
        setMessage({
          tone: "success",
          text: "Link created. Copy it now: CrawlPact stores only a hash and cannot show it again.",
        });
        await load();
      } else {
        setMessage({
          tone: "error",
          text: json?.error?.message ?? "The link could not be created.",
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    const res = await fetch(`/api/groups/${groupId}/client-shares/${id}`, { method: "DELETE" });
    const json = (await res.json().catch(() => null)) as { ok: boolean } | null;
    setMessage(
      json?.ok
        ? { tone: "success", text: "Link revoked. It now returns “not found”." }
        : { tone: "error", text: "The link could not be revoked." },
    );
    await load();
  }

  return (
    <div className="flex flex-col gap-5">
      {canCreate ? (
        domains.length === 0 ? (
          <EmptyState
            title="No domains in this group"
            description="Assign domains to this group before sharing a client view."
          />
        ) : (
          <form
            className="flex flex-col gap-4 rounded-card border border-neutral-200 bg-white p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <label className="flex flex-col gap-1 text-supporting text-neutral-700">
              Client-facing title (shown instead of the group's internal name)
              <input
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="rounded-control border border-neutral-300 px-3 py-2 text-body"
              />
            </label>
            <fieldset className="flex flex-col gap-1">
              <legend className="text-supporting text-neutral-700">
                Domains the client may see ({selected.length} of {domains.length})
              </legend>
              {domains.map((d) => (
                <label
                  key={d.id}
                  className="flex items-center gap-2 text-supporting text-neutral-800"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(d.id)}
                    onChange={(e) =>
                      setSelected((prev) =>
                        e.target.checked ? [...prev, d.id] : prev.filter((x) => x !== d.id),
                      )
                    }
                  />
                  <span className="break-all">{d.displayName}</span>
                </label>
              ))}
            </fieldset>
            <label className="flex flex-col gap-1 text-supporting text-neutral-700">
              Expires after (days, 1–90)
              <input
                type="number"
                min={1}
                max={90}
                value={days}
                onChange={(e) => setDays(Math.max(1, Math.min(90, Number(e.target.value) || 1)))}
                className="w-28 rounded-control border border-neutral-300 px-3 py-2 text-body"
              />
            </label>
            <label className="flex items-center gap-2 text-supporting text-neutral-800">
              <input
                type="checkbox"
                checked={branded}
                disabled={!hasBrandProfile}
                onChange={(e) => setBranded(e.target.checked)}
              />
              Apply my Agency branding
              {!hasBrandProfile && (
                <a href="/app/agency-branding" className="text-brand-700 underline">
                  (set up branding first)
                </a>
              )}
            </label>
            {branded && (
              <>
                <label className="flex flex-col gap-1 text-supporting text-neutral-700">
                  Prepared for (optional)
                  <input
                    maxLength={120}
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    className="rounded-control border border-neutral-300 px-3 py-2 text-body"
                  />
                </label>
                <label className="flex flex-col gap-1 text-supporting text-neutral-700">
                  Introduction (optional)
                  <textarea
                    maxLength={1000}
                    rows={3}
                    value={introText}
                    onChange={(e) => setIntroText(e.target.value)}
                    className="rounded-control border border-neutral-300 px-3 py-2 text-body"
                  />
                </label>
              </>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={busy || selected.length === 0 || !title.trim()}>
                Create client link
              </Button>
              <a
                href={`/app/groups/${groupId}/client-report?${previewParams.toString()}`}
                target="_blank"
                rel="noopener"
                className="text-supporting font-medium text-brand-700 underline underline-offset-2"
              >
                Preview and print
              </a>
            </div>
          </form>
        )
      ) : (
        <Alert tone="info" title="Client views are included in Agency">
          You can still see and revoke links you created earlier.
        </Alert>
      )}

      {message && <Alert tone={message.tone} title={message.text} />}
      {createdUrl && (
        <p className="break-all rounded-control bg-neutral-50 p-3 font-mono text-supporting text-neutral-900">
          {createdUrl}
        </p>
      )}

      <div>
        <h3 className="text-body font-medium text-neutral-950">Client links</h3>
        {shares === null ? (
          <div className="mt-2 h-16 animate-pulse rounded-card bg-neutral-100" aria-hidden="true" />
        ) : shares.length === 0 ? (
          <p className="mt-2 text-supporting text-neutral-600">No client links yet.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {shares.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-neutral-200 bg-white p-3"
              >
                <div className="min-w-0">
                  <p className="break-words text-supporting font-medium text-neutral-900">
                    {s.title}
                  </p>
                  <p className="text-supporting text-neutral-600">
                    {s.domainCount} domain{s.domainCount === 1 ? "" : "s"}
                    {s.branded ? " · branded" : ""} · expires {formatUtc(s.expiresAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusChip
                    tone={s.status === "active" ? "success" : "unknown"}
                    label={
                      s.status === "active"
                        ? "Active"
                        : s.status === "expired"
                          ? "Expired"
                          : "Revoked"
                    }
                  />
                  {s.status === "active" && (
                    <Button variant="secondary" onClick={() => void revoke(s.id)}>
                      Revoke
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
