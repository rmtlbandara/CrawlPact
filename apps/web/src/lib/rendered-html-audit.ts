/**
 * Rendered-HTML checks shared by `apps/web/tests/e2e/seo-metadata.spec.ts` (every URL the served
 * `/sitemap.xml` lists), `scripts/seo-rendered-validate.ts` (every prerendered page in the build
 * output), and their unit tests. Dependency-free on purpose so a plain `node
 * --experimental-strip-types` script can import it.
 *
 * Image rule (WCAG 2.2 SC 1.1.1, W3C WAI "Decorative Images" tutorial) — introduced after the
 * 2026-09-29 Bing Site Scan reported 80 pages with "Alt attribute for images is missing". Every one
 * of those was the intentionally empty `alt=""` on the decorative BrandMark next to the visible
 * "CrawlPact" wordmark (docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md). Bing's heuristic
 * treats an empty alt as missing; accessibility standards do not:
 *
 * - no `alt` attribute at all → FAIL (genuinely missing);
 * - `alt=""` → allowed only when deliberately decorative: marked `aria-hidden="true"` (or
 *   `role="presentation"`/`"none"`) AND its `src` is a reviewed decorative asset in
 *   `DECORATIVE_IMAGE_SOURCES`. A new image shipped with `alt=""` fails until someone reviews it;
 * - an image inside a link must leave that link with an accessible name (visible text,
 *   `aria-label`, or a non-empty `alt`).
 */

/** Reviewed, purely decorative image assets (each sits beside text that already says the same). */
export const DECORATIVE_IMAGE_SOURCES = [
  // BrandMark.astro / BrandMark.tsx — always rendered beside the visible "CrawlPact" wordmark.
  "/branding/crawlpact-icon.webp",
  // Homepage hero illustration (generic browser windows + magnifier) — no information content.
  "/branding/artwork1.png",
];

export type ImgTag = { raw: string; attributes: Map<string, string | null> };

const ATTRIBUTE_PATTERN = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

function parseAttributes(inner: string): Map<string, string | null> {
  const attributes = new Map<string, string | null>();
  for (const match of inner.matchAll(ATTRIBUTE_PATTERN)) {
    const name = match[1]!.toLowerCase();
    attributes.set(name, match[2] ?? match[3] ?? match[4] ?? null);
  }
  return attributes;
}

export function extractImgTags(html: string): ImgTag[] {
  return [...html.matchAll(/<img\b([^>]*)>/gi)].map((match) => ({
    raw: match[0],
    attributes: parseAttributes(match[1]!.replace(/\/$/, "")),
  }));
}

function isMarkedDecorative(attributes: Map<string, string | null>): boolean {
  const role = attributes.get("role");
  return attributes.get("aria-hidden") === "true" || role === "presentation" || role === "none";
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type ImageAuditSummary = { total: number; decorative: number; informative: number };

export function auditImages(html: string): { issues: string[]; summary: ImageAuditSummary } {
  const issues: string[] = [];
  const summary: ImageAuditSummary = { total: 0, decorative: 0, informative: 0 };

  for (const { raw, attributes } of extractImgTags(html)) {
    summary.total += 1;
    const src = attributes.get("src") ?? "";
    if (!attributes.has("alt")) {
      issues.push(`<img src="${src}"> has no alt attribute: ${raw}`);
      continue;
    }
    const alt = (attributes.get("alt") ?? "").trim();
    if (alt === "") {
      if (!isMarkedDecorative(attributes)) {
        issues.push(`<img src="${src}"> has alt="" but is not marked decorative (aria-hidden)`);
      } else if (!DECORATIVE_IMAGE_SOURCES.includes(src)) {
        issues.push(
          `<img src="${src}"> has alt="" but is not a reviewed decorative asset — give it real alt text, or review it and add it to DECORATIVE_IMAGE_SOURCES`,
        );
      } else {
        summary.decorative += 1;
      }
    } else {
      if (attributes.get("aria-hidden") === "true") {
        issues.push(`<img src="${src}"> has informative alt text but is aria-hidden`);
      }
      summary.informative += 1;
    }
  }

  // Linked images: the link itself must still have an accessible name.
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const body = match[2]!;
    if (!/<img\b/i.test(body)) continue;
    const linkAttributes = parseAttributes(match[1]!);
    const altText = extractImgTags(body)
      .filter(({ attributes }) => attributes.get("aria-hidden") !== "true")
      .map(({ attributes }) => (attributes.get("alt") ?? "").trim())
      .join(" ")
      .trim();
    const name = (linkAttributes.get("aria-label") ?? "").trim() || stripTags(body) || altText;
    if (!name) {
      issues.push(
        `link to "${linkAttributes.get("href") ?? ""}" wraps an image and has no accessible name`,
      );
    }
  }

  return { issues, summary };
}

