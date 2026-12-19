import { useId } from "react";
import type {
  ContentSignalsSignal,
  RobotsTxtSignal,
  Rsl10Signal,
  RslSignal,
} from "@crawlpact/core";

/**
 * RSL and Content Signals panels for the audit report (ruleset 2026.10.1+),
 * with the original panels kept for scans recorded under ruleset 2026.07.2.
 * Every panel separates what the website declares from what CrawlPact
 * retrieved, and states that neither signal is technical enforcement.
 */

const SIGNAL_LABELS: Record<string, string> = {
  search: "search",
  "ai-input": "ai-input",
  "ai-train": "ai-train",
};
const SIGNAL_MEANING: Record<string, string> = {
  search: "building a search index and showing search results (not AI summaries)",
  "ai-input": "using content as input to AI answers (RAG, grounding)",
  "ai-train": "training or fine-tuning AI models",
};

function signalValueText(value: string | undefined): string {
  if (value === "yes") return "yes";
  if (value === "no") return "no";
  if (value === "conflicting") return "ambiguous (yes and no)";
  return "unspecified";
}

function IssueList({
  issues,
}: {
  issues: Array<{ severity: string; message: string; code?: string }>;
}) {
  if (issues.length === 0) return null;
  const order = { error: 0, warning: 1, info: 2 } as Record<string, number>;
  const sorted = [...issues].sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));
  return (
    <ul className="mt-3 flex flex-col gap-1 text-supporting text-neutral-700">
      {sorted.map((issue, index) => (
        <li key={`${issue.code ?? ""}-${index}`} className="flex gap-2">
          <span
            className={
              issue.severity === "error"
                ? "font-medium text-error"
                : issue.severity === "warning"
                  ? "font-medium text-warning"
                  : "font-medium text-neutral-500"
            }
          >
            {issue.severity === "error"
              ? "Error"
              : issue.severity === "warning"
                ? "Warning"
                : "Note"}
          </span>
          <span>{issue.message}</span>
        </li>
      ))}
    </ul>
  );
}

