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

**Signed-in Solo checks (later on 2026-12-10).** The owner created the QA account
`CrawlPact Internal QA` (`0c87b0d7…`, 03:40Z) and gave it a temporary **Solo** grant through
Super Admin (`temporary_entitlements` `4e29a8b3…`, 03:50:48Z, expires 2026-12-31T03:50Z, reason
"for testing"). The grant is Solo, not Agency, so this run covers only the Solo row.

The checks were same-origin GETs in the owner's Chrome, signed in as that account. The app showed
"Solo plan · 0 of 5 saved domains".

| Capability                      | Expected (Solo) | Production                                                                                  |
| ------------------------------- | --------------- | ------------------------------------------------------------------------------------------- |
| Grouped baseline review (GET)   | 403             | **403 `FORBIDDEN`**, `private, no-store`                                                    |
| Owner export JSON               | 200             | **200** `application/json`, `private, no-store`; only `account.planId`, notes, empty arrays |
| Owner export CSV                | 200             | **200** `text/csv`, `private, no-store`; header row only                                    |
| Export with an invalid format   | 400             | **400 `VALIDATION_FAILED`**                                                                 |
| Client-scoped group link create | 403             | not run: it is a production write, and this account has no group                            |

This closes **RISK-059**, archived as ARC-044. The Free, Pro and Agency signed-in rows are still
open, as is the Solo client-link POST.

The grant runs for 21 days, longer than the "shortest practical expiry" in
`docs/operations/INTERNAL_TEST_ACCOUNTS.md`. Revoke it when the verification is finished.

Still open after this verification:

| Item                                | What closes it                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RISK-061 residual                   | Owner: untick the read permissions on the same key, or at the next replacement create a rotatable two-write key with an expiry of 12 months or less                      |
| Internal-test classification        | Merge and deploy the branch (UI and API; `docs/operations/INTERNAL_TEST_ACCOUNTS.md`). Then a Super Admin classifies the four QA accounts, which needs a passkey step-up |
| Per-tier signed-in production proof | Solo row done (GETs). Still needed: Pro and Agency grants to QA accounts, then their signed-in rows. Revoke every grant afterwards                                       |
| Production Lighthouse               | Push the branch's `production-lighthouse.yml` (manual dispatch, fixed origin, read-only) and dispatch it from a GitHub-hosted runner                                     |

## Final production verification — 2026-12-10 (`cab9a92`, Worker `a94a6a72`)

This supplement records the final verification pass. Every row below is production evidence from
`https://crawlpact.com` / `https://app.crawlpact.com`. Preview results are not counted here.

### Release

- **PR #270** (`cab9a92`, merged 2026-12-10): Super Admin internal-test classification, a fix to
  revenue metrics that counted temporary grants as paying accounts, and the
  `production-lighthouse.yml` workflow. Main CI 48470596264 passed on `cab9a92`, including the
  Chromium E2E and accessibility smoke job.
- **Deploy:** `deploy-production.yml` run 48473205452 (`DEPLOY PRODUCTION`, full SHA). Worker
  `crawlpact-web` version `a94a6a72-6655-4123-bf0b-e134ebc1dfe4` at 100% from
  2026-12-10T04:51:32Z. The workflow's smoke test passed 43/43. No migration (D1 stays at 48/48,
  `0048_group_review_shares`).
- **Health since the deploy** (to about 05:10Z): 206 Worker requests on `a94a6a72`, 0 errors,
  CPU p50 ≈ 7 ms and p99 ≈ 62 ms, wall p99 ≈ 1.9 s (live scans). Security events: 49
  `rate_limit` usage counters from these checks, and 1 `invalid_paddle_signature` from the smoke
  test's unsigned webhook probe. That probe produces about 2 such events on every deploy day.

### Accounts used

| Tier   | Account                                                              | How it got the plan                                                                            |
| ------ | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Free   | `CrawlPact Internal QA — Free` (`88c1a6ef…`)                         | Genuinely Free; no grant                                                                       |
| Solo   | `CrawlPact Internal QA — Solo` (`2011dada…`)                         | Super Admin temporary grant 05:03:43Z, expiry 06:33:43Z, **revoked 05:05:49Z**                 |
| Pro    | `CrawlPact Internal QA — Pro` (`cf6aec3c…`)                          | Super Admin temporary grant 05:03:44Z, expiry 06:33:43Z, **revoked 05:05:48Z**                 |
| Agency | The owner's own Agency account (Super Admin), at the owner's request | Real Agency plan; only the CrawlPact-owned `e2e-fixture.crawlpact.com` was added, then removed |

