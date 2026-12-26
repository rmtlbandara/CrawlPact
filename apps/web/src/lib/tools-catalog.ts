/**
 * The free-tool catalogue — one list shared by `/tools/` and the homepage's tools band, so the two
 * can never disagree about what exists (Phase 1 UI overhaul, 2026-10-01). Every tool runs the same
 * real audit and opens the report at its section; none has separate, simplified logic.
 */
export type FreeTool = { href: string; title: string; body: string; signal: string };

export const FREE_TOOLS: FreeTool[] = [
  {
    href: "/tools/ai-search-readiness-checker/",
    title: "AI search readiness checker",
    body: "See whether AI search crawlers can find, read and show your pages. Get the most important fix first.",
    signal: "Readiness",
  },
  {
    href: "/tools/robots-txt-editor/",
    title: "Visual robots.txt editor",
    body: "Allow or block each AI crawler with a checkbox. See what changes, then copy the new file.",
    signal: "Editor",
  },
  {
    href: "/tools/ai-training-preference-checker/",
    title: "AI training preference checker",
    body: "Read the proposed AI preference lines in your file with the current IETF drafts.",
    signal: "Draft standard",
  },
  {
    href: "/tools/ai-crawler-checker/",
    title: "AI crawler checker",
    body: "See which documented AI crawlers your robots.txt allows or blocks, by purpose, with the rule and line behind each.",
    signal: "Crawler registry match",
  },
  {
    href: "/tools/robots-txt-ai-validator/",
    title: "Robots.txt AI validator",
    body: "Validate robots.txt groups, rules, sitemap lines and syntax problems by line, following RFC 9309.",
    signal: "robots.txt",
  },
  {
    href: "/tools/rsl-validator/",
    title: "RSL validator",
    body: "Find the RSL licence a site declares and validate it against RSL 1.0, with its usage and payment terms.",
    signal: "RSL",
  },
  {
    href: "/tools/llms-txt-validator/",
    title: "llms.txt validator",
    body: "Validate llms.txt and llms-full.txt structure and linked resources.",
    signal: "llms.txt",
  },
  {
    href: "/tools/content-signals-checker/",
    title: "Content Signals checker",
    body: "Read robots.txt Content-Signal lines (search, ai-input, ai-train) per User-agent group, with conflicts.",
    signal: "Content Signals",
  },
  {
    href: "/tools/policy-scenario-lab/",
    title: "AI Policy Scenario Lab",
    body: "Simulate a robots.txt change offline: which AI crawlers and paths become allowed or blocked, and the rule behind each.",
    signal: "Simulation",
  },
];
