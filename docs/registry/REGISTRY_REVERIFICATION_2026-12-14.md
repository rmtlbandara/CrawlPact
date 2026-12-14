---
Document owner: Engineering owner
Status: current-authoritative
Last verified: 2026-12-14
---

# Crawler Registry Full Source Reverification: 2026-12-14

**Scope:** active registry release `2026.09.1` (24 crawlers, 9 operators), plus a DuckAssistBot
inclusion assessment.
**Mode:** read-only research. Nothing in the repository was edited, committed or pushed. No
production system, database or admin UI was touched.
**Repo state read:** `main` @ `3d6ddf3`.
**Fetch date for every source below:** 2026-12-14 (UTC, about 07:15–08:00).

---

## 1. Verdict

**A real registry release is warranted, but only a small one.**

- None of the 24 registered crawlers has a changed token, purpose or lifecycle in its operator's
  current documentation. That first covered the 23 entries readable by plain retrieval. Bingbot's
  JavaScript-rendered page was later read in a real browser and also matches (see the addendum).
- Two crawlers that operators document themselves are missing, and both meet FR-REG-005:
  - **DuckAssistBot** (DuckDuckGo, a new operator), AI-assisted answers.
  - **Google-Agent** (Google), an agent fetcher. Google added it to its own docs on 2026-03-20.
    Earlier passes missed it because they read only the "common crawlers" page.
- Four operators have moved their source URLs: Perplexity, Google, Amazon and Bing. These are
  evidence-only changes.
- 7 entries pass the 180-day review threshold on **2026-12-29**. This assumes production
  `lastVerifiedAt` values match the seed, which I could not check.

Everything else is either an owner scope decision or content/ruleset follow-up outside the
registry. Details are in §6.

---

## 2. Method and limits (stated plainly)

- **Governance docs read in full:** `SOURCE_VERIFICATION_POLICY.md`,
  `REGISTRY_REVERIFICATION_POLICY.md`, `CRAWLER_REGISTRY_GOVERNANCE.md`,
  `CRAWLER_LIFECYCLE_MODEL.md`, `REGISTRY_VERSIONING_POLICY.md`, `REGISTRY_SEMANTIC_DIFF_MODEL.md`,
  `REGISTRY_RELEASE_PUBLICATION_RUNBOOK.md` and `PHASE_15_FULL_SOURCE_REVERIFICATION_REPORT.md`.
  Also read: `docs/baseline/2026-09-24-production-release-growth-phase4/CRAWLER_REGISTRY_REVALIDATION.md`,
  `PHASE_19_REGISTRY_MAINTENANCE_POLICY.md`, `REGISTRY_ROLLBACK_RUNBOOK.md`, SRS §17
  (FR-REG-001..010), and the 2026-09-17 freshness audit and release decision.
- **Registry data:** `packages/database/seed/reference-data.sql` (master `crawlers` rows, 24) and
  the docs that record the 2026.09.1 publication:
  - `docs/baseline/2026-09-17-search-authority-phase2/REGISTRY_RELEASE_DECISION.md`
  - `docs/status/CURRENT_STATE.md`
  - `docs/baseline/2026-12-08-policy-workflows/PRODUCTION_RELEASE_EVIDENCE.md` (checksum `8d192f1d…`)

  **I did not read the production `registry_version_entries` snapshot for 2026.09.1.** Production
  access was out of scope. Wherever this report says "registry value", it means the seed master
  row. The seed should match production for token, purpose and lifecycle, but production
  `lastVerifiedAt`, `alternativeTokens` and `publishedIpInfo` may differ.

- **Fetching:** `curl -L` with a desktop-browser User-Agent. HTML was converted to text and
  compared field by field. Redirect chains were recorded with `curl -IL`.
  - OpenAI: the `.md` rendition the page itself advertises.
  - Meta: the default HTML request returned HTTP 400, so the page was read through
    `Accept: text/markdown` (HTTP 200, 5,838 bytes), and confirmed independently by a separate
    WebFetch run.
  - Bing: still JavaScript-rendered. Three methods failed: curl, a markdown request and WebFetch.
    Each returned only the page title.
- **Primary sources only.** No competitor database, bot list or SEO blog was used as evidence or
  as a lead.
- **Not done:**
  - Operator blogs and press releases were not searched. I used the docs pages, Google's crawling
    changelog, and OpenAI's crawler-updates RSS, which is currently empty.
  - IP-list contents were not validated, apart from checking that the DuckAssistBot, Perplexity
    and Anthropic JSON URLs return 200.
  - Bytespider was not re-researched.
- Raw fetched pages were kept for audit in the researcher's local session scratch area (not
  committed).

---

## 3. Per-crawler verification table

Verdict key:

- ✅ unchanged
- 🔁 source moved (new URL, content still matches)
- ⚠️ changed or new information worth acting on
- ❌ not verified (source unreadable)

"Robots" covers the robots.txt behaviour claim, including the governed caveats in
`packages/registry/src/robots-compliance-caveats.ts`. Registry values are from the seed master
rows. Every row was fetched on 2026-12-14.

