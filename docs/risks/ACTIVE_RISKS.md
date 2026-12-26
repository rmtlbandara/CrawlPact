# Active Risks

**Level 1 document (Current authoritative).** The single current source of open risk for
CrawlPact. Superseded/resolved risks live in `docs/risks/RISK_ARCHIVE.md`. Full historical
narrative and investigation detail for both active and archived risks remains in
`docs/status/KNOWN_RISKS.md` (now a **historical** document — see its notice), cited by reference
below rather than duplicated. Do not maintain a third active-risk list anywhere else.

Statuses: `open` · `mitigating` · `accepted` · `blocked` · `monitoring`.

Last reviewed: 2026-12-14 (targeted closure: RISK-064 archived as ARC-047; RISK-063 gained the scheduled mixed-change acceptance procedure; RISK-065 customer impact re-checked). Prior review: 2026-10-05 (RISK-038 root cause found in CI failure traces — dev-server "hung request" cancellations; CI now restarts the dev server before the a11y suite). Prior review: 2026-10-04 (audience-page release: RISK-038 recurrence recorded — PR 5 attempts, `main` 6, control run on the pre-change commit also failing). Prior review: 2026-10-02 (next-four Insights release: added RISK-046, Content Signals check reads only the HTTP-header form; RISK-043 update for five new time-sensitive Insights). Prior review: 2026-10-01 (product-wide UI/UX overhaul live, `8e370d2`: closed RISK-041 shared reading styles and RISK-042 missing OG images — both moved to `RISK_ARCHIVE.md` as ARC-041/ARC-042; RISK-045 narrowed to the immutable research publication summary; RISK-038 recurrence recorded). Prior review: 2026-09-30 (Insights owner actions complete: RISK-039 Bing Site Scan now 87 / 0 / 87, still only the accepted decorative-alt reading; added RISK-045 over-long meta descriptions on 16 non-Insights pages. Earlier: Insights Phase 1 deployed, `dae55a9`: RISK-038 recurrence recorded; RISK-041/042/044 remain open and RISK-043 monitoring, all reviewed post-deploy — see each entry. Earlier the same day, Insights Phase 1: added RISK-041 inert `prose` styling on Markdown pages, RISK-042 missing `/og/platforms.png` and `/og/for.png`, RISK-043 Insights time-sensitive vendor claims, RISK-044 incomplete Google-Extended crawler reference). Earlier the same day (owner actions complete: RISK-039 Clarity half confirmed; Bing re-scan 81 pages / 0 errors / 81 warnings, all the accepted decorative-alt mismatch). Prior review: 2026-09-29 (Bing Site Scan / Clarity remediation: added RISK-039 accepted Bing decorative-alt scanner mismatch plus owner-only Clarity settings, RISK-040 consent-v2 re-prompt measurement dip). Prior review: 2026-09-20 (Phase 2 closure: added RISK-037, RUM visitor-cohort limit). Prior review: 2026-09-10 (App-Subdomain Migration Phases 1–3 closure reconciliation). Updated
RISK-036: severity reduced P2→P3, impact/mitigation corrected to reflect that origin-pinned
WebAuthn, self-referential CSRF, and the Cloudflare host boundary are now implemented and
live-attached (Phase 2/3), not merely designed — closure still gated on Phase 4's remaining live
authenticated proof (new passkey registration, cookie-attribute inspection, sibling-origin CSRF
mutation against a real session). No other risk status changed in this pass; full detail in
`docs/baseline/2026-09-10-app-subdomain-phases1-3-closure/`. Prior review: 2026-09-09
(App-Subdomain Migration Phase 1). Added RISK-036 (WebAuthn/CSRF/session
origin coupling during the planned `crawlpact.com`/`app.crawlpact.com` split — see
`docs/baseline/2026-09-09-app-subdomain-phase1/` and ADR-0010). No other risk status changed in
this pass. Prior review: 2026-08-17 (master engineering closure pass). Closed RISK-033 (see
`docs/risks/RISK_ARCHIVE.md` ARC-040 — the homepage was never actually slow; Lighthouse's default
simulated-throttling mode was misjudging it. Real-network measurement proved the homepage healthy
and, in switching to that measurement method, surfaced and fixed a second, genuinely real issue:
the analytics-consent banner's delayed reveal on `/sample-report`). Prior review: 2026-08-15 (Phase
19 continuous governance, ad hoc maintenance pass). Closed RISK-025 (see
`docs/risks/RISK_ARCHIVE.md` ARC-038 — migration `0037` makes the DB's own unique index
case-insensitive, matching `registry-tools.mjs`'s existing check) and RISK-026 (see
`docs/risks/RISK_ARCHIVE.md` ARC-039 — bumping `astro` and `@astrojs/cloudflare` together, not
`@astrojs/cloudflare` alone, resolves the missing-export build failure). Reclassified RISK-033 from
`monitoring` back to `open` (later superseded by the 2026-08-17 closure above): a controlled
production/preview Lighthouse comparison found what looked like a real, currently-active,
homepage-specific LCP regression present in both environments — see the archive entry for how that
turned out to be a measurement artifact, not a real regression. Prior review: 2026-08-14 (Phase 19
foundation, Post-Launch Optimisation and Continuous
Governance). No risk status changed in this pass — a full read-through confirmed every open entry
below remains accurate against live production, and confirmed no basis to reopen RISK-002,
RISK-006, or RISK-018 (all closed with evidence in the Phase 0-18 final reconfirmation pass, see
`docs/risks/RISK_ARCHIVE.md` ARC-035/036/037). RISK-032 (Search Console) and RISK-003 (Cloudflare
credential visibility) were specifically re-checked and remain accurately `accepted`/open exactly
as recorded — see `docs/optimization/PHASE_19_EVIDENCE_BACKLOG.md` for their Phase 19 trigger
status. Prior review: 2026-08-14 (Phase 0-18 final reconfirmation pass — resolved RISK-002,
RISK-006, RISK-018; reclassified RISK-032 to POST-LAUNCH; see
`docs/reports/PHASE_00_18_FINAL_RECONFIRMATION_AND_PRODUCTION_RELEASE.md`). Prior review:
2026-08-10 (Phase 13, Analytics, Consent, Product Measurement and Private-Repository
Exposure Governance). Phase 13 closed RISK-021 (see `docs/risks/RISK_ARCHIVE.md` ARC-031 — a real
consent mechanism now gates Google Analytics), closed RISK-004 (see ARC-030 — a deliberate product
decision to leave both Cloudflare Web Analytics and AI Crawl Control disabled/unchanged, documented
rather than silently accepted), and partially resolved RISK-006 (`product_events` now has a bounded
18-month purge job; `security_events`/`notifications` remain open), and closed RISK-020 (see
ARC-032 — `ga-boundary.test.ts` and `consent.test.ts`, 16 tests, now assert GA structurally cannot
reach authenticated/admin output). Prior review:
2026-08-09 (Phase 12, Security, CI, Dependency and Quality-Gate Improvements). Phase
12 closed RISK-012 (see `docs/risks/RISK_ARCHIVE.md` ARC-029 — found already fixed 2026-08-04, docs
just hadn't caught up), re-confirmed RISK-027 unchanged (private-repo Free-plan branch-protection
403 re-verified live), and de-risked RISK-015 (Wrangler bumped past both candidate-fix versions,
built-server CI swap itself deliberately deferred — see that risk's own entry for why). Prior
review: 2026-08-06 (Phase 8, Saved-Domain Experience and Change Timeline). Phase 8 closed a
real duplicate-simultaneous-scan gap (not previously tracked as a numbered risk — found and fixed
in the same pass, see `docs/reports/PHASE_08_SAVED_DOMAIN_CHANGE_TIMELINE_COMPLETION_REPORT.md`)
and added RISK-034 (a pre-existing N+1 query pattern found, deliberately left unfixed to keep the
phase's change surface focused). Prior review: 2026-08-05 (Phase 11, Database, Storage, Retention
and Performance Hardening).
Phase 11 closed RISK-005 and RISK-009 (see `docs/risks/RISK_ARCHIVE.md` ARC-025/ARC-026),
mitigated RISK-007 (P1→P3, `mitigating`) and re-modeled RISK-008 (concrete tightening measures
shipped, still `monitoring` — structural exposure at commercial scale unchanged), assessed
RISK-006 (decision matrix written, implementation deferred pending approval, still `monitoring`),
and recommends closing RISK-033 (real production re-measurement shows the gap already closed —
see `docs/reports/PHASE_11_DATABASE_STORAGE_PERFORMANCE_COMPLETION_REPORT.md`). Prior review:
2026-08-04 (Phase 7), consolidating `docs/status/KNOWN_RISKS.md`'s still-open items with the 13
new risks Phase 0's baseline audit found
(`docs/baseline/2026-08-03/BASELINE_RISKS_AND_UNKNOWNS.md`). Phase 6 closed RISK-016 (see
`docs/risks/RISK_ARCHIVE.md` ARC-024) and mitigated RISK-017. Phase 7 added RISK-031 (deferred
extended platform guides), RISK-032 (no Search Console property connected), and RISK-033.

---

### RISK-001 — Real paid Paddle checkout lifecycle has never been run

- **Category**: Billing · **Severity**: P1 (technical sub-question), commercial validation tracked separately · **Probability**: N/A — technical sub-question resolved by direct evidence this phase
- **Impact**: Whether a real payment correctly links `custom_data.userId` and grants the plan had never been directly observed, only inferred from webhook simulation and code review — **until Phase 17**.
- **Evidence**: `docs/status/KNOWN_RISKS.md` (webhook resolution entries), `docs/baseline/2026-08-03/BILLING_AND_PLAN_BASELINE.md`, **`docs/pilot/REAL_PAID_CHECKOUT_VALIDATION_PROTOCOL.md` (Phase 17, 2026-08-11)**.
- **Current mitigation**: Webhook delivery mechanism independently verified live 2026-07-28 (8 real signed events). Signature/idempotency/state-machine logic proven. Phase 6 (2026-08-04): the live Paddle catalog itself is real, server-side checkout price resolution verified against it. **Phase 17 (2026-08-11)**: two pre-existing, real (non-sandbox) production Paddle subscriptions were found and independently re-verified read-only against the live Paddle API — real checkout, real payment (`first_billed_at` populated), a linked webhook event, correct plan grant, correct billing period. **This satisfies the technical acceptance criteria** (real checkout → real payment → real webhook → correct user linkage → subscription created → plan granted). Both subscriptions belong to the product owner's own Super Admin account, however — per Phase 17's own doctrine (an owner-funded/owner-held transaction never proves commercial demand), this evidence closes the _technical_ sub-question only. Genuine commercial validation (an independent external customer voluntarily paying) remains open — tracked in `docs/pilot/PHASE_17_COMMERCIAL_VALIDATION_DECISION.md`, currently "insufficient evidence" (0 external participants).
- **Owner**: Billing owner · **Trigger**: Before any commercial launch or real customer onboarding
- **Review date**: Before Gate B (Conversion-ready) · **Target phase**: Phase 7 (technical), Phase 17 (commercial)
- **GitHub issue**: not yet created (see `docs/governance/GITHUB_GOVERNANCE_SETUP_MANIFEST.md`)
- **Status**: **technical sub-question closed (2026-08-11); commercial validation remains open**
- **Acceptance criteria for closure (technical)**: ✅ met — one real, live paid checkout completed end-to-end (payment → webhook → plan grant), independently re-verified read-only via the Paddle API and D1.
- **Acceptance criteria for closure (commercial)**: still open — requires ≥2 independent external customers voluntarily purchasing at the current public price (`docs/pilot/PHASE_17_SUCCESS_CRITERIA.md`), not yet met.

### RISK-003 — Several Cloudflare zone-level settings are unreadable via the connected API credential

- **Category**: Infrastructure, Security · **Severity**: P2 · **Probability**: N/A (permanent until credential rescoped)
- **Impact**: SSL/TLS mode, HSTS, DNSSEC, Page Rules, Rate Limiting Rules, Cache Rules, redirect-ruleset detail, and AI Crawl Control settings cannot be verified programmatically — only via manual dashboard check.
- **Evidence**: `docs/status/KNOWN_RISKS.md` ("connected Cloudflare API credential cannot read several zone-level settings")
- **Current mitigation**: Broader endpoints (zone list, DNS, ruleset list) confirm no custom WAF/rate-limit rules beyond Free-plan managed defaults. **Re-verified Phase 12 (2026-08-09)** via the Cloudflare MCP API tool (a different, broader-scoped credential than Phase 0's): `GET /zones/{id}/settings/ssl`, `/settings/always_use_https`, `/settings/min_tls_version`, `/settings/security_header` (HSTS), `/dnssec`, `/pagerules`, and `/rate_limits` all still return `401`/`403` ("Unauthorized to access requested resource" / "Authentication error") — the restriction is confirmed unchanged, not credential-specific. **New finding this pass**: `GET /zones/{id}/rulesets` (list-only, which IS readable) shows two zone-level custom rulesets beyond the Free-plan managed defaults — `http_request_dynamic_redirect` (v19, updated 2026-07-26) and **`http_request_firewall_custom`** (v18, updated 2026-07-31) — but their actual rule contents are not readable via this credential either (`GET /zones/{id}/rulesets/{id}` 403s). This means the prior "no custom WAF rules" claim cannot be fully confirmed — a custom firewall ruleset genuinely exists at the zone level; its contents need manual dashboard verification, not just its existence. **Recurred Phase 13 (2026-08-10)**: `POST /zones/{id}/purge_cache` returned `401 Authentication error` on the same restricted credential — confirmed the cache-purge gap first found 2026-07-29 (`docs/status/KNOWN_RISKS.md`) is still unresolved. Real-world consequence observed this time: the first Phase 13 production deploy's own automated smoke test (`deploy-production.yml` run `31397059938`) failed because Cloudflare's edge served a stale, pre-deploy copy of the homepage for a few minutes after deploy (`must-revalidate` alone does not force immediate revalidation at every edge PoP); a manual `scripts/smoke-test.ts` re-run 3 minutes later, and a full redeploy re-dispatch, both showed the correct post-deploy content. Not a code defect, but a real, disclosed operational gap worth carrying forward: any future deploy whose smoke test fails only on freshly-changed page content should be re-checked a few minutes later before assuming a real regression.
- **Owner**: Operations owner · **Trigger**: Any security review requiring zone-settings verification, or another deploy whose smoke test fails only on cache-sensitive content
- **Review date**: Re-confirmed Phase 18 (2026-08-14) · **Target phase**: Phase 12 (recurring re-confirmation)
- **Current mitigation (Phase 18 update)**: SSL mode, `always_use_https`, `min_tls_version`, HSTS, and DNSSEC all still `401`/`403` via the connected credential — unchanged. The two zone-level custom rulesets (`http_request_dynamic_redirect` v19, `http_request_firewall_custom` v18) still exist, still unchanged since 2026-07-26/07-31, still unreadable in content via this credential. Nothing has changed since Phase 13's finding; the gap remains a manual-dashboard-only verification item.
- **Status**: accepted
- **Acceptance criteria for closure**: A broader-scoped Cloudflare API token is issued, or manual dashboard verification is performed and recorded.

### RISK-007 — `scan_resources.snapshot_text` (`html_meta` type) stores the full truncated HTML body

- **Category**: Database, Performance · **Severity**: P1 → P3 (downgraded, see below) · **Probability**: Was certain at commercial scale; largest contributor now mitigated
- **Impact**: Was the largest quantified D1 storage growth driver.
- **Evidence**: `docs/data/D1_STORAGE_CAPACITY_AUDIT.md`, `docs/data/PHASE_11_STORAGE_OPTIMISATION_DESIGN.md`
- **Current mitigation**: Phase 11 implemented the first candidate fix for both dominant contributors — `html_meta` (measured production average 53,554 bytes/row, 5.4× the old estimate) and `sitemap` (20,891 bytes/row, 13.9× the old estimate) both now store a minimised evidence blob instead of the raw fetched body, reducing each by roughly two orders of magnitude. `resource_hash` also now populated for future dedup use. Old rows remain readable via a format-detecting fallback — no destructive rewrite.
- **Owner**: Engineering owner · **Trigger**: Post-deploy production re-measurement
- **Review date**: Phase 11 (mitigated) · **Target phase**: Stage 11I post-deploy verification for final closure
- **Status**: mitigating
- **Acceptance criteria for closure**: A post-deploy production re-measurement (not a local benchmark) confirms the real per-scan storage cost dropped in line with the projection in `docs/operations/PHASE_11_CLOUDFLARE_PLAN_DECISION.md`.

### RISK-008 — CrawlPact's real workload likely exceeds the Workers Free CPU budget at commercial scale

- **Category**: Infrastructure, Performance · **Severity**: P1 · **Probability**: Certain at the SRS's own 150+/1,000-domain commercial target; low at current real volume (2 users, 9 domains)
- **Impact**: `MAX_DOMAINS_PER_SWEEP=20`'s monitoring batch and per-scan CPU cost are modeled to exceed the 10ms/invocation ceiling well below the commercial target.
- **Evidence**: `docs/operations/SCAN_CAPACITY_BUDGET.md`, `docs/operations/MONITORING_CAPACITY_PLAN.md`, `docs/operations/CLOUDFLARE_UPGRADE_TRIGGERS.md`, `docs/operations/PHASE_11_CLOUDFLARE_PLAN_DECISION.md`
- **Current mitigation**: Phase 11 shipped the concrete tightening measures this risk's acceptance criteria named: D1 write batching (`db.batch()`, ~33:1 statement reduction), findings cap, RSL/sitemap size bounds, `html_meta`/`sitemap` storage reduction (RISK-007), and a monitoring-sweep fairness fix. Re-modeled in `docs/operations/PHASE_11_CLOUDFLARE_PLAN_DECISION.md`: real measured usage sits far below every Free-plan threshold, and a growth projection using the post-fix per-scan storage cost does not identify an imminent need to upgrade even at the SRS's commercial target. Still an accepted tradeoff, not a resolved risk — the underlying structural exposure at true commercial scale remains real.
- **D1 daily read ceiling (2026-12-14, after ARC-046)**: the Workers Free D1 allowance (5,000,000
  rows read per day, account-wide, shared with Preview) is a hard cut-off with no alert before it
  is reached. After the RISK-062 fix, production reads about 21,000 rows a day (0.4%). No usage
  alert is configured. A Workers Paid upgrade would remove the cut-off; that purchase is the
  owner's decision and has not been made.
- **Owner**: Operations owner · **Trigger**: Real customer volume approaching modeled thresholds (see `CLOUDFLARE_UPGRADE_TRIGGERS.md`)
- **Review date**: Phase 11 (re-modeled) · **Target phase**: Every material volume increase
- **Status**: monitoring
- **Acceptance criteria for closure**: Either tightening measures are implemented and re-modeled (done this phase), or a Workers Paid upgrade is made ahead of the trigger thresholds. Kept open (not closed) since the structural exposure at commercial scale is unchanged by mitigation alone.

### RISK-011 — No registered business address, registration number, or tax information exists anywhere in the repository

- **Category**: Legal · **Severity**: P2 · **Probability**: N/A (explicitly deferred)
- **Impact**: Blocks a specific, scoped set of items only: a registered address on any public page, a registration number, tax information, and a jurisdiction-specific consumer-protection-regime citation. Does **not** block the release as a whole.
- **Evidence**: `docs/release/LEGAL_INFORMATION_CHECKLIST.md`, `docs/trust/TRUST_AND_LEGAL_CONFIGURATION.md`. **Not an SRS requirement** — see `docs/baseline/2026-08-03/DOCUMENTATION_CONFLICTS.md` DC-010; this is a product-owner governance decision, not an SRS-derived blocker.
- **Current mitigation**: **Partially resolved (Phase 3, 2026-08-03)** — the product owner supplied and approved an operator name ("CrawlPact", no corporate suffix) and five contact addresses (privacy/security/support/corrections/billing), all live across `/privacy`, `/terms`, `/security`, `/contact`, `/about`, the footer, `apps/web/src/lib/trust-config.ts`, and `/.well-known/security.txt`. **Updated 2026-08-04**: the governing jurisdiction ("Sri Lanka") originally approved alongside these was subsequently removed at explicit product-owner instruction — no operating country or jurisdiction is published anywhere on the public site; see RISK-029 for the resulting Terms-of-Service governing-law gap this reopens. The registered address, registration number, and tax information remain explicitly, deliberately deferred — not invented.
- **Owner**: Legal/business owner · **Trigger**: Any decision to publish the three remaining gated items above
- **Review date**: Next release readiness review · **Target phase**: Phase 18 (Production Launch Readiness and Final Audit)
- **Status**: accepted
- **Acceptance criteria for closure**: Real, verified registered address, registration number, and tax information are published, or the deferral is re-confirmed at each review.

### RISK-013 — `mobile-safari` a11y test failure: skip-link keyboard focus

- **Category**: Accessibility, Test coverage · **Severity**: P2 · **Probability**: Confirmed, reproducible
- **Impact**: The original first-Tab check failed in the macOS-hosted iPhone WebKit project.
- **Evidence**: `apps/web/tests/a11y/home.spec.ts` and `docs/testing/TEST_STRATEGY.md`, Homepage keyboard navigation.
- **Current mitigation**: The regression uses the Safari link-inclusive Option-Tab shortcut on macOS WebKit and plain Tab in Chromium. Both projects verify first focus, skip-link activation and the next focus inside main.
- **Owner**: Engineering owner
- **Review date**: 2026-12-18
- **Status**: resolved
- **Acceptance criteria for closure**: The rewritten check passed in both configured browser projects. Native Safari remote automation was unavailable during this review.

### RISK-014 — `deploy-preview.yml` fails at the deployed-bindings verification step, not a GitHub secret-naming mismatch (corrected Phase 12)

- **Category**: CI/CD, Operations · **Severity**: P2 · **Probability**: Was certain until fixed this phase
- **Impact**: Preview deploys failed on every run from at least 2026-08-04 through 2026-08-08 (20/20 runs checked).
- **Evidence**: `docs/status/KNOWN_RISKS.md` (original, since-corrected diagnosis); Phase 12 re-investigation: `gh run view <id> --log-failed` on run `31244429508` (commit `a5f1580`) showed the actual failure at the `deploy:verify-bindings:preview` step: `"deployed Worker \"crawlpact-web-preview\" drifted from apps/web/wrangler.jsonc: PADDLE_API_KEY: expected a secret_text binding but found nothing; PADDLE_WEBHOOK_SECRET: expected a secret_text binding but found nothing"`.
- **Current mitigation**: **Corrected, fixed, and verified live, Phase 12 (2026-08-09)**. The original diagnosis was wrong: `gh api repos/.../environments/preview/secrets` confirms `CLOUDFLARE_ACCOUNT_ID`/`CLOUDFLARE_API_TOKEN` were already present and correctly named in the `preview` GitHub Environment the whole time — the build/migrate/seed/deploy steps all succeeded on every failing run. The real gap, confirmed via the Cloudflare API's live bindings list for `crawlpact-web-preview`, was that the Worker itself was missing two `secret_text` bindings (`PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`) that were simply never set, unlike every other Paddle preview value which already used clearly-labeled sandbox placeholders. Set both via a direct Cloudflare API call (with the user's explicit confirmation first) — first attempt used made-up placeholder strings that didn't match `packages/config/src/env.ts`'s `KNOWN_PADDLE_PLACEHOLDER_VALUES`, surfacing a **second, previously-hidden bug**: `scripts/smoke-test.ts`'s billing-status assertion checked for `"Not configured..."` (capitalized) when `status.astro`'s actual rendered text is a correctly-grammared mid-sentence `"...not configured..."` (lowercase) — this assertion had simply never run before, since the binding-drift check always failed first. Both fixed (PR #97, PR #99). Final verification (`deploy-preview.yml` run `31348984572`): the pipeline now reaches all the way through build/migrate/seed/deploy/`deploy:verify-bindings:preview`/smoke-test successfully — it only fails at an unrelated Lighthouse performance threshold (median LCP 4984ms vs. 3000ms on `/`), which is not a Phase 12 concern (see RISK-033's own history of similar CI-runner Lighthouse variance).
- **Owner**: Operations owner · **Trigger**: N/A — closed
- **Review date**: Phase 12 (fixed and verified) · **Target phase**: N/A — closed
- **Status**: mitigating (kept, not archived, since a real preview deploy has still never gone fully green end-to-end — only the Paddle-secret and smoke-test bugs this phase targeted are confirmed fixed; the separate Lighthouse threshold is untouched by this phase and would need its own investigation before this risk could move to `RISK_ARCHIVE.md`)
- **Acceptance criteria for closure**: A `deploy-preview.yml` run completes successfully end-to-end, including `deploy:verify-bindings:preview`, after this phase's PR merges to `main`.

### RISK-015 — Built-server E2E (real `wrangler dev --local` against the built Worker) still not achieved

- **Category**: Test coverage, CI/CD · **Severity**: P2 · **Probability**: N/A — currently reverted to `astro dev`
- **Impact**: E2E/a11y suites test against Astro's dev server, not a genuinely production-like built Worker — a narrower but still real gap.
- **Evidence**: `docs/status/KNOWN_RISKS.md` ("Built-server E2E" entries)
- **Current mitigation**: `astro dev` target is stable and passing; the built-server approach caused two distinct real-CI-only crashes, both reverted after investigation. **Updated Phase 12 (2026-08-09)**: the documented next step (`docs/status/KNOWN_RISKS.md`'s "try the wrangler 4.115.0 upgrade first") is done — Wrangler bumped 4.114.0 → 4.120.0 (also clearing a second, newly-discovered peer-version floor: `@astrojs/cloudflare`'s bundled `@cloudflare/vite-plugin` requires Wrangler `^4.118.0`, the same root cause as RISK-026), `@cloudflare/workers-types` aligned to `5.20260809.1` across every workspace package to avoid a split drizzle-orm install, and the full quality gate (format/lint/typecheck/unit/integration/build) re-verified clean on the new version. The built-server CI swap itself was deliberately **not** re-attempted this phase: its own acceptance criteria requires 3 consecutive real-CI passes (not local — the prior two crashes never reproduced locally, only in real GitHub Actions runs), which cannot be satisfied inside one session, and attempting it inside this phase's own PR would risk destabilizing the CI gate this large a security/CI hardening change depends on to merge. Recommended next step: a small, dedicated follow-up PR that only swaps `astro dev` → `wrangler dev --local` in `ci.yml`'s `browser-smoke` job and `scripts/verify-push.sh`, run 3 times for real before trusting it.
- **Retried and reverted again, 2026-08-15**: the wrangler-version lead from Phase 12 was finally acted on directly — `ci.yml`'s `browser-smoke` job and `scripts/verify-push.sh` were swapped to `wrangler dev --local` against the built Worker (wrangler now 4.120.0, well past the 4.115.0 lead). Build/typecheck against the built Worker succeeded cleanly. Running the full Chromium E2E suite against it crashed the server mid-run (47/143 passed before the crash, then cascading connection failures) — **this is new, more useful evidence than before**: the exact same signature (`castErrorCause` → `ProxyController2.emitErrorEvent` → Miniflare's `#handleLoopbackCustomFetchService`, empty `[ERROR]`, no message body) reproduced **locally on macOS this time**, immediately after a real `POST /api/auth/register/finish` passkey ceremony — previously this class of crash had only ever reproduced in real GitHub Actions CI, never locally, across 4+ local runs. Local reproduction updates the working theory: this is very likely an upstream `wrangler`/Miniflare bug in the dev-proxy's loopback custom-fetch handling triggered by a real WebAuthn ceremony's response shape, not a Linux-CI-runner-specific or Wrangler-version-specific instability — the version bump did not fix it, disproving Phase 12's stated hypothesis. **Reverted again** (`ci.yml`/`verify-push.sh` back to `astro dev`); not filed upstream against `cloudflare/workers-sdk` this pass (out of scope for this session, but now has a concrete, reproducible local repro case that would make a strong bug report). Next step, if picked up again: capture a minimal repro (a single WebAuthn registration-finish request against a bare `wrangler dev --local` instance, no Playwright/CI involved) and either file it upstream or bisect wrangler/Miniflare versions to find where it was introduced.
- **Owner**: Engineering owner · **Trigger**: A future wrangler/Miniflare release that plausibly fixes loopback custom-fetch handling, or bandwidth for a proper upstream bisect/bug report
- **Review date**: 2026-08-15 (retried, reverted with better evidence) · **Target phase**: Next phase with budget for an upstream bisect/bug report, not just another retry
- **Status**: open
- **Acceptance criteria for closure**: 3 consecutive real-CI runs pass against the built-server target before it's trusted as the primary gate again.

### RISK-017 — Billing dashboard UI labels every non-current paid plan "Upgrade to X" regardless of actual tier direction

- **Category**: Product, Conversion · **Severity**: P2 · **Probability**: Certain (confirmed UI defect)
- **Impact**: A Pro subscriber sees "Upgrade to Solo" for a genuine downgrade; no server-side subscription-change endpoint exists to distinguish the flows.
- **Evidence**: `docs/baseline/2026-08-03/BILLING_AND_PLAN_BASELINE.md`
- **Current mitigation**: **Fixed, Phase 6 (2026-08-04)** — a single ordered-pair `(planRank, intervalWeight)` direction rule (`apps/web/src/lib/billing/plan-change.ts`'s `planChangeDirection`, mirrored client-side by `BillingPlansSection.tsx`'s `directionLabel`) correctly labels upgrade vs. downgrade for both plan changes and billing-cycle changes; covered by 13 unit tests (`plan-change.test.ts`, `BillingPlansSection.test.ts`). See `docs/billing/PLAN_CHANGE_AND_PRORATION_POLICY.md`.
- **Owner**: Product owner · **Trigger**: Next billing-UI change
- **Review date**: Phase 7 · **Target phase**: Phase 7
- **Status**: mitigating
- **Acceptance criteria for closure**: UI correctly labels upgrade vs. downgrade (done), and the underlying Paddle checkout behavior for an existing subscriber is verified against a real paid subscription (still tied to RISK-001, which remains open — a real upgrade/downgrade has been exercised against Paddle's real preview/update API for an existing subscription in this phase's own testing, but not yet for a subscription created by a real paid checkout).

### RISK-022 — No cross-request target-frequency abuse monitoring

- **Category**: Security · **Severity**: P2 · **Probability**: Low
- **Impact**: A distributed set of anonymous callers (many IPs) could still direct many small in-bounds scans at one target — only per-caller limits exist today.
- **Evidence**: `docs/security/SECURITY_CHECKLIST.md`, `docs/status/REQUIREMENTS_TRACEABILITY.md` §33
- **Current mitigation**: **Fixed, Phase 12 (2026-08-09)**. Added `target_abuse_observations` (migration 0031) — a dedicated, detection-only table storing two opaque HMAC digests per allowed anonymous-audit request: `target_key` (canonical origin, keyed by a NEW dedicated `ABUSE_MONITORING_SECRET` — never `SESSION_SIGNING_SECRET`) and `caller_key` (reuses the existing `hashIp()` value). `getHighFrequencyTargets()` (`apps/web/src/lib/target-abuse.ts`) flags a target seen by ≥10 distinct callers within a 60-minute window; nothing reads this table to block a request — it only feeds a new `abuseMonitoring` block in the Super Admin operational capacity snapshot (`GET /api/admin/capacity`), giving the tooling this risk's acceptance criteria named. 8 new integration tests confirm: correct hashing, no false-positive on low caller diversity, correct detection at threshold, window exclusion, and that neither raw target nor raw IP ever appears in the capacity snapshot.
- **Owner**: Security owner · **Trigger**: Any observed abuse pattern
- **Review date**: Phase 12 (fixed) · **Target phase**: N/A — closed
- **Status**: mitigating
- **Acceptance criteria for closure**: Super Admin tooling for cross-request target-frequency alerting is built (done — `abuseMonitoring.highFrequencyTargetCount` in the capacity snapshot); kept `mitigating` rather than moved to the archive since the detection thresholds (60min / 10 callers) are a first, conservative default not yet tuned against real production abuse patterns.

### RISK-023 — CSP allows `'unsafe-inline'` for scripts/styles

- **Category**: Security · **Severity**: P2 · **Probability**: N/A (structural, ongoing)
- **Impact**: Reduces (doesn't eliminate) CSP's XSS mitigation value.
- **Evidence**: `docs/security/SECURITY_CHECKLIST.md`, `docs/security/THREAT_MODEL.md`
- **Current mitigation**: Astro island hydration + Tailwind's runtime both need it today; per-request nonce plumbing is unbuilt. **Investigated in depth, Phase 12 (2026-08-09) — deliberately not implemented, with concrete evidence why**: (1) the installed Astro version (7.1.3) has no built-in CSP nonce/hash support (`grep`'d its config schema — nothing) — implementing nonces would require either upgrading Astro (a separate, out-of-scope risk) or manually threading a nonce through every framework-injected inline `<script>`, which this codebase doesn't control. (2) Direct inspection of the built static output (`apps/web/dist/client/index.html`) confirms genuinely inline `<script>` content (a Google Analytics inline config script, JSON-LD structured data) exists even on fully prerendered, edge-cached marketing pages — these are static HTML served straight off the Workers Assets binding with **no per-request code path at all**, so a nonce (which must be unique per response) is architecturally inapplicable there regardless of framework support; the same is true for the 4 SSR routes that explicitly opt into `Cache-Control: public, max-age=N` (`changelog.astro`, `scanner.astro`, `for/[slug].astro`, `status.astro` — Phase 11's `PUBLIC_CACHE_POLICY.md`), where a nonce baked into one cached response would be replayed to every subsequent cache-hit visitor, defeating its purpose and risking exactly the cached-HTML/header divergence this phase was warned against. A hash-based CSP (allowlisting the exact SHA-256 of each static inline script/style at build time) is the architecturally correct fix for that static/cached surface, but is a genuinely separate, non-trivial build-pipeline initiative (deterministic content required, including GA's parameterized inline script) not safely attempted inside this already-large phase. Nonces remain theoretically viable for the private/no-store SSR surface only (admin/app routes, which never cache) but implementing that alone, while leaving every cached/static page unchanged, was judged not worth the split-CSP complexity and residual confusion it would add without the static-page half also being solved.
- **Owner**: Security owner · **Trigger**: A dedicated CSP-hardening initiative (Astro upgrade evaluation + hash-based CSP build step for static/cached pages)
- **Review date**: Phase 12 (investigated, not closed) · **Target phase**: Unscheduled — needs its own dedicated phase, not a sub-task of a broader security pass
- **Status**: accepted
- **Acceptance criteria for closure**: Either a hash-based CSP covers every static/cached page and per-request nonces cover every private SSR page (both, not one), or `'unsafe-inline'` is otherwise provably eliminated without weakening real functionality.

### RISK-027 — `main` branch has no GitHub branch-protection rule configured

- **Category**: Operations, Security · **Severity**: P2 · **Probability**: N/A (known platform constraint)
- **Impact**: Merge safety depends entirely on the custom `merge-when-green.yml` workflow rather than a platform-enforced rule.
- **Evidence**: `docs/baseline/2026-08-03/PRODUCTION_INFRASTRUCTURE_INVENTORY.md`
- **Current mitigation**: `merge-when-green.yml` substitutes for native protection — private-repo GitHub Free-plan constraint, not a gap this repo introduced. **Re-confirmed live, Phase 12 (2026-08-09)**: `GET /repos/rmtlbandara/CrawlPact/branches/main/protection` still returns `403 "Upgrade to GitHub Pro or make this repository public to enable this feature"` — the constraint is unchanged. **Re-confirmed again, Phase 18 (2026-08-14)**: identical `403` response, identical message. No change.
- **Owner**: Operations owner · **Trigger**: A GitHub plan upgrade
- **Review date**: Re-confirmed Phase 18 (2026-08-14) · **Target phase**: Next GitHub plan upgrade
- **Status**: accepted
- **Acceptance criteria for closure**: GitHub plan upgraded and native branch protection configured, or this acceptance is re-confirmed.

### RISK-029 — Terms of Service has no governing-law clause after the 2026-08-04 country-reference removal

- **Category**: Legal · **Severity**: P2 · **Probability**: N/A (explicitly deferred)
- **Impact**: `/terms` no longer has a "Governing law" section (formerly §21) and `/terms` §2, `/about`,
  and `/privacy` §1 no longer state an operating country — the product owner explicitly instructed
  removing every public country/jurisdiction reference (Public Country Reference and Contact
  Messaging Correction, 2026-08-04) rather than publish a stale or invented jurisdiction. Does
  **not** block the release: the Terms architecture was written to be self-consistent without a
  governing-law clause (no cross-references to the removed section remain).
- **Evidence**: `docs/trust/TRUST_AND_LEGAL_CONFIGURATION.md` "Governing jurisdiction removed",
  `docs/release/LEGAL_INFORMATION_CHECKLIST.md`,
  `docs/reports/PUBLIC_COUNTRY_AND_CONTACT_MESSAGING_CORRECTION_REPORT.md`
- **Current mitigation**: None published; genuinely absent by explicit product-owner instruction,
  not invented and not silently replaced with another location.
- **Owner**: Legal/business owner · **Trigger**: Any future decision to republish a governing-law
  clause
- **Review date**: Next release readiness review · **Target phase**: Phase 18 (Production Launch
  Readiness and Final Audit)
- **Status**: accepted
- **Acceptance criteria for closure**: A governing jurisdiction is republished only after a fresh,
  explicit product-owner decision recorded in `docs/trust/TRUST_AND_LEGAL_CONFIGURATION.md`,
  ideally after professional legal review of the resulting Terms of Service clause.

### RISK-030 — A save-flow continuation is consumed even when the save itself fails (plan limit reached)

- **Category**: Product/UX · **Severity**: P3 · **Probability**: Low
- **Impact**: `POST /api/audit/continuation/:continuationId` (Phase 5 conversion flow) consumes the
  continuation atomically before checking the account's saved-domain plan limit, because the
  atomic-consume step exists specifically to prevent a double-save race and making it reversible on
  a later, unrelated failure would reopen that exact race window. A visitor who hits their plan's
  domain limit at this exact step loses that specific continuation and must re-trigger the save
  from the still-visible report page (a fresh continuation is created in one click) rather than
  retry the same link. This is a deliberate, documented trade-off, not an oversight — see
  `docs/product/AUDIT_CONVERSION_STATE_MODEL.md` §1's "no path back from consumed to active" note.
- **Evidence**: `apps/web/src/pages/api/audit/continuation/[continuationId].ts`,
  `apps/web/tests/integration/audit-conversion.integration.test.ts` ("returns DOMAIN_LIMIT_REACHED..."),
  `docs/security/PHASE_05_AUDIT_CONVERSION_THREAT_REVIEW.md`
- **Current mitigation**: The error response is specific (`DOMAIN_LIMIT_REACHED`, not a generic
  failure) and the retry path (re-click the CTA on the report page) is one click, not a dead end.
- **Owner**: Product · **Trigger**: User complaints about needing to re-click "Save" after managing
  their domain limit
- **Review date**: Next release readiness review · **Target phase**: Unscheduled — revisit only if
  real usage shows this is a meaningful friction point, not preemptively
- **Status**: accepted
- **Acceptance criteria for closure**: Either accepted permanently as documented UX, or a
  reversible-consumption design is adopted that provably preserves the single-save-per-continuation
  guarantee under concurrent requests.

### RISK-031 — Phase 7's 5 extended platform guides (nginx, apache, fastly, akamai, GitHub Pages) were deferred, not built

- **Category**: Content/SEO · **Severity**: P3 · **Probability**: N/A (explicitly deferred)
- **Impact**: Only the 5 priority platform guides (Cloudflare, WordPress, Shopify, Vercel, Netlify)
  were built and published this phase. The phase prompt explicitly permitted deferring the 5
  extended guides if the official-source research/evidence/uniqueness bar wasn't met in-session,
  and explicitly prohibited publishing them merely to hit a page count. `/platforms` (the hub) has
  only 4 category sections populated, not the eventual full set — a real, disclosed content gap,
  not a silent shortfall.
- **Evidence**: `docs/seo/SEARCH_INTENT_AND_PAGE_MAP.md` ("Stage 7D... publication priority 2"),
  `docs/seo/SEO_CONTENT_GOVERNANCE.md` (extended platform guides row: "0 — deferred"),
  `docs/reports/PHASE_07_VERTICAL_PLATFORM_SEO_COMPLETION_REPORT.md` ("Deferred work")
- **Current mitigation**: None needed — the 5 priority guides satisfy the phase's required minimum
  (5/5); the extended set was always contingent, not committed.
- **Owner**: Product owner · **Trigger**: A future session with budget to research and verify the
  5 extended platforms against the same official-source bar
- **Review date**: Next content-roadmap review · **Target phase**: Unscheduled follow-up (tracked
  as a GitHub issue, not a numbered phase)
- **Status**: accepted
- **Acceptance criteria for closure**: Either the 5 extended guides are researched, verified against
  real official documentation, and published following the same standard as the priority 5, or a
  product-owner decision formally closes the platform-guide set at 5.

### RISK-032 — No Google Search Console property connected; Phase 7 indexing cannot be verified against real search data

- **Category**: SEO/Observability · **Severity**: P3 · **Probability**: Certain (known gap)
- **Impact**: There is no Search Console property connected to `crawlpact.com`, so Phase 7's new
  `/for/*`/`/platforms/*` pages cannot be confirmed indexed, checked for crawl errors, or compared
  against real query/impression data post-launch. This is a pre-existing gap (no prior phase
  connected one either), not something Phase 7 introduced, but Phase 7 is the first phase whose
  success is specifically measured by organic search performance.
- **Evidence**: `docs/seo/PHASE_07_SEARCH_PERFORMANCE_BASELINE.md` ("no property connected" +
  manual verification checklist), `docs/seo/ROUTE_REGISTRY.md` ("no production Cloudflare account
  connected" — the same class of pre-launch gap)
- **Current mitigation**: `docs/seo/PHASE_07_SEARCH_PERFORMANCE_BASELINE.md`'s manual verification
  checklist stands in until a property exists; `pnpm run content:links:check` independently catches
  a broken official source without needing Search Console.
- **Owner**: Product owner · **Trigger**: Connecting a Search Console property (a one-time,
  low-effort setup task, not a code change)
- **Review date**: Next release readiness review · **Target phase**: **Reclassified POST-LAUNCH /
  Phase 19, 2026-08-14** (Phase 0-18 final release, owner-authorized §39-43) — no Google-
  authenticated Search Console tool/session is available to this agent, and none was guessed or
  fabricated. Search Console is search observability, not a security/billing/audit-correctness/
  customer-data prerequisite, so it no longer blocks the first production release. It remains a
  real, undone task — see `docs/release/PHASE_18_SEARCH_CONSOLE_REQUIRED_ACTION.md` for the exact
  manual owner steps, unchanged from before this reclassification.
- **Status**: **resolved and independently verified (2026-09-08, Phase 20)** — a Search Console
  property (`sc-domain:crawlpact.com`, Domain property, `siteOwner` permission) is connected.
  2026-09-07's session had no GSC API/OAuth tool available and recorded this as supplied,
  unverified evidence; 2026-09-08's session had direct read-only API access
  (`~/.config/crawlpact-gsc/`) and independently confirmed the connection, queried real 28-day and
  90-day performance data, and analyzed a pre-existing 79-URL bulk Inspection snapshot — see
  `docs/baseline/2026-09-08-phase20/SEARCH_CONSOLE_BASELINE.md`. The trigger condition this risk
  tracked ("no property connected") is fully resolved; ongoing search-performance monitoring (not
  connection status) is the live concern going forward and does not itself need tracking here.
- **Acceptance criteria for closure**: A Search Console property is connected (met) and the manual
  verification checklist in `PHASE_07_SEARCH_PERFORMANCE_BASELINE.md` is completed at least once
  (met, 2026-09-08 — real API access used for 28d/90d performance, device/country, brand/non-brand,
  and analysis of a 79-URL bulk Inspection snapshot; see
  `docs/baseline/2026-09-08-phase20/SEARCH_CONSOLE_BASELINE.md`). **Fully closed.**

### RISK-034 — `listDomains()`'s open-findings count is an N+1 query pattern (pre-existing, found during Phase 8)

- **Category**: Performance · **Severity**: P3 · **Probability**: Certain (confirmed by code
  reading, not yet measured under real load)
- **Impact**: `openFindingsCountFor()` (`apps/web/src/lib/domains.ts`) runs one `SELECT COUNT(*)`
  per domain when building the saved-domain list, rather than one batched query for the whole
  page. Bounded in practice by `savedDomainLimit` (≤100, the Agency ceiling), so this is not
  currently a correctness or unbounded-growth risk — but it is the exact pattern Phase 8's own
  query-architecture rules explicitly prohibit for new work, and this pre-existing instance was
  left as-is rather than opportunistically rewritten, to keep Phase 8's own change surface focused
  (see `docs/product/PHASE_08_SAVED_DOMAIN_EXPERIENCE_BASELINE.md`).
- **Evidence**: `apps/web/src/lib/domains.ts`'s `openFindingsCountFor`/`listDomains` (found while
  fixing the adjacent, real N+1 gap for the new "recent change" column in the same function, which
  _was_ fixed with a single batched query — `getLatestChangeEventPerDomain`).
- **Current mitigation**: None yet — bounded by the existing 100-domain plan ceiling.
- **Owner**: Engineering owner · **Trigger**: A future phase touching the saved-domain list, or
  real production D1-read measurement showing this pattern is a meaningful cost driver.
- **Review date**: Next phase touching `lib/domains.ts` · **Target phase**: Unscheduled — revisit
  only if real usage or measurement shows this is a meaningful cost driver.
- **Status**: accepted
- **Acceptance criteria for closure**: `listDomains()`'s open-findings count is computed via one
  batched query for the whole page, matching the pattern already used for `recentChangeOrigin`.

---

### RISK-035 — Public crawler directory is statically generated, not read live from the registry (Phase 15)

- **Category**: Data integrity, Trust · **Severity**: P3 · **Probability**: Low at current release
  cadence
- **Impact**: `/crawlers` and `/crawlers/:slug` are generated from a Markdown content collection
  (`apps/web/src/content/crawlers/*.md`), independent of the D1 `crawlers`/`registry_versions`
  tables. Publishing a new registry release does not automatically update these public pages — a
  human must separately edit the Markdown files and redeploy. If that step is missed, the public
  directory could describe a crawler's purpose/lifecycle/token differently than the actual active
  registry release evaluates against.
- **Evidence**: `docs/registry/PUBLIC_REGISTRY_RENDERING_ARCHITECTURE.md` (Phase 15 evaluation of
  Option A/B, both deferred).
- **Current mitigation**: `pnpm registry:public:validate` (Phase 15, wired into
  `quality:gate`/CI/`verify-push.sh`) fails the build if a content page's token doesn't exist in
  the registry, describes an unverified crawler as confirmed, or contains a prohibited
  public/internal field — and warns (non-blocking) on purpose/lifecycle drift between the content
  page and the current registry state. This catches drift at build/CI time for whatever is
  currently committed; it does not continuously monitor already-deployed production pages against
  a later registry release published without a corresponding content-collection commit.
- **Owner**: Engineering owner · **Trigger**: Registry releases become more frequent than roughly
  monthly, or a real customer-facing incident traces back to public-page staleness.
- **Review date**: Next phase touching the public crawler directory · **Target phase**:
  Unscheduled — build Option A (runtime release-backed directory) if the trigger above occurs.
- **Status**: accepted
- **Acceptance criteria for closure**: The public crawler directory reads its factual core
  (token/purpose/lifecycle/source/verification date) directly from the active registry release at
  request or build time, making drift structurally impossible rather than CI-detected.
- **Phase 16 note**: re-evaluated per `docs/product/PHASE_16_RISK_035_DECISION.md` — not closed
  (`/crawlers` itself is unchanged), but the new Policy Observatory (`/observatory/registry`) was
  built to read live from `registry_version_entries` from the start, so it carries none of this
  risk. Option A/B were still not applied to the existing `/crawlers` pages.

### RISK-036 — App-subdomain origin separation: implemented and live-attached; full dual-origin authenticated proof still pending Phase 4

- **Category**: Architecture, Security (WebAuthn origin binding, CSRF, session cookie scope) ·
  **Severity**: P2 → **P3, reduced 2026-09-10** (Phase 1–3 closure review) — the coupling this risk
  originally warned about is now implemented correctly and partially live-proven, not merely
  designed; residual risk is "the remaining unverified-live cases turn out to be wrong," not "the
  mechanism doesn't exist."
- **Impact**: ~~CrawlPact's authentication is currently single-origin by design... no code
  implementing any of this exists yet~~ **Superseded.** `app.crawlpact.com` is a real, live
  Cloudflare Custom Domain of the same Worker as of Phase 3 (2026-09-10). WebAuthn ceremonies are
  origin-pinned per-ceremony (never an unpinned two-origin array — confirmed by source and by two
  real cross-origin replay tests using a live software authenticator in Phase 2); CSRF is
  self-referential to the request's own validated arrival origin, confirmed rejecting the sibling
  origin via 4 dedicated integration tests. The residual gap is proof, not design: a **new**
  passkey registered directly against the live `app.crawlpact.com` origin, a live authenticated
  cookie-attribute inspection, and a live authenticated sibling-origin CSRF mutation attempt have
  not yet been performed against real production — Phase 3's own completion report says so
  explicitly, and the Phase 1–3 closure pass did not perform them either (they require either a
  real customer/test account and physical passkey interaction, or a specific owner go-ahead to
  mutate real production auth/session state — held for that rather than done unilaterally).
- **Evidence**: `docs/baseline/2026-09-09-app-subdomain-phase1/` (design), `docs/baseline/2026-09-09-app-subdomain-phase2/`
  (implementation + cross-origin replay test evidence, `TEST_EVIDENCE.md`), `docs/baseline/2026-09-09-app-subdomain-phase3/`
  (Custom Domain attachment, real pre-migration passkey continuity test — PASS), and
  `docs/baseline/2026-09-10-app-subdomain-phases1-3-closure/` (this reconciliation) —
  and `docs/architecture/adr/ADR-0010-PUBLIC-APP-ORIGIN-SEPARATION.md`.
- **Current mitigation**: Origin-pinned WebAuthn (`auth/webauthn.ts`), self-referential CSRF
  (`auth/same-origin.ts`), and the Cloudflare host boundary (`worker.ts`, `lib/origin.ts`,
  `lib/route-ownership.ts`) are all implemented, unit/integration-tested (host-boundary, CSRF
  sibling-origin, WebAuthn cross-origin-replay suites all green), and live-attached in production.
  `WEBAUTHN_RP_ID` remains `crawlpact.com`, unchanged and unnarrowed. The one real human
  continuity test performed live (existing pre-migration passkey sign-in against the real attached
  domain) passed with no anomalies.
- **Owner**: Engineering owner · **Trigger**: Phase 4 cutover planning
- **Review date**: Phase 1–3 closure (2026-09-10, this review) · **Target phase**: Phase 4 (cutover)
  for the remaining live authenticated proof and final closure
- **Status**: monitoring
- **Acceptance criteria for closure**: the remaining live proof gap closes — a new passkey
  registered and later used to authenticate against the real `app.crawlpact.com` origin, a live
  authenticated session's cookie attributes independently confirmed host-only with no `Domain`
  attribute, and a live authenticated sibling-origin CSRF mutation attempt confirmed rejected — in
  addition to the mandatory negative tests in `PHASE_2_TEST_CONTRACT.md`, which already pass.

---

### RISK-037 — The real-visitor RUM cohort still includes the operator's own browsing of public pages

- **Category**: Data quality (growth measurement) · **Severity**: P3
- **Impact**: `/admin/growth`'s RUM p75 is meant to describe public-site visitors. Synthetic
  (Lighthouse) traffic is excluded by `sample_source`, and app-origin traffic (sign-in, dashboard,
  Super Admin) is excluded by `surface = 'app'` — found live on 2026-09-20, when one Super Admin
  session wrote 212 real-classified app-origin rows and would have pushed every metric past the
  20-sample floor with a p75 describing the admin UI. What remains uncorrectable in the data: beacons
  carry no session identity by design, so the operator's own browsing of _public_ pages (e.g.
  previewing a just-published research page) still lands in the visitor cohort. At current
  traffic that is a material share of it, and the cohort sits right at the floor (public-surface
  real LCP 19, CLS 19, INP 10 on 2026-09-20), so a few operator page views can flip the
  dashboard from "insufficient" to a p75 that is mostly the operator.
