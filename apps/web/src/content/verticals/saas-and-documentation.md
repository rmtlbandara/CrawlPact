---
title: "AI crawler policy for SaaS and documentation teams"
description: "Audit and monitor AI crawler access to product docs, knowledge bases and marketing domains — including what deployment platforms change for you."
audience: "SaaS and documentation teams"
primaryProblem: "Documentation discoverability decisions, the search-versus-training distinction, and deployment-platform-driven policy drift all intersect on the domains SaaS teams run — often across multiple subdomains with different owners."
recommendedPlan: "pro"
planFit: "Room for documentation, product and marketing domains, weekly monitoring, and domain groups to keep them together as one set."
alternativePlan:
  plan: "solo"
  when: "Fits one documentation domain and a main site, rechecked monthly."
risks:
  - title: "Docs live on their own deployment"
    body: "docs.example.com, a dedicated Vercel or Netlify project, or a static-site generator — each with its own robots.txt, or none at all and a platform default."
  - title: "Subdomains drift apart"
    body: "The documentation policy drifts from what the main site intends, simply because nobody audits the two as a pair."
  - title: "Platforms change what's served"
    body: "Deploy previews, platform defaults and caching layers can each change the served response without a commit to your repository."
  - title: "Training is a separate decision"
    body: "Docs are exactly what AI search and retrieval crawlers request most. Whether they are also available for model training deserves its own deliberate choice."
workflow:
  - title: "Audit each domain live"
    body: "What the deployed response actually says — not what a config file should produce — with the fetched evidence attached."
  - title: "Group docs with their sites"
    body: "Domain groups keep documentation, product and marketing domains together as one coherent set."
  - title: "Monitor for platform-side change"
    body: "Scheduled rechecks flag a change caused by a redeploy or a platform update, not only your own commits."
  - title: "Subscribe to changes"
    body: "A private Atom feed delivers change alerts to whatever feed reader or automation already consumes Atom."
  - title: "Loop in the owning team"
    body: "Share a private, revocable report with whichever team — docs, platform or security — owns the affected subdomain."
boundary:
  does:
    - "Checks the live, deployed response of each documentation and product domain"
    - "Flags changes caused by your hosting platform, not only by your own commits"
    - "Attaches the fetched evidence to every finding"
  doesNot:
    - "Improve search or AI-citation ranking automatically, or guarantee AI citation"
    - "Manage or edit documentation content, or deploy policy fixes for you"
    - "Index or store your documentation's page content — only its public policy signals"
    - "Claim native, first-party integrations with documentation platforms"
  note: "The platform guides describe what is independently verifiable about each platform's public behaviour — not a built integration."
faqs:
  - question: "Does CrawlPact see my documentation's actual content?"
    answer: "CrawlPact evaluates publicly accessible policy signals (robots.txt, meta directives, relevant headers) — it does not index or store your documentation's page content."
  - question: "Will CrawlPact catch a change made by my hosting platform, not my own commit?"
    answer: "Yes — monitoring rechecks the live, deployed response, so a platform-side change is detected the same way a self-authored one is."
  - question: "What plan fits a small documentation team with a couple of related domains?"
    answer: "Pro typically fits. The plan section above shows its current saved-domain allowance, monitoring cadence and domain groups, read live from the plan catalog."
relatedPlatformSlugs: ["nextjs", "astro", "vercel", "netlify", "cloudflare"]
relatedGuideSlugs:
  [
    "how-to-publish-an-llms-txt-file",
    "llms-txt-not-validating",
    "robots-txt-vs-meta-robots-vs-x-robots-tag",
  ]
publishedDate: "2026-08-04"
updatedDate: "2026-10-04"
---

## Why this matters for SaaS and documentation

Product documentation and developer-facing content is exactly the kind of material AI search and
retrieval crawlers request most — a reader (or an AI agent acting for one) looking up how an API
works is a core discoverability case teams generally want to support. At the same time, some teams
want to separately consider whether the same content should be available for AI model training.
That's a real decision to make deliberately, not a default that happens to fall out of whatever a
docs platform ships by default.

## Documentation discoverability risk

A documentation site is frequently a separate subdomain or deployment from the main marketing
site — `docs.example.com`, a dedicated Vercel/Netlify project, or a self-hosted static-site
generator — each with its own `robots.txt` (or none at all, inheriting a platform default). It's
easy for the documentation subdomain's crawler policy to drift from what the main site intends,
simply because it's a separately deployed artifact nobody is auditing as a pair.

## Deployment and CDN drift

Static-site generators, documentation platforms, and CDNs can generate or modify `robots.txt` and
related headers automatically — a deploy-preview environment, a platform default, or a caching
layer can each independently affect what's actually served, separate from what's committed in a
repository. See the platform guides below for specifics on Vercel, Netlify, and Cloudflare.
