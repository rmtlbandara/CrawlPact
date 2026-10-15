---
name: "Amzn-SearchBot"
operator: "Amazon"
userAgentToken: "Amzn-SearchBot"
purpose: "search"
lifecycleStatus: "active"
officialSourceUrl: "https://developer.amazon.com/amazonbot"
lastVerified: "2026-09-08"
summary: "Improves search experiences in Amazon products and services; Amazon's own documentation states it is not used for generative AI model training."
detailsVerified: "2026-10-15"
userAgentExample: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amzn-SearchBot/0.1) Chrome/W.X.Y.Z Safari/537.36"
verification:
  summary: "Amazon publishes Amzn-SearchBot's IP addresses at https://developer.amazon.com/amazonbot/searchbot-ip-addresses/."
  sourceUrl: "https://developer.amazon.com/amazonbot"
faqs:
  - question: "What is Amzn-SearchBot?"
    answer: "Amzn-SearchBot is Amazon's search crawler. Allowing it makes your content eligible for search experiences in Amazon products such as Alexa. Amazon says it does not crawl content for generative AI model training."
  - question: "Do I need a robots.txt group for Amzn-SearchBot?"
    answer: "Not necessarily. Amazon says that if robots.txt does not name Amzn-SearchBot but allows other search bots, it follows the rules given to those bots. Add a dedicated group only if you want to treat it differently."
  - question: "Does blocking Amazonbot also block Amzn-SearchBot?"
    answer: "No. Amazon documents each user agent's robots.txt settings as independent of the others."
---

`Amzn-SearchBot` crawls web content to improve search experiences across Amazon products and
services, including making content eligible to appear in search-style experiences such as Alexa.
Amazon's own documentation is explicit that this crawler is not used to train generative AI
models — that use is associated with the separate `Amazonbot` token.

## A `robots.txt` behaviour worth knowing

Amazon's documentation states that `Amzn-SearchBot` follows the `robots.txt` directives given to
other search bots if it is not specifically mentioned by name. A site that has a general rule for
search crawlers (or a wildcard `User-agent: *` group) but no `Amzn-SearchBot`-specific group is
still covering it — an explicit `Amzn-SearchBot` group is only needed to give this crawler
different treatment from your site's other search-bot rules.

## Site-owner controls

Disallowing `Amzn-SearchBot` removes this content's eligibility to appear in Amazon's
search-style experiences, including Alexa-eligible content. It does not affect `Amazonbot`
(Amazon's mixed-use crawler, which may include AI training) or `Amzn-User` (user-triggered
fetches) — both documented separately, and evaluated independently by CrawlPact. See
[/limitations](/limitations/) for what a `robots.txt` rule can and cannot guarantee.

## Related crawlers

Amazon documents `Amzn-SearchBot` alongside two other tokens on the same page: `Amazonbot`
(mixed use, including possible AI training) and `Amzn-User` (user-triggered fetches on behalf of
Amazon apps and devices, which does not reliably honour `robots.txt` at all — see that page). See
[Amazonbot vs. Amzn-SearchBot vs. Amzn-User](/guides/amazonbot-vs-amzn-searchbot-vs-amzn-user/) for
a side-by-side comparison.
