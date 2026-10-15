---
name: "Meta-WebIndexer"
operator: "Meta"
userAgentToken: "Meta-WebIndexer"
purpose: "search"
lifecycleStatus: "active"
officialSourceUrl: "https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/"
lastVerified: "2026-07-24"
summary: "Navigates the web to improve Meta AI search result quality."
detailsVerified: "2026-10-15"
metaDescription: "Meta-WebIndexer crawls to improve Meta AI search results; Meta says allowing it helps Meta AI cite and link to your content. It is not Meta's training crawler."
faqs:
  - question: "What is Meta-WebIndexer?"
    answer: "Meta says it navigates the web to improve Meta AI search result quality, and that allowing it helps Meta cite and link to your content in Meta AI's responses."
  - question: "Is Meta-WebIndexer used for AI training?"
    answer: "Meta describes training as a use of Meta-ExternalAgent, a separate crawler with its own robots.txt token."
---

Meta documents `Meta-WebIndexer` as a crawler that "navigates the web to improve Meta AI search
result quality for users" by analysing content to enhance relevance and accuracy — a
search-purpose crawler, distinct from `Meta-ExternalAgent`'s training purpose.

## A note on the token

Meta's own documentation writes the literal user-agent string in lowercase,
`meta-webindexer/1.1`. `robots.txt` user-agent matching is case-insensitive (RFC 9309 §2.2.1), so
this does not change how a `Disallow` rule applies — CrawlPact displays crawler names in the
capitalisation convention used consistently across this directory.

## Site-owner controls

Disallowing `Meta-WebIndexer` affects this content's relevance and accuracy in Meta AI's search
results specifically. It does not affect `Meta-ExternalAgent` (AI training), `Meta-ExternalAds`
(advertising validation), or `Meta-ExternalFetcher` (user-triggered agent fetches) — each is
governed by its own separate token. See [/limitations](/limitations/) for what a `robots.txt` rule
can and cannot guarantee.
