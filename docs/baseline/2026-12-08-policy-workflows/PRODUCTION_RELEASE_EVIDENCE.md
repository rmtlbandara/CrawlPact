# Policy workflows release — production release evidence (2026-12-08)

This is the canonical release record for the policy workflows work. The first section is the
original record of the #265 release (Worker `638287c5`), kept unchanged. The
[closure supplement](#closure-supplement--2026-12-08-pr-266--267-worker-a05eed4e) at the end
records the closure release (#266 and #267, Worker `a05eed4e`) and supersedes the first section's
follow-ups.

## Verdict (#265 release)

**DEPLOYED — VERIFICATION INCOMPLETE**

The release is live, and every feature and billing check below was verified against production.
One item can't be verified until the scheduled cron runs: the first `paddle_api_key_check` row,
expected at **2026-12-09 03:00 UTC**. Two minor defects were found on the shared-scenario page
after the deploy. Neither leaks data. Both are fixed on the follow-up branch
`fix/shared-scenario-headers-and-release-evidence`. That fix is not deployed: this release was
authorised for a single deploy.

## What was deployed

| Item            | Value                                                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| PR              | #265 (squash-merged)                                                                                                       |
| Commit          | `4eec0863538ba7ad7df1edb66f1c9ca5b1eddaae` (`main`)                                                                        |
| Workflow        | `deploy-production.yml` run 48031121280. Full SHA plus `DEPLOY PRODUCTION` confirmation; every step green                  |
| Worker          | `crawlpact-web` version `638287c5-4b04-43fa-b395-58f29ec3c3b1`                                                             |
| Deployment      | `d57ed1ea-41c7-48e6-a95d-cf1a3a6734a2`, 2026-12-08T09:49:20Z, 100% of traffic                                              |
| D1 migrations   | 47/47 applied (`0046_policy_workflows`; `0047_paddle_api_key_checks` applied 09:49:09Z)                                    |
| Ruleset         | `rules_2026_12_1` (2026.12.1) active                                                                                       |
| Rollback target | Worker version `55bb9271-57d4-4f49-a7f7-9cff84bdcb44`. It already carries the new `PADDLE_API_KEY`; see `ROLLBACK_PLAN.md` |

## Production data checks (production D1 `dd295b75…`, read-only)

- Policy-workflow runtime flags are `true` and the anonymous Scenario Lab limit is 3.
- Plan entitlements (scenarios/month, saved scenarios, fix packs, baselines):
  - free 15/3/1/0
  - solo 75/10/15/3
  - pro 300/25/100/5
  - agency 1200/50/500/10
- `paddle_api_key_checks` exists with 0 rows. The first daily check runs at 03:00 UTC.

## Public host — `https://crawlpact.com`

- **Public pages:** 200 for `/`, `/tools/`, `/tools/policy-scenario-lab/`, `/pricing/`, `/methodology/`,
  `/limitations/`, `/changelog/`, `/status/`, `/sitemap.xml` and `/robots.txt`.
- **`/tools/policy-scenario-lab/`:**
  - Headers: `cache-control: public, max-age=300`, HSTS, CSP and `nosniff`.
  - Correct title and canonical, `FAQPage` JSON-LD, listed in the sitemap.
- **Anonymous Scenario Lab acceptance case** (`POST /api/scenario-lab/evaluate`; this used 1 of the 3 anonymous runs):
  - Request: current `User-agent: *` / `Disallow: /private/`; candidate adds `Allow: /`; paths
    `/private/report.pdf` and `/blog/`.
  - Response: 200, ruleset `rules_2026_12_1`, 25 crawlers × 3 paths = 75 cells.
  - `/private/report.pdf` stays **blocked** for all 25 crawlers in both files.
  - `/blog/` is allowed for all 25. Summary: 0 newly allowed, 0 newly blocked.
  - Labels: current `user_supplied`; candidate and crawler outcomes `simulated`.
- **`/shared/scenario/<unknown 43-char token>`:**
  - Headers: `cache-control: private, no-store` and `x-robots-tag: noindex, nofollow, noarchive`.
  - Page: `<meta name="robots" content="noindex, nofollow">` and the "not available" message.
  - **Defects found** (fixed on the follow-up branch, not deployed):
    - The response status is **200**, a soft 404. It should be 404.
    - The page's `Referrer-Policy: no-referrer` is overwritten by the site-wide
      `strict-origin-when-cross-origin` set in middleware. Under that policy only the origin is
      sent cross-origin, so the token in the path never leaves the site. The stricter policy
      the page intended was still lost.

## App host — `https://app.crawlpact.com`

- `/sign-in` returns 200.
- `/app/scenario-lab`, `/app/billing` and `/admin/policy-workflows` return 302 to sign-in.
- `/api/app/scenarios` and `POST /api/billing/portal-session` without a session return **401**.
- Host separation:
  - App-host `/api/scenario-lab/evaluate` returns 404.
  - Public-host `/app/scenario-lab` returns 308 to the app host.
  - App-host `/shared/scenario/…` returns 308 to the public host.

## Billing recovery (RISK-060)

Paddle API key, checked read-only on account `slr_01ky57mne8yysmrbbjvq65rf43`:

- `CRAWLPACT_LIVE_PRODUCTION` (`apikey_01m9actny0srfh3akfjyhhn5fy`): **active**.
  - Created 2026-12-08T08:37:53Z.
  - `expires_at` null; `exposed_at` null; 50 permissions.
  - `last_used_at` 2026-12-08T08:50:18.67Z.
- The previous production key `apikey_01kyfhps…` is `expired`. The three older keys are `revoked`.

Manage billing, from Workers observability:

- `POST /api/billing/portal-session` → **200** at 2026-12-08T08:50:18.785Z (Worker `55bb9271`, which
  carries the new secret). That timestamp matches the key's `last_used_at`. Before the key was
  replaced, every call on 2026-12-08 returned 503.
- The owner then used the Paddle portal. Paddle sent `transaction.updated` (08:51:20Z) and
  `subscription.updated` ×2 (08:53:50Z, 08:54:56Z). All three are `processed` on the first
  attempt with no error.
- Subscription `sub_01m27884…` is still `active` on `agency` monthly
  (`pri_01kz5ttrdwg6gbzj0054ffnshy`), with the period ending 2026-12-11. It has no
  `sync_error` and no scheduled plan change.
- No financial change was made by the release tooling. Every Paddle call from it was a read.

Errors since the deploy:

- Workers observability for `crawlpact-web`, 2026-12-08T09:49:20Z onwards: **0 error-level events and
  0 responses ≥ 500**.

Pending:

- The first `paddle_api_key_checks` row with `ok=1`, after the 2026-12-09 03:00 UTC cron.
  - Check it with
    `select * from paddle_api_key_checks order by checked_at desc limit 1`.
  - Also confirm `job_runs` has a `paddle_api_key_check` row with status `completed`.
  - This closes RISK-060.

## IndexNow

`node scripts/indexnow-submit.mjs --submit` verified the key file and submitted 5 URLs:
`/tools/policy-scenario-lab/`, `/tools/`, `/methodology/`, `/limitations/` and `/pricing/`.
Result: `POST https://api.indexnow.org/indexnow` returned HTTP 200 at 2026-12-08T10:05:55Z.
`/changelog/` will be submitted after the follow-up deploy that adds its entry.

## Follow-ups (#265 release; superseded by the closure supplement below)

- **RISK-061 (owner):** narrow the key to `customer_portal_session.write`, `subscription.write`,
  `product.read` and `price.read`. Also consider setting an expiry: the daily check now alerts
  14 days and 3 days before it.
- **Next deploy:** ship the shared-scenario fixes from `fix/shared-scenario-headers-and-release-evidence`
  (404 status and keeping `no-referrer`).

---

## Closure supplement — 2026-12-08 (PR #266 + #267, Worker `a05eed4e`)

### Verdict

**DEPLOYED — VERIFICATION INCOMPLETE**

The closure release is live. Production shows 0 errors and 0 5xx since the deploy, and the
public surfaces, share pages, gates and accessibility checks pass. Every per-tier capability
gate was proven on Preview against real D1. Four items are still open, and none of them is a
code defect:

- per-tier signed-in proof in production needs owner grants;
- RISK-061 needs a Paddle dashboard edit;
- production Lighthouse could not be run from this network.

### Release chain

| Step              | Evidence                                                                                                                                                                               |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Starting state    | branch `fix/shared-scenario-headers-and-release-evidence` at `723dbae`; `origin/main` at `4eec086`                                                                                     |
| PR #266           | CI run 48050061114 green; merged at the tested SHA by `merge-when-green.yml` as `bbf3d0e`                                                                                              |
| `main` after #266 | CI 48052917402 green; Preview 48052922546 green (Worker `64c7b958`, smoke 39/39, Lighthouse gate passed)                                                                               |
| Defect found      | Preview capacity fixture: grouped review → HTTP 500 at 100 domains (D1 rejects statements with more than 100 bound parameters). Not reproducible on local Miniflare                    |
| PR #267           | id lists chunked to 40 plus a regression test that enforces the D1 limit. CI 48074691493: attempt 1 hit the known RISK-038 E2E flake class; the re-run went green. Merged as `2a6de3f` |
| `main` after #267 | CI 48090621895 green; Preview 48090627833 green (Worker `a235198c`)                                                                                                                    |
| Production        | `deploy-production.yml` run 48105613257, full SHA `2a6de3fd9230ebe7e965ca393e6ca1dec1cbb0fb`, `DEPLOY PRODUCTION` confirmation; every step green                                       |
| Worker            | `crawlpact-web` version `a05eed4e-1ad9-4bbe-8d47-b47220cd0da6`, deployment `18a42c57-7cb4-4348-87ae-a2c78f14b472`, 2026-12-08T16:41:44Z, 100% of traffic                               |
| D1                | 48/48 migrations; `0048_group_review_shares` applied; `group_review_shares` holds 0 rows                                                                                               |
| Rollback target   | Worker version `638287c5-4b04-43fa-b395-58f29ec3c3b1` (#265; carries the current `PADDLE_API_KEY`). See `ROLLBACK_PLAN.md`                                                             |

### Capability × tier matrix

The Preview proof ran on 2026-12-08 against `app.preview.crawlpact.com` and Preview D1. It used
four Preview-only accounts, one per plan, created through the normal sign-up path and given their
plan through Preview D1. No production account or data was used.

| Capability                           | Free          | Solo          | Pro                     | Agency                                | Production                                                        |
| ------------------------------------ | ------------- | ------------- | ----------------------- | ------------------------------------- | ----------------------------------------------------------------- |
| Grouped baseline review              | 403 (correct) | 403 (correct) | 200; counts sum to rows | 200; counts sum to rows               | anonymous → 302/401 verified; signed-in pending (owner grant)     |
| Client-scoped group link (create)    | 403 (correct) | 403 (correct) | 403 (correct)           | 201                                   | unknown token → 404 + private headers verified; signed-in pending |
| Agency branding on client output     | n/a           | n/a           | n/a                     | page 200, no overflow at 360/768/1280 | owner preview pending (owner grant)                               |
| Owner self-service export (JSON/CSV) | 200 / 200     | 200 / 200     | 200 / 200               | 200 / 200                             | anonymous → 401 verified; signed-in pending                       |

Isolation, checked on Preview:

- another account's group review → 404;
- another account's share list → 404;
- creating a share for another account's group → 403;
- an Agency share naming Pro-owned domains → 404;
- another account's domain baseline → 404;
- anonymous review → 401;
- anonymous export → 401.

Client view on Preview:

- 200 with `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store` and
  `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet`;
- no canonical;
- shows the domain and hides the internal group name and domain ids;
- after revoke, GET → 404 and HEAD → 404.

Live scan-backed outcome classes (match, regression, and the other baseline outcomes):

- Preview has `AUDIT_ENGINE_ENABLED` off, so the Agency scan returned 503
  `AUDIT_ENGINE_DISABLED`, and Preview review rows show `missing_approval` only.
- These outcomes are covered by `group-baseline-review.integration.test.ts` and
  `policy-workflows.integration.test.ts` against real D1 (Miniflare). They were not exercised
  live.

### Capacity and CPU (Preview Worker `crawlpact-web-preview`, Workers observability `$workers.cpuTimeMs`)

The fixture was one Agency account with 100 saved domains in one group. It ran 100 review pages,
12 maximum Scenario Lab runs, and 5 exports. The window was 2026-12-08T16:21:27Z–16:24:02Z, with
no errors and every response 2xx.

| Route                                                            | n   | CPU p50 | CPU p95 | CPU max | Wall p95 |
| ---------------------------------------------------------------- | --- | ------- | ------- | ------- | -------- |
| `GET /api/workspace/baseline-review`                             | 102 | 6 ms    | 8 ms    | 31 ms   | 425 ms   |
| `POST /api/domains`                                              | 100 | 7 ms    | 11 ms   | 20 ms   | 776 ms   |
| `POST /api/app/scenarios` (49 custom paths + root, large policy) | 12  | 130 ms  | 190 ms  | 190 ms  | 1,519 ms |
| `GET /api/account/policy-export`                                 | 5   | 13 ms   | 18 ms   | 18 ms   | 856 ms   |

**Limit:**

- The Workers Standard usage model allows 30 s of CPU per invocation by default.
- The worst-case scenario run used 190 ms, under 1% of that.

**Cost** (source: <https://developers.cloudflare.com/workers/platform/pricing/>, checked
2026-12-09):

- Workers Standard includes 30 million CPU ms a month, then charges $0.02 per additional million
  CPU ms.
- An Agency account using its full 1,200 scenarios a month at the measured p95 is about
  228,000 CPU ms. That is about 0.8% of the included allowance, or about $0.005 if it were billed
  entirely as overage.
- The release adds no new paid service or subscription. Paddle fees are unchanged and outside
  this release.

### Live production checks after the deploy (2026-12-08)

**Public host:** `/`, `/pricing/`, `/tools/policy-scenario-lab/`, `/changelog/` and `/privacy/`
return 200.

**Share pages:** `/shared/scenario/<unknown>`, `/shared/group/<unknown>` and `/shared/<unknown>`
return **404** for both GET and HEAD, with:

- `Referrer-Policy: no-referrer`, kept by middleware;
- `private, no-store`;
- `noindex`.

This closes both defects recorded in the first section.

**App host, without a session:**

- `/app/baselines` and the other `/app/*` pages → 302 to sign-in;
- `GET /api/workspace/baseline-review` and `GET /api/account/policy-export` → 401.

**Accessibility and layout:** axe and horizontal overflow at 360/768/1280 px were checked on
`/`, `/pricing/`, `/tools/policy-scenario-lab/`, `/changelog/`, `/privacy/`,
`/shared/group/<unknown>` and app `/sign-in`. All had 0 violations and 0 px overflow.

**Lighthouse:**

- The Preview CI Lighthouse gate passed on the same SHA `2a6de3f` (Preview run 48090627833).
- A local production run (mobile, median of 3) failed with Chrome DevTools "Connection closed"
  on this machine's network. No production score is claimed.

**IndexNow:** `/changelog/` (new 2026-12-08 entry) and `/privacy/` (export sentence) were
submitted with `node scripts/indexnow-submit.mjs --submit`. The key file was verified, and
`POST https://api.indexnow.org/indexnow` returned HTTP 200 at 2026-12-09T02:13:18Z.

**Observability** (`crawlpact-web`, 2026-12-08T16:41:44Z → 2026-12-09T02:15Z): 1,273 events, all
`info`; **0 error-level events and 0 responses ≥ 500**.

### Still open after this supplement

| Item                                | What closes it                                                                                                                                                                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RISK-061                            | Owner: Paddle → Settings → Authentication → API keys → `CRAWLPACT_LIVE_PRODUCTION` → keep only `customer_portal_session.write` and `subscription.write` → Save. Nothing else is needed                                                     |
| RISK-059                            | A signed-in production export (Account → "Export your policy workflow data") returning 200; then archive. Code is live and was Preview-verified on every tier                                                                              |
| Per-tier signed-in production proof | Super Admin temporary entitlement grants (Solo, Pro, Agency; reason plus expiry; passkey step-up; audited) to internal test accounts. Those accounts must be classified `is_internal_test`, and no UI exists for that classification today |
| Production Lighthouse               | A mobile run, median of 3, from a stable network                                                                                                                                                                                           |

### RISK-060 closed — 2026-12-09

The first natural daily check ran on the 03:00 UTC cron. This was a read-only query of
production D1; no row was inserted or changed.

- `paddle_api_key_checks` id 1 at 2026-12-09T03:00:20.980Z:
  - `ok=1`, HTTP 200;
  - account `slr_01ky57mne8yysmrbbjvq65rf43`, key `apikey_01m9actny0srfh3akfjyhhn5fy`;
  - `key_status` active, `expires_at` null, `exposed_at` null, `missing_permissions` `[]`.
- `scheduled_job_runs` id 604: `paddle_api_key_check` (`0 3 * * *`) `completed`
  03:00:20.491Z–03:00:21.292Z.

RISK-060 is archived as ARC-043. When the owner narrows the key (RISK-061), the next daily row
should still show `ok=1` and `missing_permissions` `[]`.

Docs PR #268 merged as `00d73eb`. CI 48214259725 and Preview 48214264331 are green on it. No
production redeploy was made, because that change is docs-only.

### Production verification — 2026-12-10

These checks were read-only. Nothing was deployed, and no production row or Paddle object was
changed.

- **Worker:** `crawlpact-web` still serves `a05eed4e-1ad9-4bbe-8d47-b47220cd0da6` at 100% of
  traffic. D1's latest migration is `0048_group_review_shares`.
- **Smoke:** `pnpm smoke:production` passed 43/43.
- **Errors:** Workers observability for the 48 h before about 2026-12-10T03:15Z shows 2,900 events.
  There were 10 error-level events, and all 10 were 5xx responses. All 10 were
  `POST /api/billing/portal-session` → 503 at 2026-12-08T07:25Z, during the expired-key window
  (RISK-060) before the replacement. **There have been 0 errors and 0 responses ≥ 500 since the
  `a05eed4e` deploy.**
- **Scheduled jobs:** 12 runs since the deploy, all `completed`. Run 612,
  `paddle_api_key_check`, completed at 2026-12-10T03:00:20Z.
- **RISK-061 (Paddle key scope):**
  - Paddle API `GET /api-keys/apikey_01m9actny0srfh3akfjyhhn5fy`, through the owner's OAuth
    connection to account `slr_01ky57mne8yysmrbbjvq65rf43`, shows `updated_at`
    2026-12-10T02:51:52Z.
  - The key has 28 permissions. Its only writes are `customer_portal_session.write` and
    `subscription.write`, plus 26 reads. The dashboard list shows "All read, 2 write".
  - `paddle_api_key_checks` id 2 (03:00:21Z) ran after the edit and recorded `ok=1`, HTTP 200,
    `missing_permissions` `[]`.
  - The write scope is fixed. The residual reads and the missing expiry are in `ACTIVE_RISKS.md`.
- **Production QA accounts:** created at 2026-12-10T03:10Z through the public passkey sign-up:
  `CrawlPact Internal QA — Free`, `— Solo`, `— Pro` and `— Agency`. All four are `active` on
  `plan_id=free`, with `is_internal_test=0`, `is_admin=0` and no `billing_customers` row.
  - Until the classification control on `feat/internal-test-classification-and-prod-lighthouse`
    ships and an owner classifies them, these four accounts are counted as external sign-ups in
    product analytics.

Still open after this verification:

| Item                                | What closes it                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RISK-061 residual                   | Owner: untick the read permissions on the same key, or at the next replacement create a rotatable two-write key with an expiry of 12 months or less                      |
| Internal-test classification        | Merge and deploy the branch (UI and API; `docs/operations/INTERNAL_TEST_ACCOUNTS.md`). Then a Super Admin classifies the four QA accounts, which needs a passkey step-up |
| Per-tier signed-in production proof | Super Admin temporary grants (Solo, Pro, Agency) to the classified QA accounts, then the signed-in matrix and the RISK-059 export check. Revoke the grants afterwards    |
| Production Lighthouse               | Push the branch's `production-lighthouse.yml` (manual dispatch, fixed origin, read-only) and dispatch it from a GitHub-hosted runner                                     |
