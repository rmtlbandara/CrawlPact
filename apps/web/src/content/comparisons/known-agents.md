---
title: "CrawlPact vs Known Agents: Policy Audit vs Live Agent Analytics"
description: "Compare CrawlPact with Known Agents (formerly Dark Visitors): auditing declared crawler policy versus live agent analytics, AI referrals and identification."
summary: "CrawlPact audits what a website publicly declares to crawlers. Known Agents, formerly Dark Visitors, measures which agents and AI referrals actually arrive, maintains robots.txt rules automatically and identifies agents behind requests."
competitor: "Known Agents"
competitorFormerNames: ["Dark Visitors"]
competitorVendor: "Known Agents"
competitorCategory: "agent-analytics"
comparisonType: "head-to-head"
primaryIntent: "CrawlPact vs Known Agents"
secondaryIntents:
  - "CrawlPact vs Dark Visitors"
  - "AI crawler policy auditing vs agent analytics"
excludedIntents:
  - { intent: "robots.txt validator", ownedBy: "/tools/robots-txt-ai-validator/" }
  - { intent: "AI crawler checker", ownedBy: "/tools/ai-crawler-checker/" }
  - { intent: "Web Bot Auth", ownedBy: "/insights/web-bot-auth-ai-agent-verification/" }
  - { intent: "what CrawlPact cannot prove", ownedBy: "/limitations/" }
publishedDate: "2026-10-03"
factsVerifiedDate: "2026-10-03"
image:
  alt: "Split diagram: on the left, declared policy — robots.txt, response headers and other public files — feeds CrawlPact's rule-based audit; on the right, observed agent activity — crawler visits, AI agent requests and human referrals from AI chat apps — feeds agent analytics. Declared and observed evidence stay separate."
atAGlance:
  - dimension: "Primary job"
    crawlpact: "Audit and monitor declared public crawler policy"
    competitor: "Track, identify and manage the agents, crawlers and scrapers that visit a site"
  - dimension: "Evidence type"
    crawlpact: "What the site publishes, with the matching rule as evidence"
    competitor: "What actually arrived: visits by agent, category, page and referral source"
  - dimension: "robots.txt"
    crawlpact: "Reads the live file and reports what it declares per crawler token"
    competitor: "Automatic Robots.txt writes category-based rules that update as new bots are found"
  - dimension: "AI chat referrals"
    crawlpact: "Out of scope"
    competitor: "Measures human visits from ChatGPT, Claude, Gemini and other AI chat apps"
  - dimension: "Incoming request identity"
    crawlpact: "Not inspected"
    competitor: "Agent Identification API classifies a request as verified, failed, not verifiable or unidentified"
  - dimension: "Setup"
    crawlpact: "No installation; any public URL"
    competitor: "A platform connector or backend integration so it can see requests"
capabilities:
  declaredPolicyAudit:
    value: "partial"
    note: "Automatic Robots.txt generates and maintains rules; it is not an independent audit of every public signal."
  liveTrafficVisibility:
    value: "yes"
    note: "Agent Analytics shows crawlers, scrapers and AI agents visiting a site, from server-side integrations."
  requestEnforcement:
    value: "partial"
    note: "Automatic Robots.txt is declarative; Known Agents documents platform-specific blocking for bots that ignore it."
  hostingNeutral:
    value: "partial"
    note: "Connectors for many platforms (Cloudflare, AWS, Vercel, WordPress, Fastly, Akamai and more); an integration is required."
  aiReferralAnalytics:
    value: "yes"
    note: "AI Chat Referral Tracking measures human traffic from AI chat platforms."
  aiAnswerVisibility:
    value: "not-verified"
    note: "Not described in the Known Agents documentation reviewed."
  licensingMonetization:
    value: "not-verified"
    note: "Agentic-commerce offerings are announced; licensing was not established in the documentation reviewed."
  requestIdentification:
    value: "yes"
    note: "Agent Identification API returns agent, type, operator and a verification result."
