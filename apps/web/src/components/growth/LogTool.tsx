import { useRef, useState } from "react";
import { Alert, Button, FormField, Input, Select, StatusChip } from "@crawlpact/ui";
import { evaluateRobots, parseRobotsTxt } from "@crawlpact/robots";
import { analyzeStream, LogAnalyzer } from "@crawlpact/readiness";
import type { LogBot, LogSummary } from "@crawlpact/readiness";
import ranges from "@crawlpact/readiness/ip-ranges.json";
import { CRAWLER_PURPOSE_LABELS } from "@crawlpact/registry";
import type { CrawlerPurpose } from "@crawlpact/registry";
import { track } from "../../lib/analytics-client";
import { Table } from "./ReadinessReport";
import { Trend } from "./Trend";

export type RobotsVersion = { observedAt: string; text: string };
type LogSite = { id: string; name: string };

const IDENTITY = {
  verified: "Verified by address",
  claimed: "Claims this name",
  inconclusive: "Could not verify",
} as const;
const purpose = (p: string) => CRAWLER_PURPOSE_LABELS[p as CrawlerPurpose] ?? p;

/** The one saved robots.txt that covered the whole log period, or why there is none. */
function policyFor(versions: RobotsVersion[] | null, log: LogSummary) {
  if (!versions || !log.from || !log.to) return null;
  const before = versions.filter((v) => v.observedAt <= log.from!).at(-1);
  if (!before)
    return { text: null, note: "We have no saved robots.txt from this time for this site." };
  if (versions.some((v) => v.observedAt > log.from! && v.observedAt <= log.to!))
    return { text: null, note: "robots.txt changed during this period, so we do not judge paths." };
  return { text: before.text, note: `robots.txt as saved on ${before.observedAt.slice(0, 10)}.` };
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const cell = (v: string | number) => {
  const s = /^[=+\-@\t]/.test(String(v)) ? `'${v}` : String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

/** Counts only: no address, query string, user agent or raw line can reach this file. */
function aggregateCsv(log: LogSummary): string {
  const rows: (string | number)[][] = [
    ["From (UTC)", log.from ?? "", "", "", ""],
    ["To (UTC)", log.to ?? "", "", "", ""],
    [],
    ["Crawler", "Purpose", "Identity", "Requests", "2xx", "3xx", "4xx", "5xx"],
    ...log.groups.map((g) => [
      g.bot,
      purpose(g.purpose),
      IDENTITY[g.identity],
      g.requests,
      g.statuses["2xx"],
      g.statuses["3xx"],
      g.statuses["4xx"],
      g.statuses["5xx"],
    ]),
    [],
    ["Day (UTC)", "Crawler", "Requests"],
    ...log.days.map((d) => [d.day, d.bot, d.requests]),
  ];
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

export function LogTool({
  bots,
  sites,
  level,
}: {
  bots: LogBot[];
  sites: LogSite[];
  /** 1 summary, 2 trends, 3 compare two files, 4 export. */
  level: number;
}) {
  const [logs, setLogs] = useState<(LogSummary | null)[]>([null, null]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [siteId, setSiteId] = useState("none");
  const [versions, setVersions] = useState<RobotsVersion[] | null>(null);
  const controller = useRef<AbortController | null>(null);
  const [log, other] = logs;

  async function read(slot: number, file: File | undefined) {
    if (!file) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setError(null);
    setProgress(0);
    try {
      const stream = file.name.endsWith(".gz")
        ? file.stream().pipeThrough(new DecompressionStream("gzip"))
        : file.stream();
      let shown = 0;
      const result = await analyzeStream(stream, new LogAnalyzer(bots, ranges), {
        signal: abort.signal,
        onProgress: (bytes) => {
          if (bytes - shown < 2_000_000) return;
          shown = bytes;
          setProgress(bytes);
        },
      });
      if (!result.format || (result.groups.length === 0 && result.malformed === result.lines))
        setError(
          "We could not read this file. Use an Apache or Nginx combined log, a Cloudflare JSON export or a CSV file.",
        );
      else {
        setLogs((old) => old.map((l, i) => (i === slot ? result : l)));
        track("log_analysis_completed", { format: result.format });
      }
    } catch {
      setError(
        abort.signal.aborted
          ? "Stopped. No result was kept."
          : "We could not read this file. Check that it is a log file.",
      );
    } finally {
      if (controller.current === abort) setProgress(null);
    }
  }

  async function chooseSite(id: string) {
    setSiteId(id);
    setVersions(null);
    if (id === "none") return;
    const res = await fetch(`/api/growth/policies/${id}`).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { data?: RobotsVersion[] } | null;
    setVersions(json?.data ?? []);
  }

  const policy = log ? policyFor(versions, log) : null;
  const parsed = policy?.text != null ? parseRobotsTxt(policy.text) : null;
  const token = (name: string) => bots.find((b) => b.name === name)?.token ?? name;
  const total = (l: LogSummary) => l.groups.reduce((n, g) => n + g.requests, 0);
  const byBot = (l: LogSummary) => {
    const m = new Map<string, number>();
    for (const g of l.groups) m.set(g.bot, (m.get(g.bot) ?? 0) + g.requests);
    return m;
  };
  const days = log
    ? [...new Set(log.days.map((d) => d.day))].map((day) => ({
        label: day,
        value: log.days.filter((d) => d.day === day).reduce((n, d) => n + d.requests, 0),
      }))
    : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 rounded-card border border-neutral-200 bg-white p-5 sm:grid-cols-2 print:hidden">
        <FormField
          label="Log file"
          description="Apache or Nginx combined log, Cloudflare JSON lines, or CSV. It can be a .gz file."
          error={error ?? undefined}
        >
          <Input type="file" className="py-2" onChange={(e) => void read(0, e.target.files?.[0])} />
        </FormField>
        {sites.length > 0 && (
          <FormField label="Site" description="Optional. Shows the rules that applied at the time.">
            <Select
              value={siteId}
              onValueChange={(v) => void chooseSite(v)}
              options={[
                { value: "none", label: "No site" },
                ...sites.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </FormField>
        )}
        {log && level >= 3 && (
          <FormField label="Second file" description="Optional. Compares two periods.">
            <Input
              type="file"
              className="py-2"
              onChange={(e) => void read(1, e.target.files?.[0])}
            />
          </FormField>
        )}
        {progress !== null && (
          <div className="flex items-center gap-3 sm:col-span-2">
            <p role="status" className="text-body text-neutral-800">
              Reading… {(progress / 1_000_000).toFixed(0)} MB
            </p>
            <Button variant="secondary" size="sm" onClick={() => controller.current?.abort()}>
              Stop
            </Button>
          </div>
        )}
        <p className="text-supporting text-neutral-700 sm:col-span-2">
          Your browser reads the file. The file, addresses and visitors never leave this device.
        </p>
      </div>

      {log && (
        <>
          <section className="rounded-card border border-neutral-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-h3 text-neutral-950">
                  {total(log).toLocaleString("en-US")} crawler requests
                </h2>
                <p className="mt-1 text-supporting text-neutral-600">
                  {log.from?.slice(0, 16).replace("T", " ")} to{" "}
                  {log.to?.slice(0, 16).replace("T", " ")} UTC · {log.lines.toLocaleString("en-US")}{" "}
                  lines read
                </p>
              </div>
              {level >= 4 && (
                <Button
                  variant="secondary"
                  onClick={() => download("crawler-traffic.csv", aggregateCsv(log))}
                >
                  Download counts
                </Button>
              )}
            </div>
            <ul className="mt-4 divide-y divide-neutral-200">
              {log.groups.map((g) => (
                <li
                  key={`${g.bot}-${g.identity}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <span className="text-body text-neutral-950">
                    {g.bot}
                    <span className="block text-supporting text-neutral-600">
                      {g.operator} · {purpose(g.purpose)} · Status 2xx {g.statuses["2xx"]}, 3xx{" "}
                      {g.statuses["3xx"]}, 4xx {g.statuses["4xx"]}, 5xx {g.statuses["5xx"]}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <StatusChip
                      tone={g.identity === "verified" ? "success" : "unknown"}
                      label={IDENTITY[g.identity]}
                    />
                    <span className="text-body font-medium text-neutral-950">
                      {g.requests.toLocaleString("en-US")}
                    </span>
                  </span>
                </li>
              ))}
              {log.groups.length === 0 && (
                <li className="py-3 text-body text-neutral-700">
                  No crawler from our list appears in this file.
                </li>
              )}
            </ul>
            <p className="mt-3 text-supporting text-neutral-600">
              {log.otherRequests.toLocaleString("en-US")} other requests
              {log.unknownBots > 0 &&
                `, ${log.unknownBots.toLocaleString("en-US")} from bots that are not in our list`}
              {log.duplicates > 0 &&
                `, ${log.duplicates.toLocaleString("en-US")} repeated lines left out`}
              {log.malformed > 0 &&
                `, ${log.malformed.toLocaleString("en-US")} lines we could not read (first: line ${log.malformedLines[0]})`}
              . Address lists from {log.rangesDate}.
            </p>
          </section>

          {level >= 2 ? (
            <section className="rounded-card border border-neutral-200 bg-white p-5">
              <Trend title="Crawler requests each day" unit="requests" points={days} />
              <h2 className="mt-6 text-h3 text-neutral-950">Most requested paths</h2>
              {policy && <p className="mt-1 text-body text-neutral-700">{policy.note}</p>}
              <Table
                label="Requested paths"
                head={["Path", "Crawler", "Requests", ...(parsed ? ["Rule at the time"] : [])]}
                rows={log.paths.slice(0, 50).map((p) => [
                  p.path,
                  p.bot,
                  p.requests,
                  ...(parsed
                    ? [
                        p.path.includes("[")
                          ? "Hidden path"
                          : evaluateRobots(parsed, token(p.bot), p.path, {
                                semantics: "rfc9309_2026_12b",
                              }).result === "blocked"
                            ? "Asked not to crawl"
                            : "Allowed",
                      ]
                    : []),
                ])}
              />
              {log.pathsTruncated && (
                <p className="mt-2 text-supporting text-neutral-600">
                  This file has more than 5,000 paths. We counted the first 5,000.
                </p>
              )}
            </section>
          ) : (
            <p className="text-body text-neutral-700">
              Daily trends and paths need the Portfolio or Solo plan, or above.{" "}
              <a href="/app/billing" className="text-brand-700 underline underline-offset-2">
                See plans
              </a>
            </p>
          )}

          {other && (
            <section className="rounded-card border border-neutral-200 bg-white p-5">
              <h2 className="text-h3 text-neutral-950">Two files compared</h2>
              <Table
                label="Two files compared"
                head={[
                  "Crawler",
                  `${log.from?.slice(0, 10)} to ${log.to?.slice(0, 10)}`,
                  `${other.from?.slice(0, 10)} to ${other.to?.slice(0, 10)}`,
                ]}
                rows={[...new Set([...byBot(log).keys(), ...byBot(other).keys()])].map((bot) => [
                  bot,
                  byBot(log).get(bot) ?? 0,
                  byBot(other).get(bot) ?? 0,
                ])}
              />
              <p className="mt-2 text-supporting text-neutral-600">
                Compare files that cover the same number of days.
              </p>
            </section>
          )}

          <Alert tone="info" title="What a request shows">
            A request shows that something asked for a page. It does not show that the page was used
            for training, quoted in an answer or taken against your rules.
          </Alert>
        </>
      )}
    </div>
  );
}
