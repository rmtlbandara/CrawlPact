---
title: "AI crawler policy for publishers"
description: "Audit and monitor the difference between what your site tells AI search crawlers and what it tells AI training crawlers — with evidence, not guesswork."
audience: "Publishers"
primaryProblem: "Search and AI-training crawlers often warrant different decisions, but a site's public signals frequently don't distinguish them clearly — and CDN or deployment changes can alter the actual response without an editorial decision being made."
recommendedPlan: "pro"
planFit: "Weekly monitoring catches a change quickly, and long audit history keeps your policy's evolution as evidence — not just its current state."
alternativePlan:
  plan: "solo"
  when: "Fits a single publication that only needs a monthly recheck."
risks:
  - title: "One rule for “AI bots generally”"
    body: "A robots.txt rule written against a single token, while other documented tokens for the same or a different purpose remain unaddressed."
  - title: "Signals that contradict each other"
    body: "A meta robots tag or X-Robots-Tag header that says something different from robots.txt for the same crawler."
  - title: "A platform quietly rewrites the file"
    body: "A CDN, caching layer or CMS plugin regenerating or overriding a previously set robots.txt after a migration or theme change."
  - title: "Search access lost by accident"
    body: "An overly broad rule meant for training crawlers that also restricts the search crawlers you rely on for visibility."
workflow:
  - title: "Fetch the live response"
    body: "robots.txt, relevant meta directives and header signals — exactly as your site serves them today."
  - title: "Classify every crawler by purpose"
    body: "A versioned, source-cited registry separates search, training, user-triggered retrieval, agent, advertising-validation and research crawlers — and records “unspecified” honestly when an operator hasn't documented one."
  - title: "Report conflicts with evidence"
    body: "Every finding cites what was fetched, so editorial and technical teams can verify it independently rather than taking CrawlPact's word for it."
  - title: "Decide, then change it yourself"
    body: "Recommendations describe what a rule change would do. Applying it is always a manual, deliberate step."
  - title: "Monitor for drift"
    body: "Rechecks flag a change to your site's published policy and a change to the crawler registry itself."
boundary:
  does:
    - "Distinguishes search, training, retrieval and agent crawlers by their documented purpose"
    - "Attaches the fetched evidence to every finding"
    - "Keeps a dated history of how your published policy changed"
  doesNot:
    - "Block scraping, monetise content or license content on your behalf"
    - "Give legal advice, or a single recommended policy that fits every publisher"
    - "Guarantee that any crawler complies — robots.txt and related signals are a publicly stated request, not enforcement"
  note: "The right balance between AI-search visibility and training-data exclusion is an editorial decision. CrawlPact informs it with evidence; it does not make it."
faqs:
  - question: "Can CrawlPact guarantee my content won't be used for AI training?"
    answer: "No. CrawlPact reports on the public signals a site publishes requesting that outcome; it cannot guarantee any crawler's actual compliance."
  - question: "Does CrawlPact distinguish search crawlers from training crawlers automatically?"
    answer: "Yes — the crawler registry classifies each documented token by purpose, and audit findings are organised around that distinction rather than treating “AI crawler” as one undifferentiated category."
  - question: "What plan fits a single publication?"
    answer: "Pro typically fits a single publisher's domain. The plan section above shows its current monitoring cadence, history and price, read live from the plan catalog."
relatedPlatformSlugs: ["cloudflare", "wordpress"]
relatedGuideSlugs:
  [
    "blocking-ai-training-while-staying-visible-in-ai-search",
    "metas-four-crawlers-explained",
    "how-to-block-only-ai-training-crawlers",
  ]
publishedDate: "2026-08-04"
updatedDate: "2026-10-04"
---

## Why publishers face a distinct decision

A publisher's core tension is that "AI crawler" isn't one category. Search crawlers, AI-training
crawlers, retrieval/agent crawlers acting on a reader's behalf, and advertising-validation crawlers
can all request the same URL — and a publisher may reasonably want to stay visible in AI-powered
search while declining to have the same content used for model training, or vice versa. Getting
that distinction right requires knowing, specifically, which documented crawler tokens fall into
which category, and confirming that the site's actual published rules reflect the intended
decision — not assuming they do.

## Why registry changes matter to publishers

A recheck flags both a change to the site's own published policy and a change to CrawlPact's
verified crawler registry — relevant for publishers specifically because a registry correction (a
newly documented crawler, or a corrected purpose classification) can change what a
previously-reviewed policy effectively means, with zero change on the publisher's own site.

## Sharing findings inside the newsroom

Private, revocable report sharing is available on every plan, including Free — useful for sharing a
finding between editorial and technical teams without publishing it. Manual re-scans let you
recheck immediately after a deliberate change rather than waiting for the next scheduled cycle.
