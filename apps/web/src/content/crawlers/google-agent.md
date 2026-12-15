---
name: "Google-Agent"
operator: "Google"
userAgentToken: "Google-Agent"
purpose: "agent"
lifecycleStatus: "active"
officialSourceUrl: "https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers"
lastVerified: "2026-12-14"
summary: "Used by agents hosted on Google infrastructure to navigate the web, at a user's request."
metaDescription: "Google-Agent is used by AI agents on Google infrastructure to navigate the web for a user. Google says such user-triggered fetchers generally ignore robots.txt."
faqs:
  - question: "Does Google-Agent follow robots.txt?"
    answer: "Google says its user-triggered fetchers, Google-Agent included, generally ignore robots.txt rules, because a user requested the fetch. A Disallow rule for it is a published preference, not a reliable block."
---

Google lists `Google-Agent` among its user-triggered fetchers. Google says it is "used by agents
hosted on Google infrastructure to navigate the web". It is a fetch made on a person's behalf,
not a bulk crawl, and it is separate from `Googlebot` (Search) and `Google-Extended` (a control
token for AI training and grounding).

## A `robots.txt` limitation worth knowing

Google's own documentation says of its user-triggered fetchers: "Because the fetch was requested
by a user, these fetchers generally ignore robots.txt rules." A `Disallow` rule aimed at
`Google-Agent` is therefore not a reliable way to stop a page being fetched for a person. This is
Google's documented position (checked against its page on 2026-12-14), not a workaround CrawlPact
observed. See [/limitations](/limitations/) for what a `robots.txt` rule can and cannot guarantee.

## Site-owner controls

Google documents how to identify and allow Google-Agent on its own page, including the IP ranges
it publishes for user-triggered agents. A rule for `Google-Agent` does not affect `Googlebot`,
`Google-Extended`, `GoogleOther` or `Google-CloudVertexBot`, each of which Google documents as a
separate token.
