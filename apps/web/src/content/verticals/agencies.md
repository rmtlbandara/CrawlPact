---
title: "AI crawler policy for agencies"
description: "Audit, explain, and monitor AI crawler policy across every client website from one place — evidence-backed, without exposing internal tooling to clients."
audience: "Agencies"
primaryProblem: "Agencies must understand, explain, and monitor AI crawler policy state across many client websites at once — one-off manual checks don't scale, and clients ask about it in language that doesn't map cleanly to a robots.txt file."
recommendedPlan: "agency"
planFit: "Built for a client portfolio: the largest saved-domain allowance, weekly monitoring, batch import for onboarding, and the only plan with agency-branded shared reports."
alternativePlan:
  plan: "pro"
  when: "Fits a smaller set of client domains that don't need agency-branded reports."
risks:
  - title: "Policy drifts between client check-ins"
    body: "Hosting changes, theme updates and CDN migrations all touch robots.txt and related public signals without anyone deciding to change AI crawler access."
  - title: "You hear about it from the client"
    body: "Drift usually surfaces when a client asks why a crawler they expected to allow is blocked — or always was — after the fact, not before."
  - title: "Clients ask in business language"
    body: "A client's question about an AI product rarely maps cleanly to a robots.txt group. You need evidence you can show, not a conclusion you assert."
  - title: "The registry moves too"
    body: "A newly documented crawler token, or a corrected purpose classification, can change what a client's unchanged policy now means."
workflow:
  - title: "Check a prospect first"
    body: "See a prospect's first problem without using a saved-domain slot. Send a private result, or put a free check on your own website."
  - title: "Audit each client domain"
    body: "A full, source-cited evaluation of what the site tells search, training, retrieval and agent crawlers — run the same way on every plan. The first result is the reference for later changes."
  - title: "Find conflicts and gaps"
    body: "Where a robots.txt rule, meta directive and header disagree, or where a crawler's access isn't addressed at all."
  - title: "Apply client-approved changes"
    body: "CrawlPact surfaces findings and evidence. What to change is always the client's and agency's decision — never an automated action."
  - title: "Monitor the portfolio"
    body: "Scheduled rechecks detect a change to the website's own configuration and a change to CrawlPact's verified crawler registry."
  - title: "Send the result"
    body: "A private report link you can end at any time, with your brand on the Agency plan. You can also set a weekly or monthly report, or give a client one private page for all of their sites."
boundary:
  does:
    - "Reads the public robots.txt, meta and header signals each client site publishes"
    - "Attaches the fetched evidence to every finding, so you can show a client exactly what was found"
    - "Rechecks saved domains on a schedule and flags what changed — on the site or in the registry"
  doesNot:
    - "Change a client's website — applying a recommendation is always a manual step"
    - "Give each member of your team a separate login or role"
    - "Verify domain ownership — an agency account is a single login managing its own saved domains"
    - "Monitor daily or in real time — the fastest automatic cadence on any plan is weekly"
  note: "Agency branding never replaces or hides CrawlPact's methodology and limitations disclosure on a shared report — a report's credibility depends on it being there."
faqs:
  - question: "Does CrawlPact make changes to a client's website?"
    answer: "No. CrawlPact reads publicly accessible policy signals and reports on them; applying any recommended change is always a separate, manual step the agency or client takes."
  - question: "Can I white-label the entire product for clients?"
    answer: "Agency-plan shared reports carry your agency's name and logo. CrawlPact's own methodology and limitations disclosure stays visible on every shared report — it is not removable, since a report's credibility depends on that disclosure being present."
  - question: "What is the difference between a saved domain and a prospect audit?"
    answer: "A saved domain is a client website that you keep. It has history, and paid plans check it automatically. You can also rescan it yourself, and each saved domain has its own monthly number of manual rescans. A prospect audit is one check of a website that you do not keep. It does not use a saved-domain place or a rescan. The Pro and Agency numbers are in the plan table on this page."
  - question: "How many client domains can I monitor?"
    answer: "The plan section above shows the current saved-domain allowance and monitoring cadence for the Agency and Pro plans, read live from the plan catalog."
relatedPlatformSlugs: ["cloudflare", "wordpress", "shopify", "vercel", "netlify"]
relatedGuideSlugs:
  [
    "selling-ai-search-checks-to-clients",
    "blocking-ai-training-while-staying-visible-in-ai-search",
    "how-to-block-only-ai-training-crawlers",
    "robots-txt-rule-not-blocking-a-crawler",
  ]
publishedDate: "2026-08-04"
updatedDate: "2026-12-26"
---

## Why this is different for an agency

A single client's crawler policy is a one-time question. A portfolio of client sites is a
recurring one — hosting changes, theme updates, and CDN migrations all touch `robots.txt` and
related public signals without anyone necessarily deciding to change AI crawler access. An agency
finds out about a policy drift when a client asks why their site suddenly (or has always) blocked
a crawler they expected to allow, or vice versa — usually after the fact, not before.

## Client communication and evidence

Every report includes the evidence CrawlPact based its findings on — the actual fetched
`robots.txt`/meta/header content, not just a pass/fail summary — so an agency can show a client
exactly what was found, not just assert a conclusion. Reports can be shared via a private,
revocable link (never publicly indexable) and, on the Agency plan, carry the agency's own name and
logo — CrawlPact's own methodology and limitations disclosure always remains visible on a shared
report; branding never replaces or hides it.

## Monitoring and registry changes

A monitoring cycle checks for two distinct kinds of change: the website's own published policy
changing, and CrawlPact's own verified crawler registry changing (a new crawler being added, or an
existing one's classification being corrected against its operator's documentation) — either can
affect what a previously-audited site is now effectively telling crawlers, even with zero changes
on the client's side. Domain groups let you organise saved domains by client rather than one flat
list, and batch import onboards a portfolio in one step.
