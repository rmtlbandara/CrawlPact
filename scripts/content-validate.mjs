#!/usr/bin/env node
// Content-collection quality gate (Phase 7; Insights added 2026-09-30). Read-only, no network
// access — checks the verticals/platforms/insights Markdown content collections (and their cross-references into
// guides/crawlers) for the requirements recorded in docs/content/VERTICAL_PAGE_CONTENT_STANDARD.md
// and docs/content/PLATFORM_GUIDE_CONTENT_STANDARD.md. Astro's own zod schema
// (apps/web/src/content.config.ts) already enforces field presence/types at build time; this
// script catches the content-quality rules zod cannot express (duplicate metadata, broken internal
// references, prohibited hand-maintained sections, missing mandatory body sections, staleness).

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { validateComparisons } from "./lib/compare-validate.mjs";
import { lintPublicClaims } from "./lib/claim-lint.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const CONTENT_ROOT = path.join(REPO_ROOT, "apps/web/src/content");

const TODAY = new Date().toISOString().slice(0, 10);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function loadCollection(name) {
  const dir = path.join(CONTENT_ROOT, name);
  const entries = [];
  for (const filename of readdirSync(dir)) {
    if (!filename.endsWith(".md")) continue;
    const id = filename.slice(0, -3);
    const raw = readFileSync(path.join(dir, filename), "utf8");
    const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
    if (!match) {
      throw new Error(`${name}/${filename}: missing or malformed frontmatter block`);
    }
    const data = parseYaml(match[1]);
    const body = match[2];
    entries.push({ id, file: `apps/web/src/content/${name}/${filename}`, data, body });
  }
  return entries;
}

// CrawlPact Insights (Phase 1, 2026-09-30) — docs/content/INSIGHTS_CONTENT_STANDARD.md. Rules zod
// (content.config.ts) cannot express: date ordering and freshness, slug shape, related-slug and
// internal-link existence, source primacy, no hand-written sources section, host hygiene for
// internal links, and the presence of every generated diagram-card file.
const INSIGHT_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const INSIGHT_SOURCE_REVIEW_DAYS = 90;
const INSIGHT_DESCRIPTION_MIN = 25;
const INSIGHT_DESCRIPTION_MAX = 160;
const INSIGHT_IMAGE_SUFFIXES = [".png", "-16x9.webp", "-16x9-640.webp", "-4x3.webp", "-1x1.webp"];
// An Insight whose headline names one of these entities must cite that entity's own documentation
// as an `official` source (EDITORIAL_SOURCE_AND_CONTENT_POLICY.md: first-party sources first).
const INSIGHT_PRIMARY_AUTHORITIES = [
  { pattern: /\bGoogle\b/i, hosts: ["google.com"], label: "Google" },
  {
    pattern: /\bBing\b|\bMicrosoft\b|\bCopilot\b/i,
    hosts: ["bing.com", "microsoft.com"],
    label: "Microsoft/Bing",
  },
  { pattern: /\bIndexNow\b/i, hosts: ["indexnow.org"], label: "IndexNow" },
];

function hostMatches(url, hosts) {
  try {
    const host = new URL(url).hostname;
    return hosts.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  } catch {
    return false;
  }
}

