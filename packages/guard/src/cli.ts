import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  comparePages,
  comparePolicies,
  compareSitemaps,
  GUARD_EXIT,
  pagesUnavailable,
  readPageVersion,
} from "@crawlpact/readiness";
import type { GuardLevel, PageVersion, ReadinessCrawler } from "@crawlpact/readiness";
import registry from "./crawlers.json";
import pkg from "../package.json";
import { call, findSite, GuardError } from "./api";
import type { Env, ScanResult, Site, SiteResult } from "./api";
import { serveMcp } from "./mcp";

export const VERSION = pkg.version;
export const CRAWLERS = registry.crawlers as ReadinessCrawler[];
const MAX_FILE = 5_000_000;

export const HELP = `CrawlPact change guard ${VERSION}

Checks a website change before it goes live. It never changes your website.

  crawlpact robots <old file> <new file>   Compare two robots.txt files. No account, no network.
  crawlpact page <old file> <new file>     Compare two versions of one page: HTML, or "curl -si" output
                                           to include its status and headers. No account, no network.
  crawlpact sitemap <old file> <new file>  Compare two sitemap files. No account, no network.
  crawlpact live <site>                    Read the latest saved result of a site.
  crawlpact live <site> --scan             Scan the live site now and show what changed.
  crawlpact sites                          List your saved sites.
  crawlpact mcp                            Start the read-only MCP server for an assistant.

Options
  --path <path>        Page to test. Repeat it for more pages. Default: /
  --intended <name>    A change you want, such as training or GPTBot. Repeat it for more.
  --enforce            Fail the build on a critical problem. Without it, the check only reports.
  --allow-unavailable  With --enforce, do not fail when there is no evidence.
  --json               Print JSON.

Exit codes
  0  Pass, or a report without --enforce
  1  Critical problem (--enforce)
  2  Wrong command, file, token or site. Always reported.
  3  No evidence, for example the site did not answer (--enforce)

The live commands read CRAWLPACT_TOKEN from the environment.
The crawler list was checked on ${registry.checkedOn}.`;

type Finding = { level: GuardLevel; message: string };
type Outcome = {
  status: "pass" | "warning" | "critical" | "unavailable";
  findings: Finding[];
  notes: string[];
  data?: unknown;
};
export type Io = { env: Env; out: (line: string) => void; fetch?: typeof fetch };

function read(file: string): string {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new GuardError("invalid", `Cannot read ${file}.`);
  }
  if (text.length > MAX_FILE) throw new GuardError("invalid", `${file} is too large.`);
  return text;
}

const worst = (findings: Finding[]): Outcome["status"] =>
  findings.some((f) => f.level === "critical")
    ? "critical"
    : findings.some((f) => f.level === "warning")
      ? "warning"
      : "pass";

function paths(values: string[] | undefined): string[] {
  const list = values?.length ? values : ["/"];
  for (const p of list)
    if (!p.startsWith("/")) throw new GuardError("invalid", `Start the path with a slash: /${p}`);
  return list;
}

const unavailable = (notes: string[], data?: unknown): Outcome => ({
  status: "unavailable",
  findings: [],
  notes,
  ...(data === undefined ? {} : { data }),
});
/** An error page saved in place of the real file would otherwise read as "nothing is blocked". */
export const isHtml = (text: string) => /^\s*<(?:!doctype\s+html|html|head|body)\b/i.test(text);

async function live(site: Site, scan: boolean, io: Io): Promise<Outcome> {
  if (!scan) {
    const result = await call<SiteResult>(io.env, `/sites/${site.id}`, "GET", io.fetch);
    if (!result.readiness) return unavailable(["This site has no saved result yet."], result);
    if (result.readiness.score.state === "withheld")
      return unavailable(result.readiness.score.reasons, result);
    const findings = result.readiness.issues.map((i): Finding => ({
      level: i.blocker ? "critical" : "warning",
      message: i.summary,
    }));
    return {
      status: worst(findings),
      findings,
      notes: [`Saved result from ${result.readiness.observedAt}. This command did not scan.`],
      data: result,
    };
  }
  const result = await call<ScanResult>(io.env, `/sites/${site.id}`, "POST", io.fetch);
  const ready = result.readiness;
  if (!ready || ready.score.state === "withheld")
    return unavailable(
      ready?.score.state === "withheld" ? ready.score.reasons : ["The scan found no evidence."],
      result,
    );
  const findings = result.changes
    ? result.changes.map((c): Finding => ({
        level: c.state === "new" ? (c.blocker ? "critical" : "warning") : "info",
        message: `${{ new: "New", resolved: "Fixed", still_open: "Still open", inconclusive: "Could not check again", no_longer_applies: "No longer applies" }[c.state]}: ${c.state === "resolved" ? c.label : c.summary}`,
      }))
    : ready.issues.map((i): Finding => ({
        level: i.blocker ? "critical" : "warning",
        message: i.summary,
      }));
  return {
    status: worst(findings),
    findings,
    notes: result.changes ? [] : ["This is the first result, so every open problem is listed."],
    data: result,
  };
}

/** Terminal and CI text. Control characters are removed, so page text cannot forge a log line or
 * a workflow command. */
const plain = (text: string) => text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ");

