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
//   - og:image resolves to a real file in the build (error on Insights, warning elsewhere)
//   - Insights (2026-09-30): one BlogPosting whose headline, og:title and H1 agree; dates equal the
//     frontmatter and are visible; Organization author; every image file exists; the Sources list
//     matches the frontmatter; max-image-preview:large; breadcrumbs match
//   - Comparisons (/compare/, 2026-10-03): the same article contract with an `Article` node, a
//     visible "Facts verified" date, breadcrumbs "Compare / <competitor>", exactly one canonical
//     and one H1, no snippet/archive restrictions, no rating markup; the hub carries a
//     CollectionPage and the methodology page a WebPage + BreadcrumbList
//
// SSR pages (pricing, status, /for/*, research...) aren't in the build output; the e2e spec
// apps/web/tests/e2e/seo-metadata.spec.ts applies the same rules to every URL the served
// /sitemap.xml lists, SSR included. Read-only, no network.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { assessRenderedTitle } from "../apps/web/src/lib/seo-title.ts";
import {
  auditImages,
  auditJsonLd,
  decodeEntities,
  extractH1Text,
  extractJsonLdNodes,
  extractTitle,
  isArticleNode,
} from "../apps/web/src/lib/rendered-html-audit.ts";

const DIST = path.resolve(import.meta.dirname, "../apps/web/dist/client");
const DESCRIPTION_MIN = 25;
const DESCRIPTION_MAX = 160;
const INSIGHTS_CONTENT = path.resolve(import.meta.dirname, "../apps/web/src/content/insights");
const COMPARISONS_CONTENT = path.resolve(
  import.meta.dirname,
  "../apps/web/src/content/comparisons",
);

type ComparisonFrontmatter = {
  title: string;
  competitor: string;
  publishedDate: string;
  updatedDate?: string;
  factsVerifiedDate: string;
  draft?: boolean;
  sources: { url: string }[];
};

type InsightFrontmatter = {
  title: string;
  publishedDate: string;
  updatedDate?: string;
  sources: { url: string }[];
};

function loadInsightFrontmatter(): Map<string, InsightFrontmatter> {
  const map = new Map<string, InsightFrontmatter>();
  for (const file of readdirSync(INSIGHTS_CONTENT).filter((name) => name.endsWith(".md"))) {
    const raw = readFileSync(path.join(INSIGHTS_CONTENT, file), "utf8");
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(raw)?.[1] ?? "";
    map.set(file.slice(0, -3), parseYaml(frontmatter) as InsightFrontmatter);
  }
  return map;
}

function loadComparisonFrontmatter(): Map<string, ComparisonFrontmatter> {
  const map = new Map<string, ComparisonFrontmatter>();
  for (const file of readdirSync(COMPARISONS_CONTENT).filter((name) => name.endsWith(".md"))) {
    const raw = readFileSync(path.join(COMPARISONS_CONTENT, file), "utf8");
    const frontmatter = parseYaml(/^---\n([\s\S]*?)\n---\n/.exec(raw)?.[1] ?? "");
    if (!(frontmatter as ComparisonFrontmatter).draft) {
      map.set(file.slice(0, -3), frontmatter as ComparisonFrontmatter);
    }
  }
  return map;
}

/** Page-level rules every /compare/ page shares: one canonical, one H1, nothing restricting snippets. */
function checkComparePage(route: string, html: string, errors: string[]): void {
  if ((html.match(/<link rel="canonical"/g) ?? []).length !== 1) {
    errors.push(`${route}: expected exactly one canonical link`);
  }
  if ((html.match(/<h1[\s>]/g) ?? []).length !== 1)
    errors.push(`${route}: expected exactly one <h1>`);
  const robots = metaContent(html, "name", "robots") ?? "";
  if (/noindex|nofollow|noarchive|nocache|nosnippet/i.test(robots)) {
    errors.push(`${route}: robots meta "${robots}" restricts indexing or snippets`);
  }
  if (/data-nosnippet/.test(html)) errors.push(`${route}: data-nosnippet on comparison content`);
  if (/AggregateRating|"Review"|ReviewRating|FAQPage/.test(html)) {
    errors.push(`${route}: rating, review or FAQ markup is not allowed on comparisons`);
  }
}

