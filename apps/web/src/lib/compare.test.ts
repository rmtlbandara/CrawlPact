import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import {
  CAPABILITY_KEYS,
  CAPABILITY_VALUES,
  COMPETITOR_CATEGORIES,
  CRAWLPACT_CAPABILITIES,
  PROTECTED_INTENT_OWNERS,
  comparisonDocumentTitle,
  comparisonImagePaths,
  newestComparisonDate,
  normalizeIntent,
} from "./compare";
import { assessRenderedTitle } from "./seo-title";

const CONTENT = fileURLToPath(new URL("../content/comparisons/", import.meta.url));
const comparisons = readdirSync(CONTENT)
  .filter((file) => file.endsWith(".md"))
  .map((file) => {
    const raw = readFileSync(`${CONTENT}${file}`, "utf8");
    return { id: file.slice(0, -3), data: parseYaml(/^---\n([\s\S]*?)\n---\n/.exec(raw)![1]!) };
  });

describe("/compare/ vocabulary", () => {
  it("states CrawlPact's own scope honestly: one audit capability, no enforcement or traffic claims", () => {
    expect(Object.keys(CRAWLPACT_CAPABILITIES).sort()).toEqual([...CAPABILITY_KEYS].sort());
    expect(CRAWLPACT_CAPABILITIES.declaredPolicyAudit.value).toBe("yes");
    for (const key of [
      "liveTrafficVisibility",
      "requestEnforcement",
      "aiAnswerVisibility",
      "licensingMonetization",
      "requestIdentification",
    ] as const) {
      expect(CRAWLPACT_CAPABILITIES[key].value, key).toBe("no");
    }
  });

  it("never uses a scoreboard vocabulary", () => {
    expect(CAPABILITY_VALUES).toContain("not-verified");
    expect(CAPABILITY_VALUES.join(" ")).not.toMatch(/score|star|best|winner/i);
  });

  it("gives every comparison descriptive, distinct image filenames", () => {
    const paths = comparisons.map((entry) => comparisonImagePaths(entry.id));
    expect(new Set(paths.map((p) => p.og)).size).toBe(comparisons.length);
    expect(comparisonImagePaths("tollbit").og).toBe("/og/compare/crawlpact-vs-tollbit.png");
  });

  it("renders every comparison <title> within the title policy, without a double brand suffix", () => {
    for (const entry of comparisons) {
      const title = comparisonDocumentTitle(entry.data);
      expect(assessRenderedTitle(title).errors, title).toEqual([]);
      expect(title.startsWith("CrawlPact vs ")).toBe(true);
    }
  });

  it("covers each launch category exactly once", () => {
    expect(comparisons.map((entry) => entry.data.competitorCategory).sort()).toEqual(
      [...COMPETITOR_CATEGORIES].sort(),
    );
  });

  it("derives the hub lastmod from content dates, never the build clock", () => {
    expect(newestComparisonDate(comparisons)).toBe(
      comparisons
        .map((e) => e.data.updatedDate ?? e.data.publishedDate)
        .sort()
        .at(-1),
    );
    expect(newestComparisonDate([])).toBeUndefined();
  });

  it("keeps intent ownership collision-free and away from protected owners", () => {
    const protectedSet = new Set(
      PROTECTED_INTENT_OWNERS.map((item) => normalizeIntent(item.intent)),
    );
    const claimed = comparisons.flatMap((entry) => [
      entry.data.primaryIntent,
      ...(entry.data.secondaryIntents ?? []),
    ]);
    const normalized = claimed.map(normalizeIntent);
    expect(new Set(normalized).size).toBe(normalized.length);
    for (const intent of normalized) expect(protectedSet.has(intent), intent).toBe(false);
    expect(normalizeIntent("CrawlPact  vs. Cloudflare!")).toBe("crawlpact vs. cloudflare");
  });

  it("explains every competitor capability cell", () => {
    for (const entry of comparisons) {
      for (const key of CAPABILITY_KEYS) {
        const cell = entry.data.capabilities[key];
        expect(CAPABILITY_VALUES, `${entry.id}.${key}`).toContain(cell.value);
        expect(cell.note.length, `${entry.id}.${key}`).toBeGreaterThanOrEqual(10);
      }
    }
  });
});
