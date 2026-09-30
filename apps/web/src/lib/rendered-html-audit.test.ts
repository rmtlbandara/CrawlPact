import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  auditImages,
  auditJsonLd,
  DECORATIVE_IMAGE_SOURCES,
  extractH1Text,
  extractTitle,
} from "./rendered-html-audit";

const ICON = "/branding/crawlpact-icon.webp";

describe("auditImages — WCAG alt rules (not Bing's empty-alt heuristic)", () => {
  it("fails an image with no alt attribute at all", () => {
    const { issues } = auditImages(`<img src="/og/x.png" class="a">`);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("no alt attribute");
  });

  it("passes the decorative BrandMark beside the visible wordmark, inside a named link", () => {
    const html = `<a href="/" aria-label="CrawlPact home"><img src="${ICON}" alt="" aria-hidden="true" class="size-8"> CrawlPact</a>`;
    expect(auditImages(html)).toEqual({
      issues: [],
      summary: { total: 1, decorative: 1, informative: 0 },
    });
  });

  it('fails alt="" on an image that is not marked decorative', () => {
    expect(auditImages(`<img src="${ICON}" alt="">`).issues).toHaveLength(1);
  });

  it('fails alt="" on an unreviewed (possibly meaningful) image even when aria-hidden', () => {
    const { issues } = auditImages(`<img src="/charts/score.png" alt="" aria-hidden="true">`);
    expect(issues[0]).toContain("not a reviewed decorative asset");
  });

  it("passes an informative image with real alt text", () => {
    expect(auditImages(`<img src="/logo.png" alt="Acme Agency">`).issues).toEqual([]);
  });

  it("fails informative alt text that is hidden from assistive technology", () => {
    expect(auditImages(`<img src="/x.png" alt="Chart" aria-hidden="true">`).issues).toHaveLength(1);
  });

  it("fails a link whose only content is a decorative image (no accessible name)", () => {
    const html = `<a href="/"><img src="${ICON}" alt="" aria-hidden="true"></a>`;
    expect(auditImages(html).issues.some((issue) => issue.includes("no accessible name"))).toBe(
      true,
    );
  });

  it("passes a link whose only content is an image with functional alt text", () => {
    expect(
      auditImages(`<a href="/"><img src="/logo.png" alt="CrawlPact home"></a>`).issues,
    ).toEqual([]);
  });

  it("the reviewed decorative sources match what BrandMark actually renders", () => {
    for (const component of ["../components/BrandMark.astro", "../components/BrandMark.tsx"]) {
      const source = readFileSync(fileURLToPath(new URL(component, import.meta.url)), "utf-8");
      expect(source).toContain(`src="${ICON}"`);
      expect(source).toContain('alt=""');
      expect(source).toContain('aria-hidden="true"');
    }
    expect(DECORATIVE_IMAGE_SOURCES).toContain(ICON);
  });
});

describe("auditJsonLd", () => {
  const graph = (nodes: unknown[]) =>
    `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": nodes })}</script>`;
  const base = [{ "@type": "Organization" }, { "@type": "WebSite" }];

  it("fails malformed JSON-LD", () => {
    expect(auditJsonLd(`<script type="application/ld+json">{nope</script>`, null)[0]).toContain(
      "does not parse",
    );
  });

  it("fails an Article headline that carries the search-title brand suffix", () => {
    const html = graph([
      ...base,
      {
        "@type": "Article",
        headline: "GPTBot vs. OAI-SearchBot | CrawlPact",
        datePublished: "2026-01-01",
        url: "https://crawlpact.com/guides/x/",
      },
    ]);
    expect(auditJsonLd(html, "https://crawlpact.com/guides/x/")).toHaveLength(1);
  });

  it("passes a well-formed Article + BreadcrumbList", () => {
    const html = graph([
      ...base,
      {
        "@type": "Article",
        headline: "GPTBot vs. OAI-SearchBot",
        datePublished: "2026-01-01",
        url: "https://crawlpact.com/guides/x/",
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Guides",
            item: "https://crawlpact.com/guides/",
          },
          { "@type": "ListItem", position: 2, name: "X", item: "https://crawlpact.com/guides/x/" },
        ],
      },
    ]);
    expect(auditJsonLd(html, "https://crawlpact.com/guides/x/")).toEqual([]);
  });

  const post = {
    "@type": "BlogPosting",
    headline: "IndexNow vs XML Sitemaps: What Each One Does for Search Discovery",
    datePublished: "2026-09-30",
    url: "https://crawlpact.com/insights/x/",
  };

  it("applies the same article rules to an Insights BlogPosting", () => {
    expect(auditJsonLd(graph([...base, post]), "https://crawlpact.com/insights/x/")).toEqual([]);
    const branded = { ...post, headline: `${post.headline} | CrawlPact` };
    expect(
      auditJsonLd(graph([...base, branded]), "https://crawlpact.com/insights/x/"),
    ).toHaveLength(1);
    const noDate = { ...post, datePublished: undefined };
    expect(auditJsonLd(graph([...base, noDate]), "https://crawlpact.com/insights/x/")).toContain(
      "Article has no datePublished",
    );
  });

  it("fails a page carrying both an Article and a BlogPosting node for the same article", () => {
    const html = graph([...base, post, { ...post, "@type": "Article" }]);
    expect(auditJsonLd(html, "https://crawlpact.com/insights/x/").join(" ")).toContain(
      "exactly one is allowed",
    );
  });
});

describe("extractTitle / extractH1Text", () => {
  it("decodes the entities Astro emits", () => {
    expect(extractTitle("<title>Meta&#39;s crawlers &amp; more | CrawlPact</title>")).toBe(
      "Meta's crawlers & more | CrawlPact",
    );
    expect(extractH1Text(`<h1 class="x">A crawler shows &#39;Resource unavailable&#39;</h1>`)).toBe(
      "A crawler shows 'Resource unavailable'",
    );
  });
});

describe("auditJsonLd — BreadcrumbList origin", () => {
  const page = (itemUrl: string) =>
    `<script type="application/ld+json">${JSON.stringify({
      "@graph": [
        { "@type": "Organization" },
        { "@type": "WebSite" },
        {
          "@type": "BreadcrumbList",
          itemListElement: [{ "@type": "ListItem", position: 1, name: "Guides", item: itemUrl }],
        },
      ],
    })}</script>`;

  it("accepts breadcrumbs on the canonical origin in any environment (CI builds on http://localhost)", () => {
    expect(
      auditJsonLd(page("http://localhost:4321/guides/"), "http://localhost:4321/guides/x/"),
    ).toEqual([]);
    expect(
      auditJsonLd(page("https://crawlpact.com/guides/"), "https://crawlpact.com/guides/x/"),
    ).toEqual([]);
  });

  it("rejects relative and cross-origin breadcrumb URLs", () => {
    expect(auditJsonLd(page("/guides/"), "https://crawlpact.com/guides/x/")).toHaveLength(1);
    expect(
      auditJsonLd(page("https://evil.example/guides/"), "https://crawlpact.com/guides/x/"),
    ).toHaveLength(1);
  });
});
