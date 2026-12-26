import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { FREE_TOOLS } from "../lib/tools-catalog";

/**
 * /llms.txt (CP-03, 2026-10-15), following the llmstxt.org proposal: an H1, a summary blockquote,
 * then sections of links. Generated at build time from the same content collections and tool
 * catalogue the site renders, so it cannot drift from the pages it describes.
 *
 * llms.txt is a community proposal, not a standard; Google says no such file is needed for its AI
 * features. This file exists to describe CrawlPact accurately to tools that do read it — it grants
 * or restricts nothing, and it lists public pages only (nothing under /app, /api, /admin, /audit/
 * results or /shared/).
 */
export const prerender = true;

const SITE = "https://crawlpact.com";

export const GET: APIRoute = async () => {
  const guides = (await getCollection("guides")).sort((a, b) =>
    a.data.title.localeCompare(b.data.title),
  );
  const platforms = (await getCollection("platforms")).sort((a, b) => a.id.localeCompare(b.id));
  const verticals = (await getCollection("verticals")).sort((a, b) => a.id.localeCompare(b.id));

  const link = (title: string, path: string, note?: string) =>
    `- [${title}](${SITE}${path})${note ? `: ${note}` : ""}`;

  const body = [
    "# CrawlPact",
    "",
    "> CrawlPact audits and monitors the AI crawler policy a website publicly declares: robots.txt rules evaluated per crawler purpose (search, training, user-triggered, agent), Content Signals, RSL licences, llms.txt and page-level directives, checked against a versioned, source-verified crawler registry. It also checks AI search readiness: whether search crawlers can find, read and show a site's important pages. It reports evidence by line and page. It does not measure crawler traffic, enforce or block crawlers, certify compliance, or guarantee visibility in AI search.",
    "",
    "Every plan, including Free, gets the same complete audit, with no account needed to run it. Paid plans add saved domains, scheduled monitoring, change history, competitor comparisons, prospect audits and client reports.",
    "",
    "## Product",
    link("Free AI crawler policy audit", "/audit/", "audit any public domain"),
    link(
      "Monitoring",
      "/monitoring/",
      "scheduled rechecks and change attribution for saved domains",
    ),
    link("Pricing", "/pricing/", "Free, Solo, Pro and Agency plans"),
    link("Sample report", "/sample-report/", "the full report structure on a synthetic domain"),
    link("Methodology", "/methodology/", "what is retrieved and how each signal is evaluated"),
    link("Demo", "/demo/", "a 90-second video with a transcript and nine labelled screens"),
    link(
      "Sample account",
      "/sample-dashboard/",
      "readiness, performance and a comparison with example data",
    ),
    link(
      "Example prospect report",
      "/sample-prospect-report/",
      "the page an agency's prospect opens, with example data",
    ),
    link(
      "Scoring",
      "/scoring/",
      "how the readiness score and the Policy Health Score are weighted; not compliance scores",
    ),
    link("Limitations", "/limitations/", "what a declared-policy audit cannot prove"),
    "",
    "## Free tools",
    ...FREE_TOOLS.map((tool) => link(tool.title, tool.href, tool.body)),
    "",
    "## Reference",
    link(
      "AI crawler directory",
      "/crawlers/",
      "user-agent tokens, operators, purposes and official sources",
    ),
    link("Registry Observatory", "/observatory/registry/", "registry counts and release history"),
    link("Research", "/research/"),
    link("Changelog", "/changelog/", "product changes and crawler registry releases"),
    "",
    "## Guides",
    ...guides.map((guide) => link(guide.data.title, `/guides/${guide.id}/`)),
    "",
    "## Platforms",
    ...platforms.map((platform) => link(platform.data.title, `/platforms/${platform.id}/`)),
    "",
    "## Optional",
    ...verticals.map((vertical) => link(vertical.data.title, `/for/${vertical.id}/`)),
    link(
      "Comparisons",
      "/compare/",
      "how CrawlPact differs from crawler control, analytics and licensing tools",
    ),
    link("Insights", "/insights/"),
    link("Security", "/security/"),
    link("Privacy policy", "/privacy/"),
    link("Terms of service", "/terms/"),
    "",
  ].join("\n");

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