| #   | Token                   | Operator                | Registry purpose / lifecycle / last_verified (seed) | Token                                         | Purpose                                                                                                                | Lifecycle | Robots / exceptions                                                         | Source URL status                                                                                                                                                                                                                                                                                   | Notes from the operator page                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ----------------------- | ----------------------- | --------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `GPTBot`                | OpenAI                  | training / active / 2026-07-24                      | ✅                                            | ✅ "crawl content that may be used in training our generative AI foundation models"                                    | ✅ listed | ✅ disallow = training opt-out signal                                       | ✅ `https://developers.openai.com/api/docs/bots` (200, no redirect)                                                                                                                                                                                                                                 | New detail: a `robots.txt` marker may be added to the UA string when fetching robots.txt. UA `GPTBot/1.4` matches the content page. IP list `openai.com/gptbot.json`.                                                                                                                                                                                                                                                                           |
| 2   | `OAI-SearchBot`         | OpenAI                  | search / active / 2026-07-24                        | ✅                                            | ✅ "used to surface websites in search results in ChatGPT's search features"                                           | ✅        | ✅                                                                          | ✅ same URL                                                                                                                                                                                                                                                                                         | UA example is now Chrome-prefixed, `OAI-SearchBot/1.4`, with a robots.txt marker variant. The content page has no UA example, so nothing there to correct.                                                                                                                                                                                                                                                                                      |
| 3   | `ChatGPT-User`          | OpenAI                  | user_triggered / active / 2026-07-24                | ✅                                            | ✅                                                                                                                     | ✅        | ✅ caveat still accurate: "robots.txt rules may not apply"                  | ✅ same URL                                                                                                                                                                                                                                                                                         | Still "not used for crawling the web in an automatic fashion".                                                                                                                                                                                                                                                                                                                                                                                  |
| 4   | `OAI-AdsBot`            | OpenAI                  | advertising_validation / active / 2026-07-24        | ✅                                            | ✅ "used to validate the safety of web pages submitted as ads on ChatGPT"                                              | ✅        | ✅                                                                          | ✅ same URL                                                                                                                                                                                                                                                                                         | Still "not used to train generative AI foundation models".                                                                                                                                                                                                                                                                                                                                                                                      |
| 5   | `ClaudeBot`             | Anthropic               | training / active / 2026-07-24                      | ✅                                            | ✅ "collecting web content that could potentially contribute to their training"                                        | ✅        | ✅ honours robots.txt and Crawl-delay                                       | ✅ `support.claude.com/en/articles/8896518-…` (200)                                                                                                                                                                                                                                                 | ⚠️ Article now dated **November 4, 2026** (Phase 15 saw April 7, 2026). New section: since 2026-10-30 Anthropic honours a machine-readable "no AI training" preference signal based on the IETF aipref draft, and explicit `ClaudeBot` robots rules take priority over it. This is behaviour context for the **ruleset** and content page, not a registry field.                                                                                |
| 6   | `Claude-User`           | Anthropic               | user_triggered / active / 2026-07-24                | ✅                                            | ✅ "When individuals ask questions to Claude, it may access websites"                                                  | ✅        | ✅ (Anthropic: bots honour robots.txt)                                      | ✅ same URL                                                                                                                                                                                                                                                                                         | —                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 7   | `Claude-SearchBot`      | Anthropic               | search / active / 2026-07-22                        | ✅                                            | ✅ "navigates the web to improve search result quality for users"                                                      | ✅        | ✅                                                                          | ✅ same URL                                                                                                                                                                                                                                                                                         | —                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 8   | `PerplexityBot`         | Perplexity AI           | search / active / 2026-07-01                        | ✅                                            | ✅ "It is not used to crawl content for AI foundation models."                                                         | ✅        | ✅ recommends allowing it in robots.txt                                     | 🔁 `docs.perplexity.ai/guides/bots` → **308** → `https://docs.perplexity.ai/docs/resources/perplexity-crawlers`                                                                                                                                                                                     | ⚠️ UA example is now `Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)`. `perplexitybot.md` still shows the older AppleWebKit form. IP list now on `www.perplexity.ai/perplexitybot.json`; the content page's `perplexity.com` URL redirects there.                                                                                                                                                            |
| 9   | `Perplexity-User`       | Perplexity AI           | user_triggered / active / 2026-07-01                | ✅                                            | ✅ "not used for web crawling or to collect content for training"                                                      | ✅        | ✅ caveat still accurate: "this fetcher generally ignores robots.txt rules" | 🔁 same move as #8                                                                                                                                                                                                                                                                                  | ⚠️ Same UA-example and IP-host drift in `perplexity-user.md`.                                                                                                                                                                                                                                                                                                                                                                                   |
| 10  | `Googlebot`             | Google                  | search / active / 2026-07-01                        | ✅                                            | ✅ "generic name for two types of web crawlers used by Google Search"                                                  | ✅        | ✅                                                                          | ✅ `https://developers.google.com/search/docs/crawling-indexing/googlebot` (200, canonical; page "Last updated 2026-02-03")                                                                                                                                                                         | Also listed on the common-crawlers page.                                                                                                                                                                                                                                                                                                                                                                                                        |
| 11  | `Google-Extended`       | Google                  | training / active / 2026-07-30                      | ✅ (product token, no HTTP UA)                | ✅ governs use for "training future generations of foundation models" plus non-Search grounding                        | ✅        | ✅                                                                          | 🔁 `…/search/docs/crawling-indexing/google-common-crawlers` → **301** → `https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers` (page "Last updated 2026-12-04"). **New dedicated page** (2026-11-24): `https://developers.google.com/crawling/docs/google-extended` | ⚠️ (a) Google: AI Overviews/AI Mode grounding is managed by a "Search generative AI control in Google Search Console". `google-extended.md` and `googlebot.md` FAQs name only robots/snippet controls, so they are now incomplete. The "No" answer itself is still correct. (b) Google "intends to support the shared machine-readable training preference signal" (`user-agent: __usage_ai-training`) in early 2027. This is a ruleset matter. |
| 12  | `Google-CloudVertexBot` | Google                  | agent / active / 2026-07-24                         | ✅                                            | ✅ "crawls requested by the site owners' for building Vertex AI Agents"                                                | ✅        | ✅                                                                          | 🔁 same move as #11                                                                                                                                                                                                                                                                                 | ⚠️ Modelling observation: Google lists **two** robots tokens, `Google-CloudVertexBot` and `Googlebot` ("you need to match only one crawler token"). The registry has no `alternativeTokens` for it, and `packages/policy` evaluates only `userAgentToken`. I can't tell whether this changed since earlier passes; none of them recorded it.                                                                                                    |
| 13  | `GoogleOther`           | Google                  | unknown / active / 2026-07-24                       | ✅                                            | ✅ "generic crawler that may be used by various product teams"                                                         | ✅        | ✅                                                                          | 🔁 same move as #11                                                                                                                                                                                                                                                                                 | Page now gives an example: "one-off crawls for internal research and development". That is an example, not a defined purpose, so `unknown` still holds under `CRAWLER_LIFECYCLE_MODEL.md`.                                                                                                                                                                                                                                                      |
| 14  | `CCBot`                 | Common Crawl Foundation | research / active / 2026-07-01                      | ✅ `CCBot/2.0 (https://commoncrawl.org/faq/)` | ✅ open repository of web crawl data                                                                                   | ✅        | ✅ `User-agent: CCBot` / `Disallow: /`                                      | ✅ `https://commoncrawl.org/ccbot` (200)                                                                                                                                                                                                                                                            | rDNS `*.crawl.commoncrawl.org` and `index.commoncrawl.org/ccbot.json` unchanged. Page carries no date.                                                                                                                                                                                                                                                                                                                                          |
| 15  | `Applebot-Extended`     | Apple                   | training / active / 2026-07-01                      | ✅                                            | ✅ opt out of training "Apple's general purpose foundation models"                                                     | ✅        | ✅ "Applebot-Extended does not crawl webpages."                             | ✅ `https://support.apple.com/en-us/119829` (200; "Published Date: September 04, 2026")                                                                                                                                                                                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 16  | `Applebot`              | Apple                   | mixed / active / 2026-09-17                         | ✅                                            | ✅ search (Spotlight, Siri, Safari), training (opt-out via -Extended), and AI answer context (opt-out via `nosnippet`) | ✅        | ✅ honours robots; does not follow crawl-delay                              | ✅ same URL                                                                                                                                                                                                                                                                                         | Fallback behaviour: if robots.txt names Googlebot but not Applebot, Applebot follows the Googlebot rules. Not modelled by the evaluator. This was already the case before this pass.                                                                                                                                                                                                                                                            |
| 17  | `Meta-ExternalAgent`    | Meta                    | training / active / 2026-07-01                      | ✅                                            | ✅ "use cases such as training foundation AI models"                                                                   | ✅        | ✅                                                                          | ✅ `https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/` (HTML 400 to curl; **200 as markdown**)                                                                                                                                                                                  | Page has no date. Robots.txt cached up to 24 h.                                                                                                                                                                                                                                                                                                                                                                                                 |
| 18  | `Meta-WebIndexer`       | Meta                    | search / active / 2026-07-22                        | ✅                                            | ✅ "navigates the web to improve AI search result quality for users"                                                   | ✅        | ✅                                                                          | ✅ same                                                                                                                                                                                                                                                                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 19  | `Meta-ExternalAds`      | Meta                    | advertising_validation / active / 2026-07-22        | ✅                                            | ✅ "improving advertising and other business-related products and services"                                            | ✅        | ✅                                                                          | ✅ same                                                                                                                                                                                                                                                                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 20  | `Meta-ExternalFetcher`  | Meta                    | agent / active / 2026-07-22                         | ✅                                            | ✅ "fetches individual links at a user's request" for agentic AI                                                       | ✅        | ✅ caveat still accurate: "this crawler may bypass robots.txt rules"        | ✅ same                                                                                                                                                                                                                                                                                             | Meta documents no other new token. `FacebookExternalHit` is unchanged and still out of scope.                                                                                                                                                                                                                                                                                                                                                   |
| 21  | `Amazonbot`             | Amazon                  | mixed / active / 2026-07-01                         | ✅                                            | ✅ "may be used to train Amazon AI models"                                                                             | ✅        | ✅ honours REP; no crawl-delay; `noarchive` = no training                   | 🔁 `developer.amazon.com/amazonbot` → **301** → `…/docs/amazonbot/amazonbot.html` → **302** → `https://developer.amazon.com/docs/amazonbot/amazonbot` ("Last modified on October 26, 2026")                                                                                                         | Page title is now "Amazon Web Search crawlers". Substance unchanged.                                                                                                                                                                                                                                                                                                                                                                            |
| 22  | `Amzn-SearchBot`        | Amazon                  | search / active / 2026-07-30                        | ✅                                            | ✅ "does not crawl content for generative AI model training"                                                           | ✅        | ✅ falls back to other search bots' rules when not named                    | 🔁 same move as #21                                                                                                                                                                                                                                                                                 | —                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 23  | `Amzn-User`             | Amazon                  | user_triggered / active / 2026-07-30                | ✅                                            | ✅ "supports user actions, such as responding to Alexa queries"                                                        | ✅        | ✅ caveat still accurate: "it may not follow all robots.txt directives"     | 🔁 same move as #21                                                                                                                                                                                                                                                                                 | —                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 24  | `bingbot`               | Microsoft               | search / active / 2026-08-11                        | ❌                                            | ❌                                                                                                                     | ❌        | ❌                                                                          | 🔁❌ `…/webmaster/help/which-crawlers-does-bing-use-8c184ec0` → **301** → `https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0` (200, but the body is a JS shell; the article loads through a CSRF-protected POST API)                                                       | **Source unavailable for reading.** Token and purpose were **not** re-verified. Under `REGISTRY_REVERIFICATION_POLICY.md`, do **not** refresh its `lastVerifiedAt`. Also note that Phase 15 refreshed its date to 2026-08-11 when only the redirect chain had been verified, not the page content. The owner should review that against the "never silently refreshed" rule.                                                                    |

