# Test Strategy

## Layers

| Layer            | Tool                             | Location                                                   | What it covers                                                                                                                                                                                                                                                                                                            |
| ---------------- | -------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit             | Vitest (`--project unit`)        | `packages/*/src/**/*.test.ts`, `apps/web/src/**/*.test.ts` | Pure logic: normalisation, IP classification, crypto/envelope helpers, scoring, presets, conflicts, recommendations, findings, signals. No network, no D1.                                                                                                                                                                |
| Integration      | Vitest (`--project integration`) | `**/*.integration.test.ts`                                 | Real module boundaries against a real D1 (`tests/integration/d1-harness.ts`): auth, billing, domains, monitoring, notifications, agency features, and every Super Admin surface (see below).                                                                                                                              |
| End-to-end       | Playwright                       | `apps/web/tests/e2e`                                       | Real browser against a running dev server. Public landing/SEO pages, plus real WebAuthn ceremonies (CDP virtual authenticator) driving registration, sign-in, save-domain-and-scan, account deletion, report printing, and Super Admin flows (dashboard, user search, subscription filtering, webhook retry) — see below. |
| Accessibility    | Playwright + axe-core            | `apps/web/tests/a11y`                                      | Automated WCAG 2.2 AA scan of public routes (22 routes, sitemap-driven), skip-link focus, breadcrumb landmarks.                                                                                                                                                                                                           |
| Responsive smoke | Playwright                       | `apps/web/tests/e2e/responsive-smoke.spec.ts`              | Functional responsive assertions (no horizontal overflow, key content reachable, mobile nav opens/closes, keyboard focus visible) at 360/768/1280px. Part of the required E2E job — see below and ADR-0008.                                                                                                               |

## What "integration" means here (SRS §35.2)

No test in this repository requires a real Paddle account, a real Cloudflare account, or any
production credential. Integration tests exercise real code paths (the actual Astro API route
handler, not a mock) against a real D1 database (`tests/integration/d1-harness.ts` — a real,
disposable D1 instance per test file, not a mock of D1), with constructed `Request`/`locals`
objects standing in for the Workers runtime. This includes every Super Admin lib/route (users,
domains, scans, registry, security, billing, webhooks, scheduler health, findings, runtime
config) — see the 20+ files under `apps/web/tests/integration/admin-*.integration.test.ts`.

## What e2e adds beyond integration (SRS §35.2 vs §35.3)

Integration tests prove the server-side logic is correct against real data. They do not exercise
the actual browser: real client-side JavaScript, real WebAuthn ceremonies, real page navigation,
real form interaction. `apps/web/tests/e2e/auth-and-account.spec.ts` and `admin-flows.spec.ts`
close that gap for the highest-priority §35.3-required journeys (passkey registration/sign-in,
save a domain and trigger a real manual scan, request/cancel account deletion, print a report,
and — as a fresh admin account granted `super_admin` directly against the local D1, since
passkeys are hardware-bound per browser context and there is no way to reach an existing admin
account through the browser alone — the Super Admin dashboard, user search, subscription table
filtering, and webhook retry). These use a real Chromium DevTools Protocol virtual authenticator
(`tests/e2e/helpers/webauthn.ts`), not the fabricated request/response objects
`tests/integration/virtual-authenticator.ts` builds for integration tests — the actual
`navigator.credentials.create()`/`.get()` ceremony runs in a real page context.

**Shared authenticated fixtures** (`playwright.config.ts`'s `setup-customer`/`setup-admin`
projects, `apps/web/tests/e2e/setup/*.setup.ts`): sessions are a single opaque `HttpOnly` cookie
looked up against a D1 `sessions` row (`apps/web/src/lib/auth/session.ts`) — no client-held
credential material is needed after the initial WebAuthn ceremony, so a captured Playwright
`storageState` (which does capture `HttpOnly` cookies) is enough to authenticate a fresh context
without re-running the ceremony. `admin-flows.spec.ts` (all 4 tests) and `responsive-smoke.spec.ts`
(2 tests) opt into this via `test.use({ storageState: ... })`, cutting 6 independent real
ceremonies down to 2. Tests that mutate account-identifying state (saving a domain, requesting
deletion) or that test the registration/recovery-code ceremony itself keep their own dedicated
fresh registration — sharing a fixture there would make other tests' assumptions
order-dependent.

Remaining §35.3 items without dedicated e2e coverage yet (scheduled scan, Paddle purchase/portal,
agency report, table filtering beyond subscriptions, keyboard-only navigation beyond what
`tests/a11y` already covers) are a disclosed gap, not a silent one — see
`docs/status/KNOWN_RISKS.md`.

## A real, non-obvious bug this e2e work found

Building the save-domain-and-scan e2e journey surfaced a real SSR crash: `apps/web/src/pages/app/index.astro`
passed a literal `<a>...</a>` written in Astro template syntax as the `action` prop of the React
`EmptyState` component. Astro compiles that into its own internal chunk object, not a React
element, and React's SSR renderer throws ("Objects are not valid as a React child") when it
receives one — but the dev server swallowed the exception and returned a _200 with an empty body_
instead of a 500, so it was invisible to anything that only checks status codes. It only fired for
a genuinely domain-less new account, which no prior test (integration or otherwise) had exercised
against a real SSR render. Fixed by rendering the equivalent markup natively in Astro instead of
routing it through a React prop. This is exactly the class of defect real e2e testing exists to
catch and integration testing cannot.

