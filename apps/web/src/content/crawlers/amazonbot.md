---
name: "Amazonbot"
operator: "Amazon"
userAgentToken: "Amazonbot"
purpose: "mixed"
lifecycleStatus: "active"
officialSourceUrl: "https://developer.amazon.com/amazonbot"
lastVerified: "2026-09-08"
summary: "Used by Amazon to improve its products and services, including Alexa answers, and may be used to train Amazon AI models."
detailsVerified: "2026-10-15"
userAgentExample: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amazonbot/0.1) Chrome/W.X.Y.Z Safari/537.36"
verification:
  summary: "Amazon publishes Amazonbot's IP addresses at https://developer.amazon.com/amazonbot/ip-addresses/. The Chrome version in the user agent varies (shown as W.X.Y.Z in Amazon's documentation)."
  sourceUrl: "https://developer.amazon.com/amazonbot"
faqs:
  - question: "What is Amazonbot?"
    answer: "Amazonbot is Amazon's crawler for improving its products and services. Amazon says the data may be used to train Amazon AI models, which is why CrawlPact classifies it as mixed-use."
  - question: "Does blocking Amazonbot block Amazon's search crawler?"
    answer: "No. Amazon documents each user agent's settings as independent, so Amzn-SearchBot (search experiences such as Alexa) and Amzn-User (user-initiated fetches) are addressed separately. Amazon says robots.txt changes may take about 24 hours to take effect."
  - question: "Can I keep a page out of Amazon's model training without blocking crawling?"
    answer: "Amazon documents a page-level option: a robots meta tag with noarchive tells its crawlers not to use the page for model training. Amazon also says its crawlers do not support Crawl-delay."
---

Amazon's own developer documentation states that "Amazonbot is used to improve our products and
services. This helps us provide more accurate information to customers and may be used to train
Amazon AI models." Its full user-agent string includes the token `Amazonbot/0.1`.

## Why this is categorised as "mixed"

Amazon's documentation does not separate Amazonbot into distinct training/search/product tokens
the way some other operators do — a single crawler serves multiple stated purposes at once.
CrawlPact's registry marks this as `mixed` purpose rather than guessing which use applies to any
specific request.

## Site-owner controls

Disallowing `Amazonbot` opts this content out of Amazon's general product-improvement crawling,
including any possible AI-model-training use its documentation describes. It does not affect the
separate `Amzn-SearchBot` (search-experience indexing) or `Amzn-User` (user-triggered fetches)
tokens Amazon documents on the same page — both explicitly excluded from AI training use, and
evaluated independently by CrawlPact. See [/limitations](/limitations/) for what a `robots.txt`
rule can and cannot guarantee.

## Related crawlers

Amazon documents `Amzn-SearchBot` (search-experience indexing, excluded from AI training) and
`Amzn-User` (user-triggered fetches, excluded from AI training) alongside Amazonbot on the same
page. All three respond to different queries such as "amazonbot user agent" because they share a
common Amazon origin, but they are distinct tokens with distinct rules — see
[Amazonbot vs. Amzn-SearchBot vs. Amzn-User](/guides/amazonbot-vs-amzn-searchbot-vs-amzn-user/) for
a side-by-side comparison, including how each one's `robots.txt` compliance actually differs.