**Summary:**

- 24/24 confirmed unchanged in token, purpose, lifecycle and robots claims (Bingbot by the
  rendered-page check in the addendum).
- The 4 governed robots-compliance caveats (ChatGPT-User, Meta-ExternalFetcher, Amzn-User,
  Perplexity-User) are all still accurate word for word in substance.

---

## 4. New crawlers documented by these operators but missing from the registry

All of the following come from the operators' own pages.

| Candidate                                                                             | Operator                    | Primary source                                                                                                                                                                    | What the operator says (≤15 words)                                                         | Robots.txt                                                                                                                                                                                               | FR-REG-005 fit                                                                                                                                                                                   | Recommendation                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`Google-Agent`**                                                                    | Google                      | `https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers` (also `…/allow-google-agent`, last updated 2026-11-17); changelog entry 2026-03-20 | "used by agents hosted on Google infrastructure to navigate the web"                       | User-triggered fetchers: "Because the fetch was requested by a user, these fetchers generally ignore robots.txt rules."                                                                                  | Meets all criteria: official source, token in UA string, purpose `agent`, IPs in `user-triggered-agents.json`. Google is also trialling Web Bot Auth with the identity `https://agent.bot.goog`. | **Add** as `agent`, with a governed robots caveat, following the `Meta-ExternalFetcher` / `ChatGPT-User` precedent. It has been in Google's docs since March, and the 2026-09-17 and 2026-09-24 passes did not catch it because they read only the common-crawlers page. |
| **`DuckAssistBot`**                                                                   | DuckDuckGo _(new operator)_ | `https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot`                                                                                                              | See §5                                                                                     | Honoured (see §5)                                                                                                                                                                                        | Meets all criteria (see §5)                                                                                                                                                                      | **Add** as `search`                                                                                                                                                                                                                                                      |
| `Claude-Agent`                                                                        | Anthropic                   | `https://support.claude.com/en/articles/18234133-how-do-anthropic-hosted-browsers-identify-themselves-when-they-browse-the-web-on-a-user-s-behalf` (dated November 4, 2026)       | "with the addition of the token Claude-Agent to indicate that the browser is being driven" | **Not stated.** Anthropic describes control by allowing or blocking traffic, identified by UA token plus IPs at `claude.com/.well-known/sail`, and says these preferences are independent of its robots. | Token and source are fine. But the evaluator scores **robots.txt** rules, and Anthropic does not say robots.txt applies. A caveat could not be written from a primary quote.                     | **Hold** and record as a deferred candidate. Revisit if Anthropic states how robots.txt applies. Adding it now could present a robots rule as meaningful when the operator has not said it is.                                                                           |
| `Google-GeminiNotebook` (formerly `Google-NotebookLM`, "supported until August 2026") | Google                      | same user-triggered fetchers page; changelog 2026-07-16                                                                                                                           | "requests individual URLs that Gemini Notebook users have provided as sources"             | Generally ignores robots.txt (user-triggered fetcher)                                                                                                                                                    | Meets criteria as `user_triggered`                                                                                                                                                               | **Owner scope decision.** It is AI-relevant but low-signal for robots.txt governance. Optional in the same release.                                                                                                                                                      |
| OpenAI ChatGPT cloud browser ("Agent Access")                                         | OpenAI                      | `https://developers.openai.com/commerce/agent-access`                                                                                                                             | Identified by Web Bot Auth: `Signature-Agent` = `"https://chatgpt.com"`                    | Not addressed                                                                                                                                                                                            | **Fails "verified token".** No User-Agent or robots token is documented, only signature identity.                                                                                                | **Do not add.** Record as rejected: no token.                                                                                                                                                                                                                            |
| `DuckDuckBot`                                                                         | DuckDuckGo                  | `https://duckduckgo.com/duckduckgo-help-pages/results/duckduckbot`                                                                                                                | "DuckDuckBot is a web crawler for DuckDuckGo."                                             | "DuckDuckBot respects https://robotstxt.org/."                                                                                                                                                           | Meets criteria as `search`                                                                                                                                                                       | **Owner scope decision.** Existing curation includes each operator's flagship search crawler (Googlebot, Bingbot, Applebot, Amazonbot), but the Phase 4 doc treats general-search expansion as a product decision. Not required for this release.                        |

