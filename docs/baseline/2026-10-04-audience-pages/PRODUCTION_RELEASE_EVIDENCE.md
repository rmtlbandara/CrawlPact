# Production release evidence — audience pages (`/for/*`) landing-page redesign

Release date: 2026-10-04. Scope: the four audience pages (`/for/agencies/`, `/for/publishers/`,
`/for/saas-and-documentation/`, `/for/web-developers/`) redesigned as landing pages. The release
also merged two docs-only release records that had been committed locally but never pushed (the
Phase 1 UI overhaul record and the 2026-10-03 `/compare/` record).

## Change

- PR #252, squash-merged as `876c06207c7f2a7e2f7f88a0152012695434c3a0`.
- No migration, no dependency, no CSP, no URL, canonical, title, H1, description, breadcrumb,
  structured-data or analytics-event change. Content claims unchanged; structured parts moved
  from the Markdown bodies into validated frontmatter, and hard-coded limits were removed from
  the copy (every price and entitlement renders from the live `getPlanCatalog()`).

## Gates

| Gate                         | Result                                                                                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local `pnpm quality`         | Pass — unit 1260, integration 465, security 45, every validator, build, rendered SEO (88 pages)                                                                                                   |
| Local, built worker          | axe WCAG 2.2 AA pass on all four pages; no horizontal overflow at 320/360/390/768/1024/1280/1440/1920 px; one H1 each                                                                             |
| PR CI run `37181003368`      | Pass on attempt 5 (attempts 1–4: RISK-038 authenticated-route timeouts only; quality job green every attempt)                                                                                     |
| `main` CI run `37186143580`  | Pass on attempt 6 (attempts 1–5: same RISK-038 signature — `signInWithPasskey` / registration helper timeouts; where axe ran, it analysed an empty, not-yet-rendered document, never a real page) |
| Control run `37192625446`    | Pre-change commit `d6d724a` dispatched on a throwaway branch at the same time: also failed browser smoke (1 failed, 2 flaky) — confirms the failures are environmental                            |
| Preview run `37193292031`    | Pass — Worker `a72dde04`, smoke 39/39, Lighthouse median of 3 on `/for/agencies/`: performance 99, accessibility 100, best practices 100, LCP 1.60 s (SEO 66: Preview noindex)                    |
| Production run `37194863877` | Pass — full quality gate re-run, artifact checksum `a2d176edb567ac131aba4fa685ba733eccef9291cb4527077f59513ce5dc1b50` (368 files), remote D1 "No migrations to apply!", smoke 43/43               |

## Production

- Worker version `8237fb15-f245-4282-b5e2-f0c71fa2cb11`, deployment
  `e4663188-d915-429f-a38a-34f683c04af0` (2026-10-04T10:31:32Z), 100% of traffic.
- Rollback target: Worker `49a77845-5a6b-4316-b371-e08b99760400` (`d6d724a`).
- Migrations: 44/44, none applied by this release.

## Independent live verification (2026-10-04)

- `pnpm smoke:production`: 43/43.
- All four pages: HTTP 200, the new sections served, exactly one `<h1>`, canonical unchanged,
  descriptions 142–153 characters, no `robots` restriction, `BreadcrumbList` present,
  `Cache-Control: public, max-age=300` unchanged.
- Plan figures served from the production catalog: Solo $9 / $89, Pro $19 / $189, Agency
  $39 / $389.
- Sitemap: 99 URLs (unchanged count); the four pages carry `lastmod` 2026-10-04.
- No horizontal overflow on 32 production loads (4 pages × 8 widths, 320–1920 px).
- Browser console: the only errors were `429` responses from `/api/rum` after ~20 rapid loads from
  one IP — the endpoint's designed per-IP limit (60 per 5 minutes), unrelated to this change.
