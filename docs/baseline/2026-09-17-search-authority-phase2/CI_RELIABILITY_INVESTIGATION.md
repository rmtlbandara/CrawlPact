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

## Direct confirmation the fix works for its target (PR #214's own CI run)

The fix's own first CI run gave immediate, real evidence rather than a hypothetical: the log
recorded `[postTestOnly] /api/test-only/set-plan hit a transient workerd hang, retrying (attempt
1/2)` twice, and **both retries succeeded** — neither of those two calls' tests appears anywhere
in that run's failure list. That is the fix working exactly as designed, on the first attempt it
had the chance to.

**That same run still failed**, on three tests unrelated to `/api/test-only/*` entirely: a
`Pricing page` UI-state assertion that didn't update within 5s, a `POST /api/auth/register/finish`
that took over 60s, and one more `notifications-monitoring-reliability` a11y test whose page
navigation timed out waiting for page text (not an API 500 this time — a slow render). None of
these were the hang-cancellation signature this fix targets. Rerunning (not a code regression —
none of these assertions or the code they exercise changed) is the correct response, and this
confirms the honest scope of what was fixed: **this specific fixture-hang manifestation is
addressed; a broader pattern of generic slowness on today's CI runner is not**, and adding retries
around every timeout-prone assertion across the suite would be exactly the "weakening assertions
to hide instability" anti-pattern this investigation was told not to do. The next step, if this
persists across multiple days rather than being specific to today's runner load, is GitHub
Actions' own runner resource metrics during a failing run — not another retry-layer patch.

## What this does not claim

- No historical first-attempt failure rate is claimed or was measured (per §42/§15's own
  instruction). Tracking begins prospectively from this fix's merge; the one data point above
  (2/2 retries succeeded) is encouraging but is not a rate.
- This fix could not be verified against the actual failure locally — it has never reproduced
  outside CI's shared runner.
- This fix narrows one specific, well-evidenced manifestation. It does not claim to have resolved
  all CI flakiness — the same CI run that proved it working also failed on unrelated, generic
  timeouts, which is direct evidence the underlying environmental pressure is broader than the one
  endpoint this PR touches.

## Further observations — 2026-09-20/21 (no failure rate claimed)

Two more green runs each passed only after Playwright's own in-run retry flagged tests as flaky
(the job itself succeeded both times; nothing was blindly rerun):

- PR #216 CI: `notifications-monitoring-reliability.spec.ts` Journey H (60 s timeout inside
  `ensureRealPage`) and `pricing.spec.ts` (5 s `toContainText` timeout on the Yearly/Monthly toggle).
- `main` CI on `7dac8cd`: `saved-domain-timeline.spec.ts` ×2 (`page.waitForResponse` 60 s timeout) —
  again a spec that performs a real scan of `e2e-fixture.crawlpact.com`, consistent with (but not
  proof of) the network-latency hypothesis above.

Neither set touches code changed in those PRs. The pricing one is a different signature (a short
assertion timeout, plausibly a hydration race) and is the most worth a look if it recurs.
Local runs additionally showed the known Miniflare `fetch failed` / `EADDRNOTAVAIL` flake when the
integration suite runs at full parallelism; `--maxWorkers=2` cleared it (58/58 files, 409/409).

## Escalation — 2026-09-21, PR #219 (docs-only)

Two consecutive full attempts of the browser job failed on a **docs-only** PR (zero application
code changed, so a product regression is impossible by construction):

- Attempt 1: 1 hard failure (`agency-workspace.spec.ts`) + 2 flaky (`audit-conversion.spec.ts`,
  `saved-domain-timeline.spec.ts`).
- Attempt 2 (full rerun): 3 hard failures + 3 flaky, all six in `audit-conversion.spec.ts` and
  `saved-domain-timeline.spec.ts` — the two specs already named in this document as performing a
  real network scan of `e2e-fixture.crawlpact.com`. Every failure is a generic timeout
  (`page.waitForResponse`/`waitForURL` 60s/90s, or a 10s visibility assertion) — no new error
  shape, no application-level failure.

