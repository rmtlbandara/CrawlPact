import { useMemo, useState } from "react";
import { Alert, Button, DiffViewer, FormField, Textarea } from "@crawlpact/ui";
import { parseRobotsTxt } from "@crawlpact/robots";
import { comparePolicies, crawlerAccess, diffLines, setCrawlerAccess } from "@crawlpact/readiness";
import type { ReadinessCrawler } from "@crawlpact/readiness";
import { CRAWLER_PURPOSE_DESCRIPTIONS, CRAWLER_PURPOSE_LABELS } from "@crawlpact/registry";
import type { CrawlerPurpose } from "@crawlpact/registry";
import { CopyButton } from "./shared";
import { Table } from "./ReadinessReport";

const EXAMPLE = `# Example only. Paste your own file here.
User-agent: *
Disallow: /private/
Allow: /

Sitemap: https://example.com/sitemap.xml
`;
const MAX = 512_000;

/** Everything here runs in the browser. Nothing is sent, saved or published. */
export function RobotsEditor({ crawlers }: { crawlers: ReadinessCrawler[] }) {
  const [original, setOriginal] = useState(EXAMPLE);
  const [draft, setDraft] = useState(EXAMPLE);
  const [paths, setPaths] = useState("/\n/private/report.pdf");
  const parsed = useMemo(() => parseRobotsTxt(draft), [draft]);
  const problems = parsed.issues.filter((i) => i.severity !== "info");
  const pathList = paths
    .split("\n")
    .map((p) => p.trim())
    .filter((p) => p.startsWith("/"))
    .slice(0, 20);
  const report = useMemo(
    () => comparePolicies({ before: original, after: draft, crawlers, paths: pathList }),
    // pathList is derived from paths.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [original, draft, crawlers, paths],
  );
  const purposes = [...new Set(crawlers.map((c) => c.purpose))];
  const changed = original !== draft;
  const setMany = (list: ReadinessCrawler[], access: "allow" | "block") =>
    setDraft((text) =>
      list.reduce(
        (t, c) => (crawlerAccess(t, c.token) === access ? t : setCrawlerAccess(t, c.token, access)),
        text,
      ),
    );

  return (
    <div className="flex flex-col gap-8">
      <section>
        <h2 className="text-h3 text-neutral-950">1. Paste your robots.txt</h2>
        <div className="mt-3">
          <FormField
            label="Your current file"
            description="Open yoursite.com/robots.txt and copy all of it."
          >
            <Textarea
              rows={8}
              className="font-mono"
              spellCheck={false}
              maxLength={MAX}
              value={original}
              onChange={(e) => {
                setOriginal(e.target.value);
                setDraft(e.target.value);
              }}
            />
          </FormField>
        </div>
      </section>

      <section>
        <h2 className="text-h3 text-neutral-950">2. Choose who can read your site</h2>
        <div className="mt-3 space-y-3">
          {purposes.map((purpose) => {
            const group = crawlers.filter((c) => c.purpose === purpose);
            const allowed = group.filter((c) => crawlerAccess(draft, c.token) === "allow").length;
            return (
              <details
                key={purpose}
                open={purpose === "search" || purpose === "training"}
                className="rounded-card border border-neutral-200 bg-white p-4"
              >
                <summary className="cursor-pointer text-card-heading text-neutral-950">
                  {CRAWLER_PURPOSE_LABELS[purpose as CrawlerPurpose] ?? purpose}: {allowed} of{" "}
                  {group.length} allowed
                </summary>
                <p className="mt-1 text-supporting text-neutral-700">
                  {CRAWLER_PURPOSE_DESCRIPTIONS[purpose as CrawlerPurpose]}
                </p>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setMany(group, "allow")}>
                    Allow all
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setMany(group, "block")}>
                    Block all
                  </Button>
                </div>
                <ul className="mt-3 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                  {group.map((c) => {
                    const access = crawlerAccess(draft, c.token);
                    return (
                      <li key={c.token}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body text-neutral-800">
                          <input
                            type="checkbox"
                            className="size-5 accent-brand-600"
                            checked={access === "allow"}
                            onChange={(e) => setMany([c], e.target.checked ? "allow" : "block")}
                          />
                          <span>
                            {c.token}
                            <span className="text-supporting text-neutral-600">
                              {" "}
                              ({c.operator})
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </details>
            );
          })}
        </div>
      </section>

      <section>
        <h2 className="text-h3 text-neutral-950">3. Check the new file</h2>
        <div className="mt-3 space-y-4">
          <FormField label="New file" description="You can also edit it here.">
            <Textarea
              rows={12}
              className="font-mono"
              spellCheck={false}
              maxLength={MAX}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </FormField>
          {problems.length > 0 && (
            <Alert tone="warning" title="Check these lines">
              <ul className="list-disc pl-5">
                {problems.map((p, i) => (
                  <li key={i}>
                    {p.lineNumber ? `Line ${p.lineNumber}: ` : ""}
                    {p.message}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          <FormField label="Paths to test" description="One on each line, up to 20.">
            <Textarea
              rows={3}
              className="font-mono"
              value={paths}
              onChange={(e) => setPaths(e.target.value)}
            />
          </FormField>
          <div role="status">
            {!changed ? (
              <p className="text-body text-neutral-700">You have not changed anything yet.</p>
            ) : report.findings.length === 0 ? (
              <p className="text-body text-neutral-700">
                The text changed, but no crawler gains or loses access to the paths you test.
              </p>
            ) : (
              <>
                {report.status === "critical" && (
                  <Alert
                    tone="error"
                    title="This change blocks a search crawler. Your pages can disappear from its results."
                  />
                )}
                <Table
                  label="What changes"
                  head={["Crawler", "Path", "Before", "After"]}
                  rows={report.findings.map((f) => [
                    f.crawler,
                    f.path,
                    f.before === "blocked" ? "Blocked" : "Allowed",
                    f.after === "blocked" ? "Blocked" : "Allowed",
                  ])}
                />
              </>
            )}
          </div>
          {changed && (
            <details>
              <summary className="cursor-pointer text-body font-medium text-brand-700">
                Show changed lines
              </summary>
              <DiffViewer className="mt-2" lines={diffLines(original, draft)} />
            </details>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <CopyButton label="Copy new file" text={draft} />
            <Button size="sm" variant="tertiary" onClick={() => setDraft(original)}>
              Undo all changes
            </Button>
          </div>
          <p className="text-supporting text-neutral-700">
            This is a simulation. Your website changes only when you publish the file yourself. A
            robots.txt rule is a request, and it does not protect private pages.
          </p>
        </div>
      </section>
    </div>
  );
}