export function ContentSignalsPanel({ signal }: { signal: ContentSignalsSignal }) {
  const robots = signal.robotsTxt;
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h3 className="text-card-heading text-neutral-950">
          robots.txt{" "}
          <span className="font-mono text-supporting text-neutral-500">Content-Signal</span>
        </h3>
        {!robots ? null : !robots.evaluated ? (
          <p className="mt-1 text-body text-neutral-600">{robots.notEvaluatedReason}</p>
        ) : robots.declarationCount === 0 ? (
          <p className="mt-1 text-body text-neutral-600">
            robots.txt has no <code>Content-Signal</code> lines. That is not an error: without them,
            the website neither grants nor restricts search, AI-input or AI-training use through
            Content Signals.
          </p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left text-body text-neutral-700">
              <caption className="sr-only">Content Signals declared per robots.txt group</caption>
              <thead className="text-supporting text-neutral-500">
                <tr>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    Group
                  </th>
                  {Object.keys(SIGNAL_LABELS).map((key) => (
                    <th key={key} scope="col" className="py-1 pr-3 font-mono font-medium">
                      {key}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {robots.groups.map((group) => (
                  <tr key={group.groupStartLine} className="border-t border-neutral-200">
                    <th scope="row" className="py-2 pr-3 align-top font-normal">
                      <span className="font-mono">User-agent: {group.userAgents.join(", ")}</span>
                      <span className="block text-supporting text-neutral-500">
                        line {group.groupStartLine}
                        {group.isWildcard ? " · applies to crawlers without their own group" : ""}
                      </span>
                      {group.useExtension && (
                        <span className="block text-supporting text-neutral-500">
                          use={group.useExtension.value} (Cloudflare testing-stage extension, not
                          evaluated)
                        </span>
                      )}
                    </th>
                    {Object.keys(SIGNAL_LABELS).map((key) => (
                      <td key={key} className="py-2 pr-3 align-top">
                        {signalValueText(group.signals[key])}
                        {group.evidenceLines[key] && (
                          <span className="block text-supporting text-neutral-500">
                            line {group.evidenceLines[key]!.join(", ")}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="mt-3 grid gap-1 text-supporting text-neutral-600">
              {Object.entries(SIGNAL_MEANING).map(([key, meaning]) => (
                <div key={key} className="flex gap-2">
                  <dt className="font-mono">{key}</dt>
                  <dd>{meaning}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {robots?.evaluated && <IssueList issues={robots.issues} />}
      </div>

      <div>
        <h3 className="text-card-heading text-neutral-950">
          Homepage response header{" "}
          <span className="font-mono text-supporting text-neutral-500">Content-Signal</span>
        </h3>
        <p className="mt-1 text-supporting text-neutral-500">
          Cloudflare documents Content Signals in robots.txt, not as a response header. CrawlPact
          still reports a header if one is sent.
        </p>
        {!signal.checked ? (
          <p className="mt-1 text-body text-neutral-600">Could not be checked for this scan.</p>
        ) : !signal.present ? (
          <p className="mt-1 text-body text-neutral-600">No such header was sent.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1 text-body text-neutral-700">
            {Object.entries(signal.recognised).map(([key, value]) => (
              <li key={key}>
                <span className="font-mono">{key}</span>: {value}
              </li>
            ))}
            {Object.keys(signal.unknownFields).length > 0 && (
              <li className="text-supporting text-neutral-500">
                Unrecognised fields:{" "}
                {Object.entries(signal.unknownFields)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(", ")}
              </li>
            )}
          </ul>
        )}
      </div>
      <p className="text-supporting text-neutral-500">
        Content Signals state preferences about how content is used. They do not block crawling, and
        not every crawler reads them.
      </p>
    </div>
  );
}

const DISCOVERY_LABEL: Record<Rsl10Signal["candidates"][number]["method"], string> = {
  robots_license: "robots.txt License directive",
  http_link: "homepage HTTP Link header",
  html_link: 'homepage <link rel="license">',
  html_inline: 'inline homepage <script type="application/rsl+xml">',
  legacy_well_known: "/.well-known/rsl.xml (a legacy location, not an RSL 1.0 discovery mechanism)",
};

const USAGE_TEXT: Record<string, string> = {
  permitted: "permitted",
  prohibited: "prohibited",
  not_permitted: "not permitted (not in the allow-list)",
  unspecified: "unspecified",
};

function Rsl10Body({ rsl10 }: { rsl10: Rsl10Signal }) {
  const otherCandidates = rsl10.candidates.filter(
    (c) =>
      !(rsl10.discovery && c.method === rsl10.discovery.method && c.url === rsl10.discovery.url),
  );
  return (
    <div className="flex flex-col gap-3 text-body text-neutral-700">
      {!rsl10.discovery ? (
        <p className="text-neutral-600">
          No RSL licence is declared — not in robots.txt, the homepage Link header or HTML, nor at
          the legacy <code>/.well-known/rsl.xml</code> location. RSL is optional; its absence is not
          an error.
        </p>
      ) : (
        <>
          <p>
            Found via {DISCOVERY_LABEL[rsl10.discovery.method]}
            {rsl10.discovery.lineNumber ? ` (line ${rsl10.discovery.lineNumber})` : ""}
            {rsl10.discovery.url ? (
              <>
                : <span className="break-all font-mono text-supporting">{rsl10.discovery.url}</span>
              </>
            ) : null}
            .
          </p>
          <p>
            {!rsl10.retrieved
              ? "The licence document could not be retrieved, so its terms could not be read. RSL 1.0 treats content without a readable licence as unlicensed."
              : rsl10.conformant
                ? "The document conforms to RSL 1.0 Core."
                : "The document does not conform to RSL 1.0 Core — see the errors below."}
          </p>
          {rsl10.contents.map((content, contentIndex) => (
            <div key={contentIndex} className="rounded-control border border-neutral-200 p-3">
              <p className="text-supporting text-neutral-500">
                Content <span className="font-mono">{content.url || "(this page)"}</span>
                {content.licenseServer ? ` · licence server ${content.licenseServer}` : ""}
                {content.encrypted ? " · encrypted" : ""}
              </p>
              {content.licenses.map((license, licenseIndex) => (
                <div key={licenseIndex} className="mt-2">
                  <table className="w-full text-left text-body">
                    <caption className="sr-only">Declared usage terms</caption>
                    <tbody>
                      {Object.entries(license.usage).map(([usage, status]) => (
                        <tr key={usage} className="border-t border-neutral-100 first:border-t-0">
                          <th scope="row" className="py-1 pr-3 font-mono font-normal">
                            {usage}
                          </th>
                          <td className="py-1">{USAGE_TEXT[status]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-1 text-supporting text-neutral-600">
                    Payment: {license.payment.map((p) => p.type).join(", ")}
                    {license.permits.user.length > 0 &&
                      ` · users: ${license.permits.user.join(", ")}`}
                    {license.permits.geo.length > 0 &&
                      ` · regions: ${license.permits.geo.join(", ")}`}
                  </p>
                </div>
              ))}
            </div>
          ))}
          {rsl10.maxAgeDays !== null && (
            <p className="text-supporting text-neutral-500">
              Clients should re-check this licence every {rsl10.maxAgeDays} days (max-age).
            </p>
          )}
        </>
      )}
      {otherCandidates.length > 0 && (
        <div>
          <p className="text-supporting text-neutral-600">
            Other declared associations (not retrieved):
          </p>
          <ul className="list-disc pl-5 text-supporting text-neutral-600">
            {otherCandidates.map((c, index) => (
              <li key={index}>
                {DISCOVERY_LABEL[c.method]}
                {c.lineNumber ? ` line ${c.lineNumber}` : ""}
                {c.appliesTo === "named_crawlers" ? ` — for ${c.userAgents.join(", ")} only` : ""}
                {c.url ? `: ${c.url}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      <IssueList issues={rsl10.diagnostics} />
    </div>
  );
}

export function RslPanel({ signal }: { signal: RslSignal }) {
  if (signal.rsl10?.evaluated) return <Rsl10Body rsl10={signal.rsl10} />;
  return (
    <div className="flex flex-col gap-3 text-body text-neutral-700">
      {signal.rsl10?.notEvaluatedReason && (
        <p className="text-supporting text-neutral-500">{signal.rsl10.notEvaluatedReason}</p>
      )}
      {!signal.checked ? (
        <p className="text-neutral-600">Could not be checked for this scan.</p>
      ) : !signal.discovered ? (
        <p className="text-neutral-600">
          No RSL declaration was found at <code>/.well-known/rsl.xml</code>. This is informational —
          RSL is optional.
        </p>
      ) : (
        <>
          <p>Permits: {signal.permits.length > 0 ? signal.permits.join(", ") : "none declared"}</p>
          <p>
            Prohibits: {signal.prohibits.length > 0 ? signal.prohibits.join(", ") : "none declared"}
          </p>
          <p>
            Payment terms:{" "}
            {signal.paymentTerms.length > 0 ? signal.paymentTerms.join(", ") : "none declared"}
          </p>
          {signal.unsupportedElements.length > 0 && (
            <p className="text-supporting text-neutral-500">
              Additional, unrecognised elements were present:{" "}
              {signal.unsupportedElements.join(", ")}
            </p>
          )}
        </>
      )}
      {signal.issues.length > 0 && (
        <ul className="list-disc pl-5 text-supporting text-neutral-600">
          {signal.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function missingRobotsExplanation(status: number | null): string {
  if (status === 429) {
    return "The server rate-limited the request. CrawlPact could not determine the declared policy. Retry after the rate limit clears.";
  }
  if (status !== null && status >= 400 && status < 500) {
    return "RFC 9309 permits crawlers to access resources after this response. No explicit robots.txt rule was observed.";
  }
  if (status === null || (status >= 500 && status < 600)) {
    return "The site's declared policy is unknown. For a server or network failure, RFC 9309 requires crawlers to assume complete disallow. A crawler may use a cached copy while the file is unreachable. After a reasonably long outage (for example, 30 days), it may continue using a cached copy or treat the file as unavailable.";
  }
  return "CrawlPact could not determine the declared policy from this response.";
}

export function RobotsTxtPanel({ signal }: { signal: RobotsTxtSignal }) {
  const captionId = useId();
  if (!signal.checked)
    return <p className="text-body text-neutral-600">Could not be checked for this scan.</p>;
  if (!signal.found) {
    return (
      <p className="text-body text-neutral-600">
        No robots.txt rules could be read{signal.statusCode ? ` (HTTP ${signal.statusCode})` : ""}.{" "}
        {missingRobotsExplanation(signal.statusCode)}
      </p>
    );
  }
  const problems = signal.issues.filter((issue) => issue.severity !== "info");
  return (
    <div className="flex flex-col gap-3 text-body text-neutral-700">
      <p>
        {signal.lineCount} lines · {signal.groups.length} User-agent{" "}
        {signal.groups.length === 1 ? "group" : "groups"} · {signal.sitemaps.length} Sitemap{" "}
        {signal.sitemaps.length === 1 ? "line" : "lines"} ·{" "}
        {problems.length === 0
          ? "no syntax problems found"
          : `${problems.length} syntax ${problems.length === 1 ? "problem" : "problems"}`}
      </p>
      {signal.groups.length > 0 && (
        <div
          role="region"
          aria-labelledby={captionId}
          // Native arrow keys scroll this table only while its container has keyboard focus.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
        >
          <table className="w-full min-w-[28rem] text-left text-body">
            <caption id={captionId} className="sr-only">
              robots.txt User-agent groups
            </caption>
            <thead className="text-supporting text-neutral-500">
              <tr>
                <th scope="col" className="py-1 pr-3 font-medium">
                  User-agent group
                </th>
                <th scope="col" className="py-1 pr-3 font-medium">
                  Lines
                </th>
                <th scope="col" className="py-1 pr-3 font-medium">
                  Allow
                </th>
                <th scope="col" className="py-1 font-medium">
                  Disallow
                </th>
              </tr>
            </thead>
            <tbody>
              {signal.groups.map((group) => (
                <tr key={group.startLine} className="border-t border-neutral-200">
                  <th scope="row" className="py-1.5 pr-3 font-mono font-normal">
                    {group.userAgents.join(", ") || "(empty)"}
                  </th>
                  <td className="py-1.5 pr-3">
                    {group.startLine}–{group.endLine}
                  </td>
                  <td className="py-1.5 pr-3">{group.allowCount}</td>
                  <td className="py-1.5">{group.disallowCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <IssueList issues={signal.issues} />
      <p className="text-supporting text-neutral-500">
        Grouping and matching follow RFC 9309. Lines outside RFC 9309 (for example Content-Signal or
        License) are noted here and evaluated in their own sections.
      </p>
    </div>
  );
}
