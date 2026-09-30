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

## Release

| Item            | Value                                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| PR              | #238, squash-merged as `2cb9098a28e08632f1eec53277d0a233533df0b8`                                    |
| CI on `main`    | run 36584298255, success on attempt 4 (attempts 1–3: RISK-038 Miniflare "Worker hung" flake only)    |
| Preview         | run 36584302639: deploy, smoke and Lighthouse budget all passed                                      |
| Production      | `deploy-production.yml` run 36595447760: all gates passed; D1 "No migrations to apply!"; smoke 43/43 |
| Worker version  | `da93ea29-7e68-4ae7-ab7b-21872f1fa845` (artifact checksum `20b7c7a814f2c5e2…`, 358 files)            |
| Rollback target | `f7976db4-dbb7-4479-8dc4-c0368b5ae40d` (`1fb0b32`)                                                   |

## Preview verification (2026-09-29)

- robots.txt is `Disallow: /`, with the preview `X-Robots-Tag: noindex, …, nosnippet` on every
  response. Search isolation is unchanged.
- `scripts/verify-analytics-consent.mjs https://preview.crawlpact.com --expect-disabled`: **5/5**.
  No banner, no GA/Clarity script, no request, no cookie, SSR included.
- The new CSP (`… https://www.clarity.ms https://scripts.clarity.ms`) is served. Guide titles and
  headlines are as built. `/audit/<id>` returns 200 with `noindex`, and the audit form carries
  `data-clarity-mask="true"`.

## Post-production verification (live `https://crawlpact.com`, 2026-09-29)

**robots.txt**: `Disallow: /audit/` is gone. `/api/`, `/app`, `/sign-in`, `/dev/` are still
disallowed, the Sitemap line is intact, and there is no AI-crawler-specific block.

**`/audit/`**:

- `GET /audit` returns 301 to `/audit/`.
- `/audit/` returns 200 with title "Free AI Crawler Policy Audit | CrawlPact", a self-canonical,
  no robots meta and no `X-Robots-Tag`.
- `/audit/<id>` returns 200 with `X-Robots-Tag: noindex, nofollow, noarchive` and meta
  `noindex, nofollow`.

**Sitemap-wide rendered audit (all 81 live URLs, same rules as CI): 0 failures.** Every URL:

- returns 200 with no redirect and a self-canonical;
- has no noindex/nocache/noarchive/nosnippet in either header or meta;
- is robots-`allowed` for `*`, Googlebot and bingbot (`@crawlpact/robots`);
- has exactly one H1 and a unique title of 70 characters or fewer (the longest is 67: the research
  page, unchanged, a review-level warning only);
- passes the image-alt and JSON-LD checks;
- if it's a guide, has an Article `headline` equal to its H1.

`/audit/` is listed, and no private URL is. Images: 164, all reviewed-decorative, **0 missing
alt**.

**The 17 flagged guides** render at 53–65 characters, with H1s, slugs and canonicals unchanged.
The full list is in the post-change section above.

**Clarity and GA: `scripts/verify-analytics-consent.mjs https://crawlpact.com` passed 27/27**

- No script, request or cookie before consent.
- Accept loads exactly one loader for `yf18yfb8m9` and sends Consent V2
  `{"ad_Storage":"denied","analytics_Storage":"granted"}`. `clarity.js` loads, `collect`
  requests return 204, and there are 0 CSP violations. GA loads once.
- On SSR `/pricing/` with consent: one gtag.js, one Clarity tag, and the Consent V2 grant from the
  server-rendered installation.
- `/privacy/`, `/audit/<id>` and `/pay` load nothing.
- Revoke on a running page sends Consent V2 denied and reloads. `_clck`, `_clsk`, `_ga`,
  `_ga_1W5HP7S561` and `_cltk` are all gone, and the next SSR page loads nothing.

The first post-deploy run scored 24/26. Investigation showed three verifier defects, not product
defects, all fixed in the follow-up PR:

- it revoked on the `/guides/` hub, which is not analytics-eligible (pre-existing allowlist policy);
- it recorded calls through an async binding that loses the last call on unload;
- it clicked before the island hydrated.

A pre-hydration click on the server-rendered consent buttons is ignored. That is pre-existing
behaviour, unchanged by this release; the button works once hydrated.

**Security headers**: the CSP is identical on static (`/`) and SSR (`/pricing/`) responses. HSTS,
X-Frame-Options, Referrer-Policy and Permissions-Policy are unchanged.

**Lighthouse (production, `lighthouse:check`, median of 3, analytics not yet accepted)**: every
page passes its budgets.

| Page                     | Perf | A11y | Best practices | SEO | LCP    |
| ------------------------ | ---- | ---- | -------------- | --- | ------ |
| `/`                      | 100  | 100  | 92             | 100 | 1.54 s |
| `/pricing/`              | 100  | 100  | 92             | 100 | 1.53 s |
| `/sample-report/`        | 99   | 100  | 92             | 100 | 1.61 s |
| `/crawlers/amazonbot/`   | 100  | 100  | 92             | 100 | 1.52 s |
| `/for/agencies/`         | 100  | 100  | 92             | 100 | 1.54 s |
| `/platforms/cloudflare/` | 99   | 100  | 92             | 100 | 1.61 s |

