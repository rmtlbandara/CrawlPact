# Bing Site Scan remediation, Clarity hardening — Phase 0 baseline (2026-09-29)

Recorded **before any code change**. Everything below was observed directly on 2026-09-29 unless it
says otherwise.

## Repository and production state

| Item                   | Value                                                                        |
| ---------------------- | ---------------------------------------------------------------------------- |
| Branch at start        | `main`, clean working tree                                                   |
| HEAD / `origin/main`   | `1fb0b32bd8e4fe0ec92cc6d76a7ac3170d7ee910` (identical)                       |
| Live production commit | `1fb0b32` — `Deploy production` run 36079063513 (2026-09-25T00:46Z, success) |
| Live production Worker | version `f7976db4-dbb7-4479-8dc4-c0368b5ae40d`                               |
| Rollback target        | the Worker version above / commit `1fb0b32`                                  |
| Working branch         | `fix/bing-seo-clarity-consent-v2`                                            |

## Microsoft Bing Webmaster Tools Site Scan (owner-supplied)

Scan of `https://crawlpact.com/sitemap.xml`: **81 pages, 1 error, 97 warnings**. Both downloaded
CSVs (`crawlpact.com_WARNING - Title too long.csv`, `crawlpact.com_WARNING - Alt attribute for
images is missing.csv`) were read in full.

| Bing finding                             | Count | Root cause (verified)                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ERROR: blocked by robots.txt — `/audit/` | 1     | Production robots.txt carried `Disallow: /audit/`. Robots matching is prefix-based, so the rule meant for `/audit/<id>` result pages also blocks the indexable, sitemap-listed `/audit/` landing page.                                                                                                                                                                                          |
| WARNING: title too long (>70 chars)      | 17    | Every one is a guide. The template appended ` \| CrawlPact Guides` (19 chars) to the full editorial H1. The 17 URLs are exactly the guides whose rendered title is >70 chars. `llms-txt-not-validating` is exactly 70 and was not flagged, which confirms Bing's threshold is ">70".                                                                                                            |
| WARNING: alt attribute missing           | 80    | One cause, not 80 defects. The 80 URLs are the 81 sitemap URLs minus the robots-blocked `/audit/`. A rendered audit of all 81 live pages found **0 `<img>` without an `alt` attribute**. Every page carries two BrandMark icons (header and footer) marked up `alt="" aria-hidden="true"`, beside the visible "CrawlPact" wordmark text. Bing reports the intentional empty `alt` as "missing". |

Live rendered image inventory, all 81 sitemap pages:

- 162 × BrandMark (`alt="" aria-hidden="true"`), 2 per page (header link and footer), each next to the visible text "CrawlPact"
- 1 × decorative `size-6` icon, `alt=""`
- 1 × decorative `hidden xl:block` illustration, `alt=""`
- **0** images with the `alt` attribute missing entirely

## `/audit/` live behaviour (before)

| Request             | Result                                                                         |
| ------------------- | ------------------------------------------------------------------------------ |
| `GET /audit`        | 301 → `/audit/`                                                                |
| `GET /audit/`       | 200, no `X-Robots-Tag`, self-canonical, in sitemap — **but robots-disallowed** |
| `GET /audit/<uuid>` | 200, `X-Robots-Tag: noindex, nofollow, noarchive`, meta `noindex, nofollow`    |
| robots.txt          | `Disallow: /audit/` (also blocks `/audit/` itself)                             |

`/audit/` escaped the header only because production serves it straight from the assets binding.
`middleware.ts`'s `path.startsWith("/audit/")` matches `/audit/` itself. Under `astro dev`, and on
any future path through Astro middleware, the public landing page would get
`X-Robots-Tag: noindex`.

## Microsoft Clarity (project `yf18yfb8m9`) — live behaviour (before)

Headless Chromium against production, with `crawlpact_analytics_consent=granted.v1` set:

- `www.clarity.ms/tag/yf18yfb8m9` loaded. It then tried `https://scripts.clarity.ms/0.8.70/clarity.js`, which was **blocked by CSP** (`script-src` allowed only `https://www.clarity.ms`). Clarity has therefore **never recorded a session in production**, and no `*.clarity.ms/collect` request was made.
- The tag loader's own cookie-sync beacons (`c.clarity.ms/c.gif`, `c.bing.com/c.gif`) ran after consent and set Microsoft-domain cookies (`MUID`, `MR`, `SM`, `ANONCHK`, `CLID`).
- No Consent V2 (`clarity("consentv2", …)`) signal is sent anywhere.
- Revocation clears `_clck`/`_clsk` but cannot stop an instance already running on the page. Microsoft's Consent V2 docs say a denied signal restarts Clarity in cookieless "no-consent mode", not off.
- Without consent: zero Clarity or GA requests and zero cookies. Correct.
- **GA double-load on SSR pages:** `/pricing/` with consent had two `gtag/js?id=G-1W5HP7S561` script elements. The SSR tag had no `id`, and the client island's guard checks `#ga-gtag-script`.
- Unrelated and pre-existing (tracked in `docs/status/KNOWN_RISKS.md`): Cloudflare's zone-level Web Analytics beacon (`static.cloudflareinsights.com`) is CSP-blocked on every page. Fixing it is a dashboard-only owner action.

## Search Console evidence

Live GSC access is available only through the persisted `gsc_daily_metrics` rows in production D1,
read-only (window 2026-09-13 → 2026-09-25). Guide-level volume is very small: the best performer is
`metas-four-crawlers-explained` (5 impressions, 1 click, avg position 7). The top queries are
crawler entity names (`amazonbot`, `amazon web crawler`,
`site:docs.perplexity.ai crawlers perplexitybot perplexity-user`). Implication: keep every crawler
or entity name in the shortened titles. No established ranking signal is at risk.

## Evidence files

- Bing CSVs: owner's local downloads (not committed; contents summarised above)
- Live sitemap snapshot: 81 `<loc>` entries, including `https://crawlpact.com/audit/`

## Pre-fix real-browser consent verification (production `1fb0b32`, 2026-09-29)

`node scripts/verify-analytics-consent.mjs https://crawlpact.com` scored **16/26**. The failures
were exactly the defects above:

- no Consent V2 grant;
- `scripts.clarity.ms/0.8.70/clarity.js` CSP-blocked, so there was no `collect` request;
- two `gtag.js` scripts on `/pricing/` with consent;
- no Consent V2 grant from the SSR installation;
- no Clarity cookies (Clarity never ran);
- no Consent V2 deny and no reload on revoke;
- `_ga`/`_ga_1W5HP7S561` still present after revoke.

## Pre-deploy CSP experiment (live pages, CSP swapped in via request interception)

With `https://scripts.clarity.ms` added to `script-src` and nothing else changed:

- 0 CSP violations; `clarity.js` returned 200; `collect` POSTs to `i.clarity.ms` returned 204.
- After a `consentv2` grant: `_clck`/`_clsk` set on `.crawlpact.com`, and session storage `_cltk`
  set.
- After a `consentv2` deny: `_clck`/`_clsk` removed at once, but **5 more `collect` POSTs** were
  observed (cookieless no-consent mode). This is why a revocation reloads the page.

## Post-change rendered state (local build)

`pnpm seo:rendered:validate` passed on 70 indexable prerendered pages (142 reviewed-decorative
images, 0 missing alt, 0 title/JSON-LD errors). The 17 flagged guides now render at 53–65
characters, and each Article `headline` equals its H1.
