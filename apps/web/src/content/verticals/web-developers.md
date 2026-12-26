---
title: "Verify AI crawler policy after every deployment"
description: "Confirm the AI crawler policy you deployed matches what you intended, across frameworks, hosting platforms and CDNs that rewrite public files."
audience: "Web developers"
primaryProblem: "The crawler policy a developer intends to ship and the crawler policy a framework, hosting platform, or CDN actually serves can diverge — and that gap is invisible until someone checks the live, deployed response."
recommendedPlan: "solo"
planFit: "Sized for one developer or project: monthly automatic monitoring, a private Atom feed for change alerts, and manual re-scans for checking right after a deploy."
alternativePlan:
  plan: "pro"
  when: "Fits several projects or client sites that need weekly rechecks."
risks:
  - title: "Build output isn't your source"
    body: "A framework's robots.txt helper produces different output than you expected for a given route or environment."
  - title: "Preview copies production"
    body: "A preview or staging deployment serves the same crawler policy as production — too permissive or too restrictive for that environment."
  - title: "A stale cache after deploy"
    body: "A CDN keeps serving the previous robots.txt until the cache expires or is purged."
  - title: "Layers override each other"
    body: "A meta robots tag or header set in application code is overridden or duplicated by a CMS plugin or CDN rule."
  - title: "A token that doesn't match"
    body: "A rule meant for one crawler token inadvertently matches — or misses — a related token from the same operator."
workflow:
  - title: "Deploy as usual"
    body: "Ship through your framework, hosting platform and CDN. There is nothing to install."
  - title: "Audit the live response"
    body: "CrawlPact fetches robots.txt, meta directives and header signals the way a real crawler encounters them."
  - title: "Reproduce any finding"
    body: "Every finding includes what was fetched, so you can confirm it with curl, a browser or any other tool."
  - title: "Re-scan after a deploy"
    body: "A manual re-scan checks immediately, instead of waiting for the next scheduled monitoring cycle."
  - title: "Let monitoring catch the rest"
    body: "Scheduled rechecks flag a change caused by a platform update or CDN rule with no corresponding commit."
boundary:
  does:
    - "Fetches the deployed response — not your source files"
    - "Flags conflicts between robots.txt, meta and header layers as explicit findings"
    - "Attaches the fetched evidence so you can reproduce every finding"
  doesNot:
    - "Deploy, edit or roll back your robots.txt, meta tags or headers on any platform"
    - "Run on every deploy or monitor in real time — a manual re-scan is the way to check a specific deploy"
    - "Enforce access control or block traffic like a WAF"
    - "Replace testing your robots.txt before it ships — it catches what changes after deployment"
faqs:
  - question: "Does CrawlPact edit my production configuration for me?"
    answer: "No. CrawlPact is not a deployment platform and does not modify your site's configuration — it audits the public response and reports findings; applying a fix is a step you take in your own codebase or platform."
  - question: "Does this replace testing my robots.txt before deploy?"
    answer: "No — CrawlPact checks the live, deployed response, which complements (not replaces) checking a file locally before it ships. The value is specifically in catching what changes after deployment, at the platform or CDN layer, which local testing can't see."
  - question: "Does CrawlPact provide WAF-style enforcement or blocking?"
    answer: "No. CrawlPact audits and reports on publicly declared policy signals; it does not enforce access control at the network or application layer."
relatedPlatformSlugs: ["nextjs", "astro", "cloudflare", "wordpress", "shopify", "vercel", "netlify"]
relatedGuideSlugs:
  [
    "robots-txt-rule-not-blocking-a-crawler",
    "policy-health-score-dropped-between-scans",
    "crawler-shows-resource-unavailable",
  ]
publishedDate: "2026-08-04"
updatedDate: "2026-10-04"
---

## Why the deployed response is the only thing that matters

A `robots.txt` file committed to a repository, a meta tag written in a template, or a header set
in application code is an _intent_. What a crawler actually receives is the _deployed response_ —
and frameworks, static-site generators, hosting platforms, and CDNs can all sit between the two.
A build step can generate a different `robots.txt` than the one in source control. A platform
default can apply when no file is explicitly served. A CDN edge rule or cache can serve a stale or
modified version of what origin actually returns. None of this is unusual or a bug in any single
tool — it's just several independent layers each capable of affecting the same output, which makes
"check what I wrote" a different question from "check what's actually live."

## Signals CrawlPact checks

CrawlPact fetches the actual public response for a domain — `robots.txt`, relevant meta
directives, and header signals — and evaluates it against a versioned, source-cited crawler
registry. See the [crawler directory](/crawlers/) for exact documented tokens,
[Scanner information](/scanner/) for the technical detail behind the fetch itself, and the
[platform guides](/platforms/) for what's independently verifiable about how specific hosting
platforms and CDNs handle these signals.