All four QA accounts were classified as internal test accounts through the new control
(`user.classify_internal_test`, 05:03:39–42Z, reason recorded) after one owner passkey sign-in.
None has a `billing_customers` row. Afterwards all four are on `plan_id=free` with
`is_internal_test=1`. The audit log holds 4 classifications, 2 grants and 2 revokes. The QA
accounts sign in with passkeys generated by a CDP virtual authenticator. That credential material
lives only in a local scratch file outside the repository. Nothing was committed and no
authentication bypass was used.

### Per-tier matrix (production, 2026-12-10)

| Feature / test                                                       | Free                                       | Solo                       | Pro                        | Agency                         |
| -------------------------------------------------------------------- | ------------------------------------------ | -------------------------- | -------------------------- | ------------------------------ |
| Scenario Lab: `Allow: /` vs `Disallow: /private/` → blocked, line 3  | PASS (public, signed out)                  | PASS                       | PASS                       | PASS                           |
| Content Signals: search=yes, ai-train=no, ai-input not declared      | —                                          | PASS                       | PASS                       | PASS                           |
| Monthly evaluation allowance shown                                   | 15                                         | 75                         | 300                        | 1,200                          |
| Idempotent replay (same key → replayed, no extra charge)             | —                                          | PASS                       | PASS                       | PASS                           |
| Path limit (includes the mandatory `/`)                              | 3: PASS (2+/ ok, 3+/ → 400)                | 10: PASS                   | 25: PASS                   | 50: PASS (49+/ ok, 50+/ → 400) |
| Saved-scenario limit                                                 | 1: 2nd save → 403 `SCENARIO_LIMIT_REACHED` | 15                         | 100                        | 500                            |
| Save / reopen / list                                                 | PASS                                       | PASS                       | PASS                       | PASS                           |
| Scenario share: view 200, `noindex`, `no-referrer`, `no-store`       | —                                          | PASS                       | PASS                       | PASS                           |
| Scenario share revoke → GET 404 and HEAD 404                         | —                                          | PASS                       | PASS                       | PASS                           |
| Group create                                                         | 403 (expected)                             | 403 (expected)             | 201                        | 201                            |
| Domain save + live scan of `e2e-fixture.crawlpact.com`               | PASS                                       | PASS                       | PASS                       | PASS                           |
| Fix Pack → `validated_in_simulation`                                 | PASS                                       | PASS                       | PASS                       | PASS                           |
| Baseline v1 from the observed scan → Verify live → **Match**         | approve PASS                               | PASS                       | PASS                       | PASS                           |
| Baseline v2 from a stricter scenario → Verify → **Not yet matching** | —                                          | PASS                       | PASS                       | PASS                           |
| Prior revisions retained                                             | 0                                          | 3                          | 5                          | 10                             |
| Stale `expectedActiveBaselineId` → 409 `BASELINE_CONFLICT`           | —                                          | PASS                       | PASS                       | PASS                           |
| Wrong approval statement → 400 `BASELINE_APPROVAL_INVALID`           | —                                          | —                          | —                          | PASS                           |
| Grouped review                                                       | 403 (expected)                             | 403 (expected)             | 200, counts reconcile      | 200, counts reconcile          |
| Client-scoped link (branded)                                         | n/a (no groups)                            | n/a (no groups)            | 403 `FORBIDDEN` (expected) | 201; see below                 |
| Owner export JSON + CSV (RISK-059)                                   | PASS (empty and populated)                 | PASS (empty and populated) | PASS (empty and populated) | PASS (populated)               |

**Agency client link.** The link was created branded (201). Bad domain id → 404, `days: 91` → 400.
The anonymous view on `crawlpact.com` returned 200 with `noindex, nofollow, noarchive`,
`no-referrer`, `private, no-store` and no canonical link. It showed the fixture domain, client
name and intro text. It did not show the owner's name, the internal group name or any other
domain. No horizontal overflow at the browser's width. The 360/768/1280 layout of this page was
proven on Preview on the same code. Revoke → GET 404 and HEAD 404.