function validateInsights({ insights, ids, errors, warnings, checkDate, checkRelated }) {
  const imageDir = path.join(REPO_ROOT, "apps/web/public/og/insights");

  for (const entry of insights) {
    const { data } = entry;

    // Bing Webmaster Tools flags meta descriptions outside 25–160 characters (found by Bing Live URL
    // inspection, 2026-09-30); Insights keep theirs inside that range.
    const descriptionLength = [...(data.description ?? "")].length;
    if (
      descriptionLength < INSIGHT_DESCRIPTION_MIN ||
      descriptionLength > INSIGHT_DESCRIPTION_MAX
    ) {
      errors.push(
        `${entry.file}: description is ${descriptionLength} characters — keep it within ${INSIGHT_DESCRIPTION_MIN}–${INSIGHT_DESCRIPTION_MAX}`,
      );
    }

    if (!INSIGHT_SLUG_PATTERN.test(entry.id)) {
      errors.push(
        `${entry.file}: slug "${entry.id}" must be lowercase words joined by single hyphens`,
      );
    }

    for (const field of ["publishedDate", "sourceVerifiedDate"]) {
      if (typeof data[field] !== "string") errors.push(`${entry.file}: ${field} is required`);
    }
    checkDate(entry, "publishedDate");
    checkDate(entry, "updatedDate");
    checkDate(entry, "sourceVerifiedDate");
    const valid = (value) => typeof value === "string" && DATE_PATTERN.test(value);
    if (
      valid(data.updatedDate) &&
      valid(data.publishedDate) &&
      data.updatedDate < data.publishedDate
    ) {
      errors.push(`${entry.file}: updatedDate is before publishedDate`);
    }
    if (
      valid(data.sourceVerifiedDate) &&
      valid(data.publishedDate) &&
      data.sourceVerifiedDate < data.publishedDate
    ) {
      errors.push(
        `${entry.file}: sourceVerifiedDate is before publishedDate (sources must be verified before publication)`,
      );
    }
    if (valid(data.sourceVerifiedDate)) {
      const ageDays = (Date.parse(TODAY) - Date.parse(data.sourceVerifiedDate)) / 86_400_000;
      if (ageDays > INSIGHT_SOURCE_REVIEW_DAYS) {
        warnings.push(
          `${entry.file}: sourceVerifiedDate is ${Math.round(ageDays)} days old (${INSIGHT_SOURCE_REVIEW_DAYS}-day review cadence) — re-read every source`,
        );
      }
    }

    // Sources: present, https, unique, and led by primary evidence.
    const sources = Array.isArray(data.sources) ? data.sources : [];
    if (sources.length === 0) errors.push(`${entry.file}: sources is empty`);
    const seenUrls = new Set();
    for (const source of sources) {
      if (!/^https:\/\//.test(source.url ?? "")) {
        errors.push(`${entry.file}: source url "${source.url}" is not https`);
      }
      try {
        new URL(source.url);
      } catch {
        errors.push(`${entry.file}: source url "${source.url}" is not a valid URL`);
      }
      if (seenUrls.has(source.url))
        errors.push(`${entry.file}: source url "${source.url}" is listed twice`);
      seenUrls.add(source.url);
      if (!source.title || !source.publisher) {
        errors.push(`${entry.file}: every source needs a title and a publisher`);
      }
    }
    if (!sources.some((source) => ["official", "first-party"].includes(source.sourceType))) {
      errors.push(
        `${entry.file}: no official or first-party source — supporting references cannot be the primary authority`,
      );
    }
    for (const authority of INSIGHT_PRIMARY_AUTHORITIES) {
      if (!authority.pattern.test(data.title ?? "")) continue;
      const cited = sources.some(
        (source) => source.sourceType === "official" && hostMatches(source.url, authority.hosts),
      );
      if (!cited) {
        errors.push(
          `${entry.file}: the headline names ${authority.label} but no official ${authority.label} source (${authority.hosts.join(", ")}) is cited`,
        );
      }
    }
    if (/^##\s+(Sources|References|Primary sources)\b/im.test(entry.body)) {
      errors.push(
        `${entry.file}: hand-written sources section — the Sources list is rendered from the \`sources\` frontmatter by insights/[slug].astro`,
      );
    }

    // Curated relations must exist, and an Insight must not relate to itself.
    checkRelated(entry, "relatedInsightSlugs", ids.insightIds, "insight");
    checkRelated(entry, "relatedGuideSlugs", ids.guideIds, "guide");
    checkRelated(entry, "relatedCrawlerSlugs", ids.crawlerIds, "crawler");
    checkRelated(entry, "relatedPlatformSlugs", ids.platformIds, "platform");
    if ((data.relatedInsightSlugs ?? []).includes(entry.id)) {
      errors.push(`${entry.file}: relatedInsightSlugs lists the article itself`);
    }

    // Internal body links: collection targets must exist; never Preview, the app host, localhost,
    // an absolute crawlpact.com URL (use a root-relative path), or tracking parameters.
    const collectionIds = {
      insights: ids.insightIds,
      guides: ids.guideIds,
      crawlers: ids.crawlerIds,
      platforms: ids.platformIds,
    };
    for (const match of entry.body.matchAll(/\]\(([^)\s]+)\)/g)) {
      const href = match[1];
      const collectionLink = /^\/(insights|guides|crawlers|platforms)\/([a-z0-9-]+)\//.exec(href);
      if (collectionLink && !collectionIds[collectionLink[1]].has(collectionLink[2])) {
        errors.push(`${entry.file}: body links to "${href}", which does not exist`);
      }
      if (/(preview\.crawlpact\.com|app\.crawlpact\.com|localhost|127\.0\.0\.1)/i.test(href)) {
        errors.push(`${entry.file}: body links to a non-public host ("${href}")`);
      }
      if (/^https?:\/\/(www\.)?crawlpact\.com\//i.test(href)) {
        errors.push(`${entry.file}: internal link "${href}" should be root-relative`);
      }
      if (href.startsWith("/") && /[?&]utm_/i.test(href)) {
        errors.push(`${entry.file}: internal link "${href}" carries tracking parameters`);
      }
    }

    // Every generated diagram-card file (scripts/generate-insight-images.mjs) must exist.
    for (const suffix of INSIGHT_IMAGE_SUFFIXES) {
      const file = path.join(imageDir, `${entry.id}${suffix}`);
      if (!existsSync(file)) {
        errors.push(
          `${entry.file}: missing image apps/web/public/og/insights/${entry.id}${suffix} — run node scripts/generate-insight-images.mjs ${entry.id}`,
        );
      }
    }
  }
}

