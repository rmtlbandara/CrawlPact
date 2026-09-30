import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { describe, expect, it } from "vitest";
import {
  assessRenderedTitle,
  assessSeoTitleSource,
  editorialDocumentTitle,
  guideDocumentTitle,
  TITLE_MAX_LENGTH,
  titleLength,
  type GuideTitleFields,
} from "./seo-title";

const GUIDES_DIR = fileURLToPath(new URL("../content/guides/", import.meta.url));
const INSIGHTS_DIR = fileURLToPath(new URL("../content/insights/", import.meta.url));

function loadGuides(dir: string = GUIDES_DIR): (GuideTitleFields & { id: string })[] {
  return readdirSync(dir)
    .filter((file) => file.endsWith(".md"))
    .map((file) => {
      const raw = readFileSync(`${dir}${file}`, "utf-8");
      const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(raw)?.[1] ?? "";
      const data = parseYaml(frontmatter) as GuideTitleFields;
      return { id: file.slice(0, -3), title: data.title, seoTitle: data.seoTitle };
    });
}

/**
 * The 17 guides the 2026-09-29 Bing Site Scan flagged as "Title too long" (>70 rendered chars) —
 * docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md. Kept as an explicit list so a future
 * slug change or deletion can't silently drop one from coverage.
 */
const BING_FLAGGED_GUIDES = [
  "amazonbot-vs-amzn-searchbot-vs-amzn-user",
  "metas-four-crawlers-explained",
  "applebot-vs-applebot-extended",
  "policy-health-score-dropped-between-scans",
  "robots-txt-rule-not-blocking-a-crawler",
  "blocking-ai-training-while-staying-visible-in-ai-search",
  "claudebot-vs-claude-user-vs-claude-searchbot",
  "should-you-block-ccbot",
  "how-to-block-only-ai-training-crawlers",
  "rsl-or-content-signals-not-detected",
  "perplexitybot-vs-perplexity-user",
  "gptbot-vs-oai-searchbot-vs-chatgpt-user",
  "google-extended-vs-googlebot",
  "rsl-vs-content-signals-vs-robots-txt",
  "robots-txt-vs-meta-robots-vs-x-robots-tag",
  "crawler-shows-resource-unavailable",
  "how-to-publish-an-rsl-declaration",
];

describe("every guide's final rendered <title>", () => {
  const guides = loadGuides();

  it("covers every Bing-flagged guide (slugs unchanged)", () => {
    const ids = new Set(guides.map((guide) => guide.id));
    for (const slug of BING_FLAGGED_GUIDES) expect(ids.has(slug), slug).toBe(true);
  });

  for (const guide of guides) {
    it(`${guide.id}: passes the rendered-title rules`, () => {
      const rendered = guideDocumentTitle(guide);
      expect(assessRenderedTitle(rendered).errors).toEqual([]);
      expect(assessSeoTitleSource(guide)).toEqual([]);
      expect(titleLength(rendered)).toBeLessThanOrEqual(TITLE_MAX_LENGTH);
    });
  }

  it("keeps every rendered guide title unique", () => {
    const rendered = guides.map(guideDocumentTitle);
    expect(new Set(rendered).size).toBe(rendered.length);
  });

  it("only uses seoTitle where the editorial title would otherwise render too long", () => {
    for (const guide of guides.filter((g) => g.seoTitle !== undefined)) {
      const withoutSeo = guideDocumentTitle({ title: guide.title });
      expect(titleLength(withoutSeo), guide.id).toBeGreaterThan(65);
    }
  });
});

/**
 * Insights (Phase 1, 2026-09-30) use the same title model through `editorialDocumentTitle` — one
 * implementation, so guides and Insights can never drift onto different title rules.
 */
describe("every Insight's final rendered <title>", () => {
  const insights = loadGuides(INSIGHTS_DIR);
  const guideTitles = new Set(loadGuides().map(guideDocumentTitle));

  it("has at least one Insight to check", () => {
    expect(insights.length).toBeGreaterThan(0);
  });

  for (const insight of insights) {
    it(`${insight.id}: passes the rendered-title rules`, () => {
      const rendered = editorialDocumentTitle(insight);
      expect(assessRenderedTitle(rendered).errors).toEqual([]);
      expect(assessSeoTitleSource(insight)).toEqual([]);
      expect(titleLength(rendered)).toBeLessThanOrEqual(TITLE_MAX_LENGTH);
      expect(guideTitles.has(rendered), "collides with a guide title").toBe(false);
    });
  }

  it("only uses seoTitle where the editorial title would otherwise render too long", () => {
    for (const insight of insights.filter((entry) => entry.seoTitle !== undefined)) {
      expect(
        titleLength(editorialDocumentTitle({ title: insight.title })),
        insight.id,
      ).toBeGreaterThan(65);
    }
  });

  it("guideDocumentTitle is the same function as editorialDocumentTitle", () => {
    expect(guideDocumentTitle).toBe(editorialDocumentTitle);
  });
});

describe("guideDocumentTitle", () => {
  it("prefers seoTitle and appends the single brand suffix", () => {
    expect(guideDocumentTitle({ title: "Long editorial headline", seoTitle: "Short" })).toBe(
      "Short | CrawlPact",
    );
    expect(guideDocumentTitle({ title: "Editorial" })).toBe("Editorial | CrawlPact");
  });
});

describe("assessRenderedTitle", () => {
  it("fails empty, over-length, double-branded, truncated and stuffed titles", () => {
    expect(assessRenderedTitle("").errors).not.toEqual([]);
    expect(assessRenderedTitle(`${"x".repeat(60)} | CrawlPact`).errors).not.toEqual([]);
    expect(assessRenderedTitle("Guide | CrawlPact Guides | CrawlPact").errors).not.toEqual([]);
    expect(assessRenderedTitle("GPTBot vs. OAI-Sear… | CrawlPact").errors).not.toEqual([]);
    expect(assessRenderedTitle("GPTBot vs. OAI- | CrawlPact").errors).not.toEqual([]);
    expect(assessRenderedTitle("AI crawler AI crawler AI crawler | CrawlPact").errors).not.toEqual(
      [],
    );
  });

  it("warns (without failing) between 66 and 70 characters", () => {
    const title = `${"x".repeat(56)} | CrawlPact`; // 68
    const result = assessRenderedTitle(title);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toHaveLength(1);
  });

  it("passes a normal title", () => {
    expect(assessRenderedTitle("GPTBot vs. OAI-SearchBot vs. ChatGPT-User | CrawlPact")).toEqual({
      errors: [],
      warnings: [],
    });
  });
});

describe("assessSeoTitleSource", () => {
  it("rejects a slice that cuts a crawler token mid-word", () => {
    expect(
      assessSeoTitleSource({ title: "GPTBot vs. OAI-SearchBot", seoTitle: "GPTBot vs. OAI-Sea" }),
    ).not.toEqual([]);
  });

  it("accepts a prefix that ends at a phrase boundary", () => {
    expect(
      assessSeoTitleSource({
        title: "GPTBot vs. OAI-SearchBot: which should you block?",
        seoTitle: "GPTBot vs. OAI-SearchBot",
      }),
    ).toEqual([]);
  });

  it("rejects a brand inside seoTitle and a no-op seoTitle", () => {
    expect(assessSeoTitleSource({ title: "A", seoTitle: "B | CrawlPact" })).not.toEqual([]);
    expect(assessSeoTitleSource({ title: "Same", seoTitle: "Same" })).not.toEqual([]);
  });
});