**Exports (RISK-059).** On every tier, JSON and CSV returned 200 with:

- `application/json; charset=utf-8` / `text/csv; charset=utf-8`;
- `private, no-store`, `noindex, nofollow, noarchive`, `nosniff`;
- `attachment; filename="crawlpact-policy-export-YYYY-MM-DD.(json|csv)"`.

The JSON uses schema `crawlpact.policy-export.v1` with the right `account.planId`:

- Empty accounts give zero arrays and a header-only CSV (20 columns).
- Populated exports hold every scenario, both baseline versions with their verification outcomes,
  the Fix Pack, the source labels (`user_supplied` / `live_observed` vs `simulated`) and share
  counts, with no truncation.
- A scenario named `=QA "quoted", café ✓ <b>` round-trips in JSON. The CSV is UTF-8 and stores the
  name with the `=` neutralised.
- The CSV carries no policy text.
- No export contains share links, session cookies or API keys. The only "token" matches are public
  crawler user-agent tokens such as `GPTBot` in the scenario summary.

Signed out: export JSON/CSV, review and scenarios → 401. A cross-origin `POST` → 403.

**Isolation.** A Free account requesting the owner's domain, baseline, Verify, Fix Packs, scenario,
scenario share, client links or scenarios-by-domain got 404 on each; the group review gave 403.
Solo requesting Pro's resources got the same results.

**Not reproduced live:** the website-regression, registry-only, ruleset-only and mixed outcomes.
They need a fixture whose robots.txt changes, or a registry or ruleset release, between approval
and Verify. The CrawlPact-owned fixture is static, and deploying a fixture change was out of
scope. These outcomes are covered by `policy-workflows.integration.test.ts` and
`group-baseline-review.integration.test.ts` against real D1, so they are **NOT VERIFIED in
production**, not FAIL.

### Cleanup

- Test data removed: QA accounts and the owner's account have no remaining QA domains, groups or
  scenarios, and the owner's 4 real domains were untouched.
- Every share and client link created was revoked, and the 404 was confirmed.
- The Solo and Pro grants were revoked.
- Fix Pack metadata for the deleted fixture domain stays in the owner's export with
  `domain: null`. That is by design, until the retention purge.
- The four QA accounts are kept, classified as internal.

### Production Lighthouse

Workflow `production-lighthouse.yml`, run 48476964716 (2026-12-10 05:06–05:41Z, `cab9a92`),
against `https://crawlpact.com`. Each page was measured 3 times; the table shows the medians.
Thresholds: performance 85, accessibility 95, best practices 85, SEO 90, LCP 3000 ms, CLS 0.1.

| Page                                                      | Perf | A11y |  BP | SEO | LCP ms | CLS | Console errors (max) |
| --------------------------------------------------------- | ---: | ---: | --: | --: | -----: | --: | -------------------: |
| `/`                                                       |  100 |  100 | 100 | 100 |   1532 |   0 |                    0 |
| `/pricing/`                                               |   99 |  100 | 100 | 100 |   1703 |   0 |                    0 |
| `/sample-report/`                                         |  100 |  100 | 100 | 100 |   1519 |   0 |                    0 |
| `/crawlers/amazonbot/`                                    |  100 |  100 | 100 | 100 |   1502 |   0 |                    0 |
| `/for/agencies/`                                          |  100 |  100 |  96 | 100 |   1541 |   0 |                    2 |
| `/platforms/cloudflare/`                                  |  100 |  100 | 100 | 100 |   1536 |   0 |                    0 |
| `/insights/`                                              |   99 |  100 | 100 | 100 |   1718 |   0 |                    0 |
| `/insights/robots-txt-noindex-bing-site-scan-case-study/` |  100 |  100 | 100 | 100 |   1496 |   0 |                    0 |
| `/compare/`                                               |  100 |  100 | 100 | 100 |   1517 |   0 |                    0 |
| `/compare/cloudflare-ai-crawl-control/`                   |  100 |  100 | 100 | 100 |   1529 |   0 |                    0 |
| `/tools/`                                                 |  100 |  100 | 100 | 100 |   1465 |   0 |                    0 |
| `/tools/policy-scenario-lab/`                             |   99 |  100 |  96 | 100 |   1710 |   0 |                    2 |
| `/monitoring/`                                            |   99 |  100 | 100 | 100 |   1794 |   0 |                    0 |
| `/changelog/`                                             |  100 |  100 | 100 | 100 |   1467 |   0 |                    0 |

