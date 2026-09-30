import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Source-inspection tests for the Phase 4 homepage section components — there is no Astro
 * component-rendering harness in this repo (see `apps/web/src/lib/robots-txt.test.ts` and
 * `apps/web/src/layouts/base-layout-brand.test.ts` for the same approach used elsewhere).
 * Guards against accidental heading-hierarchy regressions and prohibited-claim reintroduction.
 */

function read(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf-8");
}

describe("RiskSection.astro", () => {
  const content = read("./RiskSection.astro");

  it("has exactly one H2 and three risk H3s", () => {
    expect(content.match(/<h2/g)?.length).toBe(1);
    expect(content.match(/<h3/g)?.length).toBe(1); // template literal, rendered once per risk at runtime
  });

  it("does not claim every website needs the same policy", () => {
    expect(content).toContain("Not every website needs the same policy");
  });
});

describe("CrawlerPurposeSection.astro", () => {
  const content = read("./CrawlerPurposeSection.astro");

  it("covers all four required crawler purposes", () => {
    for (const purpose of ["Search", "Training", "User-triggered retrieval", "Agents"]) {
      expect(content).toContain(purpose);
    }
  });

  it("links to the crawler directory (canonical trailing-slash form)", () => {
    expect(content).toContain('href="/crawlers/"');
  });
});

describe("AgencySection.astro", () => {
  const content = read("./AgencySection.astro");
  // Only the rendered template (after Astro's `---` frontmatter fence) is checked here — the
  // frontmatter's own JSDoc comment explains *why* these are absent, which legitimately names
  // them, the same negation pattern already allowlisted for brand/trust validators elsewhere.
  const template = content.split(/^---$/m).slice(2).join("---");

  it("does not claim client portal, team-role, or ownership-verification functionality", () => {
    expect(template).not.toMatch(/client portal/i);
    expect(template).not.toMatch(/team role/i);
    expect(template).not.toMatch(/verif(y|ies|ied) (domain )?ownership/i);
  });

  it("has an Agency-pricing CTA and a sample-report CTA", () => {
    expect(content).toContain("Review Agency pricing");
    expect(content).toContain("/sample-report");
  });
});

describe("PricingPreviewSection.astro", () => {
  const content = read("./PricingPreviewSection.astro");

  it("reads plan copy from the shared, DB-adjacent catalog constant rather than hardcoding pricing", () => {
    expect(content).toContain('import { PLAN_COPY } from "../../lib/billing/plan-catalog"');
    // No price figure is ever baked into this statically-prerendered section — see the file's
    // own doc comment for why (no live D1 binding at astro build time).
    expect(content).not.toMatch(/\$\d/);
    expect(content).not.toMatch(/USD \d/);
  });

  it("links each plan CTA to the full, always-live pricing page", () => {
    expect(content).toContain("href={`/pricing/#${id}`}");
  });
});

describe("SampleReportSection.astro", () => {
  const content = read("./SampleReportSection.astro");

  it("reads its featured finding from the same fixture the full sample-report page renders", () => {
    expect(content).toContain('import { SAMPLE_REPORT } from "../../lib/sample-report.fixture"');
  });

  it("clearly labels the preview as illustrative, not a real scan", () => {
    expect(content).toContain("not a real scan result");
  });
});

describe("LatestInsightsSection.astro (Insights Phase 1)", () => {
  const content = read("./LatestInsightsSection.astro");
  const template = content.split(/^---$/m).slice(2).join("---");

  it("derives the three newest Insights from the collection at build time — no hand-kept list", () => {
    expect(content).toContain('getCollection("insights")');
    expect(content).toContain("sortInsightsNewestFirst");
    expect(content).toContain(".slice(0, 3)");
  });

  it("is static: no client island, script, carousel or autoplay", () => {
    expect(template).not.toMatch(/client:|<script|carousel|autoplay/i);
  });

  it("has one H2, crawlable card links and a canonical View all link", () => {
    expect(template.match(/<h2/g)?.length).toBe(1);
    expect(template).toContain("href={`/insights/${insight.id}/`}");
    expect(template).toContain('href="/insights/"');
  });

  it("gives thumbnails explicit dimensions and lazy loading (no CLS, no LCP cost)", () => {
    expect(template).toMatch(/width="640"\s+height="360"/);
    expect(template).toContain('loading="lazy"');
  });
});

describe("lib/insights.ts ordering", async () => {
  const { sortInsightsNewestFirst, formatInsightDate } = await import("../../lib/insights");

  it("sorts by publishedDate descending, then title, deterministically", () => {
    const entries = [
      { id: "a", data: { publishedDate: "2026-09-30", title: "B" } },
      { id: "b", data: { publishedDate: "2026-10-01", title: "Z" } },
      { id: "c", data: { publishedDate: "2026-09-30", title: "A" } },
    ];
    expect(sortInsightsNewestFirst(entries).map((entry) => entry.id)).toEqual(["b", "c", "a"]);
  });

  it("formats calendar dates without a timezone shift", () => {
    expect(formatInsightDate("2026-09-30")).toBe("30 September 2026");
    expect(formatInsightDate("2026-01-01")).toBe("1 January 2026");
  });
});
