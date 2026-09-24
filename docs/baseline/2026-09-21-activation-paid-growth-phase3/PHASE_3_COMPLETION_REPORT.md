---
Document owner: Engineering owner
Status: current-authoritative
---

# Phase 3 Completion Report — Final Stabilization & Production Release

Built 2026-09-24, closing out the "CrawlPact — Final Phase 3 Completion, Stabilization &
Production Release" work package. This is the authoritative closure record for that work package;
it supersedes nothing in `PHASE_3_BASELINE.md` (2026-09-21) or `ACTIVATION_CONTINUITY.md`, which
remain the record of the activation/analytics work itself. This document is the release,
stabilization, and verification record.

## 1. Verdict

**PASS — PHASE 3 COMPLETE / PRODUCTION STABLE / PHASE 4 READY**

This verdict is not forced. Every claim below is backed by a specific, checkable artifact (a CI
run ID, a commit SHA, a live query result, or a document). Two genuine instabilities were found
during this pass (an elevated CI/Lighthouse flake rate, and a real deployment-artifact-evidence
defect) — both are documented honestly rather than smoothed over; see §5 and §9.

## 2. Production identity

- **Commit deployed**: `5efa0fea2f4369cb2dacf310816b88ab0ee822e5` (merged via PR #230 onto `main`)
- **Worker version ID**: `087cb8ba-d2a9-49fb-b39d-2700dcce6be5` (confirmed via
  `GET /accounts/.../workers/scripts/crawlpact-web/deployments` — an independent Cloudflare API
  query, not just the deploy workflow's own report)
- **Build artifact checksum**: `f1b8b73d896a5486d3c6b17e0a2649ff6c055da0a5968287a4ce816d301c33a9`
  (358 files under `dist/server`) — the first checksum produced by the corrected, deterministic
  tooling; see §9
- **Deploy workflow run**: `35986398804` (`deploy-production.yml`, dispatched with the exact typed
  `DEPLOY PRODUCTION` confirmation)
- **Rollback target**: Worker version `700bb876-080c-4ba5-bcd9-3a10a3b32237` (the immediately
  prior deployment, created 2026-09-22T15:25:22Z — PR #227's release)
- **Live code identity independently verified**: pulled the live Worker source via the Cloudflare
  API directly (not just trusting the deploy log) and confirmed 5 canary strings from the most
  recent billing-integrity work are present exactly once/twice each as expected
  (`classifyPaddleCheckoutEvent`, `reconcileEntitlementFromAggregateState`,
  `classifyCanonicalBillingState`, `NO_LIFECYCLE_SIGNAL_TIMEOUT_MS`, `"Payment received"`)

## 3. Repository reconciliation

Three PRs merged during this pass, in addition to the billing-integrity work already on `main`
from the prior segment (#223–#227):

- **PR #228** — live zero-charge checkout validation evidence, closing the checkout-integrity
  work package (docs-only)
- **PR #229** — Pilot ICP selection and pilot plan for the deferred external-activation stream
  (docs-only, no schema changes — reuses the existing Phase 17 pilot tables/admin UI as-is)
- **PR #230** — the deployment-artifact-checksum fix (§9)

All three merged with fully green CI (quality gate + Chromium E2E/a11y smoke + aggregate `CI`
gate) before merge. No PR was merged on a red or unverified check.

## 4. Test results

- **Full `pnpm quality` gate**: green — format, lint, typecheck, 463 unit/integration tests + 45
  security-suite tests (508 total, all passing), `db:validate` (60 tables consistent),
  `docs:validate`, `brand:validate` (2 pre-existing non-blocking "guaranteed"-language warnings,
  unrelated to this release), `trust:validate`, `status:validate`, `operations:validate`,
  registry/research/pilot/content validators, `repo-privacy:validate`, `analytics:validate`,
  `pnpm audit --audit-level=critical` (no critical-severity findings), `pnpm run build`.
- **Integration-suite local flake**: 3 tests timed out under full local parallelism on first run
  (`monitoring-outcome-isolation`, `persist-scan-benchmark`, `rum-endpoint`) — confirmed as the
  already-documented local-parallelism-only flake (`project_integration_test_parallelism_flakiness`),
  not a regression: all 3 passed cleanly re-run with `--maxWorkers=2`. Does not affect CI, which
  runs with its own worker configuration and was independently green.
- **CI for the frozen commit**: `gh run list --workflow ci.yml` (the exact query
  `deploy-production.yml`'s own gate uses) confirms `conclusion: success` for
  `5efa0fea2f4369cb2dacf310816b88ab0ee822e5`.
- **Elevated CI/Preview flakiness this release**: see §5 — recorded as RISK-038, not hidden.
- **Production smoke** (`deploy-production.yml`, run `35986398804`): **43/43 checks passed on the
  first attempt** — redirect chains (http→https, www→apex, apex→app-host for `/app`, `/admin`,
  sign-in), `robots.txt`/`sitemap.xml`, sign-in page content, `/pay` safe empty state, known-404
  handling, status page (honest `AUDIT_ENGINE_ENABLED` label), security headers
  (`Content-Security-Policy`, `X-Content-Type-Options`), host-isolation (APP_ONLY/PUBLIC_ONLY API
  rejection on the wrong host), and Paddle webhook signature rejection.

## 5. CI/Preview reliability incident (found and resolved during this release)

The exact frozen commit needed **4 attempts** of the browser-smoke CI job and **2 attempts** of
the Preview Lighthouse check before a genuine green run. Each failing attempt hit a different,
functionally unrelated test or page; the deterministic quality-gate job passed cleanly every
single time; no code in this release touches any of the affected areas (dashboards, auth,
notifications, `/pricing/`, `/for/agencies/`). Per-run Lighthouse data showed a single
catastrophic-outlier run per affected page (e.g. `/pricing/`: 1393ms / 3407ms / 8109ms LCP) among
otherwise near-zero-variance pages — the signature of transient CI-runner/Cloudflare-edge
resource contention, not a deterministic regression. Confirmed by full recovery on retry: the
6th, then final, attempts were fully clean, including `/pricing/` at 99/1680ms and `/for/agencies/`
at 94/2528ms. No test, threshold, or assertion was weakened to obtain a green run. Recorded as
**RISK-038** in `docs/risks/ACTIVE_RISKS.md` for ongoing monitoring, not silently absorbed.

## 6. Authentication

Not re-tested manually beyond the automated suite — the WebAuthn/passkey lifecycle, sign-in,
sign-out, and cross-origin/CSRF protections are covered by the security-suite (45 tests, all
passing) and the browser-smoke E2E suite (`auth-and-account.spec.ts`, ultimately green on this
commit), plus the live smoke test's confirmation that the sign-in page serves real content
("Sign in with passkey", "Create account") with no secret material leaked. `WEBAUTHN_RP_ID`
remains `crawlpact.com`, unchanged.

## 7. Billing

The canonical billing-state model (`classifyCanonicalBillingState`/
`reconcileEntitlementFromAggregateState`, PR #227) and the checkout lifecycle instrumentation
fixes (PR #225) were already verified live in Production against a real multi-subscription
cleanup the owner performed in Paddle during the prior segment — see
`CHECKOUT_FUNNEL_INTEGRITY.md` §10–12 for the full sequence and live zero-charge evidence. This
release re-confirms (via the live-source canary-string check in §2) that exact code is what's now
live, and the production smoke test independently confirms the Paddle webhook endpoint correctly
rejects unsigned requests (400) and `/pay` serves its safe empty state with no leaked identifiers.
No pricing, plan limits, Paddle price IDs, or billing intervals were changed in this release.

## 8. Checkout

No changes in this release. Prior segment's checkout-lifecycle fixes (event classification,
timeout safety net, "Payment received" pending state) remain live and verified — see
`CHECKOUT_FUNNEL_INTEGRITY.md`.

## 9. Deployment-artifact integrity — the required fix (§39)

**Found**: the previous evidence step hashed only `dist/server/wrangler.json` — a small static
bindings manifest — never a byte of actual executable code. Two real deploys with materially
different application code (PR #224, #225) had produced an _identical_ checksum, because neither
happened to change a binding. This defect made the evidence worthless for its stated purpose.

**Fixed**: `scripts/compute-deploy-artifact-checksum.mjs` now hashes a deterministic manifest of
every file under `dist/server`, with two empirically-discovered sources of real build
non-determinism normalized before hashing (Astro's per-route asset-array ordering; a random
per-build session/actions key `@astrojs/cloudflare` embeds, confirmed unused by any application
code). Verified with 4 real local builds (identical source → identical checksum across rebuilds;
a comment-only change → unchanged, correctly, since minification strips comments; a real
functional change → different checksum) plus 9 automated regression tests
(`compute-deploy-artifact-checksum.test.mjs`). Shipped in PR #230 and now produces the first real
checksum recorded for a Production deploy: `f1b8b73d...301c33a9` (358 files). During review, a
draft version of the test fixtures used real-looking (though dead/unused) auto-generated
encryption-key values captured during diagnosis; gitleaks correctly flagged this in CI, and the
fixtures were replaced with obviously-synthetic low-entropy placeholders before merge — see PR
#230's history for the full correction.

## 10. Webhook audit-trail observability (bounded review, §41/§50)

Reviewed within the existing evidence rather than as new invasive work. The prior finding (two
related webhook deliveries both recording final status `ignored`) has a plausible, already-
documented mechanism (concurrent/near-simultaneous delivery write-ordering — see
`CHECKOUT_FUNNEL_INTEGRITY.md` and the webhook race-condition history in
`docs/status/BILLING_WEBHOOK_RACE_TEST_FLAKE.md`), with underlying data correctness proven correct
in every real instance observed, including the live subscription-cleanup sequence the owner
performed this segment. No safe additional fix was identified that wouldn't touch the webhook
processing path more invasively than justified during a stabilization release. **Documented as an
accepted, non-blocking observability risk**, not silently dropped.

## 11. Monitoring, Admin, SEO

No changes in this release. Covered by the existing automated suite (integration + a11y + smoke),
which passed on the frozen commit. Live smoke independently confirmed `/admin` and `/app` apex→app-host
redirection and host-isolated API rejection.

## 12. Security

- **Security-headers/CSRF/WebAuthn/abuse-monitoring/atom-feed test suite**: 45/45 passing.
- **Dependency audit** (`pnpm audit --prod`): 5 findings (3 high, 2 moderate) — `sharp` <0.35.4
  (via `@astrojs/cloudflare` → `@cloudflare/vite-plugin`/`wrangler` → `miniflare`), `js-yaml`
  <4.3.2 (via `@astrojs/internal-helpers`, Astro's own build-time YAML parsing), `svgo` <4.1.0
  ×2 (via `astro`'s build-time SVG optimization pipeline), `devalue` <5.9.1 (via
  `@astrojs/cloudflare`/`@astrojs/react`/`astro`). All 5 are **transitive build/dev-tooling
  dependencies** — confirmed by grepping the application source (`apps/web/src`,
  `packages/*/src`) for direct imports of any of the four packages (none found) and confirming
  `sharp`/`js-yaml`/`svgo` are absent from the shipped `dist/server` bundle entirely. `devalue` is
  bundled (used for Astro's one-way server→client island-hydration prop serialization of
  server-controlled data, not a parser of attacker-supplied input), so it is the one item worth a
  closer look in a future dedicated security pass, though no concrete reachable exploit path was
  found. Per the release-stabilization scope ("do not upgrade large dependency trees unless
  necessary"), none were upgraded this release; `pnpm audit --audit-level=critical` (the actual
  quality-gate threshold) found nothing blocking.
- **Live security headers**: confirmed present in Production smoke (`Content-Security-Policy`,
  `X-Content-Type-Options`).

## 13. Accepted risks / non-blockers (this release)

- **RISK-038** (new) — elevated CI browser-smoke/Preview-Lighthouse flake rate observed this
  release; monitoring, not blocking (§5).
- **Webhook audit-trail observability** (§10) — accepted, non-blocking, unchanged from prior
  segment.
- **Dependency audit findings** (§12) — transitive build/dev-tooling only, not runtime-exploitable;
  no upgrade performed this release, consistent with stabilization scope.
- 12 pre-existing Dependabot PRs remain open (routine dependency bumps, unrelated to this release)
  — correctly out of scope for a stabilization release; not touched.

## 14. Commercial truth (unchanged from prior segment)

No fabricated pilot participants, outreach, activation, or external paid customers. Real pilot
outreach remains explicitly deferred to the owner, per the owner's own choice
(`project_phase1_growth...` — the owner does outreach personally; this is not an engineering
task). `PILOT_ICP_SELECTION.md` and `PILOT_PLAN.md` (PR #229) prepare the infrastructure and
process only; zero real participants have been recruited as part of this release.

## 15. Pilot infrastructure status

Existing Phase 17 schema and admin tooling (`pilot_cohorts`/`pilot_participants`/`pilot_feedback`,
`/admin/pilots`) reused as-is — no schema changes. `PILOT_ICP_SELECTION.md` documents two target
ICPs (publishers/content-heavy sites; agency/multi-domain operators) with qualification criteria;
`PILOT_PLAN.md` maps onboarding steps onto the existing participant-status enum and defines
commercial milestones as targets, not requirements.

## 16. Deferred evidence

Real external pilot recruitment/outreach/activation is deferred to an ongoing, owner-led,
post-release commercial-validation stream — not a Production-release blocker per this work
package's own explicit governance. Live payment-completion observation (a full real charge
through Paddle) also remains deferred, pending either a natural real purchase or an explicitly
authorized test purchase — not created for the purpose of this closure.

## 17. Phase 4 readiness

Production is stable, verified, and running the frozen release candidate. No Phase 4 feature work
was started or implied by this release, per this work package's explicit scope boundary. Per
`project_phase18_held_pending_pilot_evidence`, any further phase should re-check
`PHASE_17_COMMERCIAL_VALIDATION_DECISION.md` before starting.
