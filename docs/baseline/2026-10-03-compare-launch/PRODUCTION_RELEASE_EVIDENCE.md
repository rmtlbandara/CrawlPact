# `/compare/` launch — production release evidence (2026-10-03)

Pre-change baseline: `BASELINE.md` (same directory).

## Release

| Item              | Value                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| PR                | #251 (`d9f99e4` feature + `29c0f2e` e2e wait fix), CI green on the PR                            |
| Merge (squash)    | `d6d724aab7c4c3929a3fa7d4d050a11c53605b03` on `main`, merged on the owner's explicit instruction |
| CI on `main`      | run 37117745229 — success first attempt (quality, Chromium E2E + accessibility, gate)            |
| Preview           | run 37118643972 — deployed and verified, Lighthouse gate passed                                  |
| Production deploy | run 37120300565, dispatched 2026-10-03T11:38:30Z, completed 11:54:19Z                            |
| Worker version    | `49a77845-5a6b-4316-b371-e08b99760400`                                                           |
| Smoke             | `smoke:production` passed on attempt 1/3                                                         |
| Migrations        | none                                                                                             |
| Rollback target   | Worker `6b3f86b0` (`bfee8d8`) — content-only release, so a Worker rollback fully reverts it      |

## Live verification (crawlpact.com, 2026-10-03 ~11:56Z)

| URL                                     | HTTP | Canonical | H1  | Robots meta               | X-Robots-Tag | og:image | JSON-LD                                        |
| --------------------------------------- | ---- | --------- | --- | ------------------------- | ------------ | -------- | ---------------------------------------------- |
| `/compare/`                             | 200  | self (×1) | 1   | none                      | none         | 200      | Organization, WebSite, CollectionPage          |
| `/compare/methodology/`                 | 200  | self (×1) | 1   | none                      | none         | 200      | Organization, WebSite, BreadcrumbList, WebPage |
| `/compare/cloudflare-ai-crawl-control/` | 200  | self (×1) | 1   | `max-image-preview:large` | none         | 200      | Organization, WebSite, Article, BreadcrumbList |
| `/compare/known-agents/`                | 200  | self (×1) | 1   | `max-image-preview:large` | none         | 200      | Organization, WebSite, Article, BreadcrumbList |
| `/compare/vercel-ai-bot-management/`    | 200  | self (×1) | 1   | `max-image-preview:large` | none         | 200      | Organization, WebSite, Article, BreadcrumbList |
| `/compare/maxaeo/`                      | 200  | self (×1) | 1   | `max-image-preview:large` | none         | 200      | Organization, WebSite, Article, BreadcrumbList |
| `/compare/tollbit/`                     | 200  | self (×1) | 1   | `max-image-preview:large` | none         | 200      | Organization, WebSite, Article, BreadcrumbList |

- **Sitemap:** 92 → **99** URLs; all seven compare URLs present once, `lastmod` 2026-10-03; no
  duplicates, no Preview/localhost/workers.dev hosts, no query strings.
- **robots.txt:** unchanged from baseline.
- **Redirects:** `/compare`, `/compare/methodology`, `/compare/tollbit`, `/compare/tollbit/index.html`
  → one-hop 301 to the trailing-slash canonical.
- **App boundary:** `app.crawlpact.com/compare/` → 308 to `https://crawlpact.com/compare/`.
- **Navigation:** the homepage links `/compare/` from the header Resources menu and the footer.
- **Non-regression:** `/`, `/tools/`, `/guides/`, `/insights/`, `/pricing/`, `/sample-report/`,
  `/limitations/`, `/about/`, `/platforms/vercel/`, `/audit/` → 200; `/sign-in` → 308 to the app
  host (existing behaviour).

## IndexNow

- Key file `https://crawlpact.com/7bd17837c29445a16c490ed4a14821c8.txt` → 200 `text/plain`, content
  equals the key.
- `pnpm indexnow:submit --submit` with the seven compare URLs (pre-flight: each 200 and
  self-canonical): `2026-10-03T11:57:19.927Z POST https://api.indexnow.org/indexnow → HTTP 202`
  (accepted, key validation pending). Seven URLs, one request. Submission is a notification only —
  not evidence of crawling or indexing.

## Lighthouse

Preview (run 37118643972; SEO capped by Preview's deliberate noindex):

| Page                                    | Perf | A11y | Best practices | LCP     | CLS |
| --------------------------------------- | ---- | ---- | -------------- | ------- | --- |
| `/compare/`                             | 99   | 100  | 100            | 1605 ms | 0   |
| `/compare/cloudflare-ai-crawl-control/` | 99   | 100  | 100            | 1589 ms | 0   |

Existing archetypes on the same run: 96–100 performance, 100 accessibility, 96–100 best practices —
no regression against the 2026-10-02 release.

Production (`pnpm lighthouse:check https://crawlpact.com`, mobile, median of 3, run locally after
deploy — "Lighthouse check passed for all pages"):

| Page                                                       | Perf | A11y | Best practices | SEO | LCP      | CLS |
| ---------------------------------------------------------- | ---- | ---- | -------------- | --- | -------- | --- |
| `/compare/`                                                | 99   | 100  | 100            | 100 | 1682 ms  | 0   |
| `/compare/cloudflare-ai-crawl-control/`                    | 99   | 100  | 100            | 100 | 1741 ms  | 0   |
| `/`                                                        | 99   | 100  | 96             | 100 | 1674 ms  | 0   |
| `/pricing/`, `/sample-report/`, `/crawlers/amazonbot/`     | 99   | 100  | 100            | 100 | ≤1607 ms | 0   |
| `/for/agencies/`, `/platforms/cloudflare/`                 | 99   | 100  | 100            | 100 | ≤1649 ms | 0   |
| `/insights/`, `/insights/robots-txt-noindex-…-case-study/` | 99   | 100  | 100            | 100 | ≤1816 ms | 0   |

Targets from the release brief (SEO 100, accessibility ≥ 95, best practices ≥ 95, mobile performance
≥ 90, LCP ≤ 2.5 s, CLS ≤ 0.1) are met on both compare archetypes; repo thresholds unchanged.

## Not executed (no authorization in this environment)

- **Google Search Console:** the existing integration is read-only (`webmasters.readonly`, search
  analytics) and its credentials exist only as Worker secrets, so no API sitemap check or URL
  inspection was run. Discovery relies on the sitemap and internal links; Google does not use
  IndexNow, and the Indexing API is not used for ordinary pages.
- **Bing Webmaster Tools:** no API credential is configured; IndexNow reception and AI Performance
  baselines are visible only in the owner's dashboard.
- **Medium:** not part of this release (thumbnails are Medium-ready; no syndication performed).
