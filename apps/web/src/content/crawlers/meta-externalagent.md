---
name: "Meta-ExternalAgent"
operator: "Meta"
userAgentToken: "Meta-ExternalAgent"
purpose: "training"
lifecycleStatus: "active"
officialSourceUrl: "https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/"
lastVerified: "2026-07-01"
summary: "Used by Meta to crawl content for training AI models and improving AI products."
detailsVerified: "2026-10-15"
metaDescription: "Meta-ExternalAgent is Meta's crawler for uses such as training foundation AI models and indexing content directly, separate from Meta's AI search crawler."
faqs:
  - question: "What is Meta-ExternalAgent?"
    answer: "Meta says this crawler is used for use cases such as training foundation AI models or improving products by indexing content directly."
  - question: "Is it the same as Meta's AI search crawler?"
    answer: "No. Meta documents Meta-WebIndexer separately for improving Meta AI search results, and Meta-ExternalFetcher for links a user asks it to fetch — which Meta says may bypass robots.txt."
---

`Meta-ExternalAgent` is documented by Meta as a crawler used to gather content for training AI
models and for improving Meta's AI products and features.

## Site-owner controls

Disallowing `Meta-ExternalAgent` affects only Meta's AI-training use of this content. It does not
affect `Meta-WebIndexer` (search), `Meta-ExternalAds` (advertising validation), or
`Meta-ExternalFetcher` (user-triggered agent fetches) — Meta documents each as its own distinct
token, and CrawlPact evaluates them independently. See [/limitations](/limitations/) for what a
`robots.txt` rule can and cannot guarantee.

## Distinguishing from Meta's other crawlers

Meta operates several distinctly named crawlers for different purposes (link previews,
indexing, and AI training). CrawlPact's registry tracks `Meta-ExternalAgent` specifically as a
training-purpose crawler; other Meta tokens are evaluated separately as the registry expands.
