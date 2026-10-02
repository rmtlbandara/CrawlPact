# Production release evidence — Insights editorial release (2026-10-02)

Covers both editorial releases shipped together: the Preferred Sources Insight (gate 6, PR #248,
closed as superseded) and the next four (gates 7–10), all in PR #249.

| Item                    | Value                                                                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PR                      | #249, squash-merged as `bfee8d8710f4f015f5c54ab0f68e346256d1ed19` (owner-authorised merge, in chat); #248 closed as superseded                                                                   |
| PR CI                   | run `36968574078`, success on attempt 1                                                                                                                                                          |
| `main` CI               | push run `36976614493`: 6 attempts failed and a 7th hung in the E2E step (cancelled) — all RISK-038 passkey sign-in / hydration timeouts; dispatched run `36994657744`, **success on attempt 2** |
| Preview                 | `deploy-preview.yml` run `36997631414`, success (smoke + Lighthouse median-of-3 on the standard page set)                                                                                        |
| Production workflow     | `deploy-production.yml` run `36999808996` (guarded: typed confirmation, commit on `main`, CI success for that SHA, full quality gate re-run)                                                     |
| Build artifact checksum | `651c983c5e93d87ca2bfee74e70d43184fdbf6baaec0477a8e92bf53ff8c1f00`                                                                                                                               |
| Production Worker       | version `6b3f86b0-44aa-4f8c-a2c4-67d48f83ec59`, deployment `a0cbb431-70b3-4c3a-bc41-1f24f762f241` (100%), 2026-10-02T11:29:38Z — confirmed via the Cloudflare deployments API                    |
| Rollback target         | version `e8dc5885-c9d0-416a-9642-ccec1a162855` (deployment `111cbb61…`, commit `8e370d2`)                                                                                                        |
| Migrations              | none — "No migrations to apply!" (44/44 unchanged)                                                                                                                                               |
| In-workflow smoke       | 43/43 on attempt 1                                                                                                                                                                               |

## Independent live verification (after deploy)

- **Five new Insights** (`google-preferred-sources-ai-mode-ai-overviews`,
  `google-multimodal-search-performance-reporting`, `cloudflare-disallow-ai-training-search-discovery`,
  `cloudflare-content-signals-use-reference`, `web-bot-auth-ai-agent-verification`): 200; one
  self-canonical; one H1 equal to `BlogPosting.headline`; `datePublished` 2026-10-02; author
  Organization CrawlPact; 3 `BlogPosting.image` entries; `BreadcrumbList`; `robots`
  `max-image-preview:large`, no `X-Robots-Tag`; `twitter:card` `summary_large_image`; `og:image` PNG
  200 `image/png`. Rendered titles 62–67 characters; descriptions 151–158.
- Bare (no-slash) forms: one-hop 301 to the trailing-slash canonical; app host 308 to the apex.
- **Sitemap 87 → 92**; each new URL once, `lastmod` 2026-10-02; hub `lastmod` 2026-10-02.
- `robots.txt` unchanged (`User-agent: *` `Allow: /`, private prefixes disallowed): Googlebot and
  bingbot allowed. `/audit/` 200; audit result URLs keep `X-Robots-Tag: noindex`.
- `/insights/` lists all ten newest-first; homepage "Latest Insights" shows the three newest (same
  date, title order).
- Updated owners live: Content-Signal guide (new title), two guides, checker page, `/methodology/`,
  `/platforms/cloudflare/` note, gen-AI Insight link to multimodal.
- Security headers unchanged (CSP, HSTS preload, nosniff, DENY, referrer, permissions); no
  third-party script added; no GA/Clarity in initial HTML.
- `node scripts/verify-analytics-consent.mjs https://crawlpact.com`: **27/27**.
- Production Lighthouse (repository methodology, median of 3, unchanged thresholds):

| Page                                                          | Perf | A11y | BP  | SEO | LCP (ms) | CLS |
| ------------------------------------------------------------- | ---- | ---- | --- | --- | -------- | --- |
| `/insights/`                                                  | 98   | 100  | 100 | 100 | 2018     | 0   |
| `/insights/google-preferred-sources-ai-mode-ai-overviews/`    | 97   | 100  | 100 | 100 | 1858     | 0   |
| `/insights/google-multimodal-search-performance-reporting/`   | 99   | 100  | 100 | 100 | 1836     | 0   |
| `/insights/cloudflare-disallow-ai-training-search-discovery/` | 98   | 100  | 100 | 100 | 1850     | 0   |
| `/insights/cloudflare-content-signals-use-reference/`         | 98   | 100  | 100 | 100 | 1708     | 0   |
| `/insights/web-bot-auth-ai-agent-verification/`               | 98   | 100  | 100 | 100 | 1863     | 0   |

## Discovery and syndication

- Google: no Indexing API, no manual URL Inspection — self-canonical, sitemap, hub/homepage/related
  links and natural recrawl. Indexing is asynchronous and not claimed.
- Bing: existing sitemap + Cloudflare Crawler Hints path untouched; no new IndexNow code or key.
- Medium: **not published** — no authenticated Medium session exists in the release environment.
  Package: `docs/baseline/2026-10-02-insight-google-preferred-sources/MEDIUM_SYNDICATION_PACKAGE.md`.

## Record corrections

- Gate 8's rendered title is 67 characters, not 63 (`'` counted correctly); under the 70 ceiling.
