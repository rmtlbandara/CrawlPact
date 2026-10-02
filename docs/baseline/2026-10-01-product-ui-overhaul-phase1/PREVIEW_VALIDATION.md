# Preview validation (2026-10-01/02)

Merged `main` commit `8e370d2b46f2eb75a22700bd6cdbfc3580e923e6` (PR #247, squash). Preview
deployed by `deploy-preview.yml` run `36897394757` after `main` CI run `36892732594` succeeded on
attempt 2 (attempt 1: two WebAuthn/hydration timeouts in `auth-and-account` recovery-code and
`audit-conversion` continuation specs — RISK-038 signature, different steps failing per attempt;
both pass locally and passed on the PR's own CI runs). Preview Worker version
`05d51275-7ae9-48fb-8356-3de6d1caa551`.

## In-workflow gates

- `smoke:preview`: **39/39 checks passed** (includes the `/sign-in`, `/pay` and `/status` string
  checks the redesign touched).
- Lighthouse (devtools throttling, median of 3 per page):

| Page                                         | Perf | A11y | BP  | SEO\* | LCP (ms) | CLS |
| -------------------------------------------- | ---- | ---- | --- | ----- | -------- | --- |
| `/`                                          | 98   | 100  | 96  | 69    | 1642     | 0   |
| `/pricing/`                                  | 98   | 100  | 100 | 66    | 1931     | 0   |
| `/sample-report/`                            | 99   | 100  | 100 | 66    | 1583     | 0   |
| `/crawlers/amazonbot/`                       | 100  | 100  | 100 | 66    | 1521     | 0   |
| `/for/agencies/`                             | 99   | 100  | 100 | 66    | 1751     | 0   |
| `/platforms/cloudflare/`                     | 99   | 100  | 100 | 66    | 1563     | 0   |
| `/insights/`                                 | 99   | 100  | 100 | 69    | 1580     | 0   |
| `/insights/robots-txt-noindex-…-case-study/` | 99   | 100  | 100 | 69    | 1603     | 0   |

\*SEO is capped on Preview by design: it sends `X-Robots-Tag: noindex` and Lighthouse's
`is-crawlable` audit fails there (the script skips the SEO threshold on noindexed targets). Versus
the production baseline (`BASELINE.md`): performance equal or better on every page, LCP 1.5–1.9 s
vs 1.6–2.4 s — the homepage's 608 KB hero image was replaced by inline HTML.

## Manual checks against the real Preview

- Isolation: `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` on HTML; `robots.txt` is
  `Disallow: /`.
- New and fixed social images all 200: `default`, `policy-signal-map`, `platforms` (was 404 in
  production), `for` (was 404), `observatory`, `crawlers`, `guides`, `tools`, `insights`;
  retired `/branding/artwork1.png` correctly 404.
- Sticky header never covered by page content after scrolling (`/`, `/crawlers/`, `/privacy/` at
  390 and 1280 px).
- Google sign-in: the button is requested correctly (`hl=en`, width sized to its container: 308px
  at 390px, 336px at 1280px; no "unavailable" fallback). Google answers **403 "The given origin is
  not allowed for the given client ID"** for `app.preview.crawlpact.com` — Preview's host is not
  registered on the Google OAuth client, an environment fact unrelated to this change (current
  production renders the button at 356px). Verified on production after release instead.
- A full-site overflow sweep against Preview was interrupted by a local network stall; the same
  sweep had passed locally on 41 pages × 6 widths and the e2e responsive suite passed in CI.
