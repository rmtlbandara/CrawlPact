---
Document owner: Engineering owner
Status: current-authoritative
---

# Phase 4 Baseline — Production Release, Independent Validation & Compounding Growth Loop

Built 2026-09-24, the mandatory first action of the Phase 4 work package: reconcile the
commercial decision, read the risk register, and establish fresh Production evidence before
designing or changing anything. Every number below is a fresh, independent query run for this
document (D1 direct query via the Cloudflare API, or a live HTTP check) — none are carried forward
from `PHASE_3_BASELINE.md` or `PHASE_3_COMPLETION_REPORT.md` without re-verification.

## 0. Repository vs. Production — confirmed divergent as the work package warned

`main` and `origin/main` both sit at `46c63c2` (PR #231, docs-only). The currently **deployed**
Production runtime is one commit behind, at `5efa0fea2f4369cb2dacf310816b88ab0ee822e5` (Worker
`087cb8ba-d2a9-49fb-b39d-2700dcce6be5`) — the docs-only PR landed after the last deploy and never
required a redeploy (nothing in it touches runtime code). This is expected, not a defect: `main`
being one non-runtime commit ahead of Production is a normal, safe state. No code has changed
since Phase 3's independent post-deploy verification, so Phase 3's runtime guarantees (§9 of the
work package) remain in effect at the currently-deployed commit without needing re-proof from
scratch — see §3 below for what was actually re-verified live rather than assumed.

## 1. §3 — Commercial decision reconciliation

Read in full: `docs/pilot/PHASE_17_COMMERCIAL_VALIDATION_DECISION.md`,
`PHASE_3_COMPLETION_REPORT.md`, and `docs/baseline/2026-09-21-activation-paid-growth-phase3/`.

**Still applicable, unchanged:**

- Outcome C — insufficient evidence for commercial validation. Real external paying customers: 0
  (confirmed fresh in §2 below).
- The 2026-08-14 owner waiver (pre-launch dependency resolved; commercial validation itself
  remains open, owned by the post-launch stream) stands. Phase 4 does not reopen or relitigate it.
- Pilot infrastructure remains ready, unused by real participants (0 rows in `pilot_participants`,
  confirmed fresh).

**Found stale and corrected in this pass:** the 2026-09-21 update to
`PHASE_17_COMMERCIAL_VALIDATION_DECISION.md` recorded "3 of the owner's 4 subscription rows are
simultaneously active... Flagged for the owner to clean up directly in Paddle... not done here."
That cleanup **has since happened** — the owner cancelled the stale duplicate subscriptions in
Paddle during the Phase 3 closure segment (documented in
`CHECKOUT_FUNNEL_INTEGRITY.md` §10-12) — and a fresh query (§2 below) confirms Production now
shows exactly 2 active subscriptions, each on a distinct billing customer, no ambiguous/duplicate
state. Corrected the stale note directly in the source document rather than leaving a resolved
item marked outstanding — see that file's own updated entry.

**Conclusion**: no conflict between the Phase 17 decision and newer Phase 3 evidence. The
commercial answer (0 external paid customers) is unchanged and consistently reconfirmed by three
independent measurements now (Phase 3 baseline, Phase 3 completion, and this Phase 4 baseline).

## 2. §4 — Risk register review

- **RISK-037** (RUM visitor cohort includes operator's own public browsing): still applicable,
  status `accepted`, unchanged. No new evidence this pass changes its classification.
- **RISK-038** (elevated CI/Lighthouse flake rate observed during Phase 3 release): still
  `monitoring`. No new CI runs have occurred since it was recorded to confirm or refute recurrence.

Both risks read directly from `docs/risks/ACTIVE_RISKS.md`, not inferred from their IDs.

## 3. §5 — Fresh Production evidence

Queried directly against the live `crawlpact-db` D1 database (`dd295b75-7376-4f05-8c50-fb0a63cc3cee`)
via the Cloudflare API, and via live HTTP checks — not read from any dashboard cache or prior report.

**Deployment identity:**

- `main` / `origin/main`: `46c63c27cd80a311f0e1e06698802177bbe0a57c`
- Deployed Production commit: `5efa0fea2f4369cb2dacf310816b88ab0ee822e5`
- Worker version: `087cb8ba-d2a9-49fb-b39d-2700dcce6be5`, deployed 2026-09-24T10:23:39Z
- Deployment artifact checksum: `f1b8b73d896a5486d3c6b17e0a2649ff6c055da0a5968287a4ce816d301c33a9` (358 files)

**Accounts and product usage:**

- Total users: 6 (unchanged from Phase 3 baseline)
- External users (non-admin, non-internal-test): 2
- External paid users: **0**
- Total paid users: 2 (both internal — 1 admin, 1 internal-test)
- Saved domains: 4, all monitored (`monitoring_state='active'`, frequency ≠ `none`)
- Distinct users with a saved domain: 1 (the owner's own admin account only — unchanged headline
  finding from the Phase 3 baseline: real independent external usage remains effectively zero)
- Pilot participants: 0
- Research publications: 1 ("AI Crawler Registry Landscape — September 2026")
- Crawler registry: 24 crawlers, 9 operators (unchanged from the historical reference in this work
  package — not yet independently re-validated against vendor sources; that is §12's task, not
  done in this baseline pass)

**Billing state (fresh, independent — this is the §31 audit run early since it directly bears on
the Phase 17 reconciliation above):**

- 2 active subscriptions, 2 cancelled. Each active subscription belongs to a **distinct**
  `billing_customer_id` — zero billing customers with more than one active-like
  (`active`/`trialing`/`past_due`) row. The problematic-account-detector's underlying condition
  (`GROUP BY billing_customer_id HAVING COUNT(*) > 1`) returns **empty**: no ambiguous, no
  duplicate-active state exists in Production right now.
  - Customer 1 — `is_admin=1`: Agency Monthly, active, no scheduled cancellation, period ends
    2026-10-11.
  - Customer 2 — `is_internal_test=1`: Agency Monthly, active, scheduled to cancel at period end
    2026-10-15.
- No external paid customers, confirmed two ways (user classification query and subscription
  ownership above agree).

**Growth data collection (GSC/GA4/CrUX) — investigated a discrepancy, resolved as expected
behavior, not a defect:**

`scheduled_job_runs` shows `growth_collection` completing successfully every day for the last 3
days (2026-09-22, -23, -24), each reporting real row counts (`gsc=ok(52/44/48)`, `ga4=ok(0/6/0)`,
`crux=no_data`). At first glance `gsc_daily_metrics`' most recent `data_date` (2026-09-21) looked
stuck relative to "yesterday" as of each run — investigated rather than assumed either way.
Confirmed healthy: the 2026-09-21 row's `collected_at` timestamp is from _today's_ run
(2026-09-24T03:01:53Z), meaning the pipeline is actively re-correcting that date every day exactly
as its own documented design intends (`collect.ts`: "Search Console data settles over roughly 2-3
days... every run idempotently re-upserts this whole window"). Google simply has not yet surfaced
any row dated after 2026-09-21 through the API — a real, expected GSC data-latency, not a
CrawlPact write-path defect. `ga4_daily_metrics` is current through 2026-09-22 (GA4 has no
comparable settling lag per the collector's own design). `crux_snapshots` remains empty — CrUX has
insufficient real-user traffic to report data yet, which is the honest, expected state at this
traffic level (§20 of the work package: "If CrUX still reports insufficient/no data — show that
honestly; do not treat no data as failure").

All 5 scheduled job types (`monitoring_sweep`, `notification_reconciliation`,
`growth_collection`, `data_retention_purge`, `scheduled_plan_changes`) completed successfully with
no errors across the last 3 daily runs — scheduler health is good.

## 4. §10/§36 — Live black-box Production audit (performed as if the repository were unavailable)

Checked directly against `https://crawlpact.com` and `https://app.crawlpact.com`, not inferred
from source:

- **Security headers** (homepage): `Strict-Transport-Security: max-age=63072000; includeSubDomains;
preload`, a real `Content-Security-Policy` with an explicit, narrow third-party allowlist (Paddle,
  Google Analytics/GTM/GSI, Microsoft Clarity, Bing — matching the site's actual integrations, no
  wildcard `*`), `Permissions-Policy` denying camera/microphone/geolocation, `X-Content-Type-Options:
nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`. App-host responses additionally carry
  `X-Frame-Options: DENY` and `X-Robots-Tag: noindex, nofollow, noarchive`.
- **Canonical tags**: self-referential and correct on homepage and `/pricing/` (no trailing-slash
  mismatch).
- **`robots.txt`/`sitemap.xml`**: both 200; `robots.txt` correctly disallows `/api/`, `/audit/`,
  `/app`, `/sign-in`, `/dev/` while allowing public content; sitemap has 81 URLs.
- **Admin authorization boundary**: `/admin/growth` without a session → 302 to `/sign-in`;
  `/api/admin/integrations/google-insights` without a session → 401 JSON (no data). An IDOR probe
  against `/api/domains/<random-uuid>` without a session → 401 JSON, no leak.
- **SSRF protection, tested live** (§36 — release-blocking if broken): literal IP-address targets
  (`127.0.0.1`, `169.254.169.254`, `[::1]`, `0.0.0.0`) are rejected upfront with
  `AUDIT_TARGET_INVALID`. The hostname `localhost` is **not** caught by that upfront check (it's a
  hostname, not an IP literal) and an audit record is created — but the actual fetch through the
  safe-fetch chokepoint then fails to reach anything: every crawler entry in the resulting report
  shows `result: "resource_unavailable"`, and every policy-resource check (`llmsTxt`, `rsl`,
  `contentSignals`, `robotsMeta`) shows `checked: false`. No internal data was returned or leaked —
  the two-layer defense (upfront literal-IP rejection, then the safe-fetch chokepoint's own
  connection-level protection) held for this case. This is the intended, safe outcome, not a defect;
  recorded here as tested evidence rather than assumed from `packages/scanner/src/safe-fetch.test.ts`
  passing in isolation. Redirect-to-private and DNS-rebinding cases were not additionally hammered
  against live Production beyond this — that exact matrix is already covered by the automated
  security suite (45/45 passing), and repeating it manually against live Production risks its own
  blast radius without adding confidence beyond what the automated suite already provides.

## 5. Not yet done in this baseline pass

This document covers the work package's §3-5 (mandatory reconciliation + baseline) only. The
remaining ~100 sections (independent Phase 3 guarantee revalidation, full black-box Production
audit, registry/research revalidation against live vendor sources, security re-audit, SEO/GSC
opportunity analysis, growth-loop design and implementation, a new release cycle) are tracked and
will proceed in the same evidence-driven style, recorded in this same directory as they complete.
