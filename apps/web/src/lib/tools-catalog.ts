/**
 * The free-tool catalogue — one list shared by `/tools/` and the homepage's tools band, so the two
 * can never disagree about what exists (Phase 1 UI overhaul, 2026-10-01). Every tool runs the same
 * real audit and opens the report at its section; none has separate, simplified logic.
 */
export type FreeTool = { href: string; title: string; body: string; signal: string };

export const FREE_TOOLS: FreeTool[] = [
  {
    href: "/tools/ai-crawler-checker/",
    title: "AI crawler checker",
    body: "Check whether a specific documented AI crawler appears allowed or blocked for a domain.",
    signal: "Crawler registry match",
  },
  {
    href: "/tools/robots-txt-ai-validator/",
    title: "Robots.txt AI validator",
    body: "Validate robots.txt syntax and AI-crawler-specific groups against RFC 9309 behaviour.",
    signal: "robots.txt",
  },
  {
    href: "/tools/rsl-validator/",
    title: "RSL validator",
    body: "Validate supported RSL syntax and view declared permissions and prohibitions.",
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
    body: "Detect recognised Content Signals and identify contradictions with crawler-specific rules.",
    signal: "Content Signals",
  },
];