Every median is above its threshold. **This run is not accepted as a clean production result.**
It overlapped the D1 read-limit incident (RISK-062). The two pages with console errors were
traced to 500 responses from DB-backed requests once the daily read allowance was exhausted. They
were not traced to a page defect. Lighthouse is to be re-run after the RISK-062 fix is deployed,
and that run is the one that counts.

### Incident during verification — D1 daily read limit (RISK-062)

While investigating the Lighthouse console errors, production DB-backed routes returned 500 with
D1's "exceeded … daily row read limit" error. Production D1 read 7,312,410 rows on 2026-12-10;
the free-tier allowance is 5,000,000. The previous seven days read between 116,119 and 2,566,033.
One query accounts for 7,247,123 of those rows: the rate-limit lookup in `isRateLimited`, which
scanned every `rate_limit` security event through the `event_type` index. The fix is migration
0049 (composite index) plus a `LIMIT max` on the lookup. The root cause, the fix and the archive
condition are in `docs/risks/ACTIVE_RISKS.md` RISK-062.

**Capacity note (§12).** The other daily figures are small: 3,532 read queries and 11,166 rows
written. Reads were the only constraint near a limit, and after the fix each rate-limit check
reads a bounded number of rows. Upgrading to Workers Paid ($5/month) would raise the read
allowance and remove the hard daily cut-off. That is a purchase, so it is recorded here as a
recommendation for the owner. It was not made.

### RISK-062 fix deployed — 2026-12-11 (`028fad5`, Worker `e3a7f80b`)

**Release.** PR #271 merged as `028fad5`; CI succeeded on that commit, including browser-smoke.
The `deploy-production.yml` run 48696887518 re-ran the full quality gate, applied migration
`0049_security_events_rate_limit_index.sql` (`d1_migrations.applied_at` 2026-12-11 02:33:53),
and deployed Worker version `e3a7f80b-9558-428d-b251-a34b8db46a80`. Production smoke passed
43/43 on the first attempt. The rollback target is `a94a6a72` (`cab9a92`, same secrets).
`deploy-preview.yml` on `028fad5` had failed at 06:46Z on 2026-12-10, because it hit the same
account-wide D1 read limit (code 7500). It passed when re-run after the reset.

**Index and query plan (production D1, read-only).** `idx_security_events_rate_limit` exists as
`(ip_hash, event_type, target, created_at)`. `EXPLAIN QUERY PLAN` uses it as a **covering
index** for both lookups: `ip_hash=? AND event_type=? AND target=? AND created_at>?` for the
scoped lookup, and `ip_hash=? AND event_type=?` for the unscoped one. A sample lookup read 1 row.

**Rows read per call (Cloudflare GraphQL `d1QueriesAdaptiveGroups`).**

| Rate-limit lookup                    | Calls | Rows read | Rows per call |
| ------------------------------------ | ----: | --------: | ------------: |
| 2026-12-11 00:00–02:33Z (old code)   |    26 |   230,620 |         8,870 |
| 2026-12-11 02:35–03:10Z (fixed code) |   328 |    11,224 |            34 |

Each check now reads at most its configured `max`, which ranges from 3 to 60. `/api/rum` is 60
and runs on every page view. The post-fix hour 03:00Z read 30,297 rows across all queries.

**Routes.** `/pricing/`, `/for/agencies/`, `/for/publishers/`, `/tools/policy-scenario-lab/`,
`/monitoring/`, `/changelog/`, `/research/` and `app.crawlpact.com/sign-in`, plus `/`, `/status/`,
`/insights/` and `/compare/`, all returned 200. `POST /api/scenario-lab/evaluate` with an empty
body returned a 400 validation error, not a 500. Workers observability from 02:34Z to 02:50Z
logged 18 events, all `info`, with 0 errors.

### Production Lighthouse — accepted run (post-fix)

Workflow `production-lighthouse.yml`, run 48699356924 (2026-12-11 02:35–03:12Z, `028fad5`),
against `https://crawlpact.com`. Each page was measured 3 times; the table shows the medians.
The thresholds are unchanged: performance 85, accessibility 95, best practices 85, SEO 90,
LCP 3000 ms, CLS 0.1. No page redirected. This run replaces the not-accepted run above.

