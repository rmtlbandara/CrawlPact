---
name: "Applebot-Extended"
operator: "Apple"
userAgentToken: "Applebot-Extended"
purpose: "training"
lifecycleStatus: "active"
officialSourceUrl: "https://support.apple.com/en-us/119829"
lastVerified: "2026-07-01"
summary: "Controls use of website content for training Apple Intelligence and other Apple generative AI models."
detailsVerified: "2026-10-15"
metaDescription: "Applebot-Extended is a robots.txt token, not a crawler. Disallowing it opts content out of Apple's model training; pages can still appear in Apple search."
robotsTokenOnly: true
faqs:
  - question: "What is Applebot-Extended?"
    answer: "A robots.txt control token, not a separate crawler. Apple says Applebot-Extended does not crawl webpages; it only determines how data crawled by Applebot may be used."
  - question: "Does blocking Applebot-Extended remove my site from Apple search?"
    answer: "No. Apple says pages that disallow Applebot-Extended can still be included in search results in Spotlight, Siri and Safari, and that Applebot-Extended rules are not considered in Search ranking."
  - question: "What does disallowing Applebot-Extended do?"
    answer: "Apple says it opts your content out of being used to train Apple's generative foundation models."
  - question: "How can I verify Apple's crawler?"
    answer: "Apple says Applebot traffic is identified by reverse DNS in the *.applebot.apple.com domain, or by matching the IP address against https://search.developer.apple.com/applebot.json."
---

`Applebot-Extended` is documented by Apple as a control token for opting website content out of
use in training Apple's generative AI models, separate from the base `Applebot` crawler used for
Siri and Spotlight indexing.

## Site-owner controls

Disallowing `Applebot-Extended` opts this content out of training Apple Intelligence and other
Apple generative AI models specifically. As with Google's pairing of `Googlebot`/`Google-Extended`,
it leaves standard Apple indexing for Siri and Spotlight Suggestions (`Applebot`) unaffected — the
two tokens are evaluated independently, and `Applebot-Extended` does not itself perform a separate
crawl; it layers a training-use restriction on top of Apple's existing `Applebot` access. See
[/limitations](/limitations/) for what a `robots.txt` rule can and cannot guarantee.