sources:
  - title: "Dark Visitors Is Now Known Agents"
    publisher: "Known Agents"
    url: "https://knownagents.com/posts/dark-visitors-is-now-known-agents"
    sourceType: "official"
    verifiedDate: "2026-10-03"
    supportsClaims:
      - "Dark Visitors was renamed Known Agents"
      - "Product set: Agent Analytics, AI Chat Referral Tracking, Automatic Robots.txt, Agent Identification API"
  - title: "Known Agents homepage"
    publisher: "Known Agents"
    url: "https://knownagents.com/"
    sourceType: "official"
    verifiedDate: "2026-10-03"
    supportsClaims:
      - "Agent Analytics shows crawlers, scrapers and AI agents in real time"
      - "AI Chat Referral Tracking measures human traffic from AI chat platforms"
      - "Supported platforms include Cloudflare, AWS, Google Cloud, Vercel, Fastly, Akamai, WordPress, Node.js and a REST API"
  - title: "Automatic Robots.txt"
    publisher: "Known Agents"
    url: "https://knownagents.com/products/automatic-robots-txt"
    sourceType: "official"
    verifiedDate: "2026-10-03"
    supportsClaims:
      - "Category-based robots.txt rules added alongside existing rules and updated automatically"
      - "robots.txt is a first line of defence; enforcement against bots that ignore it is a separate firewall layer"
  - title: "Agent Analytics integration docs"
    publisher: "Known Agents"
    url: "https://knownagents.com/docs/analytics"
    sourceType: "official"
    verifiedDate: "2026-10-03"
    supportsClaims:
      - "Server-side integrations for WordPress, Shopify, Vercel, Cloudflare, Fastly, Akamai, AWS, Google Cloud and backend code"
  - title: "Agent Identification API (REST)"
    publisher: "Known Agents"
    url: "https://knownagents.com/docs/identification/rest-api"
    sourceType: "official"
    verifiedDate: "2026-10-03"
    supportsClaims:
      - "Input: request headers (plus optional IP and path)"
      - "Output: verified, verification_failed, not_verifiable or not_identified, with agent token, type and operator"
  - title: "Methodology"
    publisher: "CrawlPact"
    url: "https://crawlpact.com/methodology/"
    sourceType: "first-party"
    verifiedDate: "2026-10-03"
    supportsClaims:
      - "CrawlPact evaluates declared signals against a versioned crawler registry"
  - title: "Limitations"
    publisher: "CrawlPact"
    url: "https://crawlpact.com/limitations/"
    sourceType: "first-party"
    verifiedDate: "2026-10-03"
    supportsClaims:
      - "CrawlPact cannot prove actual crawler behaviour and is not a log-analytics service"
relatedComparisonSlugs: ["cloudflare-ai-crawl-control", "tollbit"]
relatedGuideSlugs:
  ["robots-txt-rule-not-blocking-a-crawler", "how-to-block-only-ai-training-crawlers"]
relatedInsightSlugs: ["web-bot-auth-ai-agent-verification"]
---

## Short answer

CrawlPact and Known Agents look at the same website from opposite directions. CrawlPact asks _"what
has this site publicly declared about crawler access, and do those declarations agree?"_ Known Agents
— the product formerly called Dark Visitors — asks _"which agents, crawlers, scrapers and AI-referred
visitors are actually showing up, and how should we track or manage them?"_

Choose CrawlPact for independent evidence of declared policy across public signals. Choose Known
Agents for live agent analytics, AI chat referral measurement, robots.txt rules that maintain
themselves, or identification of the agent behind a request. Teams that need both keep the
declaration and the observed traffic as two separate datasets.

## What CrawlPact solves

CrawlPact never touches your traffic. It retrieves the public crawler-policy resources a site serves
and reports what each one declares, matched against a source-backed registry of documented crawler
tokens. That makes it a check on the website _as deployed_ — useful because the published policy is
often the sum of a CMS setting, a framework default, a CDN rule and a forgotten plugin.

It cannot tell you whether GPTBot or ClaudeBot visited yesterday. It can tell you whether the public
site expresses a rule for that token, which rule and line match, whether another supported signal
contradicts it, and — on paid plans — whether the declared policy changed between scheduled scans.

## What Known Agents solves

