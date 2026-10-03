// Editorial gate for CrawlPact's /compare/ comparisons (2026-10-03) — the rules zod
// (apps/web/src/content.config.ts) cannot express. Pure: takes parsed entries plus context and
// returns { errors, warnings }, so scripts/content-validate.mjs runs it against the real content and
// scripts/compare-validate.test.mjs proves each failure mode. No network access: source URLs are
// checked for shape, never fetched (vendor rate limits must not break CI).
// See docs/content/COMPARISON_CONTENT_STANDARD.md.

export const COMPARE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const RESERVED_COMPARE_SLUGS = new Set(["methodology"]);
export const COMPARE_IMAGE_SUFFIXES = [
  ".png",
  "-16x9.webp",
  "-16x9-640.webp",
  "-4x3.webp",
  "-1x1.webp",
];
export const COMPARE_SOURCE_REVIEW_DAYS = 90;
export const COMPARE_TITLE_MAX = 70;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MIN_OFFICIAL_SOURCES = 3;
/** Distinct-word overlap between two comparison bodies above which they read as one template. */
export const SIMILARITY_ERROR = 0.55;
export const SIMILARITY_WARNING = 0.45;
/** A sentence of at least this many words appearing verbatim in two comparisons is boilerplate. */
const BOILERPLATE_MIN_WORDS = 12;