| Page                                                      | Perf | A11y |  BP | SEO | LCP ms | CLS | Console errors (max) |
| --------------------------------------------------------- | ---: | ---: | --: | --: | -----: | --: | -------------------: |
| `/`                                                       |   99 |  100 | 100 | 100 |   1645 |   0 |                    0 |
| `/pricing/`                                               |   99 |  100 | 100 | 100 |   1733 |   0 |                    0 |
| `/sample-report/`                                         |   99 |  100 | 100 | 100 |   1590 |   0 |                    0 |
| `/crawlers/amazonbot/`                                    |   99 |  100 | 100 | 100 |   1563 |   0 |                    0 |
| `/for/agencies/`                                          |   99 |  100 | 100 | 100 |   1615 |   0 |                    0 |
| `/platforms/cloudflare/`                                  |   99 |  100 | 100 | 100 |   1562 |   0 |                    0 |
| `/insights/`                                              |   99 |  100 | 100 | 100 |   1759 |   0 |                    0 |
| `/insights/robots-txt-noindex-bing-site-scan-case-study/` |   99 |  100 | 100 | 100 |   1657 |   0 |                    0 |
| `/compare/`                                               |   99 |  100 | 100 | 100 |   1594 |   0 |                    0 |
| `/compare/cloudflare-ai-crawl-control/`                   |   99 |  100 | 100 | 100 |   1605 |   0 |                    0 |
| `/tools/`                                                 |   99 |  100 | 100 | 100 |   1557 |   0 |                    0 |
| `/tools/policy-scenario-lab/`                             |   99 |  100 | 100 | 100 |   1727 |   0 |                    0 |
| `/monitoring/`                                            |   99 |  100 | 100 | 100 |   1736 |   0 |                    0 |
| `/changelog/`                                             |  100 |  100 | 100 | 100 |   1528 |   0 |                    0 |

Every page passes every threshold with 0 console errors. The two best-practices 96 scores from
the incident-affected run are gone, which confirms they came from the outage.

### RISK-061 and RISK-062 closed — 2026-12-13

These checks were read-only. Nothing was deployed, and no production row or Paddle object was
changed. Production still serves Worker `e3a7f80b-9558-428d-b251-a34b8db46a80` (`028fad5`), the
latest deployment (2026-12-11T02:34:02Z).

**RISK-061 (Paddle key least privilege), archived as ARC-045.** The natural daily checks after the
owner's 2026-12-10T05:22:14Z edit, from production D1:

| `paddle_api_key_checks` | `checked_at`             | `ok` | HTTP | `key_status` | `missing_permissions` | `scheduled_job_runs` |
| ----------------------- | ------------------------ | ---: | ---: | ------------ | --------------------- | -------------------- |
| id 3                    | 2026-12-11T03:00:20.965Z |    1 |  200 | active       | `[]`                  | #616 `completed`     |
| id 4                    | 2026-12-12T03:00:21.003Z |    1 |  200 | active       | `[]`                  | #623 `completed`     |
| id 5                    | 2026-12-13T03:00:20.997Z |    1 |  200 | active       | `[]`                  | #630 `completed`     |

All three rows are for account `slr_01ky57mne8yysmrbbjvq65rf43` and key
`apikey_01m9actny0srfh3akfjyhhn5fy`, with `expires_at` and `exposed_at` null. Paddle API
`GET /api-keys/apikey_01m9actny0srfh3akfjyhhn5fy` (2026-12-13, account
`slr_01ky57mne8yysmrbbjvq65rf43`) shows status `active`, `updated_at` 2026-12-10T05:22:14Z and
exactly `customer_portal_session.write`, `subscription.write` and `subscription.read`. The residual
is the key's lack of expiry; see `docs/deployment/PADDLE_LIVE_CONFIGURATION.md`.

**RISK-062 (D1 daily read limit), archived as ARC-046.** Cloudflare GraphQL
`d1AnalyticsAdaptiveGroups` for the production database:

