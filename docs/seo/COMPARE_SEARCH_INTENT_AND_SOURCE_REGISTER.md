# `/compare/` search-intent and source register

Companion to `docs/content/COMPARISON_CONTENT_STANDARD.md`. Machine-enforced parts: each
comparison's `primaryIntent` / `secondaryIntents` / `excludedIntents` frontmatter, the shared
registry `apps/web/src/config/search-intent-registry.json` (intents existing pages own), and
`scripts/lib/compare-validate.mjs`. This file records the reasoning and the pre-publication audit.

## Section roles

| Section                          | Owns                                                                   |
| -------------------------------- | ---------------------------------------------------------------------- |
| `/tools/`                        | functional checks (validator, checker queries)                         |
| `/guides/`                       | understanding, configuring, troubleshooting a mechanism                |
| `/insights/`                     | timely change, research and search-reporting analysis                  |
| `/crawlers/`                     | one documented crawler token                                           |
| `/platforms/`                    | how a hosting platform shapes declared policy (setup intent)           |
| `/limitations/`, `/methodology/` | what CrawlPact cannot prove; how the audit works                       |
| `/compare/`                      | **product/approach decisions**: which tool for which problem           |
| `/compare/methodology/`          | how comparisons are researched and maintained (never the audit method) |

## Intent audit (2026-10-03, before publication)

Pages checked for each row: every `/tools/`, `/guides/`, `/insights/`, `/platforms/`, `/for/`
title and description; `/limitations/`, `/methodology/`, `/about/`, `/pricing/`,
`/sample-report/`. No existing page named Known Agents, Dark Visitors, MaxAEO or TollBit.

| URL                                     | Primary intent                                          | Supporting intents                                                                                                                                   | Overlap found                                                                                           | Excluded (owner)                                                                                        | Verdict                                                                        |
| --------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `/compare/`                             | compare AI crawler policy, monitoring and control tools | —                                                                                                                                                    | none (no other hub compares products)                                                                   | —                                                                                                       | No conflict                                                                    |
| `/compare/methodology/`                 | how CrawlPact researches comparisons                    | —                                                                                                                                                    | `/methodology/` (audit method) — different subject                                                      | audit methodology (`/methodology/`)                                                                     | No conflict; page links out instead of repeating                               |
| `/compare/cloudflare-ai-crawl-control/` | CrawlPact vs Cloudflare AI Crawl Control                | CrawlPact vs Cloudflare AI Audit; AI crawler policy audit vs Cloudflare crawler control; Cloudflare AI Crawl Control alternative for policy auditing | `/platforms/cloudflare/` (setup), two Cloudflare Insights (Disallow AI Training, Content Signals `use`) | how to block AI bots; robots.txt validator / syntax; AI crawler checker; Cloudflare setup               | No conflict — product-decision vs setup/news intents; cross-linked both ways   |
| `/compare/known-agents/`                | CrawlPact vs Known Agents                               | CrawlPact vs Dark Visitors; AI crawler policy auditing vs agent analytics                                                                            | Web Bot Auth Insight (identity)                                                                         | robots.txt validator; AI crawler checker; Web Bot Auth; what CrawlPact cannot prove                     | No conflict; no `/compare/dark-visitors/` URL                                  |
| `/compare/vercel-ai-bot-management/`    | CrawlPact vs Vercel AI Bot Management                   | CrawlPact vs Vercel AI Bots Managed Ruleset; crawler policy audit vs Vercel Firewall                                                                 | `/platforms/vercel/` (setup)                                                                            | Vercel setup; how to block AI bots; robots.txt validator; block training but stay visible               | No conflict; platform guide now links to the comparison                        |
| `/compare/maxaeo/`                      | CrawlPact vs MaxAEO                                     | crawler policy monitoring vs AI visibility monitoring                                                                                                | Google/Bing AI-visibility Insights                                                                      | AI visibility; Google vs Bing AI search visibility; block training but stay visible; AI crawler checker | No conflict; page explicitly declines generic GEO/AEO/AI-visibility intent     |
| `/compare/tollbit/`                     | CrawlPact vs TollBit                                    | AI crawler policy audit vs AI content licensing platform                                                                                             | RSL guides and validator                                                                                | RSL vs Content Signals vs robots.txt; publish RSL; RSL validator; what CrawlPact cannot prove           | No conflict; standards stay with Guides, the RSL guide links to the comparison |