## CI gate

`.github/workflows/ci.yml` runs two jobs concurrently (no dependency between them), plus a final
aggregate `ci-gate` job that fails if either required job fails, is cancelled, or is unexpectedly
skipped — that aggregate is the one required check:

- **`quality`**: format check, lint, typecheck, unit tests, integration tests, `db:validate`,
  production build (equivalent to `pnpm quality`).
- **`browser-smoke`**: runs the required E2E and accessibility suites — Chromium only
  (`pnpm test:e2e:chromium` / `pnpm test:a11y:chromium`) — against Astro's dev server. Testing
  against a genuinely production-like target (`wrangler dev --local` serving the real generated
  `apps/web/dist/server/wrangler.json`) has been attempted twice and reverted both times: the
  first attempt crashed via a _second_ `wrangler d1 execute --local` process
  (`tests/e2e/helpers/admin-db.ts`, used to grant `super_admin`) racing the live server's own D1
  connection to the same local sqlite file — fixed by routing `admin-db.ts`'s writes through the
  running server itself instead, via env-gated test-only API routes
  (`apps/web/src/pages/api/test-only/*`) that never exist outside `PUBLIC_APP_ENV=local`. Retrying
  with that fix in place then surfaced a _second_, distinct `wrangler dev --local` crash (on a
  real usernameless passkey sign-in, not D1 concurrency) in 2 of 3 real CI runs — see
  `docs/status/KNOWN_RISKS.md` for the full evidence and history. `admin-db.ts`'s fix is kept
  regardless (it's a real improvement on its own), but the built-server E2E target itself remains
  a disclosed, unresolved follow-up. Runs on a plain `ubuntu-latest` runner with Chromium installed
  directly (`playwright install --with-deps chromium`); one worker, one retry — a flaky test is
  reported as a real failure, not silently re-run green.

Full cross-browser coverage (`mobile-safari`, via `pnpm test:e2e` / `pnpm test:a11y` without the
`:chromium` suffix) is not part of the required gate — run it locally before a major change or
release, per `docs/release/DEFINITION_OF_DONE.md`.

**Visual regression is intentionally not a CI gate.** A prior pixel-comparison suite
(`apps/web/tests/visual/**`) was removed after two separate readiness-signal fixes failed to make
it stable — it still failed ~9.5% of the time on a re-run of an identical, already-baselined
commit. See `docs/architecture/adr/ADR-0008-remove-pixel-visual-regression.md` for the full
evidence and what replaced it (the responsive-smoke tests above, plus `pnpm ui:review` for manual
human review — never a CI gate, never a committed baseline).

## Integration test concurrency (2026-12-08)

The `integration` and `security` Vitest projects run at most half the machine's cores at once
(`maxWorkers: "50%"` in `vitest.config.ts`). Each integration file starts its own Miniflare
(workerd) D1 instance, and workerd is multi-threaded, so the Vitest default of roughly one worker
per core oversubscribes the CPU. Under oversubscription, short test bodies exceeded the unchanged
5 s `testTimeout`. The reported case was the `notifications-flow` Atom-feed test, which takes
about 400 ms on its own.

Measured on an 8-core machine, with two concurrent `pnpm build` runs as background load:

| Workers | Result                                                     | Wall time |
| ------- | ---------------------------------------------------------- | --------- |
| Default | 48 of 515 failed, all "Test timed out in 5000ms", 21 files | 414 s     |
| `50%`   | 515 of 515 passed                                          | 177 s     |

The setting bounds concurrency deterministically. It does not change `testTimeout`, retries or
which tests run. If an integration test times out, look at concurrent CPU load before assuming a
product regression. Never raise `testTimeout` to hide it.

## Homepage keyboard navigation

The real anonymous audit accessibility test also checks keyboard scrolling of the retrieved
robots.txt user-agent groups on narrow screens.

The narrow viewport check also doubles the root font size and verifies that the document fits
its viewport and the mobile navigation trigger stays within view.

The homepage accessibility suite exercises the bypass link and the sample crawler matrix in both
configured browser projects. On macOS the iPhone WebKit profile uses Option-Tab to include links
in sequential navigation. With its default settings, plain Tab reaches the domain input. The test
checks that the bypass link receives the first link-inclusive keystroke, becomes visible, moves focus
to the main landmark on Enter, and continues into its content. At 360 pixels, the matrix test enters
the named scroll region, moves the native horizontal scroll position with a held arrow key, then
tabs out and back. Desktop Chromium uses plain Tab.

See [Apple’s Safari keyboard shortcuts](https://support.apple.com/en-gb/guide/safari/cpsh003/mac),
[WCAG technique G1](https://www.w3.org/WAI/WCAG22/Techniques/general/G1) and the
[axe scrollable-region-focusable rule](https://dequeuniversity.com/rules/axe/4.11/scrollable-region-focusable).

## Test data

See `docs/testing/TEST_DATA_POLICY.md` — no test may assert on or generate fake customer,
testimonial, or scan-result data presented as real.
