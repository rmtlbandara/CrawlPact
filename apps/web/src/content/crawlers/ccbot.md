---
name: "CCBot"
operator: "Common Crawl Foundation"
userAgentToken: "CCBot"
purpose: "research"
lifecycleStatus: "active"
officialSourceUrl: "https://commoncrawl.org/ccbot"
lastVerified: "2026-07-01"
summary: "Builds the open Common Crawl web corpus, which is reused by many third-party model trainers."
detailsVerified: "2026-10-15"
metaDescription: "CCBot is Common Crawl's crawler for its open web archive. Verify it by reverse DNS under crawl.commoncrawl.org or Common Crawl's published IP ranges."
userAgentExample: "CCBot/2.0 (https://commoncrawl.org/faq/)"
verification:
  summary: "Common Crawl says CCBot requests resolve, in both directions, to hostnames under crawl.commoncrawl.org, and publishes its IPv4 and IPv6 ranges at https://index.commoncrawl.org/ccbot.json."
  sourceUrl: "https://commoncrawl.org/ccbot"
faqs:
  - question: "What is CCBot?"
    answer: "CCBot is the crawler of Common Crawl, a non-profit that provides an open repository of web crawl data that anyone can access and analyse."
  - question: "How do I block CCBot?"
    answer: "Common Crawl's own example is a group for User-agent: CCBot with Disallow: /. It applies to future crawls; CrawlPact cannot tell what is already in Common Crawl's archive."
---

`CCBot` is operated by the non-profit Common Crawl Foundation to build a large, openly available
web crawl dataset.

## Why it matters for AI policy specifically

Common Crawl's dataset is widely reused as a training source by third parties beyond Common
Crawl itself. A website that blocks every named AI-training crawler but leaves `CCBot`
unaddressed may still have its content indirectly available for training through downstream
reuse of the Common Crawl corpus — a conflict CrawlPact surfaces explicitly rather than
silently.

## Site-owner controls

Disallowing `CCBot` removes this content from future Common Crawl dataset snapshots going
forward. It has no effect on any downstream party that already holds an earlier snapshot, and no
effect on any other operator's crawler evaluated separately by CrawlPact (such as `GPTBot` or
`ClaudeBot`) — `CCBot` governs only Common Crawl's own future crawling, not a broader
AI-training relationship. See [/limitations](/limitations/) for what a `robots.txt` rule can and
cannot guarantee.
