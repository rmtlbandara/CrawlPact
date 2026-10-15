// Unsupported-empirical-claim lint (CP-05, 2026-10-15). CrawlPact audits declared policy and does
// not observe crawler traffic, and it publishes no aggregate dataset of customer scans. Wording
// that implies otherwise ("the most common misconfiguration CrawlPact sees in this operator's
// traffic") is a factual claim without evidence. This check flags the phrasings that make such
// claims in public content. A genuinely evidenced statement can stay if the same or previous line
// carries a `claim-evidence:` comment naming its dataset, denominator and period.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export const CLAIM_PATTERNS = [
  {
    pattern: /\bCrawlPact (?:sees|has seen|observes|finds that)\b/i,
    reason: "implies CrawlPact observes behaviour or aggregates it",
  },
  { pattern: /\bmost common\b/i, reason: "a frequency claim needs a dataset and denominator" },
  {
    pattern: /\bmost frequent(?:ly)?\b/i,
    reason: "a frequency claim needs a dataset and denominator",
  },
  {
    pattern: /\bour (?:data|research|analysis) (?:shows|suggests|finds)\b/i,
    reason: "cites unpublished data",
  },
  {
    pattern: /\bin (?:this operator's|our|their) traffic\b/i,
    reason: "CrawlPact does not see traffic",
  },
  {
    pattern: /\b(?:the )?majority of (?:sites|websites|domains|publishers)\b/i,
    reason: "a frequency claim needs a dataset and denominator",
  },
];

/** Returns `{ line, text, reason }` for each unsupported-claim match in `text`. */
export function findUnsupportedClaims(text) {
  const lines = text.split("\n");
  const findings = [];
  lines.forEach((line, index) => {
    const evidenced =
      line.includes("claim-evidence:") || (lines[index - 1] ?? "").includes("claim-evidence:");
    if (evidenced) return;
    for (const { pattern, reason } of CLAIM_PATTERNS) {
      if (pattern.test(line)) findings.push({ line: index + 1, text: line.trim(), reason });
    }
  });
  return findings;
}

function walk(dir, extensions, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, extensions, out);
    else if (extensions.some((ext) => full.endsWith(ext))) out.push(full);
  }
  return out;
}

/** Public-facing sources: content collections, public pages, components and tool copy. */
export function lintPublicClaims(repoRoot) {
  const web = path.join(repoRoot, "apps/web/src");
  const files = [
    ...walk(path.join(web, "content"), [".md"]),
    ...walk(path.join(web, "pages"), [".astro"]).filter(
      (file) => !/\/pages\/(admin|app|api|dev)\//.test(file),
    ),
    ...walk(path.join(web, "components"), [".astro", ".tsx"]).filter(
      (file) => !/\/components\/(admin|app)\//.test(file) && !file.endsWith(".test.ts"),
    ),
    path.join(web, "lib/tool-pages.ts"),
  ];
  const errors = [];
  for (const file of files) {
    for (const finding of findUnsupportedClaims(readFileSync(file, "utf8"))) {
      errors.push(
        `${path.relative(repoRoot, file)}:${finding.line}: unsupported empirical claim (${finding.reason}): "${finding.text}"`,
      );
    }
  }
  return errors;
}