Seen and **not** candidates, because they fall under the existing documented scope exclusions:

- Google: `Google-Lens`, `GoogleMessages`, `Google-Pinpoint`, the AppEngine/Apps Script/Cloud
  Tasks fetchers, and the special-case crawlers.
- Google: `Storebot-Google`, which moved to special-case crawlers on 2026-12-04 and "may ignore
  robots.txt". It was never registered.
- Apple: `iTMS` (Podcasts; does not follow robots.txt).
- Meta: `FacebookExternalHit`.

No candidates came from Perplexity (no new token), Amazon, Common Crawl or Meta.

---

## 5. DuckAssistBot assessment

Source: `https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot` (HTTP 200, fetched
2026-12-14). It is DuckDuckGo's own help centre, so it counts as a primary operator source. The
page shows no date.

| Field                    | Finding (quotes ≤15 words)                                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Exact UA token           | `DuckAssistBot`. Documented UA: `DuckAssistBot/1.2; (+http://duckduckgo.com/duckassistbot.html)`                      |
| Purpose                  | "crawls pages in real-time for our AI-assisted answers, which prominently cite their sources"                         |
| Used for training?       | **No**: "This data is not used in any way to train AI models."                                                        |
| robots.txt behaviour     | Honoured. Disallowing it takes effect "after 72 hours and DuckAssistBot will stop crawling your site"                 |
| Side effects of blocking | Opting out "does not impact organic search rankings". The site stays in DuckDuckGo search results.                    |
| IP / verification        | `https://duckduckgo.com/duckassistbot.json` returns 200, `application/json`, `creationTime` 2026-09-01, IPv4 prefixes |
| Contact                  | `crawling@duckduckgo.com`                                                                                             |