- **Evidence**: `docs/baseline/2026-09-17-search-authority-phase2/RUM_CLASSIFICATION_AND_RESULT_CAVEATS.md`
  ("Update — 2026-09-20").
- **Current mitigation**: cohort restricted to `surface = 'public'`; excluded counts (synthetic and
  app-origin) are shown on the dashboard; the 20-sample floor. No p75 should be quoted externally
  or used for a decision until the public cohort is clearly larger than the operator's own activity.
- **Owner**: Engineering owner · **Trigger**: any use of the RUM p75 outside `/admin/growth`
- **Review date**: 2026-09-20 · **Target phase**: when real organic traffic exists
- **Status**: accepted
- **Acceptance criteria for closure**: real public-surface traffic clearly dominates operator
  activity, or an owner-approved way to keep operator sessions out of the beacon (e.g. not
  emitting it for signed-in operators — a privacy-policy-visible change, so not done unilaterally).

---

### RISK-038 — Elevated CI browser-smoke and Preview-Lighthouse flakiness observed during the Phase 3 stabilization release (2026-09-24)

- **Category**: CI/CD reliability · **Severity**: P3
- **Impact**: during the Phase 3 stabilization release, the exact same commit
  (`5efa0fea2f4369cb2dacf310816b88ab0ee822e5`) required 4 attempts of the "Chromium E2E +
  accessibility smoke" CI job before one came back fully green, and 2 attempts of the Preview
  deploy's Lighthouse budget check. Each failing attempt hit a **different**, functionally
  unrelated test/page (e2e: `responsive-smoke.spec.ts`, `saved-domain-timeline.spec.ts`,
  `auth-and-account.spec.ts`; a11y: `notifications-monitoring-reliability.spec.ts`, several
  `home.spec.ts` dashboard checks; Lighthouse: `/pricing/` and `/for/agencies/`, each with exactly
  one catastrophic-outlier run — e.g. `/pricing/`'s 3 Lighthouse runs were 1393ms / 3407ms /
  8109ms LCP — among otherwise-identical pages showing near-zero run-to-run variance). No code in
  the release touched any of the affected areas, and the deterministic quality-gate job (format,
  lint, typecheck, 1400+ unit/integration/security tests, build, doc/registry validators) passed
  cleanly on every attempt. This is consistent with transient CI-runner/Cloudflare-edge resource
  contention on that day, not a code regression — but the _rate_ (6/6 combined attempts needed a
  retry before success) is well above the previously-documented occasional flake rate for the
  known-recurring specs (`notifications-monitoring-reliability.spec.ts`,
  `saved-domain-timeline.spec.ts`, `audit-conversion.spec.ts`).
