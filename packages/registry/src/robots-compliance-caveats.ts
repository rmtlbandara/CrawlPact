/**
 * Crawlers whose own vendor documentation states that a `robots.txt` rule may
 * not reliably prevent their access — typically because the request is a
 * single, user-initiated fetch rather than a bulk crawl. Keyed by each
 * crawler's `userAgentToken` (identical to its display name for every
 * governed crawler — see packages/database/seed/reference-data.sql), the one
 * identifier shared by the live audit pipeline, the sample-report fixture,
 * and the public crawler content pages, so all three stay consistent from a
 * single governed source rather than three independently authored copies.
 *
 * Wording verified against each vendor's own current documentation on
 * 2026-09-19 — see docs/baseline/2026-09-17-search-authority-phase2/
 * CRAWLER_AUTHORITY_AUDIT.md for the exact vendor quotes and fetch method.
 * Revisit only if a vendor's own statement changes; do not add a crawler
 * here without a primary-source quote.
 */
export const ROBOTS_COMPLIANCE_CAVEATS: Readonly<Record<string, string>> = {
  "ChatGPT-User":
    "OpenAI's own documentation states that, because these actions are initiated by a user, robots.txt rules may not apply to this crawler.",
  "Meta-ExternalFetcher":
    "Meta's own documentation states that this crawler may bypass robots.txt because it performs fetches that were requested by a user.",
  "Amzn-User":
    "Amazon's own documentation states that this crawler may not follow all robots.txt directives, because its requests are triggered by a specific person rather than a bulk crawl.",
  "Perplexity-User":
    "Perplexity's own documentation states that, since a user requested the fetch, this crawler generally ignores robots.txt rules.",
};

/**
 * Returns the governed robots.txt-compliance caveat for a crawler, keyed by
 * its `userAgentToken`/display name, or `null` if the vendor's documentation
 * states or implies no such exception for that crawler.
 */
export function getRobotsComplianceCaveat(crawlerNameOrToken: string): string | null {
  return ROBOTS_COMPLIANCE_CAVEATS[crawlerNameOrToken] ?? null;
}