**Classification:** `search`. It feeds an AI answer surface that cites sources, honours robots.txt
and is not used for training. That matches the precedent of PerplexityBot, OAI-SearchBot,
Claude-SearchBot and Meta-WebIndexer.

"Real-time" might suggest `user_triggered`. But DuckDuckGo does not describe the fetches as
user-initiated, and it honours robots.txt, so `user_triggered` is not supported by the source.

**Inclusion criteria (FR-REG-005 and `SOURCE_VERIFICATION_POLICY.md`):**

| Criterion              | Status                                                          |
| ---------------------- | --------------------------------------------------------------- |
| Reliable source        | ✅ operator's own page                                          |
| Verified token         | ✅                                                              |
| Purpose classification | ✅ `search`                                                     |
| Verification date      | ✅ 2026-12-14                                                   |
| Administrator approval | ⏳ pending (Super Admin `createCrawlerDraft` → `verifyCrawler`) |

It is inside CrawlPact's AI-crawler scope. Adding it requires a new `crawler_operators` row
(DuckDuckGo, `https://duckduckgo.com`), so the operator count goes from 9 to 10.

**Verdict: meets the inclusion criteria. Recommend adding.**

---

## 6. Proposed release, if the owner approves

> **Publication timing (decided 2026-12-14).** The addition is a genuine accuracy improvement but
> not an urgent correction. Publishing it changes the registry version every policy baseline is
> compared against. The production scheduled-notification test (sweeps on 2026-12-22 and
> 2026-12-29/30) and the recovery checks (2027-01-01 and 2027-01-06) depend on baselines approved
> under registry 2026.09.1, so publishing now would turn their expected outcomes into
> registry-attributed ones. The candidate is therefore held until those tests have recorded their
> results (after 2027-01-06). It is then published with the owner's separate registry-release
> approval (passkey step-up), and a Verify on an owner-account fixture baseline approved under
> 2026.09.1 gives the production registry-only acceptance check (RISK-063). Re-fetch the sources
> before stamping `lastVerifiedAt` if publication is more than a few weeks after 2026-12-14
> (see V6).