const TITLE_HYPE = /\b(best|top|ultimate|winner|unbeatable|#1|number one|20\d\d)\b/i;
const BODY_HYPE = [
  { pattern: /\bwinner\b/i, label: "declares a winner" },
  { pattern: /\b(the )?#1\b|\bnumber one\b/i, label: "claims a #1 position" },
  { pattern: /\b(unbeatable|ultimate)\b/i, label: "superlative marketing language" },
  { pattern: /\b\d+(\.\d+)?\s*(\/|out of)\s*(5|10)\b/i, label: "a numeric rating" },
  { pattern: /★|☆/, label: "star ratings" },
];
const FAKE_TESTING =
  /\b(we tested|in our tests?|our hands-on|we signed up|in our testing|we benchmarked)\b/i;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function normalizeIntent(intent) {
  return String(intent ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, " ")
    .trim();
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function isCrawlPactHost(host) {
  return host === "crawlpact.com" || host?.endsWith(".crawlpact.com");
}

/** The body's H2 headings, in order (Markdown `## ` lines). */
export function h2Headings(body) {
  return [...body.matchAll(/^##\s+(.+?)\s*$/gm)].map((match) => match[1]);
}

/** Text of the first paragraph under the first H2 — the opening "Short answer" sentence block. */
export function openingParagraph(body) {
  const afterFirstH2 = body.split(/^##\s+.+$/m)[1] ?? "";
  return (afterFirstH2.trim().split(/\n\s*\n/)[0] ?? "").replace(/\s+/g, " ").trim();
}

function plainText(body) {
  return body
    .replace(/^#+\s.*$/gm, " ")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/[*_`[\]>]/g, "")
    .replace(/\s+/g, " ");
}

export function sentences(body) {
  return plainText(body)
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim().toLowerCase())
    .filter((sentence) => sentence.split(/\s+/).length >= BOILERPLATE_MIN_WORDS);
}

function wordSet(body) {
  return new Set(
    plainText(body)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length > 4),
  );
}

export function similarity(bodyA, bodyB) {
  const a = wordSet(bodyA);
  const b = wordSet(bodyB);
  const intersection = [...a].filter((word) => b.has(word)).length;
  const union = new Set([...a, ...b]).size;
  return union === 0 ? 0 : intersection / union;
}

/** Sections every comparison must contain; `{competitor}` is the entry's competitor name. */
function requiredSections(competitor) {
  const name = escapeRegExp(competitor);
  return [
    { pattern: /^Short answer$/, label: "Short answer" },
    { pattern: /^What CrawlPact solves$/, label: "What CrawlPact solves" },
    { pattern: new RegExp(`^What ${name} solves$`), label: `What ${competitor} solves` },
    { pattern: /^Where (they|the products) overlap$/, label: "Where they overlap" },
    { pattern: /^Key differences$/, label: "Key differences" },
    {
      pattern: /^What .+ does that CrawlPact does not$/,
      label: "What <competitor> does that CrawlPact does not",
    },
    { pattern: /^Choose CrawlPact when…$/, label: "Choose CrawlPact when…" },
    { pattern: /^Choose (?!CrawlPact).+ when…$/, label: "Choose <competitor> when…" },
    { pattern: /^Use both when…$/, label: "Use both when…" },
    { pattern: /^Important limitations$/, label: "Important limitations" },
  ];
}

/**
 * @param {object} input
 * @param {{ id: string, file: string, data: any, body: string }[]} input.entries
 * @param {object} input.ctx
 * @param {string} input.ctx.today                  YYYY-MM-DD
 * @param {Set<string>} input.ctx.knownPaths        every canonical internal path that exists
 * @param {Record<string, Set<string>>} input.ctx.collectionIds  ids by collection (guides, insights, platforms, crawlers)
 * @param {{ intent: string, owner: string }[]} input.ctx.protectedIntents
 * @param {(id: string, suffix: string) => boolean} input.ctx.imageExists
 */
export function validateComparisons({ entries, ctx }) {
  const errors = [];
  const warnings = [];
  const comparisonIds = new Set(entries.map((entry) => entry.id));
  const protectedIntents = new Map(
    ctx.protectedIntents.map((item) => [normalizeIntent(item.intent), item.owner]),
  );

  const seen = {
    slug: new Map(),
    title: new Map(),
    documentTitle: new Map(),
    description: new Map(),
    summary: new Map(),
    opening: new Map(),
    intent: new Map(),
  };
  function unique(kind, value, entry, label) {
    if (value === undefined || value === null || value === "") return;
    const key = typeof value === "string" ? value.trim().toLowerCase() : value;
    const existing = seen[kind].get(key);
    if (existing && existing !== entry.id) {
      errors.push(`${entry.file}: ${label} duplicates comparison "${existing}"`);
    } else {
      seen[kind].set(key, entry.id);
    }
  }

  for (const entry of entries) {
    const { data, body } = entry;
    const competitor = String(data.competitor ?? "");

    // Identity and metadata.
    if (!COMPARE_SLUG_PATTERN.test(entry.id)) {
      errors.push(`${entry.file}: slug "${entry.id}" must be lowercase words joined by hyphens`);
    }
    if (RESERVED_COMPARE_SLUGS.has(entry.id)) {
      errors.push(`${entry.file}: slug "${entry.id}" is reserved by a /compare/ page`);
    }
    unique("slug", entry.id.toLowerCase(), entry, "slug (case-insensitive)");
    for (const field of [
      "title",
      "description",
      "summary",
      "competitor",
      "competitorCategory",
      "primaryIntent",
      "publishedDate",
      "factsVerifiedDate",
    ]) {
      if (typeof data[field] !== "string" || data[field].trim() === "") {
        errors.push(`${entry.file}: ${field} is required`);
      }
    }
    if (!Array.isArray(data.excludedIntents) || data.excludedIntents.length === 0) {
      errors.push(
        `${entry.file}: excludedIntents must declare at least one intent it does not own`,
      );
    }
    if (!data.image?.alt || String(data.image.alt).trim().length < 40) {
      errors.push(`${entry.file}: image.alt must describe the diagram (40+ characters)`);
    } else if (/^(seo|image|picture|photo)\b/i.test(data.image.alt.trim())) {
      errors.push(`${entry.file}: image.alt should describe the visual, not label it`);
    }

    const title = String(data.title ?? "");
    const documentTitle = String(data.seoTitle ?? data.title ?? "");
    if (!title.startsWith("CrawlPact vs "))
      errors.push(`${entry.file}: title must start "CrawlPact vs "`);
    if (competitor && !title.includes(competitor)) {
      errors.push(`${entry.file}: title must name the competitor "${competitor}"`);
    }
    if ([...documentTitle].length > COMPARE_TITLE_MAX) {
      errors.push(
        `${entry.file}: rendered title is ${[...documentTitle].length} characters (max ${COMPARE_TITLE_MAX}) — add a hand-written seoTitle`,
      );
    }
    for (const [label, value] of [
      ["title", title],
      ["seoTitle", data.seoTitle],
      ["description", data.description],
    ]) {
      if (value && TITLE_HYPE.test(value)) {
        errors.push(
          `${entry.file}: ${label} uses hype or a year ("${value.match(TITLE_HYPE)[0]}")`,
        );
      }
    }
    const descriptionLength = [...String(data.description ?? "")].length;
    if (descriptionLength < 25 || descriptionLength > 160) {
      errors.push(
        `${entry.file}: description is ${descriptionLength} characters — keep it within 25–160`,
      );
    }
    unique("title", title, entry, "title (H1)");
    unique("documentTitle", documentTitle, entry, "rendered <title>");
    unique("description", data.description, entry, "description");
    unique("summary", data.summary, entry, "summary");

    // Dates: real editorial dates, never in the future, in a sensible order.
    const valid = (value) => typeof value === "string" && DATE_PATTERN.test(value);
    for (const field of ["publishedDate", "updatedDate", "factsVerifiedDate"]) {
      const value = data[field];
      if (value === undefined) continue;
      if (!valid(value)) errors.push(`${entry.file}: ${field} "${value}" is not YYYY-MM-DD`);
      else if (value > ctx.today)
        errors.push(`${entry.file}: ${field} "${value}" is in the future`);
    }
    if (
      valid(data.updatedDate) &&
      valid(data.publishedDate) &&
      data.updatedDate < data.publishedDate
    ) {
      errors.push(`${entry.file}: updatedDate is before publishedDate`);
    }
    if (
      valid(data.factsVerifiedDate) &&
      valid(data.publishedDate) &&
      data.factsVerifiedDate < data.publishedDate
    ) {
      errors.push(
        `${entry.file}: factsVerifiedDate is before publishedDate (verify before publishing)`,
      );
    }
    if (valid(data.factsVerifiedDate)) {
      const ageDays = (Date.parse(ctx.today) - Date.parse(data.factsVerifiedDate)) / 86_400_000;
      if (ageDays > COMPARE_SOURCE_REVIEW_DAYS) {
        warnings.push(
          `${entry.file}: factsVerifiedDate is ${Math.round(ageDays)} days old (${COMPARE_SOURCE_REVIEW_DAYS}-day cadence) — re-read every source`,
        );
      }
    }

    // Sources: structured, https, unique, primary-led, and dated no fresher than the page claims.
    const sources = Array.isArray(data.sources) ? data.sources : [];
    const seenUrls = new Set();
    for (const source of sources) {
      const host = hostOf(source.url);
      if (!/^https:\/\//.test(source.url ?? "") || host === null) {
        errors.push(`${entry.file}: source url "${source.url}" is not a valid https URL`);
      }
      if (seenUrls.has(source.url))
        errors.push(`${entry.file}: source url "${source.url}" is listed twice`);
      seenUrls.add(source.url);
      if (!source.title || !source.publisher) {
        errors.push(`${entry.file}: every source needs a title and a publisher`);
      }
      if (!Array.isArray(source.supportsClaims) || source.supportsClaims.length === 0) {
        errors.push(`${entry.file}: source "${source.title}" lists no supportsClaims`);
      }
      if (!valid(source.verifiedDate)) {
        errors.push(`${entry.file}: source "${source.title}" has no YYYY-MM-DD verifiedDate`);
      } else if (source.verifiedDate > ctx.today) {
        errors.push(`${entry.file}: source "${source.title}" verifiedDate is in the future`);
      }
      if (source.sourceType === "official" && isCrawlPactHost(host)) {
        errors.push(`${entry.file}: "${source.url}" is CrawlPact's own page — mark it first-party`);
      }
      if (source.sourceType === "first-party" && host && !isCrawlPactHost(host)) {
        errors.push(`${entry.file}: first-party source "${source.url}" is not on crawlpact.com`);
      }
    }
    const official = sources.filter((source) => source.sourceType === "official");
    if (official.length < MIN_OFFICIAL_SOURCES) {
      errors.push(
        `${entry.file}: ${official.length} official vendor source(s) — at least ${MIN_OFFICIAL_SOURCES} are required`,
      );
    }
    if (!sources.some((source) => source.sourceType === "first-party")) {
      errors.push(`${entry.file}: no first-party CrawlPact source for the claims about CrawlPact`);
    }
    const stalestOfficial = official
      .map((source) => source.verifiedDate)
      .filter(valid)
      .sort()[0];
    if (
      stalestOfficial &&
      valid(data.factsVerifiedDate) &&
      data.factsVerifiedDate !== stalestOfficial
    ) {
      errors.push(
        `${entry.file}: factsVerifiedDate ${data.factsVerifiedDate} must equal the oldest official source verifiedDate (${stalestOfficial})`,
      );
    }

    // Search intent ownership.
    const primary = normalizeIntent(data.primaryIntent);
    if (competitor && !primary.includes(normalizeIntent(competitor))) {
      errors.push(`${entry.file}: primaryIntent must name the competitor`);
    }
    for (const intent of [data.primaryIntent, ...(data.secondaryIntents ?? [])]) {
      const key = normalizeIntent(intent);
      if (!key) continue;
      if (protectedIntents.has(key)) {
        errors.push(
          `${entry.file}: intent "${intent}" is owned by ${protectedIntents.get(key)} — list it under excludedIntents instead`,
        );
      }
      const owner = seen.intent.get(key);
      if (owner && owner !== entry.id) {
        errors.push(
          `${entry.file}: intent "${intent}" is already claimed by comparison "${owner}"`,
        );
      } else if (owner === entry.id) {
        errors.push(`${entry.file}: intent "${intent}" is listed twice`);
      } else {
        seen.intent.set(key, entry.id);
      }
    }
    for (const excluded of data.excludedIntents ?? []) {
      const key = normalizeIntent(excluded.intent);
      if (
        key === primary ||
        (data.secondaryIntents ?? []).some((s) => normalizeIntent(s) === key)
      ) {
        errors.push(`${entry.file}: "${excluded.intent}" is both claimed and excluded`);
      }
      if (!ctx.knownPaths.has(excluded.ownedBy)) {
        errors.push(
          `${entry.file}: excluded intent "${excluded.intent}" points at unknown page ${excluded.ownedBy}`,
        );
      }
      if (excluded.ownedBy === `/compare/${entry.id}/`) {
        errors.push(
          `${entry.file}: excluded intent "${excluded.intent}" points at the page itself`,
        );
      }
    }

    // Mandatory sections, in a sensible order, with no template-owned sections hand-written.
    const headings = h2Headings(body);
    if (headings[0] !== "Short answer") {
      errors.push(
        `${entry.file}: the first section must be "## Short answer" (the answer comes first)`,
      );
    }
    for (const section of requiredSections(competitor)) {
      if (!headings.some((heading) => section.pattern.test(heading))) {
        errors.push(`${entry.file}: missing required section "## ${section.label}"`);
      }
    }
    for (const heading of headings) {
      if (/^(Sources|References|At a glance|Related|Methodology and sources)\b/i.test(heading)) {
        errors.push(
          `${entry.file}: "## ${heading}" is rendered by compare/[slug].astro — remove it from the body`,
        );
      }
    }
    if (new Set(headings).size !== headings.length) {
      errors.push(`${entry.file}: duplicate H2 headings`);
    }
    unique("opening", openingParagraph(body).toLowerCase(), entry, "opening paragraph");

    // Honesty and anti-hype.
    for (const rule of BODY_HYPE) {
      if (rule.pattern.test(body)) errors.push(`${entry.file}: body ${rule.label}`);
    }
    if (FAKE_TESTING.test(body)) {
      errors.push(
        `${entry.file}: body implies first-hand testing ("${body.match(FAKE_TESTING)[0]}")`,
      );
    }
    if (/\$\d/.test(body)) {
      errors.push(
        `${entry.file}: body quotes a price — prices go stale; describe plan availability instead`,
      );
    }
    if (/lorem ipsum|\bTODO\b|\bTBD\b/i.test(body)) errors.push(`${entry.file}: placeholder text`);

    // Structured comparison data.
    const dimensions = (data.atAGlance ?? []).map((row) => normalizeIntent(row.dimension));
    if (new Set(dimensions).size !== dimensions.length) {
      errors.push(`${entry.file}: atAGlance repeats a dimension`);
    }

    // Curated relations and internal links.
    const related = data.relatedComparisonSlugs ?? [];
    if (related.includes(entry.id))
      errors.push(`${entry.file}: relatedComparisonSlugs lists itself`);
    for (const slug of related) {
      if (!comparisonIds.has(slug))
        errors.push(`${entry.file}: relatedComparisonSlugs references unknown "${slug}"`);
    }
    for (const [field, collection] of [
      ["relatedGuideSlugs", "guides"],
      ["relatedInsightSlugs", "insights"],
      ["relatedPlatformSlugs", "platforms"],
    ]) {
      for (const slug of data[field] ?? []) {
        if (!ctx.collectionIds[collection]?.has(slug)) {
          errors.push(`${entry.file}: ${field} references unknown ${collection} "${slug}"`);
        }
      }
    }
    for (const toolPath of data.relatedToolPaths ?? []) {
      if (!ctx.knownPaths.has(toolPath))
        errors.push(`${entry.file}: relatedToolPaths "${toolPath}" does not exist`);
    }
    for (const match of body.matchAll(/\]\(([^)\s]+)\)/g)) {
      const href = match[1];
      if (/(preview\.crawlpact\.com|app\.crawlpact\.com|localhost|127\.0\.0\.1)/i.test(href)) {
        errors.push(`${entry.file}: body links to a non-public host ("${href}")`);
      }
      if (/^https?:\/\/(www\.)?crawlpact\.com\//i.test(href)) {
        errors.push(`${entry.file}: internal link "${href}" should be root-relative`);
      }
      if (href.startsWith("/")) {
        const path = href.split("#")[0];
        if (/[?&]utm_/i.test(href))
          errors.push(`${entry.file}: internal link "${href}" carries tracking parameters`);
        if (!path.endsWith("/"))
          errors.push(`${entry.file}: internal link "${href}" is missing its trailing slash`);
        else if (
          !ctx.knownPaths.has(path) &&
          !(path.startsWith("/compare/") && comparisonIds.has(path.split("/")[2]))
        ) {
          errors.push(`${entry.file}: body links to "${href}", which does not exist`);
        }
      }
    }

    // Generated diagram-card files (scripts/generate-insight-images.mjs --family=compare).
    for (const suffix of COMPARE_IMAGE_SUFFIXES) {
      if (!ctx.imageExists(entry.id, suffix)) {
        errors.push(
          `${entry.file}: missing image og/compare/crawlpact-vs-${entry.id}${suffix} — run node scripts/generate-insight-images.mjs --family=compare ${entry.id}`,
        );
      }
    }
  }

  // Cross-entry templating checks: shared long sentences and near-identical bodies.
  const sentenceOwners = new Map();
  for (const entry of entries) {
    for (const sentence of new Set(sentences(entry.body))) {
      const owner = sentenceOwners.get(sentence);
      if (owner && owner !== entry.id) {
        errors.push(
          `${entry.file}: repeats a sentence from "${owner}" — "${sentence.slice(0, 80)}…"`,
        );
      } else {
        sentenceOwners.set(sentence, entry.id);
      }
    }
  }
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const score = similarity(entries[i].body, entries[j].body);
      const pair = `"${entries[i].id}" and "${entries[j].id}" share ${Math.round(score * 100)}% distinct-word overlap`;
      if (score > SIMILARITY_ERROR)
        errors.push(`comparisons: ${pair} — rewrite one; it reads as a template`);
      else if (score > SIMILARITY_WARNING)
        warnings.push(`comparisons: ${pair} — check they are genuinely distinct`);
    }
  }

  return { errors, warnings };
}