- **Evidence**: GitHub Actions run `35975459762` (browser-smoke, 4 attempts) and `35982575856`
  (Preview deploy/Lighthouse, 2 attempts) against commit `5efa0fea2f4369cb2dacf310816b88ab0ee822e5`;
  `docs/baseline/2026-09-21-activation-paid-growth-phase3/PHASE_3_COMPLETION_REPORT.md` §5.
- **Current mitigation**: none beyond the existing bounded `smoke-retry.sh` (production smoke
  only) and Lighthouse's own median-of-3 methodology, which this incident shows is not always
  sufficient when 2 of 3 runs land as outliers. No test assertions, timeouts, or thresholds were
  weakened to get a green run — every green result reflects the real, unmodified gate.
- **Owner**: Engineering owner · **Trigger**: this flake rate recurring on a future release
- **Review date**: 2026-09-24 · **Target phase**: revisit if the elevated rate recurs
- **Status**: monitoring

**Update — 2026-09-24, same day (Phase 4 independent validation)**: the elevated rate recurred
immediately, across 4 separate small/docs-only PRs opened later the same day (#232, #233, #234,
#235) — every one of them needed at least one rerun before a green browser-smoke result, and PR
#235's first attempt was the worst yet: 5 hard failures plus 5 flaky, the widest spread of the
known-recurring a11y specs seen so far (`home.spec.ts` continuation-error-state,
empty-saved-domain-list, saved-domain-detail, and Super-Admin-global-dashboard checks, plus
`notifications-monitoring-reliability.spec.ts`), and the job itself ran unusually long (the
accessibility-test step alone took 8+ minutes against a typical 4-6). All 4 PRs were exclusively
documentation or, in one case, a 2-line constant-and-comment change to unrelated scheduler code —
none could plausibly regress dashboard/notification rendering. This raises confidence that the
trigger is genuinely environmental (CI runner or Cloudflare-edge resource contention) and that the
elevated rate from the Phase 3 release was not a one-off — it is the new baseline rate until a root
cause is found, not a single bad day. No test was weakened; every eventual green result reflects
the same unmodified gate as before. Given `Trigger: this flake rate recurring on a future release`
has now been met on the very same day, this should be looked at directly (CI runner sizing,
whether GitHub Actions or Cloudflare Preview infrastructure show any incident/degradation on this
date) rather than continuing to treat each occurrence as independent noise.

**Update — 2026-09-30 (Insights Phase 1 release)**: recurred on 5 of 8 browser-smoke attempts
across three commits (PR #241 attempt 1; `main` `a74112a` attempt 1; PR #242 attempts 1–3). Every
failure was an authenticated-route test (`notifications-monitoring-reliability.spec.ts`,
`home.spec.ts` dashboard/billing/saved-domain/admin checks, `saved-domain-timeline.spec.ts`,
authenticated `responsive-smoke` shells); the failing set changed on every attempt, and PR #242
changed only two `<img>` attributes on `/insights/`. The only non-authenticated occurrences were
two new Insights responsive checks on attempt 2 of PR #242, flaky (passed on retry), failing with
"H1 not found" rather than overflow while that attempt's E2E step ran 10.9 min against ~6.
Deterministic quality passed on every attempt; each commit eventually went fully green with no test
changed (`a74112a` run `36687058850` attempt 2; `dae55a9` run `36699657937` attempt 1; PR #242 run
`36693237459` attempt 4). The trigger for a direct root-cause look is still met.

**Update — 2026-10-01 (product-wide UI/UX overhaul, PR #247)**: recurred again. PR #247's run
`36885109220` and `main` `8e370d2`'s run `36892732594` each needed a second attempt of the browser
job; the first attempts failed on authenticated-route waits (timeouts, a different spec set each
time), while the deterministic quality job passed on every attempt. Both reruns went fully green
with no test changed. The trigger for a direct root-cause look is still met; status unchanged.

**Update — 2026-10-04 (audience-page redesign, PR #252)**: the worst recurrence so far. The PR's
run `37181003368` passed on attempt 5 and `main`'s run `37186143580` on attempt 6. The deterministic
quality job passed on every attempt. Every browser failure was a timeout in the passkey helpers
(`signInWithPasskey`, `registerNewAccount*` waiting on hydration) on authenticated e2e and a11y
routes; where axe ran, it analysed an empty, not-yet-rendered document (`document-title` /
`html-has-lang`), never a real page. To separate cause from coincidence, CI was dispatched
on the unchanged pre-change commit `d6d724a` at the same time (run `37192625446`): it failed the
same way (1 failed, 2 flaky). No test was changed or weakened. The failures point at the shared
passkey test helpers or runner capacity, not product code; the trigger for a root-cause look is
still met and overdue.

**Update — 2026-10-05 (root cause found; mitigation in CI)**: the docs-only release-record PR #253
failed the browser job on 10 consecutive attempts, so the Playwright failure artifacts were
pulled. The traces show the server, not the tests: `/api/auth/login/begin` and
`/api/analytics/track` returned HTTP 500 with workerd's "The Workers runtime canceled this request
because it detected that your Worker's code had hung and would never generate a response", and the
passkey UI then showed "Unexpected token 'E' … is not valid JSON" — which is why the passkey helpers
timed out. CI runs both suites against one long-lived **Astro dev** server (`astro dev`, workerd
via the Vite module runner); the e2e step runs first and mostly passes, and the a11y step runs
second against the same process after ~200 tests and failed on most attempts. Production is not
affected: Workers Observability shows 13,348 sampled `crawlpact-web` events between 2026-09-28
and 2026-10-05, all `info`, none with a "hung" error (the production bundle has no dev module
runner). Reproduced locally: on a fresh `astro dev --force`, the first SSR requests make Vite discover
`astro/app/manifest` and `astro/logger/json`, re-optimize, and log "optimized dependencies changed.
reloading" → "[vite] program reload" — a module-runner reload that strands in-flight requests.
Fixes, none of which change a test, timeout or assertion: (1) `astro.config.mjs` declares both in
`environments.ssr.optimizeDeps.include` (dev only — builds do not use dependency optimization); a
115-route crawl of a fresh server then produced no reload at all; (2) `ci.yml` (and
`verify:push`) restart the dev server before the accessibility step, so both suites start from a
fresh process; (3) on failure, CI uploads the dev server's own log (`dev-server.log`), which the
daemonized `astro dev` never wrote to the job log. Still open: why the dev
server degrades (likely the dev module runner under sustained concurrency), and whether e2e's own
late specs are affected the same way. Status: **monitoring** the restart's effect on first-attempt
pass rates.

- **Acceptance criteria for closure**: either a root cause is identified in the CI runner or
  Cloudflare Preview edge path (e.g. a specific resource-contention window, a runner sizing issue),
  or a sustained period of releases pass browser-smoke/Lighthouse on the first attempt at the
  previously-normal rate.

**Update — 2026-09-29 (Bing/Clarity release, PR #238)**: the rate recurred, and one failure
signature was new.

- The PR's CI needed 2 attempts. `main`'s CI for the merge commit `2cb9098` needed **4**.
- Every failure was in authenticated flows (passkey fixture sign-up, app/admin pages), in e2e or
  the accessibility suite. The failing set changed on every attempt.
- The failure diagnostics showed the page body was Miniflare's own error: _"The Workers runtime
  canceled this request because it detected that your Worker's code had hung"_ (dev runtime
  `miniflare@5.20260811.1-alpha`). The axe "no `<title>`/`lang`" violations were axe scanning that
  error body, not a CrawlPact page.
- The identical tree passed every suite in full on the PR rerun, and `5efa0fe` needed 5 attempts on
  2026-09-24. This is a runner/dev-runtime capacity problem, not a code signal. The hung-Worker
  message is the most specific lead so far toward the root cause this risk asks for.

---

**Update — 2026-12-08 (policy-workflows release, PR #265)**: recurred on the first attempt (run
`48007993931`): 8 failed + 5 flaky of ~206 Chromium e2e tests. The failures were every
authenticated `responsive-smoke` shell and the `saved-domain-timeline` specs, all "Worker's code had
hung". The public pages that failed with "H1 not found" passed on retry. The hangs began about 7
minutes into the step and grew worse toward the end. The same authenticated tests pass locally
against a fresh `astro dev --force`, with no dependency re-optimization. The release added e2e
tests, which pushed the suite past the ~200-test point where the 2026-10-05 entry says the
long-lived server degrades. Mitigation, with no test or assertion changed: the e2e step now runs
as two Playwright shards with a fresh dev server between them, the same mechanism already used
before the a11y suite. CI also now writes the dev server's output to `dev-server.log`. The
previous `astro dev logs` capture step uploaded only "not started with --background", because CI
runs `astro dev` in the foreground.

**Update — 2026-12-15 (one confirmed trigger fixed; warmup-in-CI tried and reverted)**: `main` CI
run `49466468107` (commit `2a88ac9`, a docs-only change) failed the Agency client-link test in
`policy-closure.spec.ts` on both attempts with workerd's "code had hung" 500s.

**Confirmed trigger (fixed).** CI starts every run with an empty Vite dependency cache. In every
CI dev-server log examined, the first passkey request made Vite discover `@simplewebauthn/server`:
"dependency optimized: @simplewebauthn/server", then "optimized dependencies changed. reloading",
then "[vite] program reload". After the reload the dev server logged React "Invalid hook call",
a sign of a duplicated module graph. Reproduced locally on a cold cache (`astro dev --force`).

The 2026-10-05 fix covered the same mechanism for `astro/app/manifest` and `astro/logger/json`
but missed this dependency. It is reached only through the passkey API routes, and locally it was
always already cached.

Fix: `apps/web/astro.config.mjs` adds `@simplewebauthn/server` to
`vite.environments.ssr.optimizeDeps.include`. This applies to the dev server only. With it, a
cold start plus a request to every route showed no dependency optimization, no reload, no hook
errors and no 500s. A new `ci.yml` step, "Dev server did not re-optimize dependencies mid-run",
fails the browser job and names the dependency if `dev-server.log` ever shows a re-optimization
again.

**Tried and reverted (recorded so it is not retried blindly).** PR #290 first made
`global-setup.ts` warm every route module (263 paths) in CI as well. Two CI runs disproved
that:

- **Run `49477188478`**: the reload above happened during the warmup itself.
- **Run `49484023285`**: there was no reload, yet `audit-conversion` and most of
  `notifications-monitoring-reliability` failed.
  - The log showed "A promise was resolved or rejected from a different request context" from
    Astro's routing handler.
  - It also showed "Cannot perform I/O on behalf of a different request (I/O type: SpanParent)"
    from Astro's console logger, starting about 3 minutes into the tests.
- **Comparison**: a docs-only PR without the warmup (#291), running at the same time, passed
  the whole browser job.

The warmup therefore goes back to being skipped in CI (unchanged from before). The cross-request
state behind these warnings belongs to Astro 7's dev pipeline in workerd and is not yet
root-caused. It is the remaining open part of this risk.

No test, timeout, retry or assertion was changed by any of this. Production is unaffected: the
deployed Worker is one pre-built bundle with no dependency optimizer and no dev module runner.

Status stays **monitoring**, per the closure criteria above.

**Update — 2026-12-15, later (server-side cause fixed upstream; test-side hydration races fixed)**:

- **Server side.** The cross-request warnings and "code had hung" 500s match two Astro dev-pipeline
  bugs fixed upstream. In astro 7.3.4, the server module graph was no longer re-evaluated on every
  request with `@astrojs/cloudflare`. In astro 7.4.14, a request cancelled during middleware or
  session loading no longer broke later requests. PR #304 upgrades to astro 7.5.1, which needs
  Node ≥ 22.23.4, so CI moves to 22.24.0. A workerd dev flag (#298) was tried first, did not help,
  and was withdrawn. On #304, the CI traces and the new "Dev-server health" notice (from #300)
  showed zero 5xx responses and zero cross-request warnings.
- **Test side.** The failures that remained were races in the tests themselves:
  - Specs typed into or clicked controls in `client:load` React islands before React hydrated them.
    - An early `fill()` was dropped by the controlled input, which left "Save domain" disabled.
    - An early click sent no request.
  - The second case also defeated `retryUntilSettled`. When a retry block awaits
    `page.waitForResponse(...)`, a lost click leaves that wait pending past the block's 10 s
    window, so the block can never retry.
  - Separately, the "Notifications" heading locator also matched "No notifications yet".
- **Test-side fix.** A new helper, `waitForIslandHydrated()` in `tests/e2e/helpers/hydration.ts`,
  waits until the containing `<astro-island>` loses its `ssr` attribute. Astro removes it only
  after the hydrate call returns. The helper now runs before every click-then-`waitForResponse`
  retry block (25 sites) and before the sign-up `Display name` fills. The heading locator is now
  exact.
- **What did not change.** No timeout, retry count or assertion was relaxed, and no route warmup
  was added.

Status stays **monitoring** until releases pass on the first attempt for a sustained period, as
the closure criteria require.

### RISK-039 — Bing "Alt attribute for images is missing" on the decorative BrandMark (accepted scanner mismatch) and Clarity dashboard settings not verifiable from the repo

- **Category**: SEO tooling / privacy configuration · **Severity**: P4
- **Impact**: Bing Webmaster Tools' Site Scan (2026-09-29) reported 80 pages "Alt attribute for
  images is missing". The cause is the intentionally empty `alt=""` on the decorative BrandMark next
  to the visible "CrawlPact" wordmark. The rendered audit found 0 images with no `alt` attribute. Bing
  may keep reporting this after the fix. Adding alt text would make screen readers announce
  "CrawlPact" twice (W3C WAI decorative-image guidance), so the warning is deliberately not
  "fixed". Separately, Clarity's dashboard-side masking mode, cookie-consent setting and ad
  integrations can only be checked by the owner. CrawlPact's code never unmasks anything and
  always signals `ad_Storage: denied`.
- **Evidence**: `docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md`;
  `docs/seo/STRUCTURED_DATA_AND_METADATA_POLICY.md` "Image alt text";
  `docs/analytics/MICROSOFT_CLARITY.md` "Owner-only settings".
- **Current mitigation**: every rendered sitemap page is gated by `rendered-html-audit.ts`: a
  missing alt fails, and an empty alt passes only on reviewed, `aria-hidden` decorative assets.
  `clarity.test.ts` fails on any `data-clarity-unmask`.
- **Owner**: Product owner · **Trigger**: next Bing Site Scan; any Clarity settings change
- **Review date**: 2026-09-29 · **Target phase**: ongoing
- **Status**: accepted
- **Acceptance criteria for closure**: Bing stops flagging decorative empty alts, or the owner
  confirms Clarity masking is Balanced/Strict with no unmask rules and no ads integration (which
  closes the Clarity half).

**Update — 2026-09-30 (owner actions complete)**:

- **Clarity half: satisfied.** The owner verified masking is Balanced, there are no unmask rules,
  and Microsoft Ads and Google Ads are not connected. The GA4 integration stays connected by owner
  decision; it is dashboard-side only (see `docs/analytics/MICROSOFT_CLARITY.md`).
- **Bing half: remains accepted.** The post-fix Site Scan found 81 pages, 0 errors and 81
  warnings, all "Alt attribute for images is missing": 80 plus `/audit/`, which is now crawlable.
  Before the fix it was 1 error and 97 warnings. The robots and title findings are gone.
- The risk stays `accepted` for the Bing scanner mismatch alone.

**Update — 2026-09-30 (Insights Phase 1 Site Scan, owner-reported)**: "CrawlPact SEO Audit - Insights
Phase 1 - Sep 2026" on `sitemap.xml` returned **87 pages, 0 errors, 87 warnings**, all "Alt
attribute for images is missing" on 87/87 pages. That's the six new Insights URLs plus the
previous 81, with the same decorative BrandMark `alt=""`. Rendered validation of the release found
0 images with the attribute actually missing. It stays **accepted**. Don't change
accessibility-correct decorative images to silence the scanner.
---

### RISK-040 — Analytics consent re-prompt (consent version 2) temporarily lowers GA/Clarity coverage

- **Category**: Data quality (growth measurement) · **Severity**: P4
- **Impact**: `ANALYTICS_CONSENT_VERSION` moved 1 → 2 on 2026-09-29, when Clarity session replay
  actually went live (it had been CSP-blocked, so it never ran). Every earlier consent is now
  treated as "no decision", and returning visitors see the banner again. GA4 sessions and
  landing-page metrics will dip until visitors re-decide. This is not a real traffic change, and
  it must not be read as one in growth reviews.
- **Evidence**: `apps/web/src/lib/consent.ts`; `docs/analytics/CONSENT_AND_ANALYTICS_PREFERENCE_MODEL.md`
  "Consent versioning".
- **Current mitigation**: first-party `product_events` (consent-independent) remain the
  authoritative funnel. Consent grant/decline counts are visible in Super Admin "Measurement
  health".
- **Owner**: Product owner · **Trigger**: any GA4 week-over-week comparison spanning 2026-09-29
- **Review date**: 2026-09-29 · **Target phase**: self-resolving
- **Status**: monitoring
- **Acceptance criteria for closure**: four weeks after release, or once the consent grant rate
  stabilises.

---

### RISK-043 — Insights describe fast-moving vendor features (preview status, dates, metrics)

- **Category**: Content accuracy · **Severity**: P3
- **Impact**: the launch Insights describe Google's generative AI performance report and Search
  generative AI control (rolled out worldwide 2026-08-31) and Bing AI Performance's **preview**
  Intents, Topics, Citation Share and Compare (2026-06-16). Preview features and new reports change
  quickly; a present-tense statement can become false without any CrawlPact change.
- **Evidence**: `docs/seo/INSIGHTS_SEARCH_INTENT_AND_SOURCE_REGISTER.md` (claim register, all
  verified 2026-09-30).
- **Current mitigation**: every Insight shows its "Sources verified" date; `content:validate` warns
  90 days after `sourceVerifiedDate`; `content:links:check` checks every source URL; the freshness
  policy requires re-reading all sources before bumping the date.
- **Owner**: Product owner · **Trigger**: any vendor announcement about these reports; 90-day
  warning; broken-source report
- **Review date**: 2026-09-30 · **Target phase**: ongoing
- **Status**: monitoring
- **Acceptance criteria for closure**: none — standing editorial risk, reviewed on the cadence above.

**Update — 2026-09-30 (post-deploy)**: all five Insights are live with `sourceVerifiedDate`
2026-09-30; `content:links:check` resolved all 41 sources the same day. Next scheduled re-read: by
2026-12-29 (90 days), sooner on any vendor change to the Google report/control or Bing's preview
features. Status unchanged: **monitoring**.

**Update — 2026-10-02**: five more Insights added (Google Preferred Sources; Google multimodal
reporting; Cloudflare Disallow AI Training; Cloudflare Content Signals `use`; Web Bot Auth), all
with `sourceVerifiedDate` 2026-10-02. Several describe features their vendors call experimental or
in testing (Cloudflare's `use` field and `Forwarded`-header transitive trust; Web Bot Auth drafts;
Microsoft's early-2027 `robots.txt` training opt-out). Re-read by 2026-12-31. Status: **monitoring**.

---

### RISK-044 — `/crawlers/google-extended/` omits Gemini grounding from its scope

- **Category**: Content accuracy (registry reference) · **Severity**: P4
- **Impact**: Google's common-crawlers documentation (read 2026-09-30) says `Google-Extended`
  governs use for training future Gemini models **and** for grounding in Gemini Apps and Grounding
  with Google Search on Vertex AI. CrawlPact's crawler page and registry summary describe training
  only. Not wrong, but incomplete.
- **Evidence**: `apps/web/src/content/crawlers/google-extended.md` (`lastVerified: 2026-07-30`);
  Google common crawlers documentation.
- **Current mitigation**: the Google-Extended guide and Insight 1 describe the full documented scope.
  The crawler page is registry-governed and was not edited outside the registry process.
- **Owner**: Product owner · **Trigger**: next registry verification pass
- **Review date**: 2026-09-30 · **Target phase**: next registry release
- **Status**: open
- **Acceptance criteria for closure**: registry record and crawler page updated through the
  registry-governance process with a new `lastVerified`.

**Update — 2026-09-30 (post-deploy)**: unchanged; the registry record was deliberately not edited in
this release. Status: **open**.

---

### RISK-045 — Meta descriptions over Bing's 160-character guidance on 16 non-Insights pages

- **Category**: SEO metadata · **Severity**: P4
- **Impact**: Bing Webmaster Tools' Live URL inspection reports "Meta Description too long or too
  short" outside 25–160 characters. Bing Site Scan does not surface this category, so it was found
  by inspecting Insights URLs (fixed for Insights on 2026-09-30). 16 other public pages are over
  160, so Bing (and other engines) may truncate or rewrite their snippets. It doesn't affect
  indexing.
- **Evidence**: `pnpm seo:rendered:validate` warnings (prerendered): `/` 183, `/sample-report/`
  176, `/crawlers/amzn-user/` 256, `/crawlers/perplexitybot/` 179,
  `/guides/amazonbot-vs-amzn-searchbot-vs-amzn-user/` 173, `/guides/perplexitybot-vs-perplexity-user/`
  185, `/guides/rsl-vs-content-signals-vs-robots-txt/` 176, `/platforms/cloudflare/` 161,
  `/platforms/netlify/` 180, `/platforms/vercel/` 217, `/platforms/wordpress/` 199. Production check
  (SSR, 2026-09-30): `/pricing/` 161, `/observatory/registry/` 175, `/for/saas-and-documentation/`
  169, `/for/web-developers/` 168, `/research/ai-crawler-registry-landscape-september-2026/` 216.
- **Current mitigation**: `seo:rendered:validate` warns on every prerendered page outside 25–160
  (it errors for Insights). `content:validate` enforces the range for Insights.
- **Owner**: Product owner · **Trigger**: next metadata pass
- **Review date**: 2026-09-30 · **Target phase**: next SEO pass
- **Status**: open
- **Acceptance criteria for closure**: every listed page rewritten to 25–160 characters without
  changing its search intent; the warning then promoted to an error sitewide.

**Update — 2026-10-01 (product-wide UI/UX overhaul, `8e370d2`, live 2026-10-01)**: narrowed to one
page. All listed pages except one were rewritten to 25–160 characters with unchanged intent (the
homepage, sample report, both crawler pages, three guides, four platform pages, pricing, registry
and both `/for/*` pages), and `seo:rendered:validate` now **errors** sitewide on an out-of-range
description or a missing `og:image` file. The remaining exception is
`/research/ai-crawler-registry-landscape-september-2026/` (216 characters): its description is the
publication's recorded summary, and a published research release may change only through the
research correction process, so it was deliberately left as is. Production check
2026-10-01: rewritten descriptions served live. Status: **open (one page)**. Closure: correct the
summary through the research correction process, or record that an immutable publication is exempt.

---

### RISK-046 — The Content Signals check reads only an HTTP header, not the documented `robots.txt` form

- **Category**: Product correctness (SRS §19.3) · **Severity**: P3
- **Impact**: SRS §19.3 requires CrawlPact to "detect recognised Content Signals". The scanner
  (`packages/scanner/src/orchestrator.ts`) parses only a `Content-Signal` **response header** on the
  homepage. The Content Signals Policy (contentsignals.org) and Cloudflare document Content Signals
  as a `Content-Signal` line inside `robots.txt` — the form Cloudflare's managed `robots.txt` adds —
  and neither documents a header form. A site publishing the documented form is reported as having
  no Content Signals. The parser also does not interpret Cloudflare's `use` extension (testing since
  2026-07-01); it is preserved and shown as an unrecognised field, as SRS §19.3 "preserve unknown
  future fields" allows.
- **Evidence**: vendor sources read 2026-10-02 (`docs/seo/INSIGHTS_SEARCH_INTENT_AND_SOURCE_REGISTER.md`,
  claims CS1–CS8); `parseContentSignals` recognises `search`, `ai-train`, `ai-input` only.
- **Current mitigation (2026-10-02)**: public copy no longer overstates the check — the Content
  Signals checker page, `/methodology/`, and the three Content Signals guides say exactly what is
  read (homepage response header) and what is not (`robots.txt` lines, `use`); the stale "no major
  crawler is known to honour it" claim was replaced. The Content Signals Insight states the same
  boundary.
- **Why not fixed in the release that found it**: reading `Content-Signal` lines correctly means
  per-`User-agent`-group parsing in the `robots.txt` pipeline, a report-contract change (which group,
  which source), conflict-detection changes and UI copy — a scoped scanner feature, not an
  editorial-release correction.
- **Owner**: Product owner · **Trigger**: next scanner/product release
- **Review date**: 2026-10-02 · **Target phase**: next scanner release
- **Status**: open
- **Acceptance criteria for closure**: the scanner reads `Content-Signal` directives from
  `robots.txt` (per group), the report states where each signal came from, `use` is recognised or
  explicitly reported as unsupported, with unit and integration tests; checker copy updated.

### RISK-047 — Comparisons rest on vendor documentation, not first-hand testing, and go stale

- **Category**: Content accuracy / search quality · **Severity**: P3
- **Impact**: the five `/compare/` pages (2026-10-03) describe competitors only from their own
  current documentation; CrawlPact holds no competitor accounts, so nothing is tested hands-on.
  Google's "Write high-quality reviews" guidance favours first-hand evidence, so these pages may be
  judged weaker as reviews; and vendor products change quickly (Cloudflare Pay Per Crawl is private
  beta, Known Agents was renamed in 2026, Vercel docs changed 2026-09-10), so a claim can become
  wrong between re-checks.
- **Evidence**: claim-to-source map in `docs/seo/COMPARE_SEARCH_INTENT_AND_SOURCE_REGISTER.md`; the
  standard in `docs/content/COMPARISON_CONTENT_STANDARD.md`.
- **Current mitigation**: every page states it is an evidence-based comparison of documented
  capabilities and was not tested hands-on; no ratings, scores or winners; unverified capabilities
  are shown as "not verified"; each source carries `verifiedDate` and `supportsClaims`;
  `factsVerifiedDate` must equal the oldest official source date (enforced); 90-day staleness
  warning; `pnpm content:links:check` covers every cited URL.
- **Owner**: Product owner · **Trigger**: 90-day re-read or any vendor announcement
- **Review date**: 2026-12-31 · **Target phase**: ongoing editorial maintenance
- **Status**: open (accepted, monitored)
- **Acceptance criteria for closure**: not closable while comparisons exist; downgrade only if
  first-hand testing becomes possible and is documented on the page.

### RISK-048 — Terms of Service say paid plans are billed annually; monthly prices are on sale

- **Category**: Legal / billing accuracy · **Severity**: P1
- **Impact**: `/terms/` §11 says "Paid plans are billed annually through Paddle". Production
  `plan_prices` has had active monthly prices for Solo, Pro and Agency since 2026-08-04, and
  `/pricing/` sells them. A monthly customer agrees to terms that describe a different interval.
- **Evidence**: read-only D1 query of `plan_prices` (environment `production`), 2026-10-15;
  `apps/web/src/pages/terms.astro` §11.
- **Current mitigation**: the pricing FAQ (2026-10-15) states the real behaviour (monthly or
  yearly, chosen at checkout). The Terms were not edited: they are a legal commitment that needs
  product-owner review.
- **Suggested wording for review**: "Paid plans are billed monthly or annually, as selected at
  checkout, through Paddle, acting as merchant of record."
- **Resolution (2026-10-15)**: §11 corrected to "billed monthly or annually, as selected at
  checkout", matching the owner-approved pricing matrix; no other commitment changed. See
  `docs/trust/TRUST_AND_LEGAL_CONFIGURATION.md`. Move to the archive once live in production.
- **Owner**: Product owner · **Status**: resolved — live in production 2026-10-15 (Worker 85bad027); move to the archive at the next risk review

### RISK-049 — Public GitHub repository versus the confidentiality policy

- **Category**: Confidentiality · **Severity**: P2
- **Impact**: GitHub reports `rmtlbandara/CrawlPact` as public (checked 2026-10-15), while
  `docs/governance/REPOSITORY_CONFIDENTIALITY_POLICY.md` treats the repository as confidential.
  Internal SEO playbooks, growth baselines and architecture are readable by anyone.
- **Evidence**: `gh repo view --json visibility` → `PUBLIC`; GitHub secret-scanning open alerts:
  none; `pnpm secrets:scan`: no known secret patterns (2026-10-15).
- **Current mitigation**: README now states the policy and the actual visibility instead of
  claiming the repository is private. Visibility was not changed — that affects access and
  collaboration and is the owner's decision.
- **Owner**: Product owner · **Status**: open (decision pending)

### RISK-050 — Registry dataset download and `Dataset` markup need a licensing decision

- **Category**: Authority / content rights · **Severity**: P3
- **Impact**: a versioned CSV/JSON of the crawler registry would be the most citable research
  asset (CP-13), but publishing it requires choosing a reuse licence for CrawlPact's registry
  compilation (`/terms/` §13 reserves it). No licence was assigned without authority, so no
  dataset or `Dataset` JSON-LD was published.
- **Owner**: Product owner · **Trigger**: licence decision · **Status**: open

### RISK-051 — CrawlPact's own AI crawler and content-use preferences are undeclared

- **Category**: Product credibility · **Severity**: P3
- **Impact**: crawlpact.com's robots.txt has no AI-crawler-specific groups and no Content-Signal
  line. That is a valid, honest state (CrawlPact's own audit reports it as unspecified, not as an
  error), but no recorded owner policy exists to declare. `/llms.txt` was published 2026-10-15
  (generated from the site's content collections; it grants or restricts nothing).
- **Owner**: Product owner · **Trigger**: a decision on training/search/AI-input preferences ·
  **Status**: open (deliberately unspecified)

### RISK-052 — CSP still allows inline scripts

- **Category**: Security hardening · **Severity**: P3
- **Impact**: `script-src` includes `'unsafe-inline'`, which removes most of CSP's protection
  against injected inline script. Moving to nonces or hashes touches Astro hydration, Google
  sign-in, Paddle checkout and consent-gated GA/Clarity on two origins, and needs cross-browser
  and integration testing that this release did not include.
- **Done 2026-10-15**: the one live CSP violation (zod's `Function("")` eval probe in the audit
  form island, reported on every page with the form) was removed at the source — the island no
  longer bundles zod — rather than by relaxing the policy.
- **Owner**: Engineering · **Status**: open (deferred hardening)

### RISK-053 — Ruleset 2026.10.1 changes Policy Health Scores for new scans

- **Category**: Product behaviour / monitoring · **Severity**: P3
- **Impact**: optional declarations no longer add score when present, and info-level robots.txt
  notes no longer reduce syntax score. A monitored domain's first scan under 2026.10.1 can score
  differently from its previous scan with no website change. Findings carry the ruleset version,
  and change attribution is unaffected (a ruleset change is never classified as a website
  change; RSL resources fetched from different URLs are no longer compared).
- **Mitigation**: behaviour is keyed to each scan's ruleset id
  (`packages/policy/src/ruleset.ts`); scans recorded under 2026.07.2 keep their original
  interpretation; rollback via `rollbackRulesetVersion` restores the old behaviour for new scans.
- **Verified 2026-10-18**: first post-release sweep rescanned one domain (95 → 99) with no
  website-change event or notification — attribution behaved as designed. Possible follow-up: a
  timeline note when a score moves only because the ruleset changed.
- **Owner**: Engineering · **Review date**: 2026-11-15 · **Status**: open (monitored)

### RISK-054 — Anonymous audit limit counted RUM beacons and other actions (fixed 2026-10-15)

- **Category**: Conversion / availability · **Severity**: P1
- **Impact**: `/api/audit` checked its per-IP daily limit (default 20) with `isRateLimited` and no
  scope, so it counted every `rate_limit` security event for the IP — including one per RUM beacon
  (`/api/rum`, scope `rum`), audit continuations, admin actions, CSV exports and logo uploads. A
  visitor who browsed about 20 pages was refused an audit ("daily limit reached") for 24 hours
  without having run one. Found during production verification on 2026-10-15: production showed
  no anonymous audits in the preceding two days while `rate_limit` events kept accruing.
- **Fix**: `NAMED_RATE_LIMIT_SCOPES` + `excludeScopes` (`lib/auth/rate-limit.ts`); the audit limiter
  now counts only its own events. Regression test in
  `audit-abuse-prevention.integration.test.ts` (fails without the fix). The limit itself is
  unchanged.
- **Owner**: Engineering · **Status**: resolved — live in production 2026-10-15 (Worker 35252c69), confirmed by a real audit

### RISK-055 — A 5xx robots.txt produced a "completed", scored audit (fixed 2026-10-15)

- **Category**: Product accuracy · **Severity**: P2
- **Impact**: `safeFetch` reports `ok` when a request completes, whatever the status. A robots.txt
  answering 5xx (unreachable under RFC 9309) was parsed as if it were robots.txt — an HTML error
  page — and the audit was saved as completed with a Policy Health Score. Found in production on
  2026-10-15: a self-audit of crawlpact.com (every request from the Worker to its own hostname
  gets Cloudflare 522) was recorded as "completed" and scored.
- **Fix**: a 5xx robots.txt is not parsed; the audit is `incomplete`, unscored, and every crawler
  shows `resource_unavailable` (`orchestrator.ts`, `run-audit.ts`). 4xx behaviour is unchanged.
  Regression test in `audit-report-signals.integration.test.ts` (fails without the fix).
- **Self-audit routing**: in the original configuration, same-zone global fetches went to the
  origin and returned 522 for the Worker-served apex. The Worker configuration now sets
  `global_fetch_strictly_public` so scans traverse the public routes and edge controls using
  the existing ADR-0005 scanner. The report explains unreachable robots.txt separately from
  404 and rate limiting. A previously stored 522 remains an incomplete historical observation.
- **Owner**: Engineering · **Status**: resolved — live in production 2026-10-15 (Worker bb01a0e0), confirmed by a real audit

### RISK-056 — Retained robots.txt snapshots are capped at 100,000 characters (found 2026-12-08)

- **Category**: Product accuracy · **Severity**: P3
- **Impact**: `persist-scan.ts` keeps at most 100,000 characters of a robots.txt body, while the
  parser accepts up to 512,000 bytes. A Scenario Lab run or Fix Pack started from a saved scan of a
  larger file cannot see the whole file.
- **Mitigation (shipped)**: `loadRetainedRobots` treats a snapshot at the cap, or marked truncated,
  as **unknown** — never as the policy — and asks the user to paste the full file. Fix Packs then
  cannot reach "Validated in simulation". Baseline verification uses the scan's full in-memory
  body, never the snapshot. Test: `policy-workflows.integration.test.ts` ("possibly truncated").
- **Owner**: Engineering · **Status**: open (mitigated). Raising the cap is a storage decision
  (D1 2 MB row limit) deferred until a real customer file needs it.

### RISK-057 — Anonymous Scenario Lab limit is per network and check-then-record (found 2026-12-08)

- **Category**: Abuse / capacity · **Severity**: P3
- **Impact**: the anonymous 3-runs-per-UTC-day limit counts `security_events` by hashed
  `CF-Connecting-IP`; concurrent requests from one network can each pass the check before any is
  recorded, and visitors sharing a NAT share one allowance. A request without the header is not
  limited (same as the anonymous audit limiter).
- **Mitigation**: the evaluation is offline, bounded (512,000-byte inputs, ≤ 50 tokens × 3 paths
  for anonymous runs, memoised evaluation ≈ 0.1 s worst case) and never fetches; only completed
  runs are recorded; the limit is runtime-configurable and the feature has a kill switch
  (`feature_scenario_lab_enabled`). Signed-in usage uses the atomic D1 ledger instead.
- **Owner**: Engineering · **Status**: open (accepted for launch).

### RISK-058 — Platform recipes rely on vendor documentation that does not state file precedence (found 2026-12-08)

- **Category**: Product accuracy · **Severity**: P3
- **Impact**: WordPress documents the `robots_txt` filter on its virtual robots.txt but not whether a
  physical file takes precedence; no Vercel page states how a static `robots.txt` is served
  relative to framework routes. A recipe could point a user at the wrong file.
- **Mitigation**: each recipe lists only what its cited source says (source title, URL, checked
  2026-12-08) and states the gap as a limitation; every recipe ends with "open /robots.txt and run
  Verify live". Re-check sources by 2027-03-31.
- **Owner**: Product · **Status**: open.

### RISK-063 — Registry-only baseline outcome and the scheduled regression notification are not yet production-verified (found 2026-12-14; narrowed 2026-12-14)

- **Category**: Release verification · **Severity**: P3
- **Production-verified on 2026-12-14** (`docs/baseline/2026-12-08-policy-workflows/PRODUCTION_RELEASE_EVIDENCE.md`):
  - `website_regression` (final acceptance, Free QA account);
  - `ruleset_only_change` and `mixed_change`, using the genuine ruleset 2026.12.2 publication
    (#280, Worker `0c570dea`). The baselines were approved under 2026.12.1 against the CrawlPact-owned
    fixture's `ruleset-fallback` variant and matched before the deploy; after the deploy the
    Agency QA account read `ruleset_only_change` (cause `ruleset`, 1 cell, 0 website mismatches) and
    the Pro QA account, with the fixture's `ruleset-fallback-regression` variant, read
    `mixed_change` (causes `website` + `ruleset`; GPTBot the only website mismatch). Registry
    unchanged throughout; 0 notifications (manual Verify never notifies).
- **Still open:**
  - **Scheduled regression notification and de-duplication** — in progress in the owner's account
    (domain `de1936d0…`): sweeps 2026-12-22 and 2026-12-29, recovery about 2027-01-05, result
    written on 2027-01-06. The fixture Worker switches itself: it selects the variant on each
    request from its bundled `apps/e2e-fixture/robots-schedule.json` (#283). There is no cron and
    no deploy; it fails safe to `standard`, and a scheduled window (2026-12-15 04:00–04:15Z) and a
    bounded override's expiry were both observed live with no deploy. The dated T3 tasks only record evidence. (The earlier GitHub Actions
    reconciler, #279, never fired a scheduled run and is now a read-only monitor.)
  - **Registry-only** — needs a genuine registry release; prepared procedure and rollback in
    `docs/registry/REGISTRY_RELEASE_CANDIDATE_2026_12.md` (draft PRs hold the caveat and pages). The 2026-12-14 source re-verification
    (`docs/registry/REGISTRY_REVERIFICATION_2026-12-14.md`) found one warranted: add DuckAssistBot
    (and Google-Agent once its robots caveat ships). It is held until the scheduled tests above
    finish, because a new registry version would change their expected outcomes. Then: owner
    registry-release approval (passkey step-up) → publish → Verify on a fixture baseline approved
    under 2026.09.1 → expect `registry_only_change`.
  - **Mixed via the scheduled path** (notification for a mixed change) remains integration-verified
    only; the manual Verify above proves the attribution, not the notification. The current
    schedule cannot produce it: replaying the two production baselines (exact stored
    expectations) under 2026.12.2 changes 0 cells for both `standard` and `baseline-regression`
    (`e2e-fixture-variants.test.ts`, "scheduled acceptance baselines…"), so the sweeps stay
    `website_regression` and recovery stays `match`. **Acceptance procedure** for the next genuine
    registry or ruleset release: keep a weekly-monitored fixture domain whose baseline predates the
    release, schedule a `baseline-regression` window over its first post-release sweep (reviewed
    PR to `robots-schedule.json`), and expect one scheduled `mixed_change` with exactly one
    `baseline_verification` notification. Never publish a release only to run this.
- **Owner**: Engineering · **Status**: monitoring — scheduled-notification result due 2027-01-06; registry-only after the held registry release.

### RISK-065 — Ruleset 2026.12.2 changes scores and crawler results for new scans (found 2026-12-14)

- **Category**: Product behaviour / monitoring · **Severity**: P3
- **Impact**: since 2026-12-14T09:26Z (migration 0050 applied, Worker `0c570dea`), new scans use ruleset 2026.12.2
  (`docs/registry/RULESET_2026_12_2_RELEASE.md`). A site with a 4xx robots.txt is scored on an
  empty policy instead of the error page, a 429 robots.txt becomes incomplete, a site without
  `/sitemap.xml` gains about 3 points, and Applebot's result changes on any file that names
  Googlebot but not Applebot. A monitored domain's first scan under 2026.12.2 can therefore score
  differently from its previous scan with no website change, and a policy baseline can report a
  ruleset-only change.
- **Mitigation**: behaviour is keyed to each scan's ruleset id (`packages/policy/src/ruleset.ts`);
  scans recorded under 2026.07.2, 2026.10.1 and 2026.12.1 replay unchanged (pinned by
  `ruleset.test.ts` and a differential probe against origin/main before merge). Findings and
  reports name their ruleset version; rollback via `rollbackRulesetVersion` to `rules_2026_12_1`
  restores the old behaviour for new scans. Roll the ruleset back **before** any Worker rollback.
- **Notifications**: a ruleset-only difference does not trigger a policy-change notification:
  change attribution (`lib/change-attribution.ts`) compares resource content hashes and registry
  identity, so the same robots.txt under a new ruleset is `no_change`. The scan-history diff row
  (`scan_diffs`) is still written when crawler results differ and is labelled `website_drift`,
  because `computeScanDrift` knows only registry drift. **Customer-facing impact: none today.**
  Re-checked 2026-12-14: nothing in `apps/` or `packages/` reads `scan_diffs` back (it is written by
  `lib/monitoring.ts` only; no page, API, export or notification uses it). The customer-visible
  timeline and notifications come from change attribution, which is correct here. Policy
  evaluation is unaffected. Fix the label if `scan_diffs` is ever surfaced.
- **Used for RISK-063**: this genuine ruleset publication verified the ruleset-only and mixed
  baseline outcomes in production on 2026-12-14 (PRODUCTION_RELEASE_EVIDENCE.md, "Final
  execution — 2026-12-14").
- **Owner**: Engineering · **Review date**: 2027-01-15 · **Status**: monitoring (deployed 2026-12-14).

### RISK-066 — Failed-query errors printed bound parameters, including a session token (found 2026-12-15)

- **Category**: Security / data minimisation · **Severity**: P2
- **What happened**: Drizzle's `DrizzleQueryError` message is `Failed query: <sql>\nparams: <values>`.
  When a query fails, the message reaches Workers Logs. It is also stored in error columns that
  save `error.message`, such as `webhook_events.error`. `sessions.id` is the session cookie value
  itself, so a failed session lookup printed a live bearer token.
- **Evidence (read-only, 2026-12-15)**:
  - Production Workers Logs: 57 events with `params:`, all between 2026-12-10T05:44Z and
    23:14Z. These are the D1 read-limit failures of RISK-062 (archived).
  - They cover seven tables: `plans`, `plan_prices`, `runtime_configuration`,
    `registry_versions`, `research_publications` and `sessions` (4 events).
  - The `sessions` events hold exactly one distinct token. It belongs to one non-owner account,
    and that session is still unrevoked (expires 2027-01-09).
  - `webhook_events.error` has 3 rows with `params:`, all from 2026-07-28. They contain only
    internal row ids and Paddle entity ids that the same rows already store: no tokens, e-mail
    addresses or payment data.
  - `scheduled_job_runs.error_summary`, `subscriptions.sync_error` and
    `incident_updates.message` have none.
  - Workers Logs are visible only to members of the Cloudflare account, and the entries age out
    with the platform's log retention.
- **Fix**: `patches/drizzle-orm@0.45.2.patch` changes the message to
  `params: [<n> redacted]`. It also makes `.params` non-enumerable, so it does not serialise. This
  one change covers every log and persistence path, and the original driver error stays on
  `.cause`. The regression test is `packages/database/src/client.test.ts`.
- **Residual**:
  - Revoking the one exposed session would sign that user out. That is an owner decision; this
    closure does not modify customer accounts.
  - Hardening option: store a hash of the session token as `sessions.id`, so a database read or
    query log can never yield a usable token. This needs a forward migration and a session
    re-issue, so it is not done here.
- **Owner**: Engineering · **Review date**: 2027-01-15 · **Status**: fix in review; the residual is
  open until the owner decides on the session.

### RISK-067 — One secret protects sessions, webhook addresses and recipient links (found 2026-12-26)

- **Category**: Security / operations · **Severity**: P3
- **What it is**: webhook addresses, webhook signing secrets and report-recipient links use keys
  derived from `SESSION_SIGNING_SECRET`, each with its own purpose string
  (`apps/web/src/lib/secret-token.ts`). Rotating that secret signs everyone out, as before. It now
  also makes saved webhook addresses unreadable and changes every webhook secret and recipient link.
- **Mitigation**: before a planned rotation, set `feature_webhooks_enabled` to `false` and ask
  customers with webhooks to save the address again.
- **Possible fix**: a second secret with a key version. Not done, because it adds a secret to every
  environment for an event that has not been needed.
- **Owner**: Engineering · **Review date**: 2027-03-31 · **Status**: accepted.

### RISK-068 — Growth release: what is not proven (found 2026-12-26)

- **Category**: Product · **Severity**: P3
- Direct Search Console and Bing connections are not offered. Bing's AI performance export was not
  seen from a live account, so its columns are matched by name and the customer confirms the mapping.
- The assistant server (`crawlpact mcp`) is tested at protocol level, including hostile page text and
  an ended token (`packages/guard/src/guard.test.ts`, `apps/web/tests/e2e/growth-tools.spec.ts`). It
  has not been run inside Claude Code or Codex.
- Webhook messages for Slack, Discord and Teams follow the providers' published formats. Delivery to
  a real workspace needs one that the company owns.
- The paid plans passed on Preview only. In production they need a temporary grant from a Super Admin
  with a passkey. Until then, public text must not say that they were tested in production.
- The change guard passed ten local cases with the live download. It has not run in a hosted pull
  request, and not from a fork.
- An email whose outcome is unknown is never sent twice, so a recipient can miss one report. The
  report is still in the app.
- A widget has a fixed height. A site that makes the frame smaller gets a scroll bar inside it.
- `scripts/verify-bindings.ts` checks vars, secrets, D1 and KV after a deployment. It does not check
  the R2 and email bindings, so the release evidence records those by hand.
- **Owner**: Product · **Review date**: 2027-01-31 · **Status**: open.

### RISK-069 — One database does not hold the largest target cohort for 36 months (found 2026-12-26)

- **Category**: Capacity · **Severity**: P2
- **What it is**: with the history archive on, 1,750 buyers in the target plan mix pass the 8 GB
  planning limit between months 12 and 24, and heavier cohorts pass it sooner
  (`docs/operations/SCAN_CAPACITY_BUDGET.md` section 7). One D1 database is limited to 10 GB. When
  it is full, writes fail for every customer.
- **Mitigation**: size alerts at 4 GB and 5 GB, the tested archive, and compressed assessments and
  imports. Together they hold 1,000 target-mix buyers at typical use for 36 months.
- **Still needed for larger cohorts**: archive more tables, then split accounts across databases.
  Neither is built. The runbook says when to start.
- **Owner**: Engineering · **Review date**: 2027-01-31, and when the 4 GB alert opens · **Status**: open.

## How to update this document

Add a new risk here the moment it's found, using the next sequential `RISK-NNN` ID. Move a risk to
`docs/risks/RISK_ARCHIVE.md` the moment it's resolved/superseded/no-longer-applicable — do not
leave a resolved risk here marked "Resolved" in place; move it. Every risk here must link to real
evidence, not a restated claim.