**Label:** under `REGISTRY_VERSIONING_POLICY.md` the label comes from the actual publication date.
That gives `2026.12.1` if published in December 2026, or `2027.01.1` if published in January. The
registry label is unique within `registry_versions`. Ruleset `2026.12.1` is a separate table, so
there is no collision, but the release notes should say "registry 2026.12.1" explicitly to avoid
confusing readers.

### 6.1 Changes, with semantic-diff class (`REGISTRY_SEMANTIC_DIFF_MODEL.md`)

| #                               | Change                                                                                                                                                                                     | Class                                   | Primary source / quote (≤15 words)                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1                              | **Add** `DuckAssistBot`. Operator DuckDuckGo (new), purpose `search`, lifecycle `active`, first/last verified 2026-12-14, `publishedIpInfo` → `https://duckduckgo.com/duckassistbot.json`  | **Evaluation-semantic** (added crawler) | `https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot`: "This data is not used in any way to train AI models."                                         |
| E2                              | **Add** `Google-Agent`. Operator Google, purpose `agent`, lifecycle `active`, first/last verified 2026-12-14, `publishedIpInfo` → `user-triggered-agents.json`                             | **Evaluation-semantic** (added crawler) | `https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers`: "used by agents hosted on Google infrastructure to navigate the web" |
| V1                              | `officialSourceUrl` → `https://docs.perplexity.ai/docs/resources/perplexity-crawlers` (PerplexityBot, Perplexity-User)                                                                     | Evidence                                | HTTP 308 from the old URL                                                                                                                                            |
| V2                              | `officialSourceUrl` → `https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers` (Google-CloudVertexBot, GoogleOther; and Google-Extended unless V3 is chosen) | Evidence                                | HTTP 301 from the old URL                                                                                                                                            |
| V3 _(optional)_                 | Google-Extended `officialSourceUrl` → `https://developers.google.com/crawling/docs/google-extended`                                                                                        | Evidence                                | Google's own dedicated page, added 2026-11-24 per its changelog                                                                                                      |
| V4                              | `officialSourceUrl` → `https://developer.amazon.com/docs/amazonbot/amazonbot` (Amazonbot, Amzn-SearchBot, Amzn-User)                                                                       | Evidence                                | HTTP 301 → 302 from the old URL                                                                                                                                      |
| V5                              | Bingbot `officialSourceUrl` → `https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0`. **URL only; `lastVerifiedAt` stays as is.**                                    | Evidence                                | HTTP 301. Content unreadable (JS)                                                                                                                                    |
| V6                              | `lastVerifiedAt` → 2026-12-14 for the **23** entries verified in §3 (all except Bingbot)                                                                                                   | Evidence                                | §3 table. If publication slips well past 2026-12-14, re-fetch first rather than stamp a stale date.                                                                  |
| O1 _(owner decision; optional)_ | Add `Google-GeminiNotebook` (`user_triggered`) and/or `DuckDuckBot` (`search`)                                                                                                             | Evaluation-semantic                     | §4                                                                                                                                                                   |

Not proposed:

- Any token, purpose or lifecycle change to the existing 24. None is supported by evidence.
- `Claude-Agent`. Held, see §4.
- The ChatGPT cloud browser. It has no token.

### 6.2 Expected effect on customer evaluations

- **Existing 24 crawlers:** no evaluation-semantic change, so no existing result changes. The
  evidence-only edits V1–V6 never trigger re-evaluation; they show up in the changelog only as
  "Source evidence refreshed".
- **E1/E2 (additions):** every scan after publication evaluates 26 crawlers across 10 operators.
- **Re-evaluation count is likely 0. Confirm before publishing.** From reading the code:
  - `getAffectedDomains` (`apps/web/src/lib/admin/registry.ts:417`) selects domains whose
    _latest scan_ has `scan_crawler_results` rows for the changed crawler IDs.
  - A newly added crawler has no such rows, so an addition-only release probably reports
    `domainsScheduledForReEvaluation = 0`.
  - Customers would then see the new crawlers only at their next normal or manual scan.
  - This is an inference. Confirm it in runbook step 5 (impact preview).
  - If the owner expects additions to trigger re-evaluation (FR-REG-008 says "may"), that is a
    separate product decision.
- **Registry-drift labelling (FR-REG-009/010):** `packages/policy/src/baseline.ts:344-348` already
  lists registry crawlers missing from a baseline's registry as registry additions. In Preview,
  check that the new rows are labelled as registry drift and not as website changes.
- **Presets / fix packs:** `packages/policy/src/fix-pack.ts:541` raises "expects an explicit
  decision" items for preset-relevant crawlers with no rule. Customers using presets may get new
  to-do items for DuckAssistBot or Google-Agent. Whether the Policy Health Score moves was not
  verified; check in Preview.
