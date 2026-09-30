/**
 * Search-title (`<title>`) policy, separate from the editorial headline (H1, breadcrumb, Article
 * JSON-LD `headline`, `og:title`). Introduced after the 2026-09-29 Bing Site Scan flagged 17 guide
 * titles as "Title too long" (see docs/seo/STRUCTURED_DATA_AND_METADATA_POLICY.md "Title length").
 *
 * Google prescribes no fixed title length (it truncates by pixel width and may rewrite titles);
 * Bing Webmaster Tools warns above 70 characters. 70 is therefore a CrawlPact *compatibility
 * ceiling*, not a claim about a Google ranking rule. Titles are never produced by slicing a longer
 * string — a guide that needs a shorter search title gets a hand-written `seoTitle` in its
 * frontmatter, reviewed for accuracy and search intent like any other copy.
 */

export const BRAND_TITLE_SUFFIX = " | CrawlPact";

/** Bing's documented warning threshold: rendered titles longer than this are flagged. */
export const TITLE_MAX_LENGTH = 70;
/** Above this a title still passes but is reported for review. */
export const TITLE_REVIEW_LENGTH = 65;

/** Any content entry with an editorial headline and an optional hand-written search title. */
export type EditorialTitleFields = { title: string; seoTitle?: string | undefined };
export type GuideTitleFields = EditorialTitleFields;

/**
 * The final rendered `<title>` for an editorial content page — guides and, since 2026-09-30,
 * Insights. One implementation so the two families can never apply different title rules.
 */
export function editorialDocumentTitle(entry: EditorialTitleFields): string {
  return `${entry.seoTitle ?? entry.title}${BRAND_TITLE_SUFFIX}`;
}

/** The final rendered `<title>` for a guide page. */
export const guideDocumentTitle = editorialDocumentTitle;

export type TitleAssessment = { errors: string[]; warnings: string[] };

const STOPWORDS = new Set(["a", "an", "and", "the", "of", "to", "vs", "vs.", "or", "for", "in"]);

/**
 * Quality rules for a final rendered `<title>`. Errors fail validation; warnings are reported.
 * `titleLength` counts Unicode code points (what a reader sees), not UTF-16 units.
 */
export function assessRenderedTitle(title: string): TitleAssessment {
  const errors: string[] = [];
  const warnings: string[] = [];
  const trimmed = title.trim();
  const length = titleLength(trimmed);

  if (length === 0) {
    errors.push("title is empty");
    return { errors, warnings };
  }
  if (trimmed !== title) errors.push("title has leading/trailing whitespace");
  if (length > TITLE_MAX_LENGTH) {
    errors.push(`title is ${length} characters, over the ${TITLE_MAX_LENGTH}-character ceiling`);
  } else if (length > TITLE_REVIEW_LENGTH) {
    warnings.push(`title is ${length} characters (review above ${TITLE_REVIEW_LENGTH})`);
  }

  const brandMentions = trimmed.match(/\bCrawlPact\b/g)?.length ?? 0;
  if (brandMentions > 1 && !/^CrawlPact\b/.test(trimmed)) {
    errors.push(`brand appears ${brandMentions} times (double-branded suffix?)`);
  }
  if ((trimmed.match(/ \| /g)?.length ?? 0) > 2) errors.push("more than two ' | ' separators");
  if (/ \| CrawlPact [A-Za-z ]+ \| CrawlPact$/.test(trimmed)) errors.push("stacked brand suffixes");

  // Truncation artefacts: a title must never be a sliced string.
  if (/(…|\.\.\.)$/.test(trimmed) || /(…|\.\.\.) \|/.test(trimmed)) {
    errors.push("title ends in an ellipsis (truncated?)");
  }
  if (/[-–—:,]\s*\|/.test(trimmed) || /[-–—:,]$/.test(trimmed)) {
    errors.push("title segment ends in dangling punctuation (cut mid-phrase?)");
  }

  // Keyword stuffing: no meaningful word repeated three or more times.
  const counts = new Map<string, number>();
  for (const word of trimmed.toLowerCase().split(/[\s|:,?!()]+/)) {
    if (!word || STOPWORDS.has(word) || word === "crawlpact") continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  for (const [word, count] of counts) {
    if (count >= 3) errors.push(`"${word}" repeated ${count} times (keyword stuffing)`);
  }

  return { errors, warnings };
}

/**
 * Rules for a guide's optional hand-written `seoTitle`: it must not be a slice of the editorial
 * title that cuts a word (or a hyphenated crawler token like `OAI-SearchBot`) in half.
 */
export function assessSeoTitleSource(guide: GuideTitleFields): string[] {
  const errors: string[] = [];
  if (guide.seoTitle === undefined) return errors;
  const seo = guide.seoTitle;
  if (seo.trim() !== seo || seo.length === 0) errors.push("seoTitle is empty or padded");
  if (/\bCrawlPact\b/.test(seo))
    errors.push("seoTitle must not include the brand (added by the template)");
  if (seo === guide.title) errors.push("seoTitle is identical to title — remove it");
  if (guide.title.startsWith(seo)) {
    const next = guide.title.charAt(seo.length);
    if (/[\p{L}\p{N}\-.]/u.test(next)) {
      errors.push(`seoTitle cuts the editorial title mid-token ("…${seo.slice(-12)}|${next}…")`);
    }
  }
  return errors;
}

export function titleLength(title: string): number {
  return [...title].length;
}
