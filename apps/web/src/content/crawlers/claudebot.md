---
name: "ClaudeBot"
operator: "Anthropic"
userAgentToken: "ClaudeBot"
purpose: "training"
lifecycleStatus: "active"
officialSourceUrl: "https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler"
lastVerified: "2026-07-24"
summary: "Used by Anthropic to crawl publicly accessible content for model training."
detailsVerified: "2026-10-15"
metaDescription: "ClaudeBot collects web content that may be used for Anthropic's model training. Disallowing it signals future content should be excluded from training data."
verification:
  summary: "Anthropic publishes its crawlers' IP addresses at https://claude.com/crawling/bots.json, and recommends robots.txt rather than IP blocking as the way to opt out."
  sourceUrl: "https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler"
faqs:
  - question: "What is ClaudeBot?"
    answer: "ClaudeBot is Anthropic's crawler for web content that could contribute to model training. Anthropic documents two other bots with their own tokens: Claude-SearchBot (search quality) and Claude-User (pages a user's question needs)."
  - question: "What does disallowing ClaudeBot do?"
    answer: "Anthropic says it signals that your site's future materials should be excluded from its AI model training datasets. Claude-SearchBot and Claude-User are addressed by their own robots.txt groups."
  - question: "Does ClaudeBot support Crawl-delay?"
    answer: "Anthropic says it supports the non-standard Crawl-delay extension to robots.txt."
---

`ClaudeBot` is documented by Anthropic as the crawler used to gather publicly available web
content for training its Claude models.

## What blocking ClaudeBot does

Disallowing `ClaudeBot` in `robots.txt` signals that a website does not want its content used for
model training. It does not affect Anthropic's other documented crawlers, `Claude-User`
(user-triggered retrieval) or `Claude-SearchBot` (search relevance), which are evaluated and
reported separately by CrawlPact — a website can restrict training while remaining discoverable
through Claude's search or user-directed features.

## Site-owner controls

Anthropic documents standard `robots.txt` support for disallowing `ClaudeBot`. As with other
training-purpose crawlers, blocking it is a declared-policy signal only — see
[/limitations](/limitations/) for what a `robots.txt` rule can and cannot guarantee.