function print(outcome: Outcome, enforce: boolean, json: boolean, io: Io): void {
  if (json)
    return io.out(JSON.stringify({ version: VERSION, enforced: enforce, ...outcome }, null, 2));
  const mark: Record<GuardLevel, string> = {
    critical: "CRITICAL",
    warning: "WARNING",
    info: "INFO",
  };
  for (const f of outcome.findings) {
    const text = plain(f.message);
    if (io.env.GITHUB_ACTIONS === "true" && f.level !== "info")
      io.out(
        `::${f.level === "critical" && enforce ? "error" : "warning"} title=CrawlPact::${text.replace(/%/g, "%25")}`,
      );
    else io.out(`${mark[f.level].padEnd(9)}${text}`);
  }
  for (const note of outcome.notes) io.out(`NOTE     ${plain(note)}`);
  io.out(
    {
      pass: "Pass. No problem found.",
      warning: "Look at the warnings before you publish.",
      critical: "Critical. Search crawlers can lose access to your pages.",
      unavailable: "No result. There was not enough evidence.",
    }[outcome.status],
  );
  if (!enforce && (outcome.status === "critical" || outcome.status === "unavailable"))
    io.out("This run only reports. Add --enforce to fail the build.");
}

export async function run(argv: string[], io: Io): Promise<number> {
  try {
    let parsed;
    try {
      parsed = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
          path: { type: "string", multiple: true },
          intended: { type: "string", multiple: true },
          enforce: { type: "boolean", default: false },
          "allow-unavailable": { type: "boolean", default: false },
          scan: { type: "boolean", default: false },
          json: { type: "boolean", default: false },
          help: { type: "boolean", short: "h", default: false },
          version: { type: "boolean", short: "v", default: false },
        },
      });
    } catch (error) {
      throw new GuardError("invalid", error instanceof Error ? error.message : "Wrong option.");
    }
    const { values, positionals } = parsed;
    const [command, ...args] = positionals;
    if (values.version) return (io.out(VERSION), 0);
    if (values.help || !command) {
      io.out(HELP);
      return values.help ? 0 : GUARD_EXIT.invalid_configuration;
    }
    const need = (n: number) => {
      if (args.length !== n)
        throw new GuardError("invalid", `Wrong number of values for ${command}. Try --help.`);
    };
    let outcome: Outcome;
    if (command === "robots") {
      need(2);
      const intended = values.intended ?? [];
      const known = new Set(
        CRAWLERS.flatMap((c) => [c.token, c.purpose].map((x) => x.toLowerCase())),
      );
      for (const name of intended)
        if (!known.has(name.toLowerCase()))
          throw new GuardError("invalid", `${name} is not a crawler or purpose we know.`);
      const [before, after] = [read(args[0]!), read(args[1]!)];
      const wrong = [before, after].findIndex(isHtml);
      outcome =
        wrong >= 0
          ? unavailable([`${args[wrong]} is a web page, not a robots.txt file.`])
          : comparePolicies({
              before,
              after,
              crawlers: CRAWLERS,
              paths: paths(values.path),
              intended,
            });
    } else if (command === "page") {
      need(2);
      const [path] = paths(values.path);
      const [before, after] = [read(args[0]!), read(args[1]!)].map(readPageVersion) as [
        PageVersion,
        PageVersion,
      ];
      const findings = comparePages({ path: path!, before, after });
      outcome = pagesUnavailable(before, after)
        ? unavailable([`Both files are error answers (HTTP ${before.status} and ${after.status}).`])
        : { status: worst(findings), findings, notes: [] };
    } else if (command === "sitemap") {
      need(2);
      const [before, after] = [read(args[0]!), read(args[1]!)];
      const findings = compareSitemaps({ before, after, paths: paths(values.path) });
      outcome =
        !/<loc>/i.test(before) && !/<loc>/i.test(after)
          ? unavailable(["Neither file has a page address, so there is nothing to compare."])
          : { status: worst(findings), findings, notes: [] };
    } else if (command === "live") {
      need(1);
      outcome = await live(await findSite(io.env, args[0]!, io.fetch), values.scan, io);
    } else if (command === "sites") {
      need(0);
      const sites = await call<Site[]>(io.env, "/sites", "GET", io.fetch);
      if (values.json) io.out(JSON.stringify(sites, null, 2));
      else for (const s of sites) io.out(plain(`${s.id}  ${s.origin}`));
      return 0;
    } else if (command === "mcp") {
      await serveMcp(io.env);
      return 0;
    } else throw new GuardError("invalid", `Unknown command: ${plain(command)}. Try --help.`);

    print(outcome, values.enforce, values.json, io);
    if (!values.enforce) return 0;
    if (outcome.status === "unavailable")
      return values["allow-unavailable"] ? 0 : GUARD_EXIT.unavailable_evidence;
    return GUARD_EXIT[outcome.status];
  } catch (error) {
    if (!(error instanceof GuardError)) throw error;
    io.out(`ERROR    ${plain(error.message)}`);
    if (error.kind === "invalid") return GUARD_EXIT.invalid_configuration;
    const enforced = argv.includes("--enforce") && !argv.includes("--allow-unavailable");
    if (!enforced) io.out("No result. This run only reports, so the build continues.");
    return enforced ? GUARD_EXIT.unavailable_evidence : 0;
  }
}
