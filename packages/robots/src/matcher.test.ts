import { describe, expect, it } from "vitest";
import {
  normalizePathForMatching,
  patternMatches,
  truncateToUtf8Bytes,
  utf8ByteLength,
} from "./matcher";
import { parseRobotsTxt } from "./parser";
import { evaluateRobots } from "./evaluator";

/** The pre-2026-12-08 regex matcher, kept here only as the equivalence oracle. */
function legacyRegexMatches(pattern: string, anchored: boolean, path: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}${anchored ? "$" : ""}`).test(path);
}

/** Deterministic PRNG so the equivalence corpus is reproducible. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("patternMatches", () => {
  it("is equivalent to the legacy regex matcher on a 20,000-case random corpus", () => {
    const random = mulberry32(20261208);
    const alphabet = ["/", "a", "b", ".", "*", "$", "?", "="];
    const pick = (length: number, allowStar: boolean) =>
      Array.from({ length }, () => {
        const char = alphabet[Math.floor(random() * alphabet.length)]!;
        return !allowStar && char === "*" ? "a" : char;
      }).join("");
    for (let index = 0; index < 20_000; index += 1) {
      const pattern = `/${pick(Math.floor(random() * 6), true)}`;
      const path = `/${pick(Math.floor(random() * 8), false)}`;
      const anchored = random() < 0.3;
      expect(
        patternMatches(pattern, anchored, path),
        `${pattern}${anchored ? "$" : ""} vs ${path}`,
      ).toBe(legacyRegexMatches(pattern, anchored, path));
    }
  });

  it("handles prefix, wildcard and anchor forms", () => {
    expect(patternMatches("/admin", false, "/admin/x")).toBe(true);
    expect(patternMatches("/admin", true, "/admin/x")).toBe(false);
    expect(patternMatches("/*.pdf", true, "/a/b.pdf")).toBe(true);
    expect(patternMatches("/*.pdf", true, "/a/b.pdf?x")).toBe(false);
    expect(patternMatches("/*.pdf", false, "/a/b.pdf?x")).toBe(true);
    expect(patternMatches("/a*b*c", true, "/abc")).toBe(true);
    expect(patternMatches("/a*bc", true, "/abc")).toBe(true);
    expect(patternMatches("/ab*bc", true, "/abc")).toBe(false);
  });

  it("stays fast on pathological wildcard input (ReDoS regression)", () => {
    const pattern = `/${"*a".repeat(2000)}b`;
    const path = `/${"a".repeat(4000)}`;
    const started = performance.now();
    expect(patternMatches(pattern, false, path)).toBe(false);
    expect(patternMatches(pattern, true, path)).toBe(false);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("evaluates a whole pathological robots.txt quickly", () => {
    const rules = Array.from({ length: 500 }, (_, i) => `Disallow: /${"*x".repeat(40)}${i}`);
    const text = `User-agent: *\n${rules.join("\n")}\n`;
    const parsed = parseRobotsTxt(text);
    const started = performance.now();
    for (let i = 0; i < 50; i += 1) {
      evaluateRobots(parsed, "GPTBot", `/${"x".repeat(1500)}`, { semantics: "rfc9309_2026_12" });
    }
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("normalizePathForMatching", () => {
  it("decodes percent-encoded unreserved octets", () => {
    expect(normalizePathForMatching("/%7Euser")).toBe("/~user");
    expect(normalizePathForMatching("/%41bc")).toBe("/Abc");
  });
  it("keeps reserved octets encoded with upper-case hex", () => {
    expect(normalizePathForMatching("/a%2fb")).toBe("/a%2Fb");
    expect(normalizePathForMatching("/a%3Fb")).toBe("/a%3Fb");
  });
  it("percent-encodes non-ASCII as UTF-8", () => {
    expect(normalizePathForMatching("/ü")).toBe("/%C3%BC");
    expect(normalizePathForMatching("/😀")).toBe("/%F0%9F%98%80");
  });
  it("leaves pattern syntax and malformed escapes literal", () => {
    expect(normalizePathForMatching("/*.pdf$")).toBe("/*.pdf$");
    expect(normalizePathForMatching("/100%")).toBe("/100%");
    expect(normalizePathForMatching("/%zz")).toBe("/%zz");
  });
});

describe("UTF-8 byte bounds", () => {
  it("measures bytes, not UTF-16 units", () => {
    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("ü")).toBe(2);
    expect(utf8ByteLength("€")).toBe(3);
    expect(utf8ByteLength("😀")).toBe(4);
  });
  it("never splits a code point when truncating", () => {
    expect(truncateToUtf8Bytes("aü", 2)).toBe("a");
    expect(truncateToUtf8Bytes("a😀b", 4)).toBe("a");
    expect(truncateToUtf8Bytes("a😀b", 5)).toBe("a😀");
  });
  it("bounds parsing at 512,000 bytes for multi-byte files", () => {
    const line = "# ü\n"; // 5 bytes, 4 UTF-16 units
    const text = `User-agent: *\nDisallow: /x\n${line.repeat(110_000)}`;
    const parsed = parseRobotsTxt(text);
    expect(parsed.issues.some((issue) => issue.code === "OVERSIZED_FILE")).toBe(true);
    expect(utf8ByteLength(parsed.lines.map((l) => l.raw).join("\n"))).toBeLessThanOrEqual(512_000);
  });
});