- **Google-Agent trust risk:** without a governed caveat, an audit would show a `Disallow` for
  Google-Agent as effective, although Google says such fetchers "generally ignore robots.txt
  rules". The caveat must ship **before or with** activation:
  - Add an entry to `ROBOTS_COMPLIANCE_CAVEATS`.
  - It is covered by `robots-compliance-caveat-consistency.test.ts`.
  - This is a code change, so it needs **application-deployment approval**, separate from
    registry-activation approval.
- **Notifications:** Phase 19 policy applies: only materially affected users are notified, with no
  global broadcast.

### 6.3 Release checklist

Follows `REGISTRY_RELEASE_PUBLICATION_RUNBOOK.md`. Every step is an owner action and needs fresh,
in-the-moment approval.

1. **Code/content PR (app-deploy approval, separate):**
   - Add the `Google-Agent` robots caveat.
   - Optionally add `DuckAssistBot` and `Google-Agent` content pages.
   - Fix the content drift in §7.
   - Run `pnpm quality`, `pnpm registry:public:validate` and `pnpm test:a11y` if pages are added.
   - Deploy and verify against the **existing** 2026.09.1 release first.
2. **Runbook step 1, reverify:** this report covers it. Re-fetch if more than about 2 weeks have
   passed.
3. **Step 2:** run `pnpm registry:validate` and review the stale warnings (7 entries become stale
   on 2026-12-29 if production dates equal the seed).
4. **Master data in the Super Admin UI:**
   - Create operator DuckDuckGo.
   - Create the `DuckAssistBot` and `Google-Agent` drafts (`createCrawlerDraft`), then
     `verifyCrawler` each with the sources above.
   - Edit V1–V6 on the live rows.
   - Also mirror these changes in `packages/database/seed/reference-data.sql` through a normal PR.
     Do not edit the frozen 2026.07.3 membership list (RISK-018).
5. **Step 3:** `POST /api/admin/registry/releases` with the label (§6) and release notes citing
   each source.
6. **Steps 4–5:**
   - Run `GET /api/admin/registry/releases/compare?from=<2026.09.1 id>&to=<candidate>`.
   - Expect: 0 blocking errors; 2 added; 0 evaluation-semantic changes to existing crawlers;
     evidence-only changes on up to 24 crawlers; checksum present.
   - Record the affected-domain estimate (expected 0, see §6.2).
7. **Step 6:** record the 2026.09.1 release ID as the rollback target.
8. **Step 7:** get explicit registry-release approval from the owner.
9. **Step 8:** `POST /api/admin/registry/releases/:id/publish` with a reason.
10. **Steps 9–11:**
    - Confirm exactly one active release with the correct label.
    - Run `registry:checksum:verify` and `registry:integrity:verify`.
    - Check that `domainsScheduledForReEvaluation` matches the preview.
    - Run one real audit and confirm `registryVersion` is the new label with 26 crawler rows.
    - Check `/crawlers/`, `/observatory/registry/` and `/changelog` within their cache TTL.
    - Watch scan failures and re-evaluation backlog.
11. Update the docs:
    - `docs/status/CURRENT_STATE.md` (registry version and counts)
    - `CRAWLER_REGISTRY_GOVERNANCE.md` ("Current registry content")
    - `SOURCE_VERIFICATION_POLICY.md` (new URLs; the Bingbot exception can be retired, see the addendum)
    - this report (move it into `docs/registry/`)

### 6.4 Rollback plan

Follows `REGISTRY_ROLLBACK_RUNBOOK.md`.

- The rollback target is **2026.09.1**. It is already published, so no preparation is needed.
- If the new release produces incorrect evaluations (for example, Google-Agent rows shown without
  the caveat, or drift mislabelled as a website change), run
  `POST /api/admin/registry/releases/<2026.09.1 id>/rollback` with a reason.
- Rollback is atomic and preserves history. It recomputes the semantic diff, so domains whose
  latest scan includes the 2 added crawlers are scheduled for re-evaluation.
- Never edit or delete the bad release.
- Publish a changelog correction if customers were affected.
- Add a regression test, then publish a corrected release through the normal runbook.
- The code-side caveat does not need rolling back. It is harmless while the crawler is absent.

---

## 7. Reconciliation: registry, evaluation set and public pages

| Measure                                          | Count                                                     | Evidence                                                                                                                                                                            |
| ------------------------------------------------ | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Active release                                   | `2026.09.1`: 24 entries, 9 operators                      | Repo docs (`CURRENT_STATE.md`; `PRODUCTION_RELEASE_EVIDENCE.md` 2026-12-08: checksum `8d192f1d…`). **Not re-read from production in this pass.**                                    |
| Seed master `crawlers` rows                      | 24, all `lifecycle_status = 'active'`                     | `reference-data.sql`                                                                                                                                                                |
| Evaluation-eligible (active/deprecated/replaced) | **24** (none deprecated, replaced, unverified or retired) | seed                                                                                                                                                                                |
| Published crawler-reference pages                | **22** (`apps/web/src/content/crawlers/*.md`)             | file listing. Missing: **Bingbot** (documented exception, source unreadable) and **Applebot** (its source _is_ readable, so this is a real content gap with no exception recorded). |

Discrepancies found. I changed none of them, because this pass is read-only.

