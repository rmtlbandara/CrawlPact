# Production release evidence (2026-10-01/02)

| Item                    | Value                                                                                                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR                      | #247, squash-merged as `8e370d2b46f2eb75a22700bd6cdbfc3580e923e6` (owner-authorised merge)                                                                                    |
| `main` CI               | run `36892732594`, success on attempt 2 (attempt 1: RISK-038 WebAuthn/hydration timeouts only)                                                                                |
| Preview                 | `deploy-preview.yml` run `36897394757`, Worker `05d51275-7ae9-48fb-8356-3de6d1caa551`                                                                                         |
| Production workflow     | `deploy-production.yml` run `36932993517` (guarded: typed confirmation, commit on `main`, CI success for that SHA, full quality gate re-run)                                  |
| Build artifact checksum | `a51223bfb8c5230b46d58a825a01d9a07fbc3afa6f144b6fd37d49f8cebc2292` (365 Worker files)                                                                                         |
| Production Worker       | version `e8dc5885-c9d0-416a-9642-ccec1a162855`, deployment `111cbb61-7f1e-4bc1-b36b-3877160ff209` (100%), 2026-10-01T22:20:55Z — confirmed via the Cloudflare deployments API |
| Rollback target         | version `18be8620-27c0-4e81-b050-eb5f7ead527d` (deployment `f0f2315f…`, commit `f140596`)                                                                                     |
| Migrations              | none — "No migrations to apply!" (44/44 unchanged)                                                                                                                            |
| In-workflow smoke       | 43/43                                                                                                                                                                         |

## Independent live verification (after deploy)

- `pnpm smoke:production`: **43/43**.
- New-code markers present in live HTML: homepage Policy Signal Map + `og:image`
  `/og/policy-signal-map.png`; `/privacy/` "Company and legal" switcher and contents; research
  publication "Publication record"; Insight "About this Insight"; sample-report context band;
  pricing "Recommended"; contact channel cards with the 24-hour commitment.
- Assets: `/og/policy-signal-map.png`, `/og/platforms.png` and `/og/for.png` (both previously
  404), `/og/observatory.png`, `/og/default.png` → 200; retired `/branding/artwork1.png` → 404.
- Indexability unchanged: production `robots.txt` `Allow: /`, no `X-Robots-Tag` on HTML, sitemap
  **87** URLs (unchanged); unknown path → 404.
- Origins: `app.crawlpact.com/app` → 302 to app `/sign-in` when signed out; apex `/sign-in` → 308
  to the app host (ADR-0010 behaviour unchanged).
- Sign-in on `app.crawlpact.com`: Google button renders in English ("Sign in with Google"), 328px
  at 390px viewport and 356px at 1280px, no horizontal overflow, no console errors; passkey action
  present.
- Sticky header never covered after scrolling (`/`, `/crawlers/`, `/privacy/`, 390 + 1280px).
- **No horizontal overflow on 17 live pages × 6 widths (320–1920px)** — including the research
  publication, which overflowed by 186px at 390px in production before this release.
