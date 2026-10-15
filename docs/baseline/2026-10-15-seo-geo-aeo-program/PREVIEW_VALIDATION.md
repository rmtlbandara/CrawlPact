# Preview validation — 0061cef (2026-10-15)

PR #256 squash-merged by `merge-when-green.yml` as `0061cef8eaafe8e2762461ee053c213d8522993b`
after PR CI passed on `3ddae54` (format/lint/typecheck/unit/integration/build; Chromium E2E +
accessibility). Main CI run `38696041281`: success. Deploy preview run `38696044810`: success.

## Deploy pipeline (from the run log)

- Preview D1: `0045_ruleset_2026_10_1.sql` applied ✅.
- `smoke:preview`: passed.
- `lighthouse:check https://preview.crawlpact.com` (mobile, devtools throttling, median of 3):
  performance 99–100, accessibility 100, **best practices 100 on every page including `/`**
  (production `/` was 96 because of the CSP violation fixed here), LCP 1.41–1.75 s, CLS 0. SEO
  66–69 is expected on Preview, which sends `noindex` by design.

## Manual checks (2026-10-15)

| Check                                                                                                                                                                       | Result                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`, `/monitoring/`, `/for/`, `/research/`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`, tool pages, `/pricing/`, `/about/`, `/crawlers/gptbot/`, `/changelog/`, `/scoring/` | 200                                                                                                                                                                                                                                                          |
| `/for`, `/research`                                                                                                                                                         | 301 → trailing-slash canonical                                                                                                                                                                                                                               |
| `/audit/00000000-0000-0000-0000-000000000000/`                                                                                                                              | 404                                                                                                                                                                                                                                                          |
| Sitemap                                                                                                                                                                     | 100 URLs; includes `/monitoring/` and `/for/`; `/research/` absent because Preview D1 has no publication (hub is noindex there)                                                                                                                              |
| `/changelog/` internal repository path                                                                                                                                      | absent                                                                                                                                                                                                                                                       |
| Browser console + `securitypolicyviolation` on `/`, `/tools/ai-crawler-checker/`, `/monitoring/`, `/pricing/`, `/for/`                                                      | none                                                                                                                                                                                                                                                         |
| Horizontal overflow at 360/768/1280 px on `/monitoring/`, `/pricing/`, `/about/`, `/scoring/`, `/tools/`                                                                    | none                                                                                                                                                                                                                                                         |
| End-to-end audit                                                                                                                                                            | not possible on Preview: the audit engine is disabled there by design ("Disabled in this environment"). Covered by integration tests and a live scanner run against www.cloudflare.com, rslstandard.org and crawlpact.com; repeat on production after deploy |

## Production deploy

Not yet run. Dispatching `deploy-production.yml` for `0061cef` was refused by the Claude Code
permission classifier in this session; it needs the product owner to run it or to allow it.
Rollback target: Worker version `139c4401-b733-44ac-aa6e-393244b776d8` (commit `03b96c8`).