1. **Baseline page count.** `docs/baseline/2026-10-01-product-ui-overhaul-phase1/BASELINE.md`
   says "23 reference pages". Git history shows no crawler page was ever deleted, and there are 22
   files today. The 2026-10-15 baseline correctly says Applebot and Bingbot have no page.
2. **Stale risk row.** `docs/status/KNOWN_RISKS.md:52` still says the directory is "20 of 21".
   The current figure is 22 of 24.
3. **`lastVerified` drift between pages and the seed.** `registry:public:validate`
   (`scripts/registry-public-validate.mjs`) checks only token, purpose and lifecycle, and only
   against the local master `crawlers` table, not the active release. It never compares
   `lastVerified` or `officialSourceUrl`. Pages and seed currently disagree:

   | Page                      | Page `lastVerified` | Seed `last_verified_at` |
   | ------------------------- | ------------------- | ----------------------- |
   | `amazonbot.md`            | 2026-09-08          | 2026-07-01              |
   | `perplexitybot.md`        | 2026-09-08          | 2026-07-01              |
   | `perplexity-user.md`      | 2026-09-08          | 2026-07-01              |
   | `amzn-searchbot.md`       | 2026-09-08          | 2026-07-30              |
   | `amzn-user.md`            | 2026-09-08          | 2026-07-30              |
   | `googlebot.md`            | 2026-07-24          | 2026-07-01              |
   | `claude-searchbot.md`     | 2026-07-24          | 2026-07-22              |
   | `meta-webindexer.md`      | 2026-07-24          | 2026-07-22              |
   | `meta-externalads.md`     | 2026-07-24          | 2026-07-22              |
   | `meta-externalfetcher.md` | 2026-07-24          | 2026-07-22              |

   I did not determine which side is authoritative.

4. **Pages with now-outdated detail** (content fixes, not registry changes):
   - `perplexitybot.md` and `perplexity-user.md`: UA examples and IP-list host.
   - `google-extended.md` and `googlebot.md`: AI Overviews/AI Mode controls now include a Search
     Console control.
   - `claudebot.md`: Anthropic's aipref "no AI training" signal support is not mentioned.
   - Every page citing a moved URL (Perplexity ×2, Google ×3, Amazon ×3). The old URLs still
     redirect, so nothing is broken.
5. **Stale seed comments.** The seed comment "21 real, source-verified crawlers" and the 2026.07.3
   changelog text "21 crawlers" are historical and inaccurate (23 entries). Cosmetic only.
6. **Fresh local databases differ from production.** A new local DB gets `2026.07.3` (23 entries)
   as the active release, because 2026.09.1 exists only in production D1 (published through the
   admin UI). This is expected under the governance model, but worth knowing when comparing local
   and production evaluations.

---

## 8. Outside registry scope but found in primary sources (for the ruleset owner)

- **Anthropic:** honours a machine-readable "no AI training" preference signal (IETF aipref draft)
  since 2026-10-30. Explicit `ClaudeBot` robots rules override it.
- **Google:** intends to support `user-agent: __usage_ai-training` in early 2027.
- **Why it matters:** ruleset `2026.12.1` resolves Content Signals per crawler token. Whether to
  model these signals is a **ruleset** decision, not a registry release item.
- **Google robots.txt spec page:** corrected on 2026-12-02 (429 handling, uncached 5xx, DNS
  errors). Google says crawler behaviour did not change, but the RFC 9309 error-handling semantics
  in `packages/policy` may be worth a check.

---

## Addendum: Bingbot verified from the rendered page (2026-12-14, about 10:10Z)

Plain retrieval returns only a JavaScript shell for Bing's crawler page. This time it was opened
in a real browser (Chrome) at the URL proposed in V5:
`https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0`. The rendered
article, "Which Crawlers Does Bing Use?", says:

- **Token:** Bingbot's user-agent strings contain `bingbot/2.0`. The registry token `bingbot`
  matches.
- **Purpose:** Bingbot is described as Bing's standard crawler, which "handles most of our
  crawling needs". That matches `search`.
- **Lifecycle:** it is listed as one of the crawlers Bing operates today. That matches `active`.
- **robots.txt:** "Robots.txt files can be configured to tell Bing crawlers how to interact with
  your website." That matches the registry's compliance claim, with no caveat needed.
- **Other Bing crawlers on the page:** AdIdxBot (ads quality), BingPreview and MicrosoftPreview
  (snapshots), and BingVideoPreview. None is an AI training, retrieval or agent crawler under
  FR-REG-005, so none is proposed.

**Effect on the release candidate:**

- V6 now covers **all 24** entries: `lastVerifiedAt` → the publication-time re-fetch date for
  every entry, Bingbot included.
- The Bingbot exception in `SOURCE_VERIFICATION_POLICY.md` can be retired when the release is
  published. A Bingbot crawler-reference page is no longer blocked by an unreadable source; it is
  now an ordinary content gap, like Applebot's.
- The "re-fetch first" rule in V6 still applies. A rendered-browser read is needed for Bing at
  publication time too.