| UTC date   | Rows read | Read queries | Note                                      |
| ---------- | --------: | -----------: | ----------------------------------------- |
| 2026-12-10 | 7,498,383 |        3,602 | Incident day; limit 5,000,000             |
| 2026-12-11 |   731,384 |        1,935 | 2.5 h on the old code, plus deploy checks |
| 2026-12-12 |    21,239 |          334 | First full day on the fix                 |
| 2026-12-13 |    19,224 |          308 | Partial day, to about 03:30Z              |

The 2026-12-10 total re-queried on 2026-12-13 is 7,498,383. The 7,312,410 recorded above was read
before the day ended. `d1QueriesAdaptiveGroups` for 2026-12-12 attributes 31 rows read to the
rate-limit lookup (`select "id" from "security_events" where … limit ?`) across 19 calls, which
is 1.6 rows per call. On 2026-12-10 the lookup averaged about 8,500 rows per call. The largest
reader on 2026-12-12 was the admin `scheduled_job_runs` list, with 9,805 rows across 35 calls. A
full day now reads about 0.4% of the free-tier allowance.

## Final production acceptance — 2026-12-14

This supplement records the final acceptance pass. Production code is unchanged: `crawlpact-web`
still serves Worker `e3a7f80b-9558-428d-b251-a34b8db46a80` (`028fad5`, deployed
2026-12-11T02:34:02Z). The only deploys this pass were to the separate scan-target Worker
`crawlpact-e2e-fixture`. Status labels: **PRODUCTION VERIFIED**, **INTEGRATION VERIFIED** (real
D1, the same library code, a simulated robots.txt fetch), **NOT VERIFIED**. Preview was not used
for these outcomes; see "Why not Preview" below.

### Release facts

