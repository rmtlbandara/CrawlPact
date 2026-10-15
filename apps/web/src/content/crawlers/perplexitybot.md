---
name: "PerplexityBot"
operator: "Perplexity AI"
userAgentToken: "PerplexityBot"
purpose: "search"
lifecycleStatus: "active"
officialSourceUrl: "https://docs.perplexity.ai/guides/bots"
lastVerified: "2026-09-08"
metaDescription: "PerplexityBot indexes web content for Perplexity's AI search answers. Perplexity says it respects robots.txt and recommends allowing it."
summary: "Indexes web content to power Perplexity's AI-generated search answers; Perplexity's own documentation recommends allowing it in robots.txt and states it respects robots.txt rules."
detailsVerified: "2026-10-15"
userAgentExample: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)"
verification:
  summary: "Perplexity publishes PerplexityBot's IP ranges at https://www.perplexity.com/perplexitybot.json."
  sourceUrl: "https://docs.perplexity.ai/guides/bots"
faqs:
  - question: "What is PerplexityBot?"
    answer: "PerplexityBot surfaces and links websites in Perplexity search results. Perplexity says it is not used to crawl content for AI foundation models."
  - question: "Is PerplexityBot the same as Perplexity-User?"
    answer: "No. Perplexity-User fetches pages when a user asks a question, and Perplexity says it generally ignores robots.txt rules because the fetch was user-requested."
---

`PerplexityBot` crawls and indexes web content that Perplexity's search product may cite when
answering user queries. Perplexity's own documentation states this crawler respects `robots.txt`
rules, and recommends allowing `PerplexityBot` in your site's `robots.txt` file if you want your
content to be discoverable in Perplexity's search results.

## Site-owner controls

Disallowing `PerplexityBot` removes this content from consideration when Perplexity's search
product cites sources in its AI-generated answers — and, unlike `Perplexity-User`, this rule is
actually honoured, since Perplexity's documentation confirms `PerplexityBot` respects
`robots.txt`. It does not affect `Perplexity-User`, the separate user-triggered fetcher Perplexity
documents, which generally ignores `robots.txt` and operates independently of indexing decisions.
See [/limitations](/limitations/) for what a `robots.txt` rule can and cannot guarantee.

## Related crawler

Perplexity also documents `Perplexity-User`, a separate user-triggered crawler that fetches a
specific page in direct response to a user's request inside a Perplexity product. CrawlPact
reports these as distinct rows in the crawler matrix because they serve different purposes.
