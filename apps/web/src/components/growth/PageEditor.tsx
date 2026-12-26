import { useState } from "react";
import { Button, Checkbox, FormField, Input, Select, Textarea } from "@crawlpact/ui";
import { ErrorNote, useRequest } from "./shared";

export type PageValues = {
  title: string;
  intro: string;
  providerName: string;
  accent: string;
  ctaLabel: string | null;
  ctaUrl: string | null;
  privacyUrl: string | null;
  collectContact: boolean;
  allowedOrigins: string[];
  state: "active" | "paused";
};

/** Creates or changes a hosted check page or an embeddable widget. */
export function PageEditor({
  id,
  kind: savedKind = "hosted",
  values,
  hostedLeft = 0,
  widgetsLeft = 0,
}: {
  id?: string;
  kind?: "hosted" | "widget";
  values?: PageValues;
  hostedLeft?: number;
  widgetsLeft?: number;
}) {
  const [kind, setKind] = useState<string>(savedKind);
  const [v, setV] = useState<PageValues>(
    values ?? {
      title: "Check your AI search readiness",
      intro: "",
      providerName: "",
      accent: "#1f4fd8",
      ctaLabel: null,
      ctaUrl: null,
      privacyUrl: null,
      collectContact: false,
      allowedOrigins: [],
      state: "active",
    },
  );
  const [origins, setOrigins] = useState(v.allowedOrigins.join("\n"));
  const { busy, error, send } = useRequest();
  const set = <K extends keyof PageValues>(key: K, value: PageValues[K]) =>
    setV((old) => ({ ...old, [key]: value }));
  const left = kind === "widget" ? widgetsLeft : hostedLeft;
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const page = {
          ...v,
          allowedOrigins:
            kind === "widget"
              ? origins
                  .split("\n")
                  .map((l) => l.trim())
                  .filter(Boolean)
              : [],
        };
        const done = id
          ? await send("PUT", `/api/growth/pages/${id}`, page)
          : await send("POST", "/api/growth/pages", { kind, page });
        if (done) window.location.reload();
      }}
    >
      {!id && (
        <FormField
          label="Type"
          description="A page has its own link. A widget goes inside a page on your own site."
        >
          <Select
            value={kind}
            onValueChange={setKind}
            options={[
              { value: "hosted", label: `Page (${hostedLeft} left)` },
              { value: "widget", label: `Widget (${widgetsLeft} left)` },
            ]}
          />
        </FormField>
      )}
      <FormField label="Your business name" required>
        <Input
          required
          minLength={2}
          maxLength={80}
          value={v.providerName}
          onChange={(e) => set("providerName", e.target.value)}
        />
      </FormField>
      <FormField label="Title" required>
        <Input
          required
          minLength={3}
          maxLength={80}
          value={v.title}
          onChange={(e) => set("title", e.target.value)}
        />
      </FormField>
      <FormField label="Button colour" description="White text must be readable on it.">
        <Input
          type="color"
          className="w-24 p-1"
          value={v.accent}
          onChange={(e) => set("accent", e.target.value)}
        />
      </FormField>
      <div className="sm:col-span-2">
        <FormField label="Introduction" description="Optional.">
          <Textarea
            rows={2}
            maxLength={400}
            value={v.intro}
            onChange={(e) => set("intro", e.target.value)}
          />
        </FormField>
      </div>
      <FormField label="Next step button" description="Optional. For example: Book a call.">
        <Input
          maxLength={40}
          value={v.ctaLabel ?? ""}
          onChange={(e) => set("ctaLabel", e.target.value || null)}
        />
      </FormField>
      <FormField label="Next step address" description="Starts with https://">
        <Input
          type="url"
          value={v.ctaUrl ?? ""}
          onChange={(e) => set("ctaUrl", e.target.value || null)}
        />
      </FormField>
      <div className="sm:col-span-2">
        <Checkbox
          id={`collect-${id ?? "new"}`}
          label="Let visitors leave their contact details. They always see the result first."
          checked={v.collectContact}
          onCheckedChange={(on) => set("collectContact", on === true)}
        />
      </div>
      <FormField
        label="Your privacy notice"
        description="Needed when you collect contact details."
        required={v.collectContact}
      >
        <Input
          type="url"
          required={v.collectContact}
          value={v.privacyUrl ?? ""}
          onChange={(e) => set("privacyUrl", e.target.value || null)}
        />
      </FormField>
      {kind === "widget" && (
        <FormField
          label="Sites that may show the widget"
          description="One on each line, up to 5. It does not load anywhere else."
          required
        >
          <Textarea
            required
            rows={2}
            placeholder="https://example.com"
            value={origins}
            onChange={(e) => setOrigins(e.target.value)}
          />
        </FormField>
      )}
      <FormField label="Status">
        <Select
          value={v.state}
          onValueChange={(s) => set("state", s as PageValues["state"])}
          options={[
            { value: "active", label: "Live" },
            { value: "paused", label: "Paused" },
          ]}
        />
      </FormField>
      <div className="space-y-3 sm:col-span-2">
        <ErrorNote error={error} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" isLoading={busy} disabled={!id && left <= 0}>
            {id ? "Save changes" : "Create"}
          </Button>
          {!id && left <= 0 && (
            <p className="text-supporting text-neutral-700">
              Your plan has no {kind === "widget" ? "widgets" : "pages"} left.{" "}
              <a href="/app/billing" className="text-brand-700 underline underline-offset-2">
                See plans
              </a>
            </p>
          )}
        </div>
      </div>
    </form>
  );
}
