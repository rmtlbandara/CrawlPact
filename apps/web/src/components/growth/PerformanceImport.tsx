import { useMemo, useState } from "react";
import { Alert, Button, FormField, Input, Select } from "@crawlpact/ui";
import {
  IMPORT_LIMITS,
  PERFORMANCE_SOURCES,
  previewImport,
  sumMetrics,
} from "@crawlpact/readiness";
import type { ImportPreview, PerformanceField, PerformanceSource } from "@crawlpact/readiness";
import { metricList } from "./metrics";
import { ErrorNote, useRequest } from "./shared";
import { Table } from "./ReadinessReport";

const SOURCES = Object.keys(PERFORMANCE_SOURCES) as PerformanceSource[];

/** Reads the file in the browser first. Nothing is uploaded until the customer saves it. */
export function PerformanceImport({
  sites,
  canSave,
}: {
  sites: { id: string; name: string; origin: string }[];
  canSave: boolean;
}) {
  const [siteId, setSiteId] = useState(sites[0]?.id ?? "");
  const [source, setSource] = useState<PerformanceSource>("gsc_ai");
  const [text, setText] = useState<string | null>(null);
  const [mapping, setMapping] = useState<ImportPreview["mapping"] | undefined>();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const { busy, error, send } = useRequest();
  const site = sites.find((s) => s.id === siteId);
  const preview = useMemo(
    () => (text && site ? previewImport({ text, source, origin: site.origin, mapping }) : null),
    [text, source, site, mapping],
  );
  const fields: PerformanceField[] = [
    "page",
    "date",
    "country",
    "device",
    ...PERFORMANCE_SOURCES[source].metrics,
  ];

  async function choose(file: File | undefined) {
    setFileError(null);
    setMapping(undefined);
    setText(null);
    if (!file) return;
    if (file.size > IMPORT_LIMITS.bytes)
      return setFileError("This file is over 2 MB. Export a shorter period.");
    const content = await file.text();
    setText(content);
    const dates = /\d{4}-\d{2}-\d{2}/.test(content)
      ? [...content.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map((m) => m[0]).sort()
      : [];
    if (dates.length) {
      setStart(dates[0]!);
      setEnd(dates.at(-1)!);
    }
  }

  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const saved = await send("POST", "/api/growth/imports", {
          domainId: siteId,
          source,
          text,
          mapping: preview?.mapping,
          periodStart: start,
          periodEnd: end,
        });
        if (saved) window.location.assign(`/app/domains/${siteId}/performance/`);
      }}
    >
      <FormField label="Site">
        <Select
          value={siteId}
          onValueChange={setSiteId}
          options={sites.map((s) => ({ value: s.id, label: s.name }))}
        />
      </FormField>
      <FormField label="Where the data comes from" description={PERFORMANCE_SOURCES[source].note}>
        <Select
          value={source}
          onValueChange={(v) => {
            setSource(v as PerformanceSource);
            setMapping(undefined);
          }}
          options={SOURCES.map((s) => ({ value: s, label: PERFORMANCE_SOURCES[s].label }))}
        />
      </FormField>
      <div className="sm:col-span-2">
        <FormField
          label="CSV file"
          description="Up to 2 MB and 5,000 rows. We read it in your browser first."
          error={fileError ?? undefined}
        >
          <Input
            type="file"
            accept=".csv,.tsv,text/csv"
            className="py-2"
            onChange={(e) => void choose(e.target.files?.[0])}
          />
        </FormField>
      </div>
      {preview && (
        <div className="space-y-4 sm:col-span-2">
          {preview.error && <Alert tone="warning" title={preview.error} />}
          {preview.headers.length > 0 && (
            <fieldset>
              <legend className="text-body font-medium text-neutral-950">Match the columns</legend>
              <div className="mt-2 grid gap-3 sm:grid-cols-3">
                {fields.map((field) => (
                  <FormField key={field} label={field[0]!.toUpperCase() + field.slice(1)}>
                    <Select
                      value={String(preview.mapping[field] ?? "none")}
                      onValueChange={(v) => {
                        const next = { ...preview.mapping };
                        if (v === "none") delete next[field];
                        else next[field] = Number(v);
                        setMapping(next);
                      }}
                      options={[
                        { value: "none", label: "Not in this file" },
                        ...preview.headers.map((h, i) => ({
                          value: String(i),
                          label: h || `Column ${i + 1}`,
                        })),
                      ]}
                    />
                  </FormField>
                ))}
              </div>
            </fieldset>
          )}
          {!preview.error && (
            <>
              <p className="text-body text-neutral-800">
                {preview.rows.length.toLocaleString("en-US")} rows ready
                {preview.duplicateRows > 0 && `, ${preview.duplicateRows} repeated rows left out`}
                {preview.problems.length > 0 &&
                  `, ${preview.problems.length} rows with a problem`}.{" "}
                {metricList(sumMetrics(preview.rows))
                  .map((m) => `${m.label}: ${m.value}`)
                  .join(". ")}
              </p>
              <Table
                label="File preview"
                head={["Page", "Date", ...PERFORMANCE_SOURCES[source].metrics]}
                rows={preview.rows
                  .slice(0, 8)
                  .map((r) => [
                    r.page,
                    r.date ?? "Not given",
                    ...PERFORMANCE_SOURCES[source].metrics.map((m) => r[m] ?? "Not given"),
                  ])}
              />
            </>
          )}
          {preview.problems.length > 0 && (
            <details>
              <summary className="cursor-pointer text-body font-medium text-brand-700">
                Rows we could not use
              </summary>
              <ul className="mt-2 list-disc pl-5 text-supporting text-neutral-700">
                {preview.problems.slice(0, 20).map((p) => (
                  <li key={p.line}>
                    Line {p.line}: {p.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {preview && !preview.error && canSave && (
        <>
          <FormField label="First day in the file">
            <Input type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
          </FormField>
          <FormField label="Last day in the file">
            <Input type="date" required value={end} onChange={(e) => setEnd(e.target.value)} />
          </FormField>
          <div className="space-y-3 sm:col-span-2">
            <ErrorNote error={error} />
            <Button type="submit" isLoading={busy}>
              Save import
            </Button>
          </div>
        </>
      )}
      {preview && !preview.error && !canSave && (
        <p className="text-body text-neutral-700 sm:col-span-2">
          Your file stayed in this browser. Saving imports, comparing periods and finding pages at
          risk need a paid plan.{" "}
          <a href="/app/billing" className="text-brand-700 underline underline-offset-2">
            See plans
          </a>
        </p>
      )}
    </form>
  );
}
