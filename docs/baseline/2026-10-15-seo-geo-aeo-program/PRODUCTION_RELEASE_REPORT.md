# Production release and post-deployment verification (2026-10-15)

Verdict: **PASS — deployed and verified in production.** Owner decisions that remain open are
listed at the end; none blocks the release.

## Releases

| #   | Commit (main) | PR                     | Content                                                      | Deploy run  | Worker version                         | Deployment                             | Live from (UTC) |
| --- | ------------- | ---------------------- | ------------------------------------------------------------ | ----------- | -------------------------------------- | -------------------------------------- | --------------- |
| 1   | `299073e`     | #256 (`0061cef`), #257 | Program (ruleset 2026.10.1, migration 0045) + Terms §11      | 38707848463 | `85bad027-7720-4612-b1fc-7f83d0026f78` | `ef085e8c-87c1-4b53-9e3f-6ae8eaf18e41` | 08:52:53        |
| 2   | `7b20096`     | #258                   | Audit rate-limit scope (RISK-054); research meta description | 38715715736 | `35252c69-f6fb-4b40-b270-04962f3c5395` | `bc07c7f1-a5ab-4265-aba6-de22ffd1eb4a` | 09:55:34        |
| 3   | `27d4f9f`     | #259                   | 5xx robots.txt → incomplete audit (RISK-055)                 | 38722545902 | `bb01a0e0-bf28-4a0e-a63c-bf57f410d458` | `f28a20a4-e06f-462a-ba3c-9a719bc0947d` | 10:54:20        |

Every PR passed CI (format, lint, typecheck, unit, integration, build, Chromium E2E +
accessibility) and was squash-merged by `merge-when-green.yml` on the tested SHA. Every deploy ran
the guarded `deploy-production.yml` (CI-success check for the exact commit, quality gate, remote
D1 migrations, deploy, `smoke:production` — passed on the first attempt each time).

**Rollback targets**: previous good release `35252c69` (`7b20096`); pre-program release
`139c4401-b733-44ac-aa6e-393244b776d8` (`03b96c8`, deployment `fd3d6888`). Ruleset-only rollback:
`POST /api/admin/registry/rulesets/rules_2026_07_2/rollback`.

## Database

- `0045_ruleset_2026_10_1.sql` applied to production D1 at 2026-10-15 08:52:40 UTC (45/45).
  Releases 2 and 3: "No migrations to apply!".
- `ruleset_versions`: `rules_2026_10_1` active, `rules_2026_07_2` retained inactive.
- New scans record `rules_2026_10_1`; scheduled jobs (monitoring sweep, retention, notification
  reconciliation, growth collection, scheduled plan changes) completed at 03:00 UTC as usual; the
  first monitoring sweep under 2026.10.1 runs 2026-10-16 03:00 UTC.

## Live website verification

- All 102 sitemap URLs return 200 (99 before + `/monitoring/`, `/for/`, `/research/`), each with
  one H1, a self-canonical, valid JSON-LD, no `noindex`, no missing alt text, no duplicate title;
  every breadcrumb target is a sitemap URL. Question-phrased headings sitewide: 96 (20 before).
- `/for` and `/research` → 301 to the trailing-slash form; unknown `/audit/<id>/` → 404;
  unknown path → 404; `/llms.txt` 200 (generated); robots.txt unchanged by design.
- `app.crawlpact.com`, `/shared/*`, `/api/*` send `X-Robots-Tag: noindex, nofollow, noarchive`.
- Security headers present (HSTS preload, CSP, X-Frame-Options, nosniff, Referrer-Policy,
  Permissions-Policy). No console errors or CSP violations on `/`, `/monitoring/`,
  `/tools/rsl-validator/`, `/pricing/`, `/crawlers/gptbot/`, `app.crawlpact.com/sign-in`.
- No horizontal overflow at 360/768/1280 px on `/monitoring/`, `/for/`, `/tools/rsl-validator/`,
  `/pricing/`, `/about/`, `/crawlers/gptbot/`, the RSL guide.
- Structured data: FAQPage only where Q&A is visible (home, monitoring, pricing, tools, 18
  crawler pages), WebApplication on tools, CollectionPage on `/for/`, Organization `logo`.
