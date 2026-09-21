# Research Distribution Pack — "AI Crawler Registry Landscape — September 2026"

Status (2026-09-20): **nothing has been distributed.** No outreach has been sent, no post
published, and there are **no backlinks and no third-party coverage** of this publication. This
pack is ready-to-use material for the owner; every claim in it is checked against the published
content and Production D1 (see "Verification behind these claims").

- **URL:** `https://crawlpact.com/research/ai-crawler-registry-landscape-september-2026/`
- **Published:** 2026-09-20 · **Registry release:** 2026.09.1 · **Methodology:**
  `policy-observatory-methodology-v1`
- **Checksum:** `6094fdeceb46a3d62a537d4a724a11e263e72e2889c7bb051df4f29f1531a272` (independently
  recomputed from Production content on 2026-09-20 — match).

## What the publication actually is

A source-backed snapshot of CrawlPact's own verified AI-crawler registry: **24 tracked crawler
records across 9 operators**, classified by purpose, lifecycle status, and source-verification
freshness. It is a description of a curated registry. It is **not** a survey of websites.

| Fact (release 2026.09.1)                            | Value  |
| --------------------------------------------------- | ------ |
| Tracked crawler records                             | 24     |
| Distinct operators                                  | 9      |
| Purpose: search                                     | 7      |
| Purpose: training                                   | 5      |
| Purpose: user-triggered                             | 4      |
| Purpose: advertising validation / agent / mixed     | 2 each |
| Purpose: research / unknown                         | 1 each |
| Records with a recorded source-verification date    | 24     |
| Records due for re-verification (>180 days / never) | 0      |

## Claims you may make

- "CrawlPact's registry tracks 24 AI crawler records from 9 operators as of release 2026.09.1."
- "7 are search crawlers, 5 training, 4 user-triggered; every record carries a verification date
  and none is overdue for re-verification (180-day rule)."
- "Every figure is reproducible: the page shows the registry release, methodology version and a
  checksum."

## Claims you must not make

- Anything about how many **websites** block or allow a crawler — the publication says it does not
  measure this, and no corpus exists (see `docs/research/PHASE_16_RESEARCH_CORPUS_DECISION.md`).
- Anything about crawler **behaviour** or compliance. Purpose reflects each operator's own
  documentation; four crawlers (ChatGPT-User, Meta-ExternalFetcher, Amzn-User, Perplexity-User) have
  vendor statements that robots.txt may not reliably apply, which the product's audit results now
  say.
- That the registry is "complete": an operator may run undocumented crawlers not reflected here
  (stated in the publication's own limitations).
- Any traffic, ranking, citation or press outcome. None exists yet.

## Draft copy (edit before use)

**Short post** — "We published a source-backed snapshot of the AI crawlers we track: 24 crawler
records from 9 operators (release 2026.09.1), by purpose, lifecycle and verification freshness.
It's a description of our registry, not a website survey — the limits are on the page, along with
the release, methodology version and checksum so anyone can check the numbers. [URL]"

**Note to a relevant editor/maintainer** — "If you cover crawler policy: we keep a versioned,
source-cited registry of AI crawler identities and published a snapshot of it. The page states
exactly what it does and doesn't measure. Happy to answer questions about a specific record.
[URL]" (Send only to people with a real reason to care; one message, no follow-up chasing.)

## Where it fits (owner decision, none done)

1. Link from the existing Observatory hub (already done — `/observatory/` links to it).
2. Communities where crawler-policy questions already get asked (robots.txt / GEO practitioners):
   share only where self-promotion is permitted, and lead with the finding, not the product.
3. Maintainers of pages that list AI crawlers, as a possible reference — only where the registry
   genuinely adds a verified source they lack.

## How success should be measured (real data only)

- Search Console impressions/clicks for the article URL — but GSC currently has **5 settled days
  and 33 impressions site-wide**, so nothing is measurable yet
  (`SEARCH_DATA_MATURITY_CRITERIA.md`: sizing deferred).
- Referring domains in real logs / GA4 when the property has data (GA4 has 6 rows today).
- Do **not** count operator visits: the RUM cohort now excludes the app origin, but operator
  browsing of public pages is still indistinguishable (RISK-037).

## Verification behind these claims (2026-09-20)

- Production D1 read-only: `registry_version_entries` for `2026.09.1` → 24 entries, 9 distinct
  `operatorId`s, purposes summing to 24, `Applebot` present.
- Checksum recomputed with independent code (key-sorted canonical JSON of the content minus
  `generatedAt`/`correctionLog`, SHA-256) — equals the stored and displayed value.
- The 12 key findings' numerators/denominators equal the counts above.
- One observation, not changed: the operators finding renders as "9 / 24" in the Count column,
  i.e. 9 operators against 24 records — accurate, but a reader could misread it as a fraction of
  operators. Any change to a published finding is a publication correction, not a formatting fix.
