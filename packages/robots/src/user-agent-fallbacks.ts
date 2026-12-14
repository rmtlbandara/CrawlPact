/**
 * Operator-documented User-agent fallbacks (ruleset 2026.12.2, robots
 * semantics `rfc9309_2026_12b`).
 *
 * RFC 9309 §2.2.1 says a crawler uses the group naming its own product
 * token, and otherwise the `*` group. A few operators document an extra step:
 * if no group names their crawler but a group names another crawler, they
 * follow that other crawler's group instead of `*`. CrawlPact models such a
 * fallback only when the operator itself documents it, in its own words, on
 * a page it controls. This table is the single governed place for them.
 *
 * Rules for adding an entry (see docs/registry/SOURCE_VERIFICATION_POLICY.md):
 * - cite the operator's own page, its publication date and the exact
 *   sentence that states the fallback;
 * - a vague statement ("other search bots") is not deterministic enough to
 *   model — record a compliance caveat in the registry instead;
 * - any change to this table changes evaluation results, so it ships in a new
 *   ruleset (packages/policy/src/ruleset.ts) with a new semantics value, never
 *   as an edit to an existing one. Scans recorded under an older ruleset must
 *   replay unchanged.
 *
 * Keys and fallback tokens are lower-case and compared case-insensitively and
 * exactly: `Applebot-Extended` does NOT inherit Applebot's fallback.
 */
export type UserAgentFallback = {
  /** Lower-case tokens to try, in order, when no group names the crawler. */
  readonly fallbackTokens: readonly string[];
  /** Display form of each fallback token, for explanations. */
  readonly fallbackDisplay: Readonly<Record<string, string>>;
  /** Display form of the crawler token. */
  readonly crawlerDisplay: string;
  /** Who documents the fallback (the crawler's operator). */
  readonly documentedBy: string;
  readonly sourceUrl: string;
  /** Publication date of the cited page (YYYY-MM-DD). */
  readonly sourcePublished: string;
  /** The operator's own sentence stating the fallback. */
  readonly quote: string;
};

const FALLBACKS_2026_12B: ReadonlyMap<string, UserAgentFallback> = new Map([
  [
    "applebot",
    Object.freeze({
      fallbackTokens: Object.freeze(["googlebot"]),
      fallbackDisplay: Object.freeze({ googlebot: "Googlebot" }),
      crawlerDisplay: "Applebot",
      documentedBy: "Apple",
      // "About Applebot", Apple Support, published 2026-09-04 (verified 2026-12-14).
      sourceUrl: "https://support.apple.com/en-us/119829",
      sourcePublished: "2026-09-04",
      quote:
        "If robots instructions don't mention Applebot but mention Googlebot, the Apple robot will follow Googlebot instructions.",
    }),
  ],
]);

/** The documented fallback for a crawler token under semantics `rfc9309_2026_12b`, if any. */
export function userAgentFallbackFor(crawlerToken: string): UserAgentFallback | null {
  return FALLBACKS_2026_12B.get(crawlerToken.trim().toLowerCase()) ?? null;
}

/** Every documented fallback, keyed by lower-case crawler token (read-only). */
export function listUserAgentFallbacks(): ReadonlyMap<string, UserAgentFallback> {
  return FALLBACKS_2026_12B;
}
