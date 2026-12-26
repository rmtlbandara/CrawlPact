import { useState } from "react";
import { Button, FormField, Input, Select } from "@crawlpact/ui";
import { ErrorNote, useIdempotencyKey, useRequest } from "./shared";

/** Starts one prospect audit or one comparison. The cost is stated before the button. */
export function AuditStart({
  kind,
  sites = [],
  initialSite,
  remaining,
  limit,
  resetsAt,
}: {
  kind: "prospect" | "comparison";
  sites?: { id: string; name: string }[];
  initialSite?: string;
  remaining: number;
  limit: number;
  resetsAt: string;
}) {
  const [siteId, setSiteId] = useState(
    sites.find((s) => s.id === initialSite)?.id ?? sites[0]?.id ?? "",
  );
  const [target, setTarget] = useState("");
  const [label, setLabel] = useState("");
  const { busy, error, send } = useRequest();
  const { key, renew } = useIdempotencyKey();
  const unit = kind === "prospect" ? "prospect audit" : "comparison";
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const done = await send<{ id: string }>(
          "POST",
          kind === "prospect" ? "/api/growth/prospects" : "/api/growth/comparisons",
          kind === "prospect"
            ? { target, label: label || undefined, idempotencyKey: key }
            : { domainId: siteId, peer: target, idempotencyKey: key },
        );
        if (done)
          window.location.assign(
            `/app/${kind === "prospect" ? "prospects" : "compare"}/${done.data.id}/`,
          );
      }}
    >
      {kind === "comparison" && (
        <FormField label="Your site">
          <Select
            value={siteId}
            onValueChange={(v) => {
              setSiteId(v);
              renew();
            }}
            options={sites.map((s) => ({ value: s.id, label: s.name }))}
          />
        </FormField>
      )}
      <FormField
        label={kind === "prospect" ? "Website" : "Compare with"}
        description="A public website, such as example.com."
        required
      >
        <Input
          required
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={target}
          onChange={(e) => {
            setTarget(e.target.value);
            renew();
          }}
        />
      </FormField>
      {kind === "prospect" && (
        <FormField label="Name" description="Optional. For your own list.">
          <Input
            maxLength={80}
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
              renew();
            }}
          />
        </FormField>
      )}
      <div className="space-y-3 sm:col-span-2">
        <ErrorNote error={error} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" isLoading={busy} disabled={remaining <= 0}>
            {kind === "prospect" ? "Check this website" : "Compare"}
          </Button>
          <p className="text-supporting text-neutral-700" role="status">
            {busy
              ? "Reading public pages. This can take up to a minute."
              : limit === 0
                ? `Your plan does not include ${unit}s.`
                : `Uses 1 ${unit}. ${Math.max(0, remaining)} of ${limit} left. Resets ${resetsAt} (UTC).`}
          </p>
        </div>
      </div>
    </form>
  );
}
