import { useMemo, useState } from "react";
import { Alert, FormField, Input, StatusChip, Textarea } from "@crawlpact/ui";
import { readPreferences, TRAINING_TOKEN, USAGE_CATEGORIES } from "@crawlpact/readiness";
import type { UsageCategory } from "@crawlpact/readiness";

const EXAMPLE = `# Example only. Paste your own file here.
User-agent: *
Allow: /
Content-Usage: train-ai=n
Content-Usage: /press/ train-ai=y

User-agent: __usage_ai-training
Disallow: /
Allow: /press/
`;
const LABEL = {
  allowed: { tone: "success", label: "Allowed" },
  disallowed: { tone: "warning", label: "Not allowed" },
  unknown: { tone: "unknown", label: "Not stated" },
} as const;

export function PreferenceChecker() {
  const [robots, setRobots] = useState(EXAMPLE);
  const [header, setHeader] = useState("");
  const [path, setPath] = useState("/");
  const [crawler, setCrawler] = useState("ClaudeBot");
  const result = useMemo(
    () =>
      readPreferences({
        robots,
        header: header || undefined,
        path: path.startsWith("/") ? path : `/${path}`,
        crawler: crawler.trim() || "*",
      }),
    [robots, header, path, crawler],
  );
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <FormField label="Your robots.txt">
          <Textarea
            rows={9}
            className="font-mono"
            spellCheck={false}
            maxLength={512_000}
            value={robots}
            onChange={(e) => setRobots(e.target.value)}
          />
        </FormField>
        <FormField label="Content-Usage header" description="Optional. For example: train-ai=n">
          <Input value={header} onChange={(e) => setHeader(e.target.value)} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Page path">
            <Input value={path} onChange={(e) => setPath(e.target.value)} />
          </FormField>
          <FormField label="Crawler name">
            <Input value={crawler} onChange={(e) => setCrawler(e.target.value)} />
          </FormField>
        </div>
      </div>
      <div role="status" className="rounded-card border border-neutral-200 bg-white p-5">
        <h2 className="text-h3 text-neutral-950">Training group</h2>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-4">
          <span className="text-body text-neutral-950">
            Train AI models
            <code className="block text-supporting text-neutral-600">
              User-agent: {TRAINING_TOKEN}
            </code>
          </span>
          <StatusChip {...LABEL[result.trainingToken]} />
        </div>
        <h2 className="mt-5 text-h3 text-neutral-950">Content-Usage lines</h2>
        {result.crawl === "blocked" && (
          <p className="mt-2 text-body text-neutral-800">
            This crawler may not read this path, so the draft gives it no usage preference.
          </p>
        )}
        <ul className="mt-3 divide-y divide-neutral-200">
          {(Object.keys(USAGE_CATEGORIES) as UsageCategory[]).map((c) => (
            <li key={c} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span className="text-body text-neutral-950">
                {USAGE_CATEGORIES[c]}
                <code className="block text-supporting text-neutral-600">{c}</code>
              </span>
              <StatusChip {...LABEL[result.preferences[c]]} />
            </li>
          ))}
        </ul>
        {result.lines.length > 0 && (
          <div className="mt-3">
            <p className="text-supporting font-medium text-neutral-800">Lines used</p>
            {result.lines.map((l) => (
              <code
                key={`${l.line}-${l.text}`}
                className="mt-1 block break-all rounded-control bg-neutral-50 p-2 text-supporting text-neutral-800"
              >
                {l.line ? `Line ${l.line}: ` : ""}
                {l.text}
              </code>
            ))}
          </div>
        )}
        {result.problems.length > 0 && (
          <div className="mt-4">
            <Alert tone="warning" title="Check these">
              <ul className="list-disc pl-5">
                {result.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </Alert>
          </div>
        )}
      </div>
    </div>
  );
}