Known Agents describes four products. **Agent Analytics** shows crawlers, scrapers and AI agents
visiting a site, using server-side integrations so bots that never run JavaScript are still counted.
**AI Chat Referral Tracking** measures human visits that arrive from ChatGPT, Claude, Gemini and
other AI chat platforms. **Automatic Robots.txt** adds category-based rules to your robots.txt and
keeps them current as new bots are catalogued. The **Agent Identification API** takes a request's
headers and returns who the agent is, its type and operator, and whether the claim could be verified.

The rename from Dark Visitors is recent and deliberate — the company says visitors heard "dark" as
"bad" — so older references to Dark Visitors describe the same product line.

## Where they overlap

Both depend on an accurate understanding of crawler tokens, and both touch robots.txt. The roles are
different, though: Known Agents can _write_ and maintain robots.txt rules and pair them with traffic
data; CrawlPact _reads_ whatever the live site ends up serving and reports it with evidence. A writer
and an independent reader of the same file are complementary.

## Key differences

### Traffic evidence versus policy evidence

A Known Agents dashboard is evidence about visits. A CrawlPact report is evidence about declarations.
A perfectly declared rule can still be ignored by a crawler; a crawler can also be absent from a short
analytics window while the policy for it is missing or contradictory. Treating one dataset as proof of
the other produces false confidence in either direction.

### Generating a policy versus verifying one

Automatic Robots.txt reduces maintenance for teams that want to block or allow whole categories of
bots without editing tokens by hand. CrawlPact does not modify robots.txt at all. Keeping the system
that writes a policy separate from the system that checks the published result is a familiar control:
it catches the cases where the generated block never reached production, was overridden by another
layer, or conflicts with a header.

### Request identity versus a crawler registry

CrawlPact's registry interprets _declared_ tokens against operators' documentation; it never looks at
an incoming request. Known Agents' Identification API is built for exactly that request-level question,
returning a verification result alongside the agent name. If you need to know whether a request
claiming to be a known crawler is genuine, that is the tool shape you need. CrawlPact's
[Web Bot Auth analysis](/insights/web-bot-auth-ai-agent-verification/) explains why identity and
permission are separate questions.

### Installation and data access

CrawlPact audits any public domain with no code, connector or log export. Known Agents needs a
platform connector or backend integration, because observed traffic can only come from where requests
land. That makes it operationally richer for analytics and CrawlPact lighter for external review.

## What Known Agents does that CrawlPact does not

- **Observed agent traffic** — which crawlers, scrapers and AI agents visited, and what they requested.
- **AI chat referral measurement** — human visits attributed to AI chat platforms. That is a growth
  and attribution question CrawlPact deliberately does not answer.
- **Self-maintaining robots.txt rules** by bot category.
- **Request-level identification and verification** through an API you call from your own code.

## Choose CrawlPact when…

- You need an independent review of what the live site publicly declares.
- You want robots.txt, meta and header directives, llms.txt, RSL and Content Signals checked for
  consistency, not just robots.txt generated.
- You manage domains across different hosts and CDNs and want one audit model.
- You need policy evidence and change history without sending traffic logs anywhere.
- You want the verifier to be independent of whatever generates or enforces the policy.

## Choose Known Agents when…

- You need to see which AI agents, crawlers and scrapers are visiting.
- You want to measure human traffic referred by AI chat platforms.
- You want category-based robots.txt rules kept current as new bots appear.
- You need to identify or verify the agent behind incoming requests from your own code.
- You want policy decisions informed directly by observed agent activity.

## Use both when…

The combined loop is _observe, decide, publish, verify_. Known Agents shows which agents actually
interact with the property and can maintain the robots.txt rules you choose. CrawlPact then confirms
that the public site serves the intended policy after the change. If analytics show a crawler still
arriving despite a declared restriction, you hold two separate pieces of evidence — the declaration
and the request pattern — and can move to enforcement without confusing one for the other.

## Important limitations

- CrawlPact cannot tell you which bots visited or whether a request is genuine.
- Known Agents' analytics coverage depends on the integration and on what data each platform exposes.
- Automatic Robots.txt is still a declaration; whether a bot complies depends on the bot or on a
  separate enforcement layer, as Known Agents' own documentation says.
- Known Agents was previously called Dark Visitors; this page uses the current name.
- Product details change. The facts here were verified against Known Agents' documentation on the
  date shown.