- `/terms/` shows "billed monthly or annually, as selected at checkout", effective 15 Oct 2026.
- Research publication meta description now 129 characters (was 216).
- Lighthouse (repo gate on production, mobile, median of 3, release 1): performance 95–99,
  accessibility 100, SEO 100, best practices 96–100 (single re-runs of the two 96 pages: 100),
  LCP 1.75–2.38 s, CLS 0. Homepage best practices 100 (96 before — the CSP violation is gone).
- Worker logs since the first deploy: info-level only, no errors.

## Live product verification (real anonymous audits, 2026-10-15)

| Target                               | Result                                                                                                                                                                                                                                                          |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| www.cloudflare.com (Content Signals) | robots.txt `Content-Signal` read with line evidence; `DETACHED_FROM_GROUP` warning on its line 40 (after the last group); ruleset 2026.10.1; completed, score 95                                                                                                |
| rslstandard.org (RSL)                | licence found via robots.txt `License` (line 6), fetched cross-origin, RSL 1.0 conformant; search not permitted (allow-list), ai-index/ai-input/ai-train permitted, payment `use`, licence server reported and not contacted; completed with warnings, score 52 |
| crawlpact.com (self-audit)           | the Worker cannot fetch its own hostname (Cloudflare 522). Before release 3 this was recorded as a completed, scored audit (57) — RISK-055; after release 3 it is `incomplete` and unscored, as intended                                                        |
| 2026.07.2 report (owner account)     | renders with its original score (94) and ruleset label, and states that newer checks did not apply                                                                                                                                                              |

The three test audits are recorded as ordinary anonymous `audit_started`/`audit_completed`
events on 2026-10-15 between 09:55 and 11:00 UTC; no production data was altered to hide them.

RISK-054 was confirmed live: from this network, audits were refused with 429 after browsing
(RUM beacons counted toward the audit limit) before release 2, and ran normally after it.

## Authentication, monitoring, billing (non-destructive)

- `smoke:production` (each release): pricing, app-host sign-in/registration entry, `/pay` safe
  state, status page, robots.txt, sitemap, known 404 — passed.
- Sign-in page renders passkey and Google sign-in with no console errors or CSP violations. No
  account was created and no checkout was opened; no customer data was used.
- Plan catalogue unchanged (read-only); pricing FAQ values come from it.

## Confidentiality

The repository is treated as confidential regardless of its GitHub visibility (currently public —
owner decision, RISK-049). GitHub secret scanning: no open alerts; `pnpm secrets:scan`: clean.
Commercially sensitive figures were kept out of this program's documents; figures already present
in merged history were not rewritten. Public pages expose no internal paths (CP-16) and
`repo-privacy:validate` passed on every release.

## Open owner decisions (not release blockers)

RISK-049 repository visibility · RISK-050 dataset licence · RISK-051 CrawlPact's own AI
preferences · RISK-052 CSP nonces (deferred hardening) · RISK-053 score changes under 2026.10.1
(monitor after the 2026-10-16 sweep).

## Post-release checks (2026-10-18)

- **Production unchanged**: Worker `bb01a0e0` still serving; main CI for the docs-only record
  (`c46c4ed`) first failed only because GitHub's account artifact-storage quota rejected report
  uploads (gitleaks itself reported "no leaks found") plus the known E2E flake set. Re-run on 2026-10-18 (run 38891267441): all jobs passed.
- **RISK-053 (score change under 2026.10.1)**: the first scheduled sweep after release
  (2026-10-16 03:00 UTC) rescanned one monitored domain under `rules_2026_10_1`; its score moved
  95 → 99 with no website or registry change. Change attribution correctly produced no
  website-change event and no notification; the report and finding rows name ruleset 2026.10.1,
  and `/scoring/` explains why optional declarations are now neutral. Residual: the domain
  timeline does not itself say "ruleset updated" when only the score moves — recorded on
  RISK-053 as a possible follow-up, not a defect.
- **Anonymous audit path (RISK-054 follow-up)**: a real audit from the homepage form on
  2026-10-18 succeeded (HTTP 200, report under ruleset 2026.10.1). No other anonymous audits
  were recorded 2026-10-16 → 2026-10-18 while homepage views continued; that is visitor
  behaviour consistent with the pre-release baseline, not a blocked path. Test audits by the
  release engineer: four on 2026-10-15, one on 2026-10-18 (recorded as ordinary events).
