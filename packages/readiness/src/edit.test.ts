import { describe, expect, it } from "vitest";
import { evaluateRobots, parseRobotsTxt } from "@crawlpact/robots";
import { crawlerAccess, diffLines, setCrawlerAccess } from "./edit";
import { readPreferences } from "./preferences";

const access = (text: string, token: string, path: string) =>
  evaluateRobots(parseRobotsTxt(text), token, path, { semantics: "rfc9309_2026_12b" }).result;

const FILE = `# Rules for example.com
User-agent: *
Disallow: /private/
Allow: /
Content-Signal: search=yes

# Partner bots
User-agent: GPTBot
User-agent: CCBot
Disallow: /drafts/

Sitemap: https://example.com/sitemap.xml
`;

describe("setCrawlerAccess", () => {
  it("blocks one crawler and leaves every other rule and comment alone", () => {
    const next = setCrawlerAccess(FILE, "ClaudeBot", "block");
    expect(access(next, "ClaudeBot", "/")).toBe("blocked");
    expect(access(next, "Bingbot", "/")).toBe("allowed");
    expect(diffLines(FILE, next).filter((l) => l.type === "removed")).toEqual([]);
    expect(next).toContain("# Partner bots");
  });

  it("keeps private paths private when it allows a crawler that follows the wildcard group", () => {
    const blocked = "User-agent: *\nDisallow: /\nDisallow: /private/\n";
    const next = setCrawlerAccess(blocked, "OAI-SearchBot", "allow");
    expect(access(next, "OAI-SearchBot", "/")).toBe("allowed");
    expect(access(next, "OAI-SearchBot", "/private/report.pdf")).toBe("blocked");
    expect(access(next, "GPTBot", "/")).toBe("blocked");
  });

  it("splits a shared group instead of changing the other crawler in it", () => {
    const next = setCrawlerAccess(FILE, "GPTBot", "block");
    expect(access(next, "GPTBot", "/")).toBe("blocked");
    expect(access(next, "CCBot", "/")).toBe("allowed");
    expect(access(next, "CCBot", "/drafts/a")).toBe("blocked");
  });

  it("goes back and forth, keeps Windows line endings and works on an empty file", () => {
    for (const start of [FILE, FILE.replaceAll("\n", "\r\n"), ""]) {
      const blocked = setCrawlerAccess(start, "GPTBot", "block");
      expect(crawlerAccess(blocked, "GPTBot")).toBe("block");
      const allowed = setCrawlerAccess(blocked, "GPTBot", "allow");
      expect(crawlerAccess(allowed, "GPTBot")).toBe("allow");
      expect(/[^\r]\n/.test(blocked)).toBe(!start.includes("\r\n"));
    }
  });

  it("shows a small diff for a small change", () => {
    expect(diffLines("a\nb\nc", "a\nx\nc").map((l) => l.type)).toEqual([
      "unchanged",
      "removed",
      "added",
      "unchanged",
    ]);
  });
});

describe("readPreferences", () => {
  // Figure 2 and table 1 of draft-ietf-aipref-attach-05.
  const DRAFT = `User-Agent: *
Allow: /
Disallow: /never/
Content-Usage: train-ai=n
Content-Usage: /ai-ok/ train-ai=y

User-Agent: ExampleBot
Allow: /
Content-Usage: train-ai=y
`;
  const read = (crawler: string, path: string, header?: string) =>
    readPreferences({ robots: DRAFT, crawler, path, header });

  it("matches the draft's own example table", () => {
    expect(read("OtherBot", "/test").preferences["train-ai"]).toBe("disallowed");
    expect(read("OtherBot", "/ai-ok/test").preferences["train-ai"]).toBe("allowed");
    expect(read("OtherBot", "/never/test")).toMatchObject({
      crawl: "blocked",
      preferences: { "train-ai": "unknown" },
    });
    expect(read("ExampleBot", "/test").preferences["train-ai"]).toBe("allowed");
  });

  it("uses the most restrictive statement when the header and robots.txt disagree", () => {
    const r = read("ExampleBot", "/test", "train-ai=n, search=y");
    expect(r.preferences).toEqual({
      "train-ai": "disallowed",
      "ai-use": "unknown",
      search: "allowed",
    });
  });

  it("reads the separate training group, which the wildcard group never sets", () => {
    const token = (robots: string, path: string) =>
      readPreferences({ robots, crawler: "ClaudeBot", path }).trainingToken;
    const own = "User-agent: __usage_ai-training\nDisallow: /\nAllow: /press-kit/\n";
    expect(token(own, "/blog")).toBe("disallowed");
    expect(token(own, "/press-kit/logo")).toBe("allowed");
    expect(token("User-agent: *\nDisallow: /\n", "/blog")).toBe("unknown");
  });

  it("reports what it cannot read and never guesses", () => {
    const r = readPreferences({
      robots: "Content-Usage: train-ai=n\nUser-agent: *\nContent-Usage: train-ai=maybe, ai=n\n",
      crawler: "AnyBot",
      path: "/",
    });
    expect(r.preferences["train-ai"]).toBe("unknown");
    expect(r.problems).toHaveLength(3);
  });
});