function main() {
  const errors = [];
  const warnings = [];

  const verticals = loadCollection("verticals");
  const platforms = loadCollection("platforms");
  const guides = loadCollection("guides");
  const crawlers = loadCollection("crawlers");
  const insights = loadCollection("insights");
  // CrawlPact /compare/ (2026-10-03) — rules in scripts/lib/compare-validate.mjs.
  const comparisons = loadCollection("comparisons");

  const guideIds = new Set(guides.map((g) => g.id));
  const crawlerIds = new Set(crawlers.map((c) => c.id));
  const platformIds = new Set(platforms.map((p) => p.id));
  const verticalIds = new Set(verticals.map((v) => v.id));
  const insightIds = new Set(insights.map((i) => i.id));

  // Duplicate slugs within a collection (readdirSync already guarantees unique filenames on a
  // case-sensitive filesystem, but guard against case-only collisions, which would 404 on some
  // deploy targets while looking fine locally).
  for (const [name, entries] of [
    ["verticals", verticals],
    ["platforms", platforms],
    ["insights", insights],
  ]) {
    const seen = new Map();
    for (const entry of entries) {
      const lower = entry.id.toLowerCase();
      if (seen.has(lower)) {
        errors.push(`${name}: case-colliding slugs "${seen.get(lower)}" and "${entry.id}"`);
      }
      seen.set(lower, entry.id);
    }
  }

  // Title/description uniqueness across every Phase 7 page plus every existing guide/crawler page
  // (catches duplication before it ever reaches the live sitemap check in seo-metadata.spec.ts).
  const titles = new Map();
  const descriptions = new Map();
  for (const entry of [...verticals, ...platforms, ...guides, ...insights, ...comparisons]) {
    const title = entry.data.title;
    const description = entry.data.description;
    if (titles.has(title)) {
      errors.push(`${entry.file}: title duplicates ${titles.get(title)} ("${title}")`);
    } else {
      titles.set(title, entry.file);
    }
    if (descriptions.has(description)) {
      errors.push(`${entry.file}: description duplicates ${descriptions.get(description)}`);
    } else {
      descriptions.set(description, entry.file);
    }
  }

  function checkDate(entry, field, { requirePast = true } = {}) {
    const value = entry.data[field];
    if (value === undefined) return;
    if (!DATE_PATTERN.test(value)) {
      errors.push(`${entry.file}: ${field} "${value}" is not an ISO YYYY-MM-DD date`);
      return;
    }
    if (requirePast && value > TODAY) {
      errors.push(`${entry.file}: ${field} "${value}" is in the future`);
    }
  }

  function checkRelated(entry, field, validIds, label) {
    const slugs = entry.data[field];
    if (!slugs) return;
    for (const slug of slugs) {
      if (!validIds.has(slug)) {
        errors.push(`${entry.file}: ${field} references unknown ${label} "${slug}"`);
      }
    }
  }

  for (const entry of verticals) {
    checkDate(entry, "publishedDate");
    checkDate(entry, "updatedDate");
    if (
      entry.data.updatedDate &&
      DATE_PATTERN.test(entry.data.updatedDate) &&
      DATE_PATTERN.test(entry.data.publishedDate) &&
      entry.data.updatedDate < entry.data.publishedDate
    ) {
      errors.push(`${entry.file}: updatedDate is before publishedDate`);
    }
    checkRelated(entry, "relatedPlatformSlugs", platformIds, "platform");
    checkRelated(entry, "relatedGuideSlugs", guideIds, "guide");
    checkRelated(entry, "relatedCrawlerSlugs", crawlerIds, "crawler");

    // Pricing must always come from the live getPlanCatalog() call in for/[slug].astro, never a
    // hard-coded figure that can drift from the real Paddle catalog (docs/content/
    // VERTICAL_PAGE_CONTENT_STANDARD.md rule 6). A literal "$<digit>" in the body or in the
    // structured landing-page frontmatter is exactly the regression this content type is most at
    // risk of.
    if (/\$\d/.test(entry.body) || /\$\d/.test(JSON.stringify(entry.data))) {
      errors.push(
        `${entry.file}: contains a literal "$<number>" — pricing must only render from live getPlanCatalog() data, never hard-coded content`,
      );
    }

    // Every vertical page must state what it does not do/include (content standard requirement).
    // Since the 2026-10-04 landing-page redesign this is the structured `boundary.doesNot` list,
    // rendered as the page's proof-boundary section.
    if ((entry.data.boundary?.doesNot?.length ?? 0) < 2) {
      errors.push(
        `${entry.file}: boundary.doesNot must list at least two things CrawlPact does not do (required by docs/content/VERTICAL_PAGE_CONTENT_STANDARD.md)`,
      );
    }

    // The structured sections the landing page renders (content.config.ts enforces their shape
    // at build time; checked here too so the failure names the file before a build).
    for (const field of ["planFit", "alternativePlan", "risks", "workflow", "faqs"]) {
      if (entry.data[field] === undefined) {
        errors.push(`${entry.file}: missing required landing-page field "${field}"`);
      }
    }
    if (entry.data.alternativePlan?.plan === entry.data.recommendedPlan) {
      errors.push(`${entry.file}: alternativePlan.plan must differ from recommendedPlan`);
    }
  }

  for (const entry of platforms) {
    checkDate(entry, "publishedDate");
    checkDate(entry, "updatedDate");
    checkDate(entry, "platformDocsVerifiedDate");
    if (
      entry.data.updatedDate &&
      DATE_PATTERN.test(entry.data.updatedDate) &&
      DATE_PATTERN.test(entry.data.publishedDate) &&
      entry.data.updatedDate < entry.data.publishedDate
    ) {
      errors.push(`${entry.file}: updatedDate is before publishedDate`);
    }
    checkRelated(entry, "relatedPlatformSlugs", platformIds, "platform");
    checkRelated(entry, "relatedGuideSlugs", guideIds, "guide");
    checkRelated(entry, "relatedCrawlerSlugs", crawlerIds, "crawler");

    const sources = entry.data.officialSources ?? [];
    if (sources.length === 0) {
      errors.push(`${entry.file}: officialSources is empty — every claim must trace to a source`);
    }
    for (const source of sources) {
      if (!/^https:\/\//.test(source.url)) {
        errors.push(`${entry.file}: officialSources url "${source.url}" is not https`);
      }
    }

    // Mandatory, never-omitted section (content standard rule 12).
    if (!/^##\s+Platform-specific limitations\s*$/im.test(entry.body)) {
      errors.push(
        `${entry.file}: missing the mandatory "## Platform-specific limitations" section`,
      );
    }

    // Regression guard: "Official references" must be template-generated from officialSources in
    // platforms/[slug].astro, never a hand-authored section in the Markdown body (this exact
    // mistake was made and reverted during Phase 7 authoring — see the phase completion report).
    if (/^##\s+Official references\s*$/im.test(entry.body)) {
      errors.push(
        `${entry.file}: contains a hand-written "## Official references" section — this must only be rendered from the officialSources frontmatter by platforms/[slug].astro`,
      );
    }

    // platformDocsVerifiedDate staleness relative to the 90-day review cadence
    // (docs/seo/CONTENT_FRESHNESS_AND_REVIEW_POLICY.md) — warning only, not a publish blocker.
    if (DATE_PATTERN.test(entry.data.platformDocsVerifiedDate)) {
      const verifiedMs = Date.parse(entry.data.platformDocsVerifiedDate);
      const ageDays = (Date.parse(TODAY) - verifiedMs) / 86_400_000;
      if (ageDays > 90) {
        warnings.push(
          `${entry.file}: platformDocsVerifiedDate is ${Math.round(ageDays)} days old (90-day review cadence) — due for recheck`,
        );
      }
    }
  }

  // Generic placeholder/filler text that has no legitimate reason to appear in published content.
  const PLACEHOLDER_PATTERNS = [
    /lorem ipsum/i,
    /\bTODO\b/,
    /\bTBD\b/,
    /\[Platform Name\]/i,
    /\[Audience\]/i,
    /example@example\.com/i,
  ];
  for (const entry of [...verticals, ...platforms, ...insights]) {
    for (const pattern of PLACEHOLDER_PATTERNS) {
      if (pattern.test(entry.body)) {
        errors.push(`${entry.file}: contains placeholder text (matches ${pattern})`);
      }
    }
  }

  // Thin-template-similarity warning: within a collection, two entries whose bodies share an
  // unusually high proportion of distinct words are worth a human look — not a hard failure,
  // since technical platform guides legitimately reuse a lot of shared vocabulary
  // ("robots.txt", "CrawlPact", "public response"), but a near-total overlap suggests a
  // find-and-replace template rather than genuinely distinct content.
  function wordSet(body) {
    return new Set(
      body
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 4),
    );
  }
  for (const [name, entries] of [
    ["verticals", verticals],
    ["platforms", platforms],
    ["insights", insights],
  ]) {
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = wordSet(entries[i].body);
        const b = wordSet(entries[j].body);
        const intersection = [...a].filter((w) => b.has(w)).length;
        const union = new Set([...a, ...b]).size;
        const similarity = union === 0 ? 0 : intersection / union;
        if (similarity > 0.6) {
          warnings.push(
            `${name}: "${entries[i].id}" and "${entries[j].id}" share ${Math.round(similarity * 100)}% distinct-word overlap — verify they are genuinely distinct content, not a template`,
          );
        }
      }
    }
  }

  // Every vertical/platform must be reachable from at least one other content entry or the static
  // nav/footer/homepage (checked structurally: relatedPlatformSlugs/relatedGuideSlugs are optional
  // per-entry, but each platform should be linked from at least one vertical and vice versa, per
  // docs/seo/INTERNAL_LINK_ARCHITECTURE.md's "no orphaned page" rule).
  const linkedPlatforms = new Set(verticals.flatMap((v) => v.data.relatedPlatformSlugs ?? []));
  for (const platform of platforms) {
    if (!linkedPlatforms.has(platform.id)) {
      warnings.push(
        `platforms/${platform.id}.md: not referenced by relatedPlatformSlugs on any vertical page — check it isn't orphaned outside the hub`,
      );
    }
  }
  const linkedVerticals = new Set(
    verticals.filter((v) => (v.data.relatedPlatformSlugs?.length ?? 0) > 0).map((v) => v.id),
  );
  if (linkedVerticals.size === 0 && verticals.length > 0) {
    warnings.push("verticals: no vertical page links to any platform guide");
  }
  void verticalIds; // reserved for future cross-collection checks

  // Phase 22: found live — the Phase 20 canonical-URL sweep (trailing slash for every indexable
  // page except "/") covered .astro files only, missing every content-collection Markdown body
  // entirely. 49 files across crawlers/guides/platforms/verticals had at least one internal link
  // pointing at the pre-Phase-20 bare form (e.g. "](/limitations)" instead of "](/limitations/)")
  // — harmless today only because public/_redirects 301s the bare form, but exactly the
  // noncanonical-internal-link regression Phase 20 explicitly prohibits reintroducing. Bare
  // top-level routes (matching PRERENDERED_ROUTES/SSR_INDEXABLE_ROUTES in
  // apps/web/src/lib/route-registry.ts) and any /crawlers/, /guides/, /platforms/ collection link
  // must always carry the trailing slash in a content body.
  const CANONICAL_BARE_PAGES = [
    "about",
    "contact",
    "audit",
    "sample-report",
    "crawlers",
    "tools",
    "tools/ai-crawler-checker",
    "tools/robots-txt-ai-validator",
    "tools/rsl-validator",
    "tools/llms-txt-validator",
    "tools/content-signals-checker",
    "tools/policy-scenario-lab",
    "guides",
    "platforms",
    "insights",
    "compare",
    "compare/methodology",
    "methodology",
    "scoring",
    "observatory/methodology",
    "security",
    "privacy",
    "terms",
    "acceptable-use",
    "limitations",
    "pricing",
    "status",
    "changelog",
    "scanner",
    "observatory",
    "observatory/registry",
    "monitoring",
    "for",
    "research",
  ];
  const barePagePattern = new RegExp(
    `\\]\\(/(?:${CANONICAL_BARE_PAGES.map((p) => p.replace(/\//g, "\\/")).join("|")})\\)`,
  );
  const bareCollectionPattern =
    /\]\(\/(?:crawlers|guides|platforms|insights|compare)\/[a-z0-9-]+\)/;
  for (const entry of [
    ...verticals,
    ...platforms,
    ...guides,
    ...crawlers,
    ...insights,
    ...comparisons,
  ]) {
    if (barePagePattern.test(entry.body)) {
      errors.push(
        `${entry.file}: contains a body link to a canonical page missing its trailing slash (e.g. "](/limitations)" instead of "](/limitations/)")`,
      );
    }
    if (bareCollectionPattern.test(entry.body)) {
      errors.push(
        `${entry.file}: contains a body link to a crawler/guide/platform/insight page missing its trailing slash`,
      );
    }
  }

  validateInsights({
    insights,
    ids: { insightIds, guideIds, crawlerIds, platformIds },
    errors,
    warnings,
    checkDate,
    checkRelated,
  });

  // Every canonical internal path that exists — static routes plus every collection page.
  const knownPaths = new Set([
    "/",
    ...CANONICAL_BARE_PAGES.map((page) => `/${page}/`),
    ...[...guideIds].map((id) => `/guides/${id}/`),
    ...[...crawlerIds].map((id) => `/crawlers/${id}/`),
    ...[...platformIds].map((id) => `/platforms/${id}/`),
    ...[...verticalIds].map((id) => `/for/${id}/`),
    ...[...insightIds].map((id) => `/insights/${id}/`),
    ...comparisons.map((entry) => `/compare/${entry.id}/`),
  ]);
  const intentRegistry = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "apps/web/src/config/search-intent-registry.json"), "utf8"),
  );
  for (const { intent, owner } of intentRegistry.protectedIntents) {
    if (!knownPaths.has(owner)) {
      errors.push(`search-intent-registry.json: "${intent}" is owned by unknown page ${owner}`);
    }
  }
  const compareResult = validateComparisons({
    entries: comparisons,
    ctx: {
      today: TODAY,
      knownPaths,
      collectionIds: {
        guides: guideIds,
        insights: insightIds,
        platforms: platformIds,
        crawlers: crawlerIds,
      },
      protectedIntents: intentRegistry.protectedIntents,
      imageExists: (id, suffix) =>
        existsSync(path.join(REPO_ROOT, `apps/web/public/og/compare/crawlpact-vs-${id}${suffix}`)),
    },
  });
  errors.push(...compareResult.errors);
  warnings.push(...compareResult.warnings);

  // CP-05 (2026-10-15): no unsupported empirical claims in public content.
  errors.push(...lintPublicClaims(REPO_ROOT));

  if (warnings.length > 0) {
    console.warn(`\n${warnings.length} warning(s):`);
    for (const w of warnings) console.warn(`  - ${w}`);
  }
  if (errors.length > 0) {
    console.error(`\n${errors.length} error(s):`);
    for (const e of errors) console.error(`  - ${e}`);
    console.error("\ncontent:validate: FAILED");
    process.exit(1);
  }

  console.log(
    `content:validate: PASSED (${verticals.length} verticals, ${platforms.length} platforms, ${insights.length} insights, ${comparisons.length} comparisons checked)`,
  );
}

main();