| Item                     | Value                                                                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Production code / Worker | `028fad5` / `e3a7f80b` (100%); rollback target `a94a6a72`                                                                          |
| Main before this PR      | `9e43311` (#274: fixture variants and `deploy-e2e-fixture.yml`; no `crawlpact-web` runtime change)                                 |
| Migrations               | 49/49, latest `0049_security_events_rate_limit_index.sql` (production and Preview)                                                 |
| Registry / ruleset       | `2026.09.1` (`8d192f1d…`, 24 crawlers) / `rules_2026_12_1`; `rules_2026_10_1` retained inactive                                    |
| CI                       | #273 merge `4d3b086`: CI 49196855898 success. #274 merge `9e43311`: CI 49200862293, Preview 49200865063                            |
| Fixture deploys          | Run 49200890799 → `baseline-regression` (fixture Worker `a757f0ff`, 02:48:36Z); run 49201009622 → `standard` (`44e23b95`, ~02:50Z) |

### Outcome-class evidence matrix

All production rows used the classified internal QA account `CrawlPact Internal QA — Free`
(`88c1a6ef…`, `is_internal_test=1`, no grant, no billing). Domain `e2e-fixture.crawlpact.com`
(`75d23ec0…`), the CrawlPact-owned scan target. Baseline v1 (`b5d65ea1…`) was approved at
02:34Z from a saved scenario (`44d5fa3f…`) holding the fixture's `standard` robots.txt, path `/`,
25 crawler/path checks, under registry `2026.09.1` and ruleset `rules_2026_12_1`.

| Outcome class                                         | Initial policy → approved baseline                         | Versions at approval → at Verify                        | Subsequent policy                   | Expected → actual                                                                                                                   | Notification                                     | Evidence                                                                                                                                                      | Status                                                                                 |
| ----------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Match (precondition)                                  | `standard` → v1 from `standard`                            | 2026.09.1 / 12_1 → same                                 | `standard` (SHA-256 `db6ba1e0…`)    | match → **match**, 0 of 25 mismatches (02:34:17Z)                                                                                   | None (manual; correct)                           | Scan `f057a813…`, verification `2b34d862…`                                                                                                                    | **PRODUCTION VERIFIED**                                                                |
| **Website regression**                                | same                                                       | 2026.09.1 / 12_1 → same                                 | `baseline-regression` (`5cd89f22…`) | website_regression → **website_regression**, causes `[website]`; 1 of 25: GPTBot `/` expected blocked, observed allowed (02:49:01Z) | None (manual Verify never notifies; by design)   | Scan `0a1e0f8a…`, verification `f45a79b6…`; timeline `website_policy_change` 02:49:00Z, origin `website_policy`, purpose `training`; baseline v1 still active | **PRODUCTION VERIFIED**                                                                |
| Website regression — scheduled notification and dedup | —                                                          | —                                                       | —                                   | one `high_severity_policy_change` per baseline + outcome + file                                                                     | Created once; same file again → none             | `policy-workflows.integration.test.ts` ("classifies a matching, regressed and failed observation")                                                            | **INTEGRATION VERIFIED**; production NOT VERIFIED (see below)                          |
| Recovery after restore                                | v1                                                         | —                                                       | `standard` restored ~02:50Z         | match                                                                                                                               | —                                                | Scheduled 2027-01-01T00:30Z (Free quota: 2 manual rescans per domain per month, both used)                                                                    | **NOT VERIFIED yet**; fixture restoration itself verified (variant header and SHA-256) |
| **Registry-only change**                              | intent → v1 under release R1                               | R1 → R2 (adds one crawler) via `publishRegistryVersion` | unchanged                           | registry_only_change → **registry_only_change**, causes `[registry]`, 0 mismatches, `added: [NewBot]`; rollback to R1 → match       | None, even when scheduled                        | `baseline-version-attribution.integration.test.ts`                                                                                                            | **INTEGRATION VERIFIED**; production NOT VERIFIED                                      |
| **Ruleset-only change**                               | `User-agent: *` / `Disallow:` → v1 under `rules_2026_10_1` | 10_1 → 12_1 via `publishRulesetVersion`                 | unchanged                           | ruleset_only_change → **ruleset_only_change**, causes `[ruleset]`, 0 mismatches, `cellsChangedBySemantics > 0`                      | None, even when scheduled                        | same file                                                                                                                                                     | **INTEGRATION VERIFIED**; production NOT VERIFIED                                      |
| **Mixed change**                                      | intent → v1 under R1                                       | R1 → R2                                                 | TestBot block removed               | mixed_change → **mixed_change**, causes `[website, registry]`, mismatch TestBot `/private/x`, `added: [NewBot]`                     | Created once (scheduled); same file again → none | same file                                                                                                                                                     | **INTEGRATION VERIFIED**; production NOT VERIFIED                                      |

Prior verification rows are never rewritten: the registry-only test asserts the history
`match → registry_only_change → match` stays intact, and production shows `match` (02:34Z) then
`website_regression` (02:49Z) on the same active baseline.

### Why registry-only, ruleset-only and mixed are not production-verified

Approval and Verify live both read the **globally active** registry release and ruleset
(`approveBaseline` and `runManualRescan` call `getActiveRegistry`). There is no per-baseline or
per-scan version selection. A production registry-only or ruleset-only outcome therefore needs the
active release to change between an approval and a Verify, for every customer at once. Doing that
only for QA would mean publishing a fabricated registry release or flipping the live ruleset, both
of which this pass rules out. The production registry has one prior release (`2026.07.3`, 21
crawlers); rolling back to it would change every customer's scans.

**Why not Preview:** Preview's D1 has **no admin account** and only registry `2026.07.3`. Creating
an admin there would need a direct database write to `users.is_admin`, the kind of passkey-control
bypass this pass rules out. The new integration test is the closest honest substitute: it uses
real D1, the migrations, and the governance functions the admin release routes call.

**Scheduled notification in production:** a regression notifies only from a scheduled sweep, and
a sweep scans a domain 7 days after its last scan (`computeNextScanAt`). The internal QA accounts
are Free (no monitoring). Observing it needs a paid internal QA account, through a Super Admin
temporary grant with passkey step-up, and a fixture regression held across that domain's next
weekly sweep.

### Acceptance procedure for the next genuine release

Run this when a real registry release or ruleset is next published. Do not create one for QA.

1. Before publishing: as a classified internal QA account on a plan with Verify live quota,
   approve a baseline on `e2e-fixture.crawlpact.com` from a scenario holding the `standard`
   policy. For a ruleset release, include paths whose matching the new semantics change. Verify
   live → `match`. Record the baseline's `registry_version_id` and `ruleset_version_id`.
2. Publish the release through **Super Admin → Registry** (passkey step-up), as normal.
3. Verify live with the fixture unchanged. Expected: `registry_only_change` (or
   `ruleset_only_change`), causes of exactly one kind, 0 website mismatches, and the summary says
   the website did not change. No notification.
4. Mixed: dispatch `deploy-e2e-fixture.yml` with `baseline-regression`, Verify live → expected
   `mixed_change` with `website` plus the release's cause; restore `standard` and confirm the
   variant header.
5. Scheduled path: with a paid QA grant, keep `baseline-regression` deployed across the domain's
   next weekly sweep (03:00Z, at least 7 days after its last scan). Expect exactly one
   `high_severity_policy_change`; a second sweep with the same file adds none. Restore `standard`
   and revoke the grant.
6. Record each step in this file and archive RISK-063.

### Lightweight regression checks of completed work (read-only)

- **Paddle (RISK-060 ARC-043, RISK-061 ARC-045):** Paddle API `GET /api-keys/apikey_01m9actny0srfh3akfjyhhn5fy`
  (account `slr_01ky57mne8yysmrbbjvq65rf43`, 2026-12-14): active, exactly
  `customer_portal_session.write`, `subscription.write`, `subscription.read`, `expires_at` null.
  Natural `paddle_api_key_checks` ids 2–5 (2026-12-10…12-13, 03:00Z): all `ok=1`, HTTP 200,
  `missing_permissions` `[]`; every `paddle_api_key_check` job run `completed`. The key was not
  rotated; the replacement policy in `docs/deployment/PADDLE_LIVE_CONFIGURATION.md` stands.
- **D1 (RISK-062 ARC-046):** rows read per day (GraphQL `d1AnalyticsAdaptiveGroups`): 12-10
  7,498,383 (incident); 12-11 731,384; 12-12 21,239; 12-13 21,483; 12-14 to 02:40Z 222. The
  12-03…12-07 range was 264,936–460,623. The production `EXPLAIN QUERY PLAN` for the rate-limit
  lookup is `SEARCH security_events USING COVERING INDEX idx_security_events_rate_limit`. The
  lookup read 31 rows in 19 calls (12-12) and 104 in 23 (12-13), ≤ 5 per call. Largest reader on
  12-13: `select count(*) from findings` (27 calls, 10,800 rows, about 400 per call, an admin
  count that grows with the table; small today). Workers default usage model `standard`. No
  quota exhaustion since the fix.
- **Errors (Workers observability, 2026-12-11T02:34Z → 12-14T02:40Z):** 5,060 events: 5,058
  info, 1 warn (missing optional `/verticals/ai-crawlers` entry), 1 error. The error is the
  billing processor's designed fail-safe ("Billing state is ambiguous/incomplete … entitlement
  left unchanged") at 2026-12-11 ~02:57Z, while the owner's own account briefly had two active
  Agency subscriptions. One was cancelled at 03:30Z, and the account is back to one active
  subscription with an unchanged entitlement. No invocation errors (GraphQL
  `workersInvocationsAdaptive`: all `success` or `clientDisconnected`).
- **Scheduled jobs:** every 03:00Z job (`monitoring_sweep`, `notification_reconciliation`,
  `data_retention_purge`, `growth_collection`, `paddle_api_key_check`, `scheduled_plan_changes`)
  `completed` on 12-10, 12-11, 12-12 and 12-13.
- **Lighthouse:** run 48699356924 (`028fad5`, 2026-12-11) remains the accepted production run;
  no runtime change since, so it was not repeated.
- **Four-tier production proof:** unchanged from 2026-12-10 (above).

### Cleanup state

- Fixture restored to `standard`: header `X-Fixture-Robots-Variant: standard`, SHA-256 prefix
  `db6ba1e0ee2148f4`, identical to the long-standing content.
- QA domain `75d23ec0…`, its baseline and scenario stay until the 2027-01-01 recovery Verify,
  then are deleted by that run. No notifications were created.
- Live share links: 0 scenario shares, 0 client links (production D1, 2026-12-14).
- **Not cleaned up (owner action, passkey step-up):** temporary Solo grant `4e29a8b3…` on
  `CrawlPact Internal QA` (`0c87b0d7…`, created 2026-12-10 03:40Z outside the documented
  `— Free/Solo/Pro/Agency` set) is unrevoked, with expiry 2026-12-31. The account is not classified
  internal, so analytics count it as external. It has no billing customer, so the classification
  control accepts it. RISK-064.

### Growth review

The October 15 release's 60-day review is
`docs/baseline/2026-10-15-seo-geo-aeo-program/REVIEW_60_DAY_2026-12-14.md`.
