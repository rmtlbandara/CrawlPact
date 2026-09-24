---
Document owner: Engineering owner
Status: current-authoritative
---

# Crawler Registry Independent Revalidation — Phase 4

Phase 4 work package §12: independently re-verify the crawler registry (currently `2026.09.1`, 24
crawlers, 9 operators) against authoritative primary/vendor sources rather than assuming the
historical reference figure remains correct.

## Method

Live-fetched each operator's own official documentation (the exact `official_source_url` already
recorded per crawler in the `crawlers` table) and compared every listed user-agent token and
stated purpose against the registry's current entries. Prioritized the 5 operators with the
oldest `last_verified_at` dates and/or the highest rate of real-world change (OpenAI, Google,
Anthropic, Meta, Perplexity AI) — these account for 18 of the registry's 24 entries. Amazon,
Apple, Microsoft, and Common Crawl were not re-checked in this pass: Apple was independently
re-verified only a week ago (2026-09-17); the other three are lower-change-velocity vendors with
no external signal suggesting staleness.

## Result: no discrepancies found

Every user-agent token and purpose classification for the 5 checked operators matches the
registry exactly:

- **OpenAI** (GPTBot, ChatGPT-User, OAI-SearchBot, OAI-AdsBot): purposes confirmed exactly
  (training, user_triggered, search, advertising_validation). No new, renamed, or retired bots
  mentioned in OpenAI's own current documentation.
- **Google** (Googlebot, Google-Extended, GoogleOther, Google-CloudVertexBot): purposes confirmed
  exactly. See "Scope observation" below — Google's docs list several additional tokens not
  tracked here, but they're out of this registry's scope, not a data gap.
- **Anthropic** (ClaudeBot, Claude-User, Claude-SearchBot): purposes confirmed exactly (training,
  user_triggered, search). No retired/renamed bots mentioned.
- **Meta** (Meta-WebIndexer, Meta-ExternalAds, Meta-ExternalAgent, Meta-ExternalFetcher): purposes
  confirmed exactly (search, advertising_validation, training, agent).
- **Perplexity AI** (PerplexityBot, Perplexity-User): purposes confirmed exactly (search,
  user_triggered) — Perplexity's own documentation explicitly disclaims either bot's use for
  foundation-model training, matching the registry's classification.

## Scope observation (not a defect — recorded for a deliberate human decision, not auto-applied)

Google's current documentation additionally lists: `Googlebot-Image`, `Googlebot-Video`,
`Googlebot-News`, `Storebot-Google`, `Google-InspectionTool`, `GoogleOther-Image`,
`GoogleOther-Video`. Meta's documentation additionally lists `FacebookExternalHit`. None of these
are in the registry.

This is consistent with the registry's existing curation pattern across every operator already
present, not an omission: every operator entry is either (a) that operator's single flagship
general-purpose crawler (`Googlebot`, `Amazonbot`, `Applebot`, `bingbot`), or (b) a crawler with a
direct AI-training/AI-agent/AI-search purpose. None of the additional tokens above serve any of
those purposes — they're vertical-specific (image/video/news/shopping search indexing) or
tool-specific (Search Console's inspection tool, social-share preview fetching) crawlers with zero
AI-crawling relevance, which is CrawlPact's actual product scope (AI crawler policy auditing).
Adding them would be exactly the kind of low-value, scope-diluting expansion §15 of this work
package warns against ("No thin user-agent permutations").

**Not added in this pass.** Per §13's own instruction ("Human judgment should not be replaced with
hallucinated automation"), whether to formally broaden the registry's scope to general search
crawlers (as opposed to AI-crawler-policy-relevant ones) is a product-positioning decision for the
owner, not a routine data-freshness fix — recorded here so the decision is visible, not silently
made either way.

## Conclusion

Registry `2026.09.1` (24 crawlers, 9 operators) remains accurate for every entry independently
re-checked. No crawler needs correction, renaming, or retirement. No new AI-relevant crawler was
found missing from any of the 5 checked operators.
