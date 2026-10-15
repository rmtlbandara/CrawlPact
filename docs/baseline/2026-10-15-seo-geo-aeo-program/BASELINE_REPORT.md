# SEO/GEO/AEO, product-accuracy and conversion program — baseline (2026-10-15)

Source audit: full SEO/GEO/AEO audit of 2026-10-13 (`seo-audit-crawlpact-com-2026-10-13`, overall
69/100). This file records the state the program started from, re-checked on 2026-10-15.

## Code and production

- `main` at `03b96c8` (#253); no commits since the audit. Working tree clean.
- Production D1 migrations applied through `0044_users_internal_test_classification.sql`.
- Active registry release `2026.09.1`: 24 records across 9 operators (Applebot and Bingbot have no
  public reference page). Active ruleset `2026.07.2`.
- Production plan catalogue: Solo/Pro/Agency monthly (USD 9/19/39) and yearly (USD 89/189/389)
  prices active for new checkout since 2026-08-04; earlier yearly prices are legacy.

## Public site (2026-10-13 crawl, re-checked 2026-10-15)

- 99 sitemap URLs, all HTTP 200; 1 H1, self-canonical, valid JSON-LD on every page.
- `/for/` → 404; every `/for/*` breadcrumb pointed "Use cases" at `/for/agencies/`.
- `/research` → 200 (no 301); `/research/` indexable but absent from the sitemap.
- Unknown `/audit/<id>/` → 200 + noindex.
- `/llms.txt` → 404; robots.txt has no AI-specific groups and no Content-Signal line.
- `/changelog/` showed an internal repository path in the 2026.07.3 release note.
- Public crawler counts: 22/8 (home, directory), 24/9 (observatory, research), 21/9 (2026.07.3 note,
  historical), 23/9 (README).
- Five unsupported frequency claims, including "the most common misconfiguration CrawlPact sees in
  this operator's traffic".
- No page title contained "monitor"; free-tool pages were 179–271 words.

## Product accuracy (found during this program, beyond the audit)

- **Content Signals**: the scanner read only a homepage `Content-Signal` _response header_.
  Cloudflare documents Content Signals only as robots.txt lines scoped to User-agent groups
  (re-read 2026-10-15), so every documented declaration was reported as absent.
- **RSL**: the scanner fetched only `/.well-known/rsl.xml`, which RSL 1.0 (2025-12-10) does not
  define, and parsed by regex: no namespace check, `permits`/`prohibits` `type` attributes ignored,
  payment children unread. The published RSL guide taught a non-conformant document shape.
- **Robots.txt validator**: parser syntax issues were computed but never shown in the report.
- **llms.txt validator**: said it listed linked resources; the report showed only a count.
- **Pricing/Terms**: Terms §11 says billing is annual; monthly prices are on sale (RISK-048).
- **Homepage CSP violation**: zod's `Function("")` eval probe in the audit-form island.

## Measurement

- Search Console (production D1 `gsc_daily_metrics`, 2026-09-13 → 2026-10-09): 317 impressions,
  6 clicks; no commercial query better than ~position 76.
- Real product events, 30 days to 2026-10-13: 165 `landing_viewed`, 7 `audit_started`,
  6 `audit_completed`, 6 `checkout_opened` (4 actors), 1 `subscription_activated` (event counts,
  not people; no verified external paying customer).
- Lighthouse (repo gate, production, 2026-10-13, mobile, median of 3): performance 95–99,
  accessibility 100, SEO 100, LCP 1.7–2.3 s, CLS 0. CrUX: no field data (HTTP 404).
- Repository: PUBLIC on GitHub; no open secret-scanning alerts; `pnpm secrets:scan` clean.
