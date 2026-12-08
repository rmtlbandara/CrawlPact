import { useState } from "react";
import { Alert, Button, ConfirmDialog, Select } from "@crawlpact/ui";
import { ScenarioResultView } from "./ScenarioResultView";
import type { PresentedScenario } from "./ScenarioResultView";

/**
 * Saved scenarios: open (re-derived offline under the scenario's pinned
 * registry/ruleset — never charged), share (opt-in link, 1–30 days, shown
 * once), revoke, delete.
 */

type Item = {
  id: string;
  name: string;
  preset: string;
  domainId: string | null;
  createdAt: string;
};
type Share = { id: string; expiresAt: string; revokedAt: string | null; createdAt: string };

const SHARE_DAYS = [
  { value: "1", label: "1 day" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
];

export function SavedScenarios({ initial, savedLimit }: { initial: Item[]; savedLimit: number }) {
  const [items, setItems] = useState(initial);
  const [openId, setOpenId] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ result: PresentedScenario; shares: Share[] } | null>(null);
  const [days, setDays] = useState("7");
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function open(id: string) {
    setBusy(true);
    setError(null);
    setShareUrl(null);
    try {
      const res = await fetch(`/api/app/scenarios/${id}`);
      const json = (await res.json().catch(() => null)) as {
        ok: boolean;
        data?: { result: PresentedScenario; shares: Share[] };
        error?: { message: string };
      } | null;
      if (!json?.ok || !json.data) {
        setError(json?.error?.message ?? "The scenario could not be opened.");
        return;
      }
      setOpenId(id);
      setOpened(json.data);
    } finally {
      setBusy(false);
    }
  }

  async function share(id: string) {
    setError(null);
    const res = await fetch(`/api/app/scenarios/${id}/shares`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ days: Number(days) }),
    });
    const json = (await res.json().catch(() => null)) as {
      ok: boolean;
      data?: { url: string; id: string; expiresAt: string };
      error?: { message: string };
    } | null;
    if (!json?.ok || !json.data) {
      setError(json?.error?.message ?? "The link could not be created.");
      return;
    }
    setShareUrl(json.data.url);
    const created = json.data;
    setOpened((o) =>
      o
        ? {
            ...o,
            shares: [
              {
                id: created.id,
                expiresAt: created.expiresAt,
                revokedAt: null,
                createdAt: new Date().toISOString(),
              },
              ...o.shares,
            ],
          }
        : o,
    );
  }

  async function revoke(shareId: string) {
    const res = await fetch(`/api/app/scenario-shares/${shareId}`, { method: "DELETE" });
    if (res.ok) {
      setOpened((o) =>
        o
          ? {
              ...o,
              shares: o.shares.map((s) =>
                s.id === shareId ? { ...s, revokedAt: new Date().toISOString() } : s,
              ),
            }
          : o,
      );
    }
  }

  async function remove(id: string) {
    const res = await fetch(`/api/app/scenarios/${id}`, { method: "DELETE" });
    if (res.ok) {
      setItems((list) => list.filter((i) => i.id !== id));
      if (openId === id) {
        setOpenId(null);
        setOpened(null);
      }
    }
    setDeleteId(null);
  }

  return (
    <div className="mt-3 flex flex-col gap-4">
      <p className="text-supporting text-neutral-600">
        {items.length} of {savedLimit} saved. Results saved in the Scenario Lab appear here.
      </p>
      {error && (
        <Alert tone="error" title="Something went wrong">
          {error}
        </Alert>
      )}
      {items.length === 0 ? (
        <p className="text-body text-neutral-600">No saved scenarios yet. Use “Run and save”.</p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-card border border-neutral-200 bg-white">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                <p className="truncate font-medium text-neutral-950">{item.name}</p>
                <p className="text-supporting text-neutral-600">
                  {item.preset.replace(/_/g, " ")} · {item.createdAt.slice(0, 10)}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  isLoading={busy && openId === null}
                  onClick={() => void open(item.id)}
                >
                  Open
                </Button>
                <Button type="button" variant="tertiary" onClick={() => setDeleteId(item.id)}>
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {opened && openId && (
        <section
          className="flex flex-col gap-4 rounded-card border border-neutral-200 bg-neutral-50 p-4"
          aria-label="Opened scenario"
        >
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="share-days" className="text-supporting font-medium text-neutral-800">
                Share a read-only link for
              </label>
              <div className="mt-1 w-40">
                <Select id="share-days" options={SHARE_DAYS} value={days} onValueChange={setDays} />
              </div>
            </div>
            <Button type="button" variant="secondary" onClick={() => void share(openId)}>
              Create link
            </Button>
          </div>
          {shareUrl && (
            <Alert tone="success" title="Link created — copy it now">
              <code className="break-all">{shareUrl}</code>
              <br />
              This is the only time the link is shown. Anyone with it can view this simulated result
              until it expires or you revoke it.
            </Alert>
          )}
          {opened.shares.length > 0 && (
            <ul className="space-y-1 text-supporting text-neutral-700">
              {opened.shares.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2">
                  Link created {s.createdAt.slice(0, 10)}, expires {s.expiresAt.slice(0, 10)}
                  {s.revokedAt ? (
                    " — revoked"
                  ) : (
                    <button
                      type="button"
                      className="font-medium text-brand-700 underline underline-offset-2"
                      onClick={() => void revoke(s.id)}
                    >
                      Revoke
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <ScenarioResultView result={opened.result} />
        </section>
      )}

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title="Delete this scenario?"
        description="The scenario and any share links to it are deleted permanently."
        confirmLabel="Delete"
        destructive
        onConfirm={() => deleteId && void remove(deleteId)}
      />
    </div>
  );
}
