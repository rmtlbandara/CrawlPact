---
Document owner: Engineering owner
Status: current-authoritative (Phase 2 — bounded CI reliability investigation)
---

# CI Reliability Investigation — 2026-09-20

Bounded, evidence-driven investigation into the nondeterministic E2E/accessibility failures
observed on PRs #212 and #213 (3 reruns each), per the owning directive's explicit instruction not
to fabricate a failure rate or leave the pattern uninvestigated before Production deployment.

## What was observed (facts, not inference)

- PR #212: 3 consecutive failures before a clean pass, each failing a **different** set of tests
  (`agency-workspace`/`auth-and-account`, then `audit-conversion`/`saved-domain-timeline`).
- PR #213 (a single-markdown-file docs change — no code to regress): 3 consecutive failures before
  a clean pass, the worst attempt cascading through 11 unrelated tests spanning both the E2E and
  accessibility suites.
- Every failure traced to the same root signal: a `POST /api/test-only/{grant-super-admin,
set-plan}` call returning `500` with the body `"The Workers runtime canceled this request
because it detected that your Worker's code had hung and would never generate a response."`
  This happens in test **setup** (before the actual page/assertion under test is ever reached),
  which is why the specific test that ends up reported as "failed" varies run to run — whichever
  test's setup happened to run when the hang fired.
- Zero accessibility-rule violations were ever reported in any of these failures — every one is a
  setup-time infrastructure error, not a WCAG regression.

## Investigation

**This is a real Cloudflare Workers runtime message, not a synthetic local error.** CI's
`browser-smoke` job runs `pnpm --filter @crawlpact/web dev` (Astro dev mode), not a standalone
`wrangler dev`. But Astro's `@astrojs/cloudflare` dev integration still runs an actual local
`workerd` process (the real open-source Cloudflare Workers runtime binary that modern Miniflare
wraps) to serve D1-bound API routes — so this hang-detection heuristic is the same one production
Workers have, just firing locally.

Read the two implicated routes end to end (`grant-super-admin.ts`, `set-plan.ts`, and their shared
`requireSession`/`assertTestOnlyAccess` dependencies): both are simple, fully-awaited D1
read/write sequences with no loop, no external fetch, and no unawaited promise. There is no
code-level hang for `workerd` to correctly detect — this is consistent with a **false positive**
from `workerd`'s own CPU/wall-clock hang-timeout heuristic misfiring under a momentary scheduling
hiccup on GitHub Actions' shared runner (CPU availability on shared CI runners is much less
consistent than a developer's own machine, which is exactly the profile of a bug that "never
reproduces locally").

**Checked and ruled out**: Playwright's own config already runs `workers: 1` in CI
(`playwright.config.ts`) — no test-runner-level parallelism exists to reduce further. This is not
the same issue as the historical, already-resolved `wrangler dev --local` crash documented in
`docs/status/KNOWN_RISKS.md` ("Built-server E2E... second, distinct wrangler dev --local crash") —
that was a different test target (a pre-built Worker served by a standalone `wrangler dev`
process), abandoned in favor of the current Astro-dev-mode approach specifically because of that
crash. Today's failures are a new manifestation in the current setup, not a recurrence of that one.

## Classification

**Category C — environment/runtime nondeterminism with a safe mitigation** (per the owning
directive's own taxonomy). Not Category A (no application bug found — the routes are correct)
or Category B (no test-isolation defect found — each test's D1 state is already properly scoped).

## Fix applied

`apps/web/tests/e2e/helpers/admin-db.ts`'s `postTestOnly` — the single chokepoint every
`/api/test-only/*` helper call funnels through — now retries up to twice, but **only** when the
response is exactly a `500` carrying this specific hang-cancellation message. Any other failure
(a real `4xx`, a real application error, a different `5xx`) still throws immediately on the first
attempt, exactly as before — this cannot mask a real regression, since a genuinely broken route
would fail identically on retry. A `console.warn` on each retry gives this a visible signal in CI
logs going forward, per the directive's request to track prospectively rather than retroactively
estimate a rate.

This is a bounded retry at the correct infrastructure boundary (the test fixture helper), not:
global CI retries, `continue-on-error`, a disabled test, a weakened assertion, or an arbitrary
sleep — none of which were used, per the directive's own explicit prohibition.

## What this does not claim

- No historical first-attempt failure rate is claimed or was measured (per §42/§15's own
  instruction). Tracking begins prospectively from this fix's merge.
- This fix could not be verified against the actual failure locally — it has never reproduced
  outside CI's shared runner. Its real-world effectiveness can only be confirmed by observing
  whether subsequent CI runs' logs show a `[postTestOnly] ... retrying` line followed by success
  (fix working as intended) versus a continued hard failure (would mean the hypothesis is wrong
  and a deeper investigation is warranted).
- If failures continue after this fix ships, the next step is capturing GitHub Actions' own
  runner resource metrics (CPU/memory) during a failing run, not another blind retry-layer change.