Not published in this release (reserved for evidence-led later phases): "policy audit vs bot
blocking", "public policy auditing vs live bot analytics" (used as concepts inside the five
articles), any "alternatives"/"best tools" list.

## Claim-to-source map (verified 2026-10-03)

Every source below is also in the page's frontmatter with `supportsClaims`; the rendered page lists
them. CrawlPact's own claims trace to `/methodology/`, `/limitations/` and the Vercel platform guide.

### Cloudflare AI Crawl Control

| Claim                                                                                                                               | Source                                       |
| ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Formerly AI Audit; available on all plans; visibility, allow/block, robots.txt tracking, Pay Per Crawl in private beta              | developers.cloudflare.com/ai-crawl-control/  |
| Domain must be connected to and proxied through Cloudflare; user-agent detection on Free, Bot Management detection ID on paid plans | …/ai-crawl-control/get-started/              |
| Blocking uses one WAF custom rule; WAF rules run before pay per crawl                                                               | …/configuration/ai-crawl-control-with-waf/   |
| Violations table of crawlers requesting disallowed paths                                                                            | …/features/track-robots-txt/                 |
| Allow / Charge / Block; Block or Charge on search crawlers may harm SEO                                                             | …/pay-per-crawl/…/select-crawlers-to-charge/ |

Excluded as unverified: Pay Per Crawl general availability and pricing; any AI-referral or
AI-answer feature.

### Known Agents (formerly Dark Visitors)

| Claim                                                                                                       | Source                                                  |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Rename and rationale; four products                                                                         | knownagents.com/posts/dark-visitors-is-now-known-agents |
| Agent Analytics, AI Chat Referral Tracking, platform list                                                   | knownagents.com                                         |
| Automatic Robots.txt is declarative, category-based, auto-updated; enforcement is a separate firewall layer | knownagents.com/products/automatic-robots-txt           |
| Server-side analytics integrations                                                                          | knownagents.com/docs/analytics                          |
| Identification API inputs and verification results                                                          | knownagents.com/docs/identification/rest-api            |

Excluded: traffic-volume statistics, prices, and an enforcement product of its own (the docs point
to platform-specific blocking instead).

### Vercel AI Bot Management

| Claim                                                                                                                                                            | Source                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| AI Bots ruleset on all plans; training, search and user-generated fetches; Log or Deny; Vercel-maintained list; off by default; Bot Protection and verified bots | vercel.com/docs/bot-management (updated 2026-09-10)         |
| Log records, Deny blocks all identified AI bot traffic; custom rules run first                                                                                   | vercel.com/docs/vercel-firewall/vercel-waf/managed-rulesets |
| Launched 2025-05-13, free on all plans, auto-updating                                                                                                            | vercel.com/changelog/new-one-click-ai-bot-managed-ruleset   |

Excluded: BotID details (not reviewed in depth), any claim about logging retention or plan limits.

### MaxAEO

| Claim                                                                           | Source                     |
| ------------------------------------------------------------------------------- | -------------------------- |
| Positioning; seven feature areas; eight platforms; daily runs; no tracking code | maxaeo.ai/ai-instructions/ |
| Prompt monitoring, citations analysis, sentiment, Competitive Rank              | maxaeo.ai/docs/            |
| Answer replay, weekly optimization to-dos                                       | maxaeo.ai                  |

Excluded: prices; any statement that MaxAEO measures crawler access (it does not claim to).

### TollBit

| Claim                                                                                                                | Source                              |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Publisher positioning and product names                                                                              | tollbit.com                         |
| Server-side log analytics; bot detection redirects to the TollBit subdomain paywall                                  | docs.tollbit.com/docs/integrations  |
| Agent Site subdomain serving markdown; publisher decides access and price                                            | docs.tollbit.com/docs/agent-site    |
| Summarization / Full Display / Custom licences; bot, directory, page, keyword (beta) rates; inactive until activated | docs.tollbit.com/docs/setting-rates |
| Open Access serves allow-listed bots free; align with robots.txt allow rules                                         | docs.tollbit.com/docs/content-cache |

Excluded: the agent-identity mechanism (marked "not verified" in the matrix), developer API
specifics, prices.

## Review cadence

Next full re-read due by **2026-12-31** (90 days). A re-read without content change updates each
source's `verifiedDate` and the page's `factsVerifiedDate` only.
