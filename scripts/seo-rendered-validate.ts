// Post-build rendered-SEO gate (2026-09-29, Bing Site Scan remediation — see
// docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md). Reads every prerendered HTML page in
// apps/web/dist/client after `pnpm build` and checks the FINAL rendered output, not frontmatter:
//
//   - <title>: non-empty, unique, <= 70 characters (Bing's warning threshold; >65 is reported),
//     no double branding, no truncation artefacts, no keyword stuffing (lib/seo-title.ts)
//   - images: no missing alt attribute; alt="" only on reviewed decorative assets
//     (lib/rendered-html-audit.ts)
//   - JSON-LD parses; Organization/WebSite present; Article headline has no brand suffix and
//     equals the page H1 on guides; BreadcrumbList well-formed
//
// SSR pages (pricing, status, /for/*, research...) aren't in the build output; the e2e spec
// apps/web/tests/e2e/seo-metadata.spec.ts applies the same rules to every URL the served
// /sitemap.xml lists, SSR included. Read-only, no network.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { assessRenderedTitle } from "../apps/web/src/lib/seo-title.ts";
import {
  auditImages,
  auditJsonLd,
  extractH1Text,
  extractJsonLdNodes,
  extractTitle,
} from "../apps/web/src/lib/rendered-html-audit.ts";

const DIST = path.resolve(import.meta.dirname, "../apps/web/dist/client");

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return htmlFiles(full);
    return entry.endsWith(".html") ? [full] : [];
  });
}

let files: string[];
try {
  files = htmlFiles(DIST);
} catch {
  console.error(`seo:rendered:validate: no build output at ${DIST} — run \`pnpm build\` first.`);
  process.exit(1);
}

const errors: string[] = [];
const warnings: string[] = [];
const titles = new Map<string, string>();
let checked = 0;
let decorativeImages = 0;
let informativeImages = 0;

for (const file of files) {
  const html = readFileSync(file, "utf8");
  const route = `/${path.relative(DIST, file).replace(/index\.html$/, "")}`;
  if (/<meta name="robots" content="[^"]*noindex/.test(html)) continue; // 404 etc.
  checked += 1;

  const title = extractTitle(html);
  if (title === null) {
    errors.push(`${route}: no <title>`);
  } else {
    const assessment = assessRenderedTitle(title);
    errors.push(...assessment.errors.map((message) => `${route}: ${message} — "${title}"`));
    warnings.push(...assessment.warnings.map((message) => `${route}: ${message} — "${title}"`));
    const existing = titles.get(title);
    if (existing) errors.push(`${route}: duplicate <title> (also ${existing})`);
    titles.set(title, route);
  }

  const images = auditImages(html);
  errors.push(...images.issues.map((issue) => `${route}: ${issue}`));
  decorativeImages += images.summary.decorative;
  informativeImages += images.summary.informative;

  const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1] ?? null;
  errors.push(...auditJsonLd(html, canonical).map((issue) => `${route}: ${issue}`));

  if (route.startsWith("/guides/") && route !== "/guides/") {
    const article = extractJsonLdNodes(html).find((node) => node["@type"] === "Article");
    const h1 = extractH1Text(html);
    if (!article || article.headline !== h1) {
      errors.push(`${route}: Article headline "${String(article?.headline)}" != H1 "${h1}"`);
    }
  }
}

if (warnings.length > 0) {
  console.warn(`\n${warnings.length} warning(s):`);
  for (const warning of warnings) console.warn(`  - ${warning}`);
}
if (errors.length > 0) {
  console.error(`\n${errors.length} error(s):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
process.stdout.write(
  `seo:rendered:validate: PASSED (${checked} indexable prerendered pages; images: ${decorativeImages} reviewed-decorative, ${informativeImages} informative, 0 missing alt)\n`,
);
