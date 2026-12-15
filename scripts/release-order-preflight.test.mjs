import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  evaluateReleaseOrder,
  parseCaveats,
  parseSeedCrawlerNames,
  readCrawlerPageNames,
} from "./release-order-preflight.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

// The 24 crawler names of production registry release 2026.09.1 (public crawler identities).
const REGISTRY_2026_09_1 = [
  "Amazonbot",
  "Amzn-SearchBot",
  "Amzn-User",
  "Applebot",
  "Applebot-Extended",
  "Bingbot",
  "CCBot",
  "ChatGPT-User",
  "Claude-SearchBot",
  "Claude-User",
  "ClaudeBot",
  "GPTBot",
  "Google-CloudVertexBot",
  "Google-Extended",
  "GoogleOther",
  "Googlebot",
  "Meta-ExternalAds",
  "Meta-ExternalAgent",
  "Meta-ExternalFetcher",
  "Meta-WebIndexer",
  "OAI-AdsBot",
  "OAI-SearchBot",
  "Perplexity-User",
  "PerplexityBot",
];

const rows = (names, versionId = "v1") =>
  names.map((name) => ({ version_id: versionId, version_label: "2026.09.1", name }));

const PRE = {
  pageNames: ["GPTBot", "ChatGPT-User"],
  seedCrawlerNames: ["GPTBot", "ChatGPT-User"],
  caveatKeys: ["ChatGPT-User", "Google-Agent"],
  pending: ["Google-Agent"],
  activeRows: rows(["GPTBot", "ChatGPT-User"]),
};

describe("evaluateReleaseOrder", () => {
  it("accepts a pre-activation, caveat-only candidate", () => {
    expect(evaluateReleaseOrder(PRE)).toMatchObject({ ok: true, errors: [] });
  });

  it("accepts the post-activation candidate once the registry has the crawler", () => {
    const result = evaluateReleaseOrder({
      ...PRE,
      pageNames: [...PRE.pageNames, "Google-Agent"],
      seedCrawlerNames: [...PRE.seedCrawlerNames, "Google-Agent"],
      pending: [],
      activeRows: rows(["GPTBot", "ChatGPT-User", "Google-Agent"]),
    });
    expect(result).toMatchObject({ ok: true, errors: [] });
  });

  it("rejects a public page for a crawler the active registry does not have (R1)", () => {
    const result = evaluateReleaseOrder({ ...PRE, pageNames: [...PRE.pageNames, "DuckAssistBot"] });
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toMatch(/R1: .*DuckAssistBot/);
  });

  it("rejects a seed crawler row the active registry does not have (R2)", () => {
    const result = evaluateReleaseOrder({
      ...PRE,
      seedCrawlerNames: [...PRE.seedCrawlerNames, "DuckAssistBot"],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toMatch(/R2: .*DuckAssistBot/);
  });

  it("rejects a stale pre-activation artifact after activation (R3)", () => {
    const result = evaluateReleaseOrder({
      ...PRE,
      activeRows: rows(["GPTBot", "ChatGPT-User", "Google-Agent"]),
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toMatch(/R3: .*Google-Agent/);
  });

  it("rejects a pending crawler without a caveat, and a caveat for an unknown crawler (R4)", () => {
    const missing = evaluateReleaseOrder({ ...PRE, caveatKeys: ["ChatGPT-User"] });
    expect(missing.errors.join("\n")).toMatch(/R4: pending crawler "Google-Agent" has no/);
    const orphan = evaluateReleaseOrder({ ...PRE, pending: [] });
    expect(orphan.errors.join("\n")).toMatch(/R4: caveat for "Google-Agent"/);
  });

  it("fails closed when the active registry state is unknown", () => {
    expect(evaluateReleaseOrder({ ...PRE, activeRows: [] }).ok).toBe(false);
    expect(
      evaluateReleaseOrder({
        ...PRE,
        activeRows: [...rows(["GPTBot"], "v1"), ...rows(["GPTBot"], "v2")],
      }).ok,
    ).toBe(false);
    expect(
      evaluateReleaseOrder({ ...PRE, activeRows: [{ version_id: "v1", name: null }] }).ok,
    ).toBe(false);
  });
});

describe("parsers", () => {
  it("reads seed crawler names across quoted semicolons and escaped quotes", () => {
    const sql = `INSERT OR IGNORE INTO crawlers (id, operator_id, name) VALUES
      ('crw_a', 'op_x', 'Alpha', 'Alpha', 'search', 'uses ; inside', 'u'),
      -- comment with ; in it
      ('crw_b', 'op_x', 'O''Brien', 'B', 'search', 'd', 'u');
      INSERT INTO other (id) VALUES ('crw_z', 'op', 'NotACrawler');`;
    expect(parseSeedCrawlerNames(sql)).toEqual(["Alpha", "O'Brien"]);
  });

  it("reads caveat keys and the pending list, ignoring comments", () => {
    const source = `export const ROBOTS_COMPLIANCE_CAVEATS: Readonly<Record<string, string>> = {
  "A-User":
    "text",
  // "Commented-Out": "x",
  "B-Agent": "text",
};

export const CAVEATS_PENDING_REGISTRY_ACTIVATION: readonly string[] = ["B-Agent"];`;
    expect(parseCaveats(source)).toEqual({
      caveatKeys: ["A-User", "B-Agent"],
      pending: ["B-Agent"],
    });
  });
});

describe("the current source tree", () => {
  it("is deployable while production registry 2026.09.1 is active", () => {
    const { caveatKeys, pending } = parseCaveats(
      readFileSync(
        path.join(REPO_ROOT, "packages/registry/src/robots-compliance-caveats.ts"),
        "utf8",
      ),
    );
    const result = evaluateReleaseOrder({
      pageNames: readCrawlerPageNames(REPO_ROOT),
      seedCrawlerNames: parseSeedCrawlerNames(
        readFileSync(path.join(REPO_ROOT, "packages/database/seed/reference-data.sql"), "utf8"),
      ),
      caveatKeys,
      pending,
      activeRows: rows(REGISTRY_2026_09_1),
    });
    // When a genuine registry release activates new crawlers, update REGISTRY_2026_09_1 to the
    // new active release in the same PR that restores the post-activation pages and seed rows.
    expect(result.errors).toEqual([]);
  });
});
