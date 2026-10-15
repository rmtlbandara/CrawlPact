---
name: "Google-Extended"
operator: "Google"
userAgentToken: "Google-Extended"
purpose: "training"
lifecycleStatus: "active"
officialSourceUrl: "https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers"
lastVerified: "2026-07-30"
summary: "Controls use of website content for training Gemini and Vertex AI generative models, independent of Search indexing."
detailsVerified: "2026-10-15"
robotsTokenOnly: true
faqs:
  - question: "What is Google-Extended?"
    answer: "A robots.txt token that controls whether content Google crawls may be used to train future Gemini models and for grounding in Gemini Apps and Vertex AI. Google says it has no separate HTTP user agent; crawling uses Google's existing user agents."
  - question: "Does blocking Google-Extended affect Google Search?"
    answer: "No. Google says Google-Extended does not affect a site's inclusion in Google Search and is not used as a ranking signal."
  - question: "Does Google-Extended control AI Overviews or AI Mode?"
    answer: "No. Google names robots.txt rules for Googlebot, plus the nosnippet, data-nosnippet, max-snippet and noindex controls, as the controls for AI features in Google Search."
---

`Google-Extended` is a control token, documented by Google, that lets a website opt out of
having its content used to train Gemini and Vertex AI generative APIs — without affecting
Google Search indexing, which is governed separately by `Googlebot`.

## Why this one is easy to get wrong

Disallowing `Googlebot` blocks Search indexing entirely. Disallowing only `Google-Extended`
leaves Search indexing intact while opting out of generative-model training use. Confusing the
two is exactly the kind of search-versus-training mismatch CrawlPact's conflict detector looks for.
