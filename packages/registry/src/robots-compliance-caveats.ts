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
  // Google's user-triggered fetchers page (developers.google.com/crawling/docs/crawlers-fetchers/
  // google-user-triggered-fetchers), verified 2026-12-14: Google-Agent is "used by agents hosted on
  // Google infrastructure to navigate the web", and "Because the fetch was requested by a user,
  // these fetchers generally ignore robots.txt rules." See
  // docs/registry/REGISTRY_REVERIFICATION_2026-12-14.md (E2).
  "Google-Agent":
    "Google's own documentation states that, because the fetch was requested by a user, its user-triggered fetchers, including this one, generally ignore robots.txt rules.",
};

/**
 * Caveat entries that ship before their crawler joins the active registry, so the caveat is in
 * place the moment the registry release activates (a crawler with no caveat would show a
 * `Disallow` as effective). While a token is listed here it must have no public crawler page:
 * pages are prerendered and cannot follow the live registry, so the page ships only after
 * publication, in the same change that removes the token from this list
 * (robots-compliance-caveat-consistency.test.ts enforces both directions).
 */
export const CAVEATS_PENDING_REGISTRY_ACTIVATION: readonly string[] = ["Google-Agent"];

/**
 * Returns the governed robots.txt-compliance caveat for a crawler, keyed by
 * its `userAgentToken`/display name, or `null` if the vendor's documentation
 * states or implies no such exception for that crawler.
 */
export function getRobotsComplianceCaveat(crawlerNameOrToken: string): string | null {
  return ROBOTS_COMPLIANCE_CAVEATS[crawlerNameOrToken] ?? null;
}