function checkComparisonArticle(
  route: string,
  html: string,
  frontmatter: ComparisonFrontmatter,
  errors: string[],
): void {
  checkComparePage(route, html, errors);
  const nodes = extractJsonLdNodes(html);
  const articles = nodes.filter(isArticleNode);
  const article = articles.find((node) => node["@type"] === "Article");
  const h1 = extractH1Text(html);
  if (articles.length !== 1 || !article) {
    errors.push(`${route}: expected exactly one Article node`);
    return;
  }
  const ogTitle = metaContent(html, "property", "og:title");
  if (article.headline !== h1 || h1 !== frontmatter.title) {
    errors.push(`${route}: Article headline, H1 and frontmatter title disagree`);
  }
  if (ogTitle === null || decodeEntities(ogTitle) !== h1) errors.push(`${route}: og:title != H1`);
  if (article.datePublished !== frontmatter.publishedDate) {
    errors.push(`${route}: datePublished != publishedDate`);
  }
  if (article.dateModified !== (frontmatter.updatedDate ?? frontmatter.publishedDate)) {
    errors.push(`${route}: dateModified != updatedDate ?? publishedDate`);
  }
  const author = article.author as { "@type"?: string; name?: string } | undefined;
  if (author?.["@type"] !== "Organization" || author.name !== "CrawlPact") {
    errors.push(`${route}: author must be the Organization "CrawlPact"`);
  }
  const images = Array.isArray(article.image) ? (article.image as string[]) : [];
  if (images.length !== 3)
    errors.push(`${route}: Article.image should list the 16x9, 4x3 and 1x1 cards`);
  for (const image of images) {
    if (!existsSync(distFileFor(image)))
      errors.push(`${route}: Article.image "${image}" is not in the build`);
  }
  if (!html.includes(`<time datetime="${frontmatter.publishedDate}"`)) {
    errors.push(`${route}: no visible publication date`);
  }
  if (!new RegExp(`Facts verified <time datetime="${frontmatter.factsVerifiedDate}"`).test(html)) {
    errors.push(`${route}: no visible "Facts verified" date matching factsVerifiedDate`);
  }
  if (!/Evidence-based comparison of documented capabilities/.test(html)) {
    errors.push(`${route}: missing the documented-capabilities disclosure`);
  }
  if (metaContent(html, "name", "robots") !== "max-image-preview:large") {
    errors.push(`${route}: expected <meta name="robots" content="max-image-preview:large">`);
  }
  const sourcesSection = /<section[^>]*aria-labelledby="sources"[^>]*>([\s\S]*?)<\/section>/.exec(
    html,
  )?.[1];
  const rendered = [
    ...(sourcesSection ?? "").matchAll(
      /<a href="([^"]*)" data-compare-event="comparison_source_clicked"/g,
    ),
  ].map((m) => decodeEntities(m[1]!));
  if (rendered.join("\n") !== frontmatter.sources.map((source) => source.url).join("\n")) {
    errors.push(`${route}: rendered sources do not match the frontmatter sources`);
  }
  const crumbs = nodes.find((node) => node["@type"] === "BreadcrumbList")?.itemListElement as
    { name?: string }[] | undefined;
  if (crumbs?.map((crumb) => crumb.name).join(" / ") !== `Compare / ${frontmatter.competitor}`) {
    errors.push(`${route}: BreadcrumbList is not "Compare / ${frontmatter.competitor}"`);
  }
  const visibleCrumb =
    /<nav[^>]*aria-label="Breadcrumb"[^>]*>[\s\S]*?aria-current="page"[^>]*>([^<]+)</
      .exec(html)?.[1]
      ?.trim();
  if (visibleCrumb === undefined || decodeEntities(visibleCrumb) !== frontmatter.competitor) {
    errors.push(`${route}: visible breadcrumb does not end in "${frontmatter.competitor}"`);
  }
  if (!html.includes('href="/compare/"') || !html.includes('href="/compare/methodology/"')) {
    errors.push(`${route}: must link to /compare/ and /compare/methodology/`);
  }
  if (!html.includes('href="/audit/"')) errors.push(`${route}: missing the audit call to action`);
}