CLS is about 0.0001 everywhere. Best-practices 92 matches the 2026-09-17 baseline; the only
console error on these pages is the pre-existing Cloudflare Web Analytics beacon, which the CSP
blocks.

## External owner actions (listed 2026-09-29; all completed by the owner 2026-09-30, results below)

1. **Bing Webmaster Tools**: run the robots.txt Tester and URL Inspection on
   `https://crawlpact.com/audit/`, then re-run Site Scan on the sitemap and record the counts. The
   80 BrandMark ALT warnings may persist; they are accepted as RISK-039.
2. **Google Search Console**: URL Inspection on `/audit/`, then a live test, then request indexing
   for that URL only. Let normal crawling pick up the guide title changes.
3. **Clarity dashboard**: keep masking on Balanced or Strict with no unmask rules, and keep ads
   integrations off (RISK-039). Expect the first real sessions from this release onward.
4. **Cloudflare dashboard**: remove the zone's Web Analytics site. Its beacon is CSP-blocked on
   every page (pre-existing, `docs/status/KNOWN_RISKS.md`).
5. **Note:** during investigation on 2026-09-29, one IndexNow request for `/audit/` was sent to
   Bing by mistake, with a made-up key. It returned 202, and Bing will discard it because the key
   can't be validated. CrawlPact's IndexNow coverage remains Cloudflare Crawler Hints; no second
   integration was added.

## Final owner-action results (reported by the owner, 2026-09-30)

These are the owner's results from their own accounts. This session has no access to those
accounts, so they are recorded as reported. Where something was independently checkable from
outside, that check is noted.

### Bing Webmaster Tools: PASS

- The robots.txt Tester, Bingbot on `https://crawlpact.com/audit/`, returned **Allowed**.
- Live URL Inspection returned "URL can be indexed by Bing". An indexing request for `/audit/` was
  submitted successfully.
- The post-fix Site Scan of `https://crawlpact.com/sitemap.xml` covered **81 pages, 0 errors, 81
  warnings**.

| Bing Site Scan        | Before (2026-09-29) | After (2026-09-30) |
| --------------------- | ------------------- | ------------------ |
| Pages scanned         | 81                  | 81                 |
| Errors                | 1                   | **0**              |
| Warnings              | 97                  | **81**             |
| Blocked by robots.txt | 1 (`/audit/`)       | **0: resolved**    |
| Title too long        | 17                  | **0: resolved**    |
| Alt attribute missing | 80                  | 81 (accepted)      |

The only remaining category is "Alt attribute for images is missing" on all 81 pages. That is
80 plus `/audit/`, which Bing can now crawl, so the count rising by one is expected. It is the
accepted scanner mismatch on the intentionally decorative BrandMark `alt=""` (RISK-039).
Production validation found 0 images with no `alt` attribute across all 81 pages.

### Google Search Console: PASS

- URL Inspection of `https://crawlpact.com/audit/`: the previous index state was
  unknown/not indexed.
- The live test reported the URL is available to Google and the page can be indexed.
- Request Indexing succeeded, and Google confirmed the URL was added to its priority crawl queue.
- No bulk indexing requests were made for the 17 title-edited guides; normal crawling will pick
  them up.

### Microsoft Clarity dashboard: PASS

- Live CrawlPact recordings are arriving, and public-page recordings render correctly.
- Masking mode: **Balanced**. No custom unmask rules.
- Microsoft Ads: **Not connected**. Google Ads: **Not connected**.
- Google Analytics integration: **connected** (owner decision: intentional). Microsoft documents
  this as an account-level OAuth link that shows GA4 reporting inside the Clarity dashboard, and
  states that Clarity doesn't send playback URLs to GA4
  (learn.microsoft.com/clarity/ga-integration/ga4-integration). It adds nothing to the page. A
  live check after consent found no Clarity-related parameters in the site's GA `collect`
  requests. Consent gating, route scope and the privacy-policy statements are therefore
  unaffected, and no code or policy change is needed.
- No account-side Clarity change is required.

### Cloudflare Web Analytics: PASS

- crawlpact.com Web Analytics / RUM is **Disabled**. No DNS, Worker, cache, SSL/TLS, Crawler
  Hints or other Cloudflare setting was changed.
- **Independently confirmed on 2026-09-30:**
  - `/`, `/pricing/`, `/audit/` and a guide page no longer contain the
    `static.cloudflareinsights.com` beacon;
  - a Chromium session made 0 beacon requests;
  - there were **0 CSP console violations** with or without analytics consent. The beacon was the
    last remaining CSP console error.
- The 2026-08-10 archive decision ARC-030 ("leave Cloudflare Web Analytics disabled") had never
  actually been applied in the dashboard until now. A correction note has been added there.

### Final verdict

| Area                     | Result |
| ------------------------ | ------ |
| Bing Webmaster Tools     | PASS   |
| Google Search Console    | PASS   |
| Microsoft Clarity        | PASS   |
| Cloudflare Web Analytics | PASS   |

All mandatory release, production-verification and owner-action gates for this remediation are
complete. No production code change or redeploy was needed for this reconciliation.