export type JsonLdNode = Record<string, unknown>;

/** Every JSON-LD `@graph` node on the page; throws on malformed JSON (a real defect). */
export function extractJsonLdNodes(html: string): JsonLdNode[] {
  const nodes: JsonLdNode[] = [];
  for (const match of html.matchAll(
    /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    const parsed = JSON.parse(match[1]!) as JsonLdNode & { "@graph"?: JsonLdNode[] };
    if (Array.isArray(parsed["@graph"])) nodes.push(...parsed["@graph"]);
    else nodes.push(parsed);
  }
  return nodes;
}

/** Structural JSON-LD rules for an indexable page. */
export function auditJsonLd(html: string, canonicalUrl: string | null): string[] {
  const issues: string[] = [];
  let nodes: JsonLdNode[];
  try {
    nodes = extractJsonLdNodes(html);
  } catch (error) {
    return [`JSON-LD does not parse: ${(error as Error).message}`];
  }
  const types = nodes.map((node) => node["@type"]);
  if (!types.includes("Organization")) issues.push("JSON-LD graph has no Organization node");
  if (!types.includes("WebSite")) issues.push("JSON-LD graph has no WebSite node");

  const articleNodes = nodes.filter(isArticleNode);
  if (articleNodes.length > 1) {
    issues.push(
      `JSON-LD graph has ${articleNodes.length} article nodes (${articleNodes.map((node) => String(node["@type"])).join(", ")}) — exactly one is allowed`,
    );
  }

  for (const node of nodes) {
    if (isArticleNode(node)) {
      const headline = node.headline;
      if (typeof headline !== "string" || headline.trim() === "") {
        issues.push("Article has no headline");
      } else if (/\| CrawlPact/.test(headline)) {
        issues.push(`Article headline carries the search-title brand suffix: "${headline}"`);
      }
      if (typeof node.datePublished !== "string") issues.push("Article has no datePublished");
      if (canonicalUrl && node.url !== canonicalUrl) {
        issues.push(`Article url "${String(node.url)}" is not the canonical "${canonicalUrl}"`);
      }
    }
    if (node["@type"] === "BreadcrumbList") {
      const items = node.itemListElement as {
        position?: unknown;
        name?: unknown;
        item?: unknown;
      }[];
      if (!Array.isArray(items) || items.length === 0) issues.push("BreadcrumbList is empty");
      else {
        items.forEach((item, index) => {
          if (item.position !== index + 1) issues.push("BreadcrumbList positions are not 1..n");
          if (typeof item.name !== "string" || !item.name)
            issues.push("BreadcrumbList item has no name");
          // Absolute http(s) URL on the page's own origin. The origin comes from the build's
          // `site` (https://crawlpact.com in production, http://localhost:4321 in CI), so
          // comparing against the canonical's origin, not a hard-coded scheme, is the real rule.
          const url = typeof item.item === "string" ? URL.parse(item.item) : null;
          if (!url || !/^https?:$/.test(url.protocol)) {
            issues.push("BreadcrumbList item has no absolute URL");
          } else if (canonicalUrl && url.origin !== URL.parse(canonicalUrl)?.origin) {
            issues.push(`BreadcrumbList item "${url.href}" is not on the canonical origin`);
          }
        });
      }
    }
  }
  return issues;
}

/**
 * `Article` (guides, crawlers, platforms) or `BlogPosting` (Insights, since 2026-09-30) — both are
 * schema.org article types Google's Article structured data supports, and both get the same rules.
 */
export const ARTICLE_TYPES = ["Article", "BlogPosting"] as const;

export function isArticleNode(node: JsonLdNode): boolean {
  return (ARTICLE_TYPES as readonly unknown[]).includes(node["@type"]);
}

/** The H1's text content, entities decoded for the few the templates emit. */
export function extractH1Text(html: string): string | null {
  const match = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  return match ? decodeEntities(stripTags(match[1]!)) : null;
}

export function extractTitle(html: string): string | null {
  const match = /<title>([\s\S]*?)<\/title>/i.exec(html);
  return match ? decodeEntities(match[1]!) : null;
}

export function decodeEntities(text: string): string {
  return text
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}
