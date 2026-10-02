# Insights editorial release — next four (2026-10-02)

A subsequent Insights editorial release on the existing architecture (not an Insights Phase 1
reopening): four new Insights, the evidence-backed existing-page corrections their intent gates
required, and no schema, route, sitemap, navigation, analytics or CSP change.

## Baseline (captured before content work)

| Item          | Value                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `origin/main` | `8e370d2` (PR #247)                                                                                                                       |
| Production    | Worker `e8dc5885-c9d0-416a-9642-ccec1a162855`, deployment `111cbb61-7f1e-4bc1-b36b-3877160ff209` (`8e370d2`), parity with `main`          |
| Preview       | Worker `05d51275-7ae9-48fb-8356-3de6d1caa551` (`8e370d2`)                                                                                 |
| Live sitemap  | 87 URLs; 5 Insights                                                                                                                       |
| Carry-over    | Preferred Sources Insight (PR #248) — committed earlier the same day; this branch was built on it and rebased onto `main` after it merged |
| Migrations    | none expected; D1 44/44 at the last production deploy                                                                                     |
| Not bundled   | local, unpushed `bc34164` (Phase 1 UI release record) on `docs/ui-overhaul-phase1-release-record` — the owner's own push decision         |

## Research log (all read 2026-10-02)

Google: Search Central Blog "Announcing web multimodal Search performance reporting" (2026-09-24);
Search Console Help 7576553 (Performance report), 16984139 (Generative AI report), 7042828
(impressions/position/clicks); image SEO best practices (updated 2026-03-02); AI optimization guide
(updated 2026-07-10); Googlebot page (updated 2026-02-03); Verify Google requests (updated
2026-03-20); common crawlers (updated 2026-07-14).

Cloudflare: blogs "Have it both ways" (2026-09-15), "Say it once: Bot Preference Sync" (2026-08-21,
updated 2026-09-15), "Your site, your rules" (2026-07-01), "Content Signals Policy" (2025-09-24,
updated 2026-07-15); docs (Markdown export) robots.txt setting (2026-08-03), Block AI bots
(2026-07-01), Browser Run `/crawl` (2026-09-26), Web Bot Auth (2026-07-01), Verified bots
(2026-07-01), IP validation (2026-04-15); changelog 2026-08-31 (`/crawl` `use`).

Standards: contentsignals.org (React app — content read from its published bundle); IETF
Datatracker (webbotauth WG active; `draft-ietf-webbotauth-httpsig-protocol-00`, 2026-09-01;
`draft-meunier-*-05`, 2026-03-02); RFC 9421.

Third-party SEO coverage was not used as evidence.

## Decisions

| Topic                            | Decision                 | URL(s)                                                                                                                                                                         |
| -------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Google multimodal reporting      | PUBLISH NEW URL + UPDATE | `/insights/google-multimodal-search-performance-reporting/`; one-sentence link in `/insights/google-generative-ai-performance-reports/`                                        |
| Cloudflare Disallow AI Training  | PUBLISH NEW URL + UPDATE | `/insights/cloudflare-disallow-ai-training-search-discovery/`; dated note in `/platforms/cloudflare/` (CF-9)                                                                   |
| Cloudflare Content Signals `use` | PUBLISH NEW URL + UPDATE | `/insights/cloudflare-content-signals-use-reference/`; `/guides/how-to-set-the-content-signal-header/` rewritten; corrections in two guides, the checker page, `/methodology/` |
| Web Bot Auth                     | PUBLISH NEW URL          | `/insights/web-bot-auth-ai-agent-verification/`                                                                                                                                |

Gate records 7–10 and claims MM1–MM4, DT1–DT6, CS1–CS8, WB1–WB6:
`docs/seo/INSIGHTS_SEARCH_INTENT_AND_SOURCE_REGISTER.md`.

## Product-compatibility finding

CrawlPact's Content Signals check reads only a homepage `Content-Signal` **response header**; the
form contentsignals.org and Cloudflare document is a `robots.txt` line, which the scanner does not
read, and the `use` extension is preserved as an unrecognised field. Fixing it is a scoped scanner
feature (per-group `robots.txt` parsing, report-contract and conflict changes), so this release
chose the honest-boundary option: public copy corrected everywhere it described the check, and
**RISK-046** opened. No scanner code was changed.

## Medium

Not published: no authenticated Medium session, token or integration exists in the release
environment. The import package in
`docs/baseline/2026-10-02-insight-google-preferred-sources/MEDIUM_SYNDICATION_PACKAGE.md` applies
unchanged to each of the four new canonical URLs (title, description as subtitle, the article's
1200×630 PNG and its `image.alt`).
