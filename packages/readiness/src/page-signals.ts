import type { PageKind, PageSignals } from "./types";

/**
 * Bounded, regex-based extraction in the same spirit as `packages/scanner`'s html-signals: a
 * handful of documented tags from an already size-bounded response, with no DOM and no execution.
 * Page content is untrusted data. Excerpts are length-capped and must be rendered as text.
 */

const MAX_HTML = 500_000;
const MAX_LINKS = 150;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decode(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code =
        body[1]?.toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(
    tag,
  );
  if (!match) return null;
  return decode((match[1] ?? match[2] ?? match[3] ?? "").trim());
}

function plain(html: string): string {
  return decode(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function directives(value: string | null): string[] {
  return (value ?? "")
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

/** Directives that take a value after a colon, so `max-snippet:0` is not read as an agent name. */
const VALUED = new Set([
  "max-snippet",
  "max-image-preview",
  "max-video-preview",
  "unavailable_after",
]);

/**
 * `X-Robots-Tag` may scope a list to one agent: `googlebot: noindex, nofollow`. Repeated headers
 * arrive joined with commas, so an agent prefix applies until the next one.
 */
export function parseXRobots(value: string | null): {
  all: string[];
  byAgent: Record<string, string[]>;
} {
  const all: string[] = [];
  const byAgent: Record<string, string[]> = {};
  let agent: string | null = null;
  for (const raw of (value ?? "").split(",")) {
    let part = raw.trim();
    if (!part) continue;
    const colon = part.indexOf(":");
    if (colon > 0) {
      const head = part.slice(0, colon).trim().toLowerCase();
      if (!VALUED.has(head) && /^[a-z0-9_-]+$/.test(head)) {
        agent = head;
        part = part.slice(colon + 1).trim();
        if (!part) continue;
      }
    }
    const directive = part.toLowerCase().replace(/\s*:\s*/, ":");
    if (agent) (byAgent[agent] ??= []).push(directive);
    else all.push(directive);
  }
  return { all, byAgent };
}

function jsonLdTypes(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 6 || out.size > 20) return;
  if (Array.isArray(value)) {
    for (const item of value) jsonLdTypes(item, out, depth + 1);
    return;
  }
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  const type = record["@type"];
  for (const name of Array.isArray(type) ? type : [type]) {
    if (typeof name === "string") out.add(name.slice(0, 60));
  }
  if (record["@graph"]) jsonLdTypes(record["@graph"], out, depth + 1);
}

export function extractPageSignals(html: string, xRobotsTag: string | null): PageSignals {
  const source = html.slice(0, MAX_HTML).replace(/<!--[\s\S]*?-->/g, "");

  const types = new Set<string>();
  let jsonLdBlocks = 0;
  let jsonLdInvalid = 0;
  for (const match of source.matchAll(
    /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    jsonLdBlocks += 1;
    try {
      jsonLdTypes(JSON.parse(match[1] ?? ""), types);
    } catch {
      jsonLdInvalid += 1;
    }
  }

  // Everything below ignores script/style bodies, so a tag inside a script string is not a signal.
  const markup = source.replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, " ");

  const metaRobots: string[] = [];
  const metaByAgent: Record<string, string[]> = {};
  for (const [tag] of markup.matchAll(/<meta\s[^>]*>/gi)) {
    const name = attr(tag, "name")?.toLowerCase();
    if (!name) continue;
    if (name === "robots") metaRobots.push(...directives(attr(tag, "content")));
    else if (/^[a-z0-9-]*bot(-[a-z]+)?$/.test(name))
      (metaByAgent[name] ??= []).push(...directives(attr(tag, "content")));
  }

  const canonicals: string[] = [];
  for (const [tag] of markup.matchAll(/<link\s[^>]*>/gi)) {
    if (/(^|\s)canonical(\s|$)/i.test(attr(tag, "rel") ?? "")) {
      const href = attr(tag, "href");
      if (href) canonicals.push(href);
    }
  }

  const links: string[] = [];
  const seen = new Set<string>();
  for (const [tag] of markup.matchAll(/<a\s[^>]*>/gi)) {
    const href = attr(tag, "href");
    if (!href || href.startsWith("#") || seen.has(href)) continue;
    seen.add(href);
    links.push(href);
    if (links.length >= MAX_LINKS) break;
  }

  const body = /<body\b[^>]*>([\s\S]*)/i.exec(markup)?.[1] ?? markup;
  const title = plain(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(markup)?.[1] ?? "");
  const h1 = plain(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(markup)?.[1] ?? "");
  const x = parseXRobots(xRobotsTag);

  return {
    title: title ? title.slice(0, 160) : null,
    h1: h1 ? h1.slice(0, 160) : null,
    metaRobots,
    metaByAgent,
    xRobots: x.all,
    xRobotsByAgent: x.byAgent,
    canonical: canonicals[0] ?? null,
    canonicalCount: new Set(canonicals).size,
    textLength: plain(body).length,
    jsonLdBlocks,
    jsonLdInvalid,
    jsonLdTypes: [...types],
    links,
  };
}

const KIND_PATTERNS: [PageKind, RegExp][] = [
  ["pricing", /(^|\/)(pricing|prices?|plans?)(\/|$|\.)/i],
  ["conversion", /(^|\/)(contact|demo|book|signup|sign-up|get-started|quote|checkout)(\/|$|\.|-)/i],
  ["product", /(^|\/)(products?|features?|shop|store|collections?)(\/|$|\.)/i],
  ["service", /(^|\/)(services?|solutions?|for)(\/|$|\.)/i],
  ["documentation", /(^|\/)(docs?|documentation|help|guides?|support)(\/|$|\.)/i],
];

export function classifyPage(url: string): PageKind {
  const { pathname } = new URL(url);
  if (pathname === "/" || pathname === "") return "homepage";
  return KIND_PATTERNS.find(([, pattern]) => pattern.test(pathname))?.[0] ?? "other";
}

const KIND_ORDER: PageKind[] = [
  "homepage",
  "pricing",
  "service",
  "product",
  "documentation",
  "conversion",
  "other",
];

/** Same document regardless of fragment. Query strings are meaningful and kept. */
export function normalizePageUrl(href: string, base: string): string | null {
  try {
    const url = new URL(href, base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

const NON_HTML =
  /\.(?:png|jpe?g|gif|webp|svg|avif|ico|css|js|mjs|json|xml|txt|pdf|zip|gz|mp4|webm|mp3|woff2?|ttf)$/i;

export type SampleCandidate = {
  url: string;
  source: "nominated" | "sitemap" | "internal_link";
  kind: PageKind;
};

/**
 * Picks a bounded same-origin sample. Nominated pages always come first and are never displaced;
 * discovered pages fill what is left, one of each kind before a second of any kind.
 */
export function choosePages(input: {
  origin: string;
  nominated: readonly string[];
  sitemapUrls: readonly string[];
  internalLinks: readonly string[];
  limit: number;
}): {
  chosen: SampleCandidate[];
  skipped: { url: string; reason: "limit" | "other_origin" | "invalid" | "not_html" }[];
} {
  const origin = new URL(input.origin).origin;
  const chosen: SampleCandidate[] = [];
  const skipped: { url: string; reason: "limit" | "other_origin" | "invalid" | "not_html" }[] = [];
  const seen = new Set<string>([`${origin}/`]);

  const consider = (raw: string, source: SampleCandidate["source"]): SampleCandidate | null => {
    const url = normalizePageUrl(raw, `${origin}/`);
    const nominated = source === "nominated";
    if (!url) {
      if (nominated) skipped.push({ url: raw.slice(0, 200), reason: "invalid" });
      return null;
    }
    if (seen.has(url)) return null;
    seen.add(url);
    const parsed = new URL(url);
    if (parsed.origin !== origin) {
      if (nominated) skipped.push({ url, reason: "other_origin" });
      return null;
    }
    if (NON_HTML.test(parsed.pathname)) {
      if (nominated) skipped.push({ url, reason: "not_html" });
      return null;
    }
    return { url, source, kind: classifyPage(url) };
  };

  for (const raw of input.nominated) {
    const candidate = consider(raw, "nominated");
    if (!candidate) continue;
    if (chosen.length < input.limit) chosen.push(candidate);
    else skipped.push({ url: candidate.url, reason: "limit" });
  }

  const discovered = [
    ...input.internalLinks.map((url) => consider(url, "internal_link")),
    ...input.sitemapUrls.slice(0, 500).map((url) => consider(url, "sitemap")),
  ].filter((candidate): candidate is SampleCandidate => candidate !== null);

  const byKind = new Map<PageKind, SampleCandidate[]>();
  for (const candidate of discovered) {
    const list = byKind.get(candidate.kind) ?? [];
    list.push(candidate);
    byKind.set(candidate.kind, list);
  }
  // Shorter paths are more likely to be the section page than a deep child.
  for (const list of byKind.values()) {
    list.sort((a, b) => a.url.length - b.url.length || a.url.localeCompare(b.url));
  }
  for (let round = 0; chosen.length < input.limit; round += 1) {
    let added = false;
    for (const kind of KIND_ORDER) {
      const next = byKind.get(kind)?.[round];
      if (!next || chosen.length >= input.limit) continue;
      chosen.push(next);
      added = true;
    }
    if (!added) break;
  }
  return { chosen, skipped };
}