function metaContent(html: string, attribute: string, value: string): string | null {
  const pattern = new RegExp(`<meta ${attribute}="${value}" content="([^"]*)"`);
  return pattern.exec(html)?.[1] ?? null;
}

/** Maps an absolute or root-relative asset URL to its file in the build output. */
function distFileFor(url: string): string {
  return path.join(DIST, decodeURIComponent(new URL(url, "https://crawlpact.com").pathname));
}

function checkInsightArticle(
  route: string,
  html: string,
  frontmatter: InsightFrontmatter,
  errors: string[],
): void {
  const nodes = extractJsonLdNodes(html);
  const articles = nodes.filter(isArticleNode);
  const post = articles.find((node) => node["@type"] === "BlogPosting");
  const h1 = extractH1Text(html);
  const ogTitle = metaContent(html, "property", "og:title");
  if (articles.length !== 1 || !post) {
    errors.push(
      `${route}: expected exactly one BlogPosting node, found ${articles.map((n) => n["@type"]).join(", ") || "none"}`,
    );
    return;
  }
  if (post.headline !== h1)
    errors.push(`${route}: BlogPosting headline "${String(post.headline)}" != H1 "${h1}"`);
  if (h1 !== frontmatter.title) errors.push(`${route}: H1 "${h1}" != frontmatter title`);
  if (ogTitle === null || decodeEntities(ogTitle) !== h1)
    errors.push(`${route}: og:title "${ogTitle}" != H1 "${h1}"`);
  if (post.datePublished !== frontmatter.publishedDate) {
    errors.push(
      `${route}: datePublished "${String(post.datePublished)}" != publishedDate "${frontmatter.publishedDate}"`,
    );
  }
  const expectedModified = frontmatter.updatedDate ?? frontmatter.publishedDate;
  if (post.dateModified !== expectedModified) {
    errors.push(`${route}: dateModified "${String(post.dateModified)}" != "${expectedModified}"`);
  }
  const author = post.author as { "@type"?: string; name?: string } | undefined;
  if (author?.["@type"] !== "Organization" || author.name !== "CrawlPact") {
    errors.push(`${route}: author must be the Organization "CrawlPact" (no invented people)`);
  }
  const images = Array.isArray(post.image) ? (post.image as string[]) : [];
  if (images.length !== 3)
    errors.push(`${route}: BlogPosting.image should list the 16x9, 4x3 and 1x1 cards`);
  for (const image of images) {
    if (!existsSync(distFileFor(image)))
      errors.push(`${route}: BlogPosting.image "${image}" is not in the build`);
  }
  if (!html.includes(`<time datetime="${frontmatter.publishedDate}"`)) {
    errors.push(
      `${route}: no visible <time datetime="${frontmatter.publishedDate}"> publication date`,
    );
  }
  if (!/By CrawlPact/.test(html)) errors.push(`${route}: no visible "By CrawlPact" attribution`);
  if (metaContent(html, "name", "robots") !== "max-image-preview:large") {
    errors.push(`${route}: expected <meta name="robots" content="max-image-preview:large">`);
  }
  const sourcesSection = /<section[^>]*aria-labelledby="sources"[^>]*>([\s\S]*?)<\/section>/.exec(
    html,
  )?.[1];
  if (!sourcesSection) {
    errors.push(`${route}: no rendered Sources section`);
  } else {
    const rendered = [...sourcesSection.matchAll(/<a href="([^"]*)"/g)].map((m) =>
      decodeEntities(m[1]!),
    );
    const expected = frontmatter.sources.map((source) => source.url);
    if (rendered.join("\n") !== expected.join("\n")) {
      errors.push(`${route}: rendered Sources list does not match the frontmatter sources`);
    }
  }
  const crumbs = nodes.find((node) => node["@type"] === "BreadcrumbList")?.itemListElement as
    { name?: string }[] | undefined;
  if (crumbs?.map((crumb) => crumb.name).join(" / ") !== `Insights / ${frontmatter.title}`) {
    errors.push(`${route}: BreadcrumbList is not "Insights / <title>"`);
  }
  const visibleCrumb =
    /<nav[^>]*aria-label="Breadcrumb"[^>]*>[\s\S]*?aria-current="page"[^>]*>([^<]+)</
      .exec(html)?.[1]
      ?.trim();
  if (visibleCrumb === undefined || decodeEntities(visibleCrumb) !== frontmatter.title) {
    errors.push(`${route}: visible breadcrumb does not end in the article title`);
  }
}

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
const insightFrontmatter = loadInsightFrontmatter();
const comparisonFrontmatter = loadComparisonFrontmatter();
const comparisonRoutesSeen = new Set<string>();
const insightRoutesSeen = new Set<string>();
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

  // Meta description length: Bing Webmaster Tools flags descriptions outside 25–160 characters
  // (Insights, 2026-09-30). Promoted from a warning to an error on every prerendered page on
  // 2026-10-01, once all of them were rewritten into range (RISK-045).
  const description = metaContent(html, "name", "description");
  if (description !== null) {
    const length = [...decodeEntities(description)].length;
    if (length < DESCRIPTION_MIN || length > DESCRIPTION_MAX) {
      errors.push(
        `${route}: meta description is ${length} characters (Bing flags outside ${DESCRIPTION_MIN}–${DESCRIPTION_MAX})`,
      );
    }
  }

  // A referenced social image that is not in the build is a 404 in production: an error on every
  // page since 2026-10-01 (RISK-042 closed — /og/platforms.png and /og/for.png now exist).
  const ogImage = metaContent(html, "property", "og:image");
  if (ogImage && !existsSync(distFileFor(ogImage))) {
    errors.push(`${route}: og:image "${new URL(ogImage).pathname}" does not exist in the build`);
  }

  if (route.startsWith("/insights/") && route !== "/insights/") {
    const slug = route.split("/")[2]!;
    const frontmatter = insightFrontmatter.get(slug);
    if (!frontmatter) errors.push(`${route}: rendered page has no matching Insight source file`);
    else checkInsightArticle(route, html, frontmatter, errors);
    insightRoutesSeen.add(slug);
  }

  if (route === "/compare/") {
    checkComparePage(route, html, errors);
    if (!extractJsonLdNodes(html).some((node) => node["@type"] === "CollectionPage")) {
      errors.push(`${route}: no CollectionPage node`);
    }
    for (const slug of comparisonFrontmatter.keys()) {
      if (!html.includes(`href="/compare/${slug}/"`))
        errors.push(`${route}: does not link to ${slug}`);
    }
  } else if (route === "/compare/methodology/") {
    checkComparePage(route, html, errors);
    const types = extractJsonLdNodes(html).map((node) => node["@type"]);
    if (!types.includes("WebPage") || !types.includes("BreadcrumbList")) {
      errors.push(`${route}: expected WebPage and BreadcrumbList nodes`);
    }
  } else if (route.startsWith("/compare/")) {
    const slug = route.split("/")[2]!;
    const frontmatter = comparisonFrontmatter.get(slug);
    if (!frontmatter) errors.push(`${route}: rendered page has no matching comparison source file`);
    else checkComparisonArticle(route, html, frontmatter, errors);
    comparisonRoutesSeen.add(slug);
  }

  if (route.startsWith("/guides/") && route !== "/guides/") {
    const article = extractJsonLdNodes(html).find((node) => node["@type"] === "Article");
    const h1 = extractH1Text(html);
    if (!article || article.headline !== h1) {
      errors.push(`${route}: Article headline "${String(article?.headline)}" != H1 "${h1}"`);
    }
  }
}

for (const slug of insightFrontmatter.keys()) {
  if (!insightRoutesSeen.has(slug))
    errors.push(`/insights/${slug}/: Insight source has no prerendered page`);
}

for (const slug of comparisonFrontmatter.keys()) {
  if (!comparisonRoutesSeen.has(slug))
    errors.push(`/compare/${slug}/: comparison source has no prerendered page`);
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