This is the strongest single data point yet for the network-latency-to-fixture-domain hypothesis
recorded earlier in this document, and it now recurs badly enough to need two full reruns to pass
a change with no code in it at all. Still not fixed here — flagging with the strongest evidence to
date rather than patching speculatively (a longer timeout would hide instability, not fix it).
Worth the owner's direct attention: either the fixture domain's real-world latency/reliability, or
the CI runner's network path to it, independent of any Phase 2 content.

## Bounded investigation — 2026-09-21/22, PR #223 (first PR to be blocked by it after real code changes)

PR #223 (activation continuity) failed the browser job twice. Attempt 1: 4 failed (the two Phase 5
`audit-conversion` journeys on `register/finish`; three `saved-domain-timeline` tests on
`waitForURL("**/sign-in?continuation=*")`), 2 flaky. Attempt 2: 1 failed (the same `replaying a
continuation link` journey) and 4 flaky, including unrelated auth specs (account deletion,
recovery-code sign-in, "saves a domain and triggers a real manual scan"). The job ran 15 minutes
against a typical 10. Before treating it as environmental I checked what could distinguish it from a
regression: the failing steps are the passkey sign-up and the post-CTA navigation, not the pages the
PR changed; the PR's two new journeys (same CTA → sign-in hop) passed; the same specs also failed on
the docs-only PRs #219 and #222; and all of them pass locally in a real browser.

One structural observation, not yet a finding: the two failing Phase 5 journeys have a **60 s
budget that must cover a real scan of an external domain (allowed up to 45 s) and then a passkey
sign-up**, so a slow scan leaves too little time and the timeout lands on whichever step is running —
which would explain why the reported step varies between runs and specs. **Unproven.** A probe of the
fixture from a developer machine shows it answering in 0.17–0.5 s per request, so the fixture is not
slow _there_; whether the CI runner's path to it is slow is exactly what nothing recorded.

Bounded action taken: `runAnonymousAudit` (used by every conversion journey) now logs
`[fixture-latency] anonymous audit … → report: N ms` on every run, pass or fail. It asserts nothing
and changes no timeout. The next failure — or a run of passes — will show whether scan latency
correlates with the failures. Deliberately not done: raising timeouts (that would hide the
instability without establishing its cause) or adding retries.

### Update, same PR — a second, distinct instability, measured and narrowly mitigated

The rerun after the first fix showed the _browser_ job passing (11 min) while the **quality job
failed twice** on code that had passed it before: 46, then 40, of 58 integration files failed with
`Hook timed out in 10000ms` followed by `dispose is not a function` (fallout: the harness never
finished starting, so `dispose` was never assigned). **Zero assertion errors** in either run; unit
70/70 both times. This is not the fixture-scan instability above; it is the D1 test harness's
`beforeAll` (Miniflare + every migration) exceeding vitest's default 10 s hook limit.

Measured: `createD1TestHarness()` takes **~2.2 s** on an idle developer machine (three samples: 2347,
2176, 2176 ms; 44 migrations). For CI to exceed 10 s, start-up had to be at least ~4.5× slower — a
heavily contended runner (up to 46 files starting Miniflare concurrently), consistent with the
browser job running 15 min against a typical 10 on the same day. Also measured on the _passing_
browser run of this PR: the anonymous audit of the fixture took **2.1–3.8 s** (5 samples), so the
fixture scan is not slow on a healthy run; whether it is on a failing one is still unrecorded.

Mitigation (deliberately narrow): `hookTimeout: 60_000` for the `integration` and `security` vitest
projects only. It bounds setup/teardown hooks and asserts nothing; `testTimeout`, retries and every
assertion are untouched, so it cannot hide a product regression, and a genuinely hung harness still
fails (after 60 s). Not done: reducing parallelism in CI (a local `--maxWorkers=2` run under machine
load still failed 16 files once, so it is not a guaranteed fix), raising test timeouts, or adding
retries. If the harness still times out at 60 s, that is a different and stronger signal.

Owner-facing summary of the recurring instability, for the record: three different symptoms have
appeared on unchanged or unrelated code this week — passkey-registration/`waitForURL` timeouts in
scan-heavy E2E specs, `workerd` "code had hung" false positives (fixed in #214), and D1-harness
start-up timeouts — and all track overall runner slowness. Whether the runners themselves have
degraded is outside what this repository can establish.
