import { useState } from "react";
import { Button, Checkbox, FormField, Input, Select } from "@crawlpact/ui";
import { ErrorNote, OneTimeValue, useRequest } from "./shared";

export function TokenForm({ canScan }: { canScan: boolean }) {
  const [name, setName] = useState("");
  const [scan, setScan] = useState(false);
  const [days, setDays] = useState("90");
  const [token, setToken] = useState<string | null>(null);
  const { busy, error, send } = useRequest();
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const done = await send<{ token: string }>("POST", "/api/growth/tokens", {
          name,
          scopes: scan ? ["read", "scan"] : ["read"],
          days: Number(days),
        });
        if (done) setToken(done.data.token);
      }}
    >
      <FormField label="Name" description="For example: Build server." required>
        <Input
          required
          minLength={2}
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </FormField>
      <FormField label="Works for">
        <Select
          value={days}
          onValueChange={setDays}
          options={[
            { value: "30", label: "30 days" },
            { value: "90", label: "90 days" },
            { value: "365", label: "1 year" },
          ]}
        />
      </FormField>
      <div className="sm:col-span-2">
        <Checkbox
          id="token-scan"
          label={
            canScan
              ? "Also let it start scans. Each one uses a manual rescan."
              : "Start scans from a build (Pro plan and above)"
          }
          disabled={!canScan}
          checked={scan}
          onCheckedChange={(on) => setScan(on === true)}
        />
      </div>
      <div className="space-y-3 sm:col-span-2">
        <ErrorNote error={error} />
        <Button type="submit" isLoading={busy}>
          Make token
        </Button>
        {token && (
          <OneTimeValue
            title="Your new token"
            value={token}
            note="Copy it now. We store only a fingerprint and cannot show it again."
          />
        )}
      </div>
    </form>
  );
}

const FORMATS = [
  { value: "slack", label: "Slack" },
  { value: "discord", label: "Discord" },
  { value: "teams", label: "Microsoft Teams" },
  { value: "generic", label: "Other (Make, Zapier, n8n or your own)" },
];

export function WebhookForm() {
  const [name, setName] = useState("");
  const [format, setFormat] = useState("slack");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const { busy, error, send } = useRequest();
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const done = await send<{ secret: string }>("POST", "/api/growth/webhooks", {
          name,
          format,
          url,
        });
        if (!done) return;
        if (format === "generic") setSecret(done.data.secret);
        else window.location.reload();
      }}
    >
      <FormField label="Name" required>
        <Input
          required
          minLength={2}
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </FormField>
      <FormField label="Send to">
        <Select value={format} onValueChange={setFormat} options={FORMATS} />
      </FormField>
      <div className="sm:col-span-2">
        <FormField
          label="Webhook address"
          description="Copy it from that service. We store it encrypted and never show it again."
          required
        >
          <Input
            type="url"
            required
            autoComplete="off"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </FormField>
      </div>
      <div className="space-y-3 sm:col-span-2">
        <ErrorNote error={error} />
        <Button type="submit" isLoading={busy}>
          Add webhook
        </Button>
        {secret && (
          <OneTimeValue
            title="Signing secret"
            value={secret}
            note="Copy it now. Use it to check that events come from CrawlPact."
          />
        )}
      </div>
    </form>
  );
}
