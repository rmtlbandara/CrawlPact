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

## Operational closure — 2026-12-14

This supplement records the operational-closure pass that followed the final acceptance. It uses
the same status labels, plus **SCHEDULED** (a dated, configured follow-up that has not run yet) and
**FAILED**. Commercial figures and Paddle identifiers that belong to the owner's own billing account
are kept out of this public repository; the owner has them in the closure report.

### Duplicate Agency subscription (2026-12-10 → 12-11): reconciliation

Read-only reconciliation from Paddle (live account, transactions, subscriptions, adjustments,
discounts), production D1 (`webhook_events`, `transactions`, `subscriptions`,
`billing_customers`, `temporary_entitlements`, `admin_audit_logs`) and the webhook processor.

- **Origin:**
  - 2026-12-10 03:40:42Z: `CrawlPact Internal QA` (`0c87b0d7…`) was created through normal
    sign-up.
  - About 03:41Z: it opened a live Agency checkout, with `custom_data.userId` = `0c87b0d7…`.
  - The email typed into checkout matched the owner's existing Paddle customer, so Paddle
    attached the purchase to that customer.
  - `findOrCreateBillingCustomer` resolved the billing customer by Paddle customer id alone, so
    the new subscription and its plan landed on the **owner's** account.
  - The QA account got nothing; the owner then gave it a temporary Solo grant ("for testing",
    03:50Z).
  - The owner's account briefly held two active Agency subscriptions. The billing processor's
    ambiguous-state safety stop fired once (2026-12-11 ~02:57Z) and left the entitlement
    unchanged, as designed.
- **Earlier occurrence:** the same pattern happened on 2026-09-11. A subscription opened by a
  second owner-held account (`custom_data.userId` `d651231b…`) landed on the owner's customer.
- **Cause:** a product defect (cross-account attribution), triggered by internal QA activity with
  an email that already belonged to another account. An ordinary customer can reproduce it by
  checking out from a second CrawlPact account with an email that already has a Paddle customer,
  or by typing another person's email.
  - The effect is misattribution: the other account receives the plan and the payer receives
    nothing.
  - It is not privilege escalation: the payer gains no access to the other account.
- **Payments:** the subscription that the 12-10 checkout created was paid **once**, at a deep test
  discount the owner applied at checkout.
  - The older Agency subscription's renewal due on 12-11 was **cancelled before any charge**. Its
    renewal transaction went to `canceled`, and the subscription was cancelled at its period end,
    03:30:22Z.
  - Its previous (November) renewal had already been **refunded** on 2026-11-19 by an
    approved Paddle adjustment.
  - Cancellation was therefore not the whole story: Paddle shows exactly one collected payment for
    the overlapping period, and no second charge.
- **Refund:** none recommended. There is no duplicate charge to reverse, and the single small
  charge was the owner's own deliberate test purchase. Nothing was refunded or adjusted in this
  pass.
- **Current state:** exactly one active subscription on the owner's customer, the one the 12-10
  checkout created. It is recorded locally on the owner's account; its next renewal date and amount
  are in the owner's closure report. No other live subscription exists.
- **Correction (#276):**
  - A **new** subscription whose checkout account differs from the account that owns the Paddle
    customer is now held: outcome `held_checkout_account_mismatch`, `webhook_events`
    `permanently_failed`, no entitlement change for either account.
  - Holding it raises a new critical alert, `billing.checkout_account_mismatch`.
  - Existing subscriptions keep processing unchanged. The ambiguous-state safety stop is
    unchanged.
  - Internal test accounts can no longer open a live (production-environment) checkout.
  - Tests: `checkout-account-mismatch.integration.test.ts` (real D1, through the real signed
    webhook route) and `checkout-eligibility-guard` (403 in production, 200 in sandbox).
- **Sandbox reproduction:** not performed. A sandbox checkout needs either a browser checkout with
  test cards on a hosted environment, which this agent's safety rules don't allow, or sandbox
  webhooks delivered to a local server through a tunnel. The defect is instead reproduced
  deterministically in the integration test with Paddle-shaped signed events, and the live
  production data above shows it happening twice.

### Weekly monitoring ran every 8 days (found and fixed 2026-12-14)

Production `scans` show weekly domains rescanned on 10-28, 11-05, 11-13, 11-21, 11-29 and 12-07,
eight days apart. The SRS (§526, §4693) says weekly.

- The next due time was set to the scan's completion (03:00:2x) + 7 days.
- A week later, the 03:00 sweep's claim, made at about 03:00:21, still found it seconds in the
  future, so the domain waited for the next day.
- #276 now schedules from the sweep start minus a 1-hour tolerance: weekly is 7 days and monthly
  is 30.
- Test: `monitoring.integration.test.ts`.

### #276 production deploy (2026-12-14)

- **Commit:** `ae4fcd686b576526690567a1b00596ef4d013eb1` (merge of #276). CI run 49210762922 passed
  on that exact commit.
- **Deploy:** `deploy-production.yml` run 49212144897, authorized by the owner for this fix. Worker
  version `f9d2a083-49e0-482c-aaac-23a8bcfd6f7c` at 100%, deployed 2026-12-14T04:34:43Z. Rollback
  target `e3a7f80b` (`028fad5`, same secrets). No migration.
- **Smoke:** the workflow's production smoke test passed 43/43.
- **Independent checks after the deploy:**
  - marketing pages (`/`, `/pricing/`, `/status/`, `/insights/`, `/compare/`) and the app's
    `/sign-in/` returned 200;
  - `/app/` and `/admin/` on the marketing host returned 308 to the app host; `/pricing/` on the
    app host returned 308 to the marketing host; signed-out `/app/` returned 302 to sign-in;
  - Workers observability showed no errors from 04:34:40Z to 04:50Z;
  - no open operational alerts; the fixture still serves `standard`.
- **Lighthouse:** not re-run. #276 changes only server-side billing and monitoring code, not page
  output, so the accepted run (48699356924) still applies.
- **Not yet observed in production:** a held mismatch. No such checkout has happened since the
  deploy, and none will be staged with a real payment. The held path is verified in integration
  against real D1 through the signed webhook route.

### Closure status

| Item                                              | Status                                                           | Evidence                                                                           |
| ------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Cross-account checkout attribution fix (#276)     | DEPLOYED — integration-verified; no production hold observed yet | Worker `f9d2a083`, deploy run 49212144897, smoke 43/43                             |
| Internal test accounts blocked from live checkout | DEPLOYED — integration-verified                                  | `checkout-eligibility-guard.integration.test.ts`; same deploy                      |
| Weekly cadence 8 → 7 days                         | DEPLOYED — first scheduled observation 2026-12-21/22             | `monitoring.integration.test.ts`; the 12-22 sweep check records the next due time  |
| Duplicate subscription reconciliation             | COMPLETE (read-only)                                             | Section above; no refund, no subscription change                                   |
| RISK-064 classify + revoke                        | OPEN — owner action                                              | D1 re-checked ~04:30Z: `is_internal_test=0`, grant unrevoked, no audit row         |
| Scheduled notification + de-duplication           | SCHEDULED                                                        | Procedure below; result due 2027-01-06                                             |
| January Free-account recovery                     | SCHEDULED                                                        | 2027-01-01T00:30Z, backup 01-02                                                    |
| RISK-063 registry/ruleset/mixed                   | NOT VERIFIED — waits for a genuine release                       | Re-verification due from 2026-12-28                                                |
| QA credential store                               | SECURED                                                          | Below                                                                              |
| Production health (read-only)                     | PASS                                                             | Below                                                                              |
| 90-day growth backlog                             | COMPLETE                                                         | `docs/baseline/2026-10-15-seo-geo-aeo-program/GROWTH_BACKLOG_90_DAY_2026-12-14.md` |
| Bing Webmaster restore                            | NOT DONE — needs the owner's Microsoft sign-in                   | Owner action                                                                       |

**Verdict: DEPLOYED — VERIFICATION INCOMPLETE.** RISK-063 and RISK-064 stay open. The scheduled
notification and the January recovery are dated runs that have not happened yet.

### Production health (read-only, 2026-12-14, before the #276 deploy)

- **Paddle:** the production key is active with exactly its three intended permissions. Health
  checks 4–6 recorded `ok=1`, including 2026-12-14 03:00Z. The key was not rotated.
- **D1 rows read:** 2026-12-12 ≈ 21k and 2026-12-13 ≈ 21k, far below the 5M/day limit after the
  RISK-062 fix.
- **Scheduled jobs:** all six jobs completed every day. No open operational alerts.
- **Errors:** no Worker invocation errors in Workers observability.
- **Hostnames:** marketing pages 200 on `crawlpact.com`; `/app/` and `/admin/` 308 to the app
  host; `/pricing/` on the app host 308 to the marketing host. The fixture serves `standard`
  (SHA-256 `db6ba1e0ee2148f4…`).

### January recovery task: scheduling reliability

- **Finding:** the three earlier one-shot follow-up tasks were created bound to the working thread
  (RISK-061 archive check 12-11 03:20Z, RISK-062 deploy 12-11 00:07Z, RISK-062 read check 12-13
  00:45Z). **All three were recorded `failed` and never delivered their prompt.** The work was
  done by hand later.
- **Probe:** a harmless unbound, fresh-session task was scheduled for 2026-12-14T04:05:00Z. It
  started at 04:05:04Z in its own worktree and answered at 04:05:14Z, so that configuration
  works.
- **Result:** the original thread-bound 2027-01-01 task was deleted and replaced by two unbound,
  fresh-session tasks with the same idempotent prompt:
  - **primary**, 2027-01-01T00:30Z (06:00 Asia/Colombo);
  - **backup**, 2027-01-02T00:30Z.
- **What each run does:**
  - checks production D1 first and stops if phase C already completed;
  - stops without touching the fixture if it isn't `standard`;
  - runs Verify at most once, because the Free quota is 2 per month.
- **What the runs need:**
  - the T3 app running, and this Mac awake and online, at the run time;
  - the Cloudflare API and GitHub CLI sessions still authorized;
  - the private QA passkey store (below).
- **If both runs are missed:** the QA Free account's January quota stays available. Anyone can run
  the same prompt by hand in January. The baseline, its verification history and the domain are
  kept until recovery is confirmed.
- **Status:** **SCHEDULED**.

### QA credential store

- **Contents:** one local directory outside the repository and iCloud-synced folders (0700, files
  0600). It holds only the four classified `CrawlPact Internal QA — Free/Solo/Pro/Agency`
  accounts' virtual passkeys and the harness. No owner or administrator credential.
- **No other copies:** nothing is tracked in git (`git ls-files`, `git log --all`), and the
  in-repo harness path is git-excluded. The temporary scratchpad copy was removed once it was
  confirmed byte-identical, so the harness now reads and writes the single store directly.
- **Backups:** Time Machine has no destination configured.
- **Lifecycle:** keep the store until the January runs and the scheduled-notification test finish.
  Then delete it, or delete the accounts' passkeys, and record which here
  (`docs/operations/INTERNAL_TEST_ACCOUNTS.md`).

### RISK-063 and RISK-064 status

- **RISK-064:** eligibility checks passed (active, non-admin, no billing customer, no domains, name
  prefix). The classification dialog was opened, then cancelled unsaved: the agent's permission
  policy refused to submit an administrative change in the owner's console. Production D1 at
  ~04:05Z showed `is_internal_test=0`, grant `4e29a8b3…` unrevoked, and no audit row. **Owner
  action; still open.**
- **RISK-063:** the registry-only, ruleset-only and mixed procedures are unchanged, and no
  artificial release was made.
  - **A genuine release is warranted soon.** The 180-day source re-verification falls due from
    2026-12-28 for the crawlers last verified 2026-07-01. DuckAssistBot has an official DuckDuckGo
    help page and is a candidate addition; it needs source verification through registry
    governance before publication.
  - **Scheduled notification:** in progress in the owner's own account; sweep 1 is due 2026-12-22
    (see below).

### Scheduled regression notification and de-duplication (RISK-063): in progress

**Setup, 2026-12-14.** The owner asked that their own account be used for all testing. The account
already has a monitoring plan (Agency, weekly), so no QA plan grant was needed. Steps 1–2 are done:

- The account saved the CrawlPact-owned fixture `e2e-fixture.crawlpact.com` (domain `de1936d0…`) and
  the standard-text scenario (`d6ebf588…`).
- It approved baseline v1 (`5e903242…`; registry `8d192f1d…`, ruleset `rules_2026_12_1`).
- Verify at 04:21:14Z returned `match` (manual trigger, scan `946e985a…`, verification
  `ba704939…`, 0 mismatches), with 0 notifications, as expected for a manual check.
- Production D1 shows `next_scan_at = 2026-12-21T04:21:13Z`, so the first scheduled scan is the
  **2026-12-22 03:00Z** sweep.

**How the sweep schedules work** (code `apps/web/src/lib/monitoring.ts`):

- The `monitoring_sweep` cron runs daily at 03:00Z. It claims active domains whose `next_scan_at`
  is at or before the claim time, about 03:00:21Z.
- A manual scan or Verify sets `next_scan_at` to now + 7 days.
- After a scheduled scan, `next_scan_at` is the sweep start − 1 hour + 7 days (#276; before #276 it
  was completion + 7 days, which gave an 8-day weekly cadence).
- Nothing else uses the fixture in production. The other fixture domains in D1 are soft-deleted or
  the Free QA domain `75d23ec0…`, which has no monitoring. CI's E2E tests assert only generic
  results.

**Schedule.** Steps 3–8 are unbound, fresh-session T3 tasks with idempotent prompts and backups. They
append to a private log next to the QA credential store.

| Step                                                             | When                                               | Expected evidence                                                                                                                                                                                                                           |
| ---------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3. Deploy `baseline-regression` with `deploy-e2e-fixture.yml`    | 2026-12-21 06:00Z (backup 18:00Z)                  | Header `baseline-regression`; SHA-256 differs from `db6ba1e0…`                                                                                                                                                                              |
| 4. Scheduled sweep 1                                             | 2026-12-22 03:00Z (checked 04:00Z)                 | `baseline_verifications` row with trigger `scheduled` and outcome `website_regression`. Exactly 1 notification with `source_type='baseline_verification'`. Any separate scan-to-scan policy-change notification is recorded on its own line |
| 5. Leave the regression in place                                 | Until sweep 2                                      | —                                                                                                                                                                                                                                           |
| 6. Scheduled sweep 2                                             | 2026-12-29 03:00Z (checked 04:00Z; 12-30 fallback) | A second scheduled `website_regression` for the same file; **still exactly 1 `baseline_verification` notification**                                                                                                                         |
| 7. Restore `standard` with the workflow and check the hash       | Right after sweep 2; by 12-30 at the latest        | Header `standard`; SHA-256 prefix `db6ba1e0ee2148f4`                                                                                                                                                                                        |
| 8. Scheduled recovery sweep                                      | About 2027-01-05 03:00Z (checked 01-06)            | `match`; no new regression notification                                                                                                                                                                                                     |
| 9. Cleanup: the owner deletes the domain and scenario in the app | After step 8                                       | Domain soft-deleted; scenario deleted                                                                                                                                                                                                       |

**Fixture conflict with the Free account's January recovery.** That task needs the `standard`
fixture at 2027-01-01T00:30Z. The 12-30 run restores the fixture even if sweep 2 has not been
observed, and records de-duplication as not observed.

**Contingencies:**

- **A sweep fails or doesn't run.** The `scheduled_job_runs` row shows it, and the
  `scheduler.missed` and `scheduler.stuck` alerts fire. The domain stays due, so wait for the next
  daily sweep. Never insert rows or change `next_scan_at` by hand.
- **A fixture deploy fails.** Re-dispatch the workflow. Its post-deploy check fails the run if the
  variant header doesn't match.
- **The scheduled tasks don't run** (Mac asleep or T3 closed). Run the same prompts by hand. The
  evidence stays in D1, and there's no time limit on reading it.

Never fabricate scheduled-job rows, notifications or timestamps. A manual Verify is never proof of a
scheduled notification. The 2027-01-06 task writes the result into this file.

## Final execution — 2026-12-14

This supplement records the last pass of 2026-12-14. Status labels are as above. Commercial
figures, Paddle identifiers and the owner's billing details stay out of this public repository.

### Status

| Item                                                        | Status                                                                | Evidence                                                                     |
| ----------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Ruleset 2026.12.2 (RFC 9309 status, sitemap, Applebot, `$`) | DEPLOYED — PRODUCTION VERIFIED                                        | #280 `14898b5`; Worker `0c570dea`; migration 0050; smoke 43/43; below        |
| Ruleset-only baseline outcome                               | PRODUCTION VERIFIED                                                   | Agency QA, verification `146e4384…`                                          |
| Mixed baseline outcome                                      | PRODUCTION VERIFIED (attribution); notification path integration-only | Pro QA, verification `b2efe9fd…`                                             |
| Registry-only baseline outcome                              | NOT VERIFIED — waits for the held registry release                    | Release candidate in `docs/registry/REGISTRY_REVERIFICATION_2026-12-14.md`   |
| Scheduled notification + de-duplication                     | SCHEDULED — fixture now switched by GitHub Actions                    | #279; sweeps 12-22 and 12-29; result 2027-01-06                              |
| January Free-account recovery                               | SCHEDULED                                                             | 2027-01-01T00:30Z, backup 01-02 (unchanged)                                  |
| Registry source re-verification                             | COMPLETE — release warranted, publication held                        | 23 of 24 confirmed unchanged; Bingbot source unreadable                      |
| Paddle test discount closed to new checkouts                | COMPLETE                                                              | Dashboard change 05:06Z; existing subscription unchanged                     |
| Billing reconciliation                                      | COMPLETE (D1); Paddle side last read 05:06Z                           | Below                                                                        |
| Held-subscription runbook                                   | COMPLETE                                                              | `docs/operations/RUNBOOK.md`, "Held subscription: checkout account mismatch" |
| RISK-064 classify + revoke                                  | OPEN — owner passkey step-up                                          | Below                                                                        |
| Growth review reminders (02-06, 02-12, 04-07)               | SCHEDULED                                                             | Three unbound T3 tasks                                                       |
| Production health, security scripts                         | PASS                                                                  | Below                                                                        |

**Verdict: DEPLOYED — VERIFICATION INCOMPLETE.** Everything that can be verified today is verified.
What remains depends on future events (the scheduled sweeps and recovery), on a registry release
that is deliberately held until those finish, and on one owner passkey action (RISK-064).

### Ruleset 2026.12.2 release

- **Why:** the 2026-12-14 RFC 9309 review of 2026.12.1 found four genuine defects. A 4xx
  robots.txt body (for example an HTML 404 page, or a 403 body containing `Disallow: /`) was parsed
  and scored as the site's policy, and a 429 counted as success (SRS FR-ROB-009, RFC 9309 §2.3.1.3).
  A missing `/sitemap.xml` cost 20 resource points, contradicting `/scoring`. Applebot's documented
  Googlebot fallback was not modelled. A trailing `$` did not count toward specificity.
  Release note: `docs/registry/RULESET_2026_12_2_RELEASE.md`. Score impact: RISK-065.
- **Replay:** behaviour is keyed to each scan's ruleset id. Before merge, a differential probe ran 14
  inputs × 2 presets through `main` and the branch: all 84 outputs under 2026.07.2, 2026.10.1 and
  2026.12.1 were byte-identical.
- **Gates:** PR CI run 49241409401 (quality and browser smoke) passed; `main` CI run 49243745683
  passed; Preview run 49246289411 passed, and Preview D1 then showed exactly one active ruleset,
  `rules_2026_12_2`.
- **Production:** `deploy-production.yml` run 49252309572 for `14898b5` (the one additional guarded
  deploy authorised for this pass). Migration `0050_ruleset_2026_12_2.sql` applied (50/50). Worker
  `0c570dea-b643-4f42-8dbc-8bf3b0861064` at 09:26:44Z. Bindings verified; smoke 43/43 on the first
  attempt. Production D1: only `rules_2026_12_2` active. `/methodology/` shows 2026.12.2.
- **Rollback:** roll the ruleset back to `rules_2026_12_1` with `rollbackRulesetVersion` **before**
  any Worker rollback (target `f9d2a083`), because older code does not know `rules_2026_12_2`.
- **Notifications:** a ruleset-only difference raises no policy-change notification, because change
  attribution compares content hashes and registry identity (RISK-065).

### Ruleset-only and mixed outcomes (RISK-063)

**Setup:**

- **Accounts:** the classified internal QA accounts `— Agency` and `— Pro`, both on the Free plan.
  Each saved a fresh fixture domain, with monitoring off.
- **Why two accounts:** Verify uses the manual-rescan quota (Free: 2 per domain per month).
- **Intent:** the e2e fixture's `ruleset-fallback` variant (#278): `standard` plus
  `User-agent: Googlebot` / `Disallow: /`, and no Applebot group. Apple documents that Applebot
  follows Googlebot rules when robots.txt does not mention Applebot. Under 2026.12.1 Applebot reads
  `*` (allowed); under 2026.12.2 it reads the Googlebot group (blocked). The website does not
  change between the two readings.
- **Tools:** the private Playwright QA harness, signing in through the real passkey sign-in with
  each account's stored virtual passkey. Chrome was not used for this step: the extension stopped
  responding at 07:47Z, before anything was applied.

| Time (UTC) | Step                                                       | Result                                                                                                                                                                |
| ---------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 07:43      | Fixture → `ruleset-fallback` (run 49237639245)             | Header `ruleset-fallback`; SHA-256 `7f04b0cdae566d40…`, equal to the intent text                                                                                      |
| 07:48:07   | Agency QA: domain `a59ab775…`, baseline v1 `36e0b392…`     | Registry `8d192f1d…`, ruleset `rules_2026_12_1`. Verify `0a640080…` (scan `2f93d7dc…`, 2026.12.1): **match**, 25/25 checks                                            |
| 07:48:35   | Pro QA: domain `360708a6…`, baseline v1 `dbadd55a…`        | Same registry and ruleset. Verify `3437733f…` (scan `59afc490…`): **match**                                                                                           |
| 07:49      | Fixture → `standard` (run 49238454590)                     | `standard`, `db6ba1e0ee2148f4…`                                                                                                                                       |
| 09:26      | Ruleset 2026.12.2 live (above)                             | —                                                                                                                                                                     |
| 09:27      | Fixture → `ruleset-fallback` (run 49254432497)             | `ruleset-fallback`, `7f04b0cdae566d40…`                                                                                                                               |
| 09:28:47   | Agency QA Verify `146e4384…` (scan `9cef74a5…`, 2026.12.2) | **`ruleset_only_change`**. Causes `[ruleset]`; 0 website mismatches; `cellsChangedBySemantics` 1 (Applebot); registry unchanged; 0 notifications                      |
| 09:28      | Fixture → `ruleset-fallback-regression` (run 49254613973)  | `ruleset-fallback-regression`, `ffb99fdcd91b71e0…` (the GPTBot group removed)                                                                                         |
| 09:29:45   | Pro QA Verify `b2efe9fd…` (scan `a79cf95b…`, 2026.12.2)    | **`mixed_change`**. Causes `[website, ruleset]`; 1 website mismatch (GPTBot, expected blocked, observed allowed); 1 ruleset cell; registry unchanged; 0 notifications |
| 09:30:36   | Fixture → `standard` (run 49254785735)                     | `standard`, `db6ba1e0ee2148f4…`                                                                                                                                       |
| 09:31      | Cleanup (app API, both accounts)                           | Domains soft-deleted, baselines retired, scenarios deleted (200). All 4 verification rows kept                                                                        |

Production D1 confirms every row above:

- the two 12.1 scans are labelled `rules_2026_12_1`, and the two later scans `rules_2026_12_2`;
- neither QA account has any notification.

**What this proves:**

- **Unchanged website, approved ruleset change:** a genuine, approved ruleset transition with an
  unchanged observed policy and an unchanged registry is attributed to the ruleset alone. It is
  not reported as a website regression, and history is preserved.
- **Website change plus ruleset change:** a controlled website change on top of it is attributed
  to both causes, and only the website-caused cell is listed as a mismatch.

**What it does not prove:** a manual Verify never sends a notification (by design), so the
notification for a _scheduled_ mixed change stays integration-verified only.

### Durable fixture scheduling (#279)

- **Problem:** the scheduled-notification test needs the fixture switched on 2026-12-21 and
  restored on 2026-12-30. Those switches had been T3 tasks on this Mac.
- **Fix:** a reviewed schedule (`apps/e2e-fixture/robots-schedule.json`) and an hourly GitHub
  Actions workflow, "Reconcile e2e fixture". The workflow compares the served variant header and
  SHA-256 with the schedule, and deploys only the fixture Worker when they differ.
- **Safety:**
  - runs from `main` only;
  - no dispatch inputs;
  - an allowlist check before deploy;
  - an invalid schedule fails safe to `standard`;
  - shares the fixture deploy concurrency group.
- **Proven:** manual run 49241185767 decided `standard` against a fixture serving `standard`, and
  skipped the deploy.
- **The four T3 fixture tasks were rewritten to collect evidence only**, with a manual fallback
  that agrees with the schedule:
  - "confirm regression live" on 2026-12-21 at 07:00Z and 18:00Z;
  - "sweep 2 / de-duplication" on 2026-12-29 at 04:00Z;
  - "de-duplication result + confirm restore" on 2026-12-30 at 08:00Z.
- **Schedule for steps 3 and 7 above:** the `baseline-regression` window runs from 2026-12-21T06:00Z
  to 2026-12-30T06:00Z. That covers sweeps 1 and 2 and the 12-30 retry. `standard` is restored
  automatically at the 12-30 06:17Z run, before the 2027-01-01 recovery check.

### Registry source re-verification and release decision

Full report: `docs/registry/REGISTRY_REVERIFICATION_2026-12-14.md` (primary sources only, fetched
2026-12-14).

- **Existing entries:**
  - 23 of the 24 crawlers have the same token, purpose, lifecycle and robots claims as their
    operators' current documentation.
  - Bingbot's page is rendered by JavaScript and could not be read, so its last-verified date must
    not be refreshed.
  - Four operators moved their source URLs; those are evidence-only updates.
- **Warranted additions:**
  - DuckAssistBot (DuckDuckGo; AI-assisted answers; DuckDuckGo states it is not used for training).
  - Google-Agent, which first needs a robots.txt compliance caveat in code.
- **Decision:** publication is **held** until the scheduled notification and recovery tests finish
  (after 2027-01-06). A new registry version now would change their expected outcomes: sweep 1
  would read mixed instead of a website regression, and the January recovery would read
  registry-only instead of match. The addition is accurate but not urgent.
- **Publishing:** it needs the owner's registry-release approval with a passkey step-up, following
  `REGISTRY_RELEASE_PUBLICATION_RUNBOOK.md`. A Verify on a fixture baseline approved under
  2026.09.1 then gives the registry-only acceptance check.

### Billing and Paddle

- **Test discount:** at 05:06Z the owner's 98% test discount was switched off for checkout in the
  Paddle dashboard. The production API key lacks `discount.write` by design and was not widened.
  The API then showed the code removed, and the discount still active and recurring.
- **The one subscription that uses it:** its renewal terms, update time and next billing date are
  unchanged. Renewals are not checkout redemptions. The two other high-percentage discounts have
  already reached their usage limits.
- **Reconciliation (production D1, read-only, about 07:30Z):**
  - one active subscription, whose period end matches Paddle;
  - no webhook since 2026-12-11;
  - the 20 `failed` webhook rows all date from the 2026-07-28/29 launch window;
  - alert `billing.ambiguous_subscription_state` resolved 2026-12-12;
  - no `checkout_account_mismatch` hold has fired since #276.
- **Paddle MCP:** the OAuth token expired later in the day (`invalid_access_token`), so Paddle was
  not re-read after 05:06Z. It needs an interactive re-authorization.
- **Catalog (D1):**
  - production prices: Solo, Pro and Agency, monthly and annual, at the approved public amounts;
  - legacy annual prices inactive for new checkout;
  - `plans.annual_price_usd_cents` is the documented retired column, used only for sort order.

### RISK-064

- **Unchanged since 04:05Z:** not classified, grant not revoked.
- **First attempt:** the classify action in the owner's admin session was refused server-side:
  "re-verify your passkey" (`RECENT_AUTH_WINDOW_MS` = 5 minutes).
- **The passkey requirement was preserved, not bypassed.** No database edit was used.
- **Remaining owner step:** see the final report.

### Production health and security (read-only)

- **Paddle key check:** `ok=1` on 12-12, 12-13 and 12-14 at 03:00Z. Key active, no expiry, no
  missing permissions.
- **Scheduled jobs:** all six completed on 12-13 and 12-14.
- **Operational alerts:** all resolved.
- **Scripts (local, `main` + docs):**
  - `repo-privacy:validate` PASSED;
  - `secrets:scan` clean;
  - `release:check` PASSED, with 1 warning (a 67-character Insight title);
  - `docs:validate` PASSED.
- **QA credential store:** the directory is 0700 and its files 0600. It holds only the four
  classified QA accounts.

### Search and growth data (read-only)

- **Google Search Console, 28 days (11-15 → 12-12):**
  - 6 clicks, 3.29K impressions, CTR 0.2%, average position 64.6;
  - impressions are led by crawler-name queries (googlebot, gptbot, google-extended,
    oai-searchbot);
  - indexing: 88 indexed and 100 not indexed. Of those, 75 are "page with redirect", the expected
    host and trailing-slash redirects;
  - sitemap: 103 URLs read successfully, and every sitemap URL returns 200.
- **Bing Webmaster Tools** (the owner's session was still signed in):
  - 0 clicks and 82 impressions in 3 months; 22 AI citations; 57 URLs indexed;
  - sitemap read on 12-11, 103 URLs;
  - new Site Scan: 103 pages, 0 errors, 103 warnings. Every warning is the decorative BrandMark
    `alt=""` reading, already accepted as RISK-039.
- **GA4, same window:**
  - 11 sessions, all Direct, none organic, while Search Console shows 6 clicks;
  - collection has data on only 22 days since 2026-09-17;
  - consent-gated analytics undercounts, so GA is not used as the traffic measure.
- **Growth review reminders:** unbound T3 tasks for 2027-02-06 (December release, 60-day),
  2027-02-12 (October release, 120-day) and 2027-04-07 (December release, 120-day). Each writes its
  review here through a PR.

## Targeted closure — 2026-12-14

Follow-up pass the same morning, after the final execution above. Nothing here redeployed
production; production still serves Worker `0c570dea` (`14898b5`).

### RISK-064 closed (ARC-047)

- **Before:** the owner reported the change as done, but production showed no classification, no
  revocation and no audit row (newest audit entry 2026-12-10). No admin write had reached the
  production Worker since 08:00Z. The owner's admin session dated from 02:32Z.
- **First attempt (Chrome, app.crawlpact.com, labelled "Production"):** the classify action was
  refused server-side: "This action requires you to re-verify your passkey". That is the 5-minute
  recent-authentication rule.
- **Re-verification:** the session was signed out, and a passkey sign-in was started. The owner
  approved it with Touch ID, which created a new admin session at 10:03:22Z. No authentication
  step was bypassed, and nothing was written to the database directly.
- **Actions (Super Admin UI):**
  - Users → `0c87b0d7…` → Classify as internal test, with the documented reason. The page
    confirmed "Classified as an internal test account".
  - Entitlements → the only active grant (CrawlPact Internal QA, solo, "for testing", expiring
    2026-12-31 03:50Z; checked against D1 as `4e29a8b3-5403-…` before acting) → Revoke. The page
    confirmed "Entitlement revoked".
- **Independent check (production D1, read-only):**
  - `is_internal_test=1`, and the plan is back to `free`;
  - `revoked_at` 2026-12-14T10:04:25Z, and no unrevoked grant remains;
  - audit id 15, `user.classify_internal_test`, at 10:03:52Z;
  - audit id 16, `entitlement.revoke`, at 10:04:25Z;
  - still one active subscription, and 8 internal-test accounts in total.
- **Metrics:** product analytics and admin revenue queries exclude `is_internal_test` accounts
  (`lib/admin/product-analytics.ts`, `lib/admin/revenue.ts`).

### Other unclassified accounts

- **Decision:** `d651231b…` and `5bbc368f…` were reviewed and left unclassified.
  `INTERNAL_TEST_ACCOUNTS.md` has the reasons.
- **Why not classify them:** neither name starts with `CrawlPact Internal QA`, which the
  classification rule requires.
- **`d651231b…`:** has billing history.
- **`5bbc368f…`:** nothing establishes who owns it.

### Scheduled tests under ruleset 2026.12.2

**Baselines replayed.** These are the two production baselines behind the scheduled tests, read
from D1:

- the owner's `5e903242…` (notification sweeps and Agency recovery);
- the Free QA `b5d65ea1…` (January recovery).

Both were approved under 2026.12.1 with identical expectations: 25 tokens, path `/`, CCBot and
GPTBot blocked. A new test, "scheduled acceptance baselines…" in `e2e-fixture-variants.test.ts`,
replays those exact expectations under 2026.12.2 with the real classifier. For both `standard` and
`baseline-regression`, `cellsChangedBySemantics` is 0: neither file has a Googlebot group or a `$`
rule.

**Expected outcomes, unchanged:**

| Step                          | Expected                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------- |
| Sweep 1 (2026-12-22)          | `website_regression`, cause `website`, GPTBot the only mismatch              |
| Sweep 2 (2026-12-29)          | `website_regression`, same file hash, so the notification dedupe key repeats |
| De-duplication                | still exactly 1 `baseline_verification` notification                         |
| Agency recovery (about 01-05) | `match`, not `ruleset_only_change`                                           |
| Free January recovery (01-01) | `match`                                                                      |

**Plan changes:**

- No baseline, timestamp or due date was changed.
- The 2027-01-06 evidence task now states these expectations, and treats any other production
  outcome as a finding.

**Scheduled mixed-change notification:** the existing schedule cannot produce one, because the
ruleset change does not touch these cells. The acceptance procedure for the next genuine registry
or ruleset release is in RISK-063.

### Paddle connector restored and re-checked

- **Connection:** the Paddle connector answered again (seller `slr_01ky57…`, CrawlPact). No
  re-authorization was needed.
- **One active subscription:** next billing 2027-01-10. No scheduled change. Last updated
  2026-12-10, so it is unchanged since before this pass.
- **Test discount:** no code, `enabled_for_checkout` false, still attached to that subscription.
  The two other 98% codes have reached their usage limit (2/2).
- **No duplicate charge:** the only completed transaction since 2026-11-11 is the 2026-12-10
  checkout. The 12-11 `ready` row is a zero-charge payment-method-change transaction.
- **Webhooks:** none since 12-11 (6 processed, 1 ignored). No checkout-account mismatch hold.
- **Key health:** `ok=1` daily on 12-12, 12-13 and 12-14, with no missing permissions. The key
  keeps its restricted permission set (ARC-045).
- **Changes:** nothing was changed in Paddle.

### Registry candidate preparation

- **Bingbot:** its JavaScript-rendered source page was read in Chrome and matches the registry:
  token `bingbot`, the standard crawler (`search`), active, and it honours robots.txt. All 24
  entries are now verified. See the addendum in `docs/registry/REGISTRY_REVERIFICATION_2026-12-14.md`.
- **Google-Agent robots caveat:** not shipped yet. The caveat consistency test requires a crawler
  page alongside it, and that page cannot go live before the crawler is in the active registry. So
  the caveat, its page and the DuckAssistBot page belong in the release-candidate PR.
- **Next step:** an unbound T3 task on 2027-01-07 (`d2beafdc`) checks that the scheduled tests have
  finished, re-fetches every source, and opens that PR without automerge. Publication stays an
  owner action with a passkey step-up.

### RISK-065 re-checked

`scan_diffs`, the only place a ruleset-only difference is labelled `website_drift`, is only
written, never read:

- no page, API, export or notification uses it;
- the customer-visible timeline and notifications come from change attribution, which is correct
  for ruleset-only changes;
- policy evaluation is unaffected.

Customer-facing impact today: none. No runtime change was made.

### Fixture reconciler: the GitHub schedule had not fired yet

- **Checked:**
  - workflow "Reconcile e2e fixture" is active on `main`;
  - Actions is enabled;
  - the trigger config is correct;
  - the fixture serves `standard` (`db6ba1e0…`), which matches the schedule.
- **Problem:** GitHub created no scheduled run at 08:17, 09:17 or 10:17Z. Polled until 10:57Z. The
  only run is the manual dispatch 49241185767. GitHub's scheduler is best-effort, and newly added
  schedules can start late. Nothing has failed yet, because no switch is due before 2026-12-21
  06:00Z.
- **Change (this PR, CI workflow only, no app deploy):**
  - the cron is now `17,47 * * * *`, which re-registers the schedule and adds a second run each
    hour; a run deploys only when the served file differs;
  - the runbook now says to confirm scheduled runs exist before relying on them.
- **Fallbacks kept:**
  - the T3 tasks on 2026-12-21 at 07:00Z and 18:00Z deploy `baseline-regression` through the
    manual workflow if the reconciler has not;
  - the 2026-12-30 08:00Z task restores `standard`.
    Those fallbacks run on the owner's Mac. They are the only remaining local dependency for fixture
    switching, and they apply only if GitHub's schedule keeps failing.
- **Check scheduled:** an unbound T3 task on 2026-12-16 06:00Z reports whether scheduled runs have
  started. It changes nothing.

### Health (read-only, about 10:00Z)

- **Alerts and jobs:** no open alerts. All six 03:00Z jobs completed on 12-13 and 12-14:
  - `monitoring_sweep` selected 0 domains (the owner's fixture domain is next due 2026-12-21
    04:21Z);
  - growth collection: `gsc=ok`.
- **Database:** migrations 50/50, the only active ruleset is `rules_2026_12_2`, the active
  registry is still 2026.09.1.
- **Hosts and headers:**
  - `crawlpact.com/app` returns 308 to `app.crawlpact.com/app`;
  - an anonymous request to `/admin/` returns 302 to `/sign-in`;
  - both hosts send HSTS with preload, CSP, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy and
    Permissions-Policy.
- **Bing Webmaster Tools:** the session is still signed in: 0 clicks and 82 impressions over
  3 months, unchanged from the morning's evidence.

## Self-restoring fixture — 2026-12-14 (writing-block-49)

The fixture no longer depends on any scheduler. The Worker `crawlpact-e2e-fixture` bundles the
reviewed `apps/e2e-fixture/robots-schedule.json` and selects the robots.txt variant on every request
from that request's UTC time (`selectRobotsVariant`, #283). Entering a window and restoring
`standard` at its end need no deploy, no cron (GitHub or Cloudflare), no laptop and no manual step.
Invalid input of any kind fails safe to `standard`. Nothing in a request can steer the choice.
Responses are `no-store`. Manual overrides are deploy-time vars that last at most 4 hours, expire by
themselves and never beat an active window. Nothing deployed to `crawlpact-web`, D1 or the ruleset.

### Deployed (fixture only)

- **#283 merged** as `46f1a91`, 13:20Z. Push-triggered run 49295764419 of "Deploy e2e fixture":
  every step passed, including the post-deploy check (GET and HEAD, hash, cache header). Fixture
  version `2eb5feed`.
- **Live after deploy (13:21Z):**
  - `200`, `X-Fixture-Robots-Variant: standard`, `X-Fixture-Robots-Source: default`,
    `Cache-Control: no-store`, SHA-256 `db6ba1e0…`;
  - HEAD returns the same headers with an empty body;
  - a request carrying `?variant=baseline-regression`, an `X-Fixture-Robots-Variant` header and a
    `variant` cookie still received `db6ba1e0…`.
- **Unchanged:** `crawlpact-web` is still on version `0c570dea`, D1 is at 50/50 migrations, the
  active ruleset is `rules_2026_12_2`, the active registry is `2026.09.1`, and the fixture has no
  Cloudflare cron triggers.

### Live proof: time-based expiry with no deploy

The 13:00–13:15Z schedule window shipped in #283 had passed before CI finished, so the first live
proof used a bounded override. The scheduled-window proof follows below.

| Time (UTC)          | Event                                                                                               | Served                                                         |
| ------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 13:21:36            | Dispatch run 49296015889: `override_variant=baseline-regression`, 10 minutes, typed confirmation    | —                                                              |
| 13:22:08            | Fixture version `5631705f` deployed, override `13:21:42Z → 13:31:42Z` (recorded in the run summary) | —                                                              |
| 13:22:26 … 13:31:38 | Polled every 20 s                                                                                   | `baseline-regression`, source `override`, `5cd89f22…`          |
| 13:31:58            | First poll after expiry                                                                             | `standard`, source `default`, `db6ba1e0…`; check script exit 0 |

At 13:32Z the live version was still `5631705f`: there was no deploy in between. The Worker restored
`standard` by its own clock check.

### Live proof: scheduled window, entered and left with no deploy

- **Missed attempts:**
  - **17:30–17:45Z on 2026-12-14** (#284, fixture version `e4c6372e`): deployed, but not observed,
    because the observing host slept through it. It is not counted as evidence.
  - **19:00Z and 20:00Z:** both began before CI finished. The E2E job hit the known dev-server
    timeout flake, unrelated to the JSON-only change.
- **The counted window:** 2026-12-15 04:00–04:15Z, a reviewed PR (#287, `8c4360c`). Its
  push-triggered run 49450013165 deployed fixture version `42c0b88a` at 02:50:28Z. That was the
  last deploy before, during and after the window.
- **Polling:** every 30 s from 02:48Z to 04:25Z, 214 responses, every one `200` and `no-store`:

| Polls (UTC)         | Count | Variant               | Source     | SHA-256     |
| ------------------- | ----- | --------------------- | ---------- | ----------- |
| 02:48:58 … 03:59:46 | 165   | `standard`            | `default`  | `db6ba1e0…` |
| 04:00:17 … 04:14:59 | 30    | `baseline-regression` | `schedule` | `5cd89f22…` |
| 04:15:29 … 04:24:39 | 19    | `standard`            | `default`  | `db6ba1e0…` |

- **What it proves:** the Worker entered the window within 17 s of 04:00:00Z and left it within
  30 s of 04:15:00Z, with no deploy and no cron. This is the same mechanism that serves the
  2026-12-21 → 2026-12-30 window.
- **No side effects:**
  - no scan and no baseline verification touched any fixture domain after 2026-12-14T14:00Z;
  - the owner's domain `de1936d0…` is still active, next due 2026-12-21T04:21Z;
  - the Free QA domain `75d23ec0…` is paused;
  - all six 2026-12-15 03:00Z jobs completed;
  - `crawlpact-web` is still `0c570dea`; migrations 50/50, ruleset `rules_2026_12_2`, registry
    `2026.09.1`.

### Monitor, not reconciler

GitHub never fired a scheduled run of the deploying reconciler: 08:17, 09:17, 10:17 and 11:17Z
were all missed, and so was the `17,47` change. It is replaced by a read-only "Check e2e fixture"
workflow, which has no environment, no secrets and no deploy step. It runs hourly and on demand, and
it fails loudly if the live fixture does not serve what the schedule requires. Nothing depends on
it firing. The dated T3 evidence tasks (2026-12-16, 12-21 ×2, 12-29, 12-30, 2027-01-06) now run the
same check script. Their only fallback is to redeploy `main` (`override_variant=none`) if the live
Worker is stale.

### Rollback

- Fixture only. Revert the schedule or code PR; the merge redeploys.
- Dispatch "Deploy e2e fixture" with `none`.
- `wrangler rollback` for `crawlpact-e2e-fixture` (previous version `66c465e0`, the pre-#283
  env-var Worker, which serves `standard`).
- None of these touches `crawlpact-web`.

## Pre-activation release — 2026-12-15

What shipped (commit `079ba80`):

- **Dependency/security upgrade.** astro 7.5.1, react 19.3.1, @astrojs/react 7, SimpleWebAuthn 14 with
  `supportedAlgorithmIDs` pinned to the v13 defaults, zod 4.6.7, web-vitals 6, toolchain, and scoped
  overrides. `pnpm audit` reports 0 advisories.
- **Node 22.24.0.**
- **Drizzle bound-parameter redaction** (RISK-066).
- **The Google-Agent caveat (#285).** It is inert until Google-Agent is in the active registry.

Nothing changes the registry, ruleset, migrations, reference data or scan evaluation code.

| Evidence                | Value                                                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Main CI (exact SHA)     | run `49570520076`, first attempt, 0 flaky                                                                        |
| Preview                 | run `49573400030`: deploy, bindings, smoke, Lighthouse all passed                                                |
| Production workflow     | `deploy-production` run `49581458359`, typed confirmation, `commit_sha=079ba80f9b233d0fbe4a4f5c79c2e4321d305439` |
| Release-order preflight | OK: active 2026.09.1 (24 crawlers); 22 pages and 24 seed crawlers active; pending [Google-Agent]                 |
| Build artifact          | sha256 `162a76396b5a0d4949884a10ec21c7a9b2917bef14de1c2a9552d7c654c9b3c0`, 803 files                             |
| Migrations              | none to apply (50/50, last `0050_ruleset_2026_12_2.sql`)                                                         |
| Worker                  | version `86d2c004-788a-4e2b-b456-4fa221973b30`, deployment `c835c495`, 100% traffic                              |
| Smoke                   | 43/43, first attempt                                                                                             |
| Registry / ruleset      | 2026.09.1 (`8d192f1d…`, checksum `9a4f1430…`) / 2026.12.2, both unchanged                                        |
| Crawler master data     | 24 crawlers, 9 operators; no Google-Agent or DuckAssistBot rows                                                  |
| Public pages            | `/crawlers/google-agent/` and `/crawlers/duckassistbot/` 404; sitemap 103 URLs without them                      |
| Authenticated           | owner session: Overview and Account render, no console errors                                                    |
| Errors                  | Workers Logs: 0 error-level events after the deploy                                                              |
| Rollback                | Worker `0c570dea` (`14898b5`), compatible with ruleset 2026.12.2                                                 |

A real passkey ceremony on SimpleWebAuthn 14 has not yet happened in production. The owner's
Super Admin step-up for the registry publication (controller step 9) will be the first one. CI e2e
and the auth-flow integration suite already exercise registration and sign-in on v14.

### Pre-window schedule check — 2026-12-15, after the release

These are read-only production checks for the 2026-12-21T06:00Z → 2026-12-30T06:00Z regression
window. Nothing was written.

| Item                       | Production value                                                                                                                                          |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monitoring sweep           | `monitoring_sweep`, cron `0 3 * * *`; 8/8 runs completed since 12-08, the latest at 2026-12-15T03:00:20Z (3 domains, 3 scans, 0 failed)                   |
| Owner fixture `de1936d0…`  | active, weekly, `next_scan_at` 2026-12-21T04:21:13Z, 0 failures, no scan lock                                                                             |
| Sweep 1                    | 2026-12-22 03:00Z: the 12-21 03:00Z sweep runs before the domain is due. Inside the window                                                                |
| Sweep 2                    | 2026-12-29 03:00Z, or 12-30 03:00Z if the 12-22 scan finishes after the sweep start. Both are before the window ends at 06:00Z                            |
| Owner baseline `5e903242…` | active v1; registry `8d192f1d…`, ruleset `rules_2026_12_1`, approved 2026-12-14T04:21Z; one manual `match`                                                |
| Free QA `75d23ec0…`        | paused, frequency `none`, so the sweeps never select it. Baseline `b5d65ea1…` active, with the same registry and ruleset                                  |
| Eligibility and quota      | owner on Agency (active; weekly monitoring; 5 of 100 saved domains, all monitored). The current period ends 2027-01-10, so renewal falls after the window |
| Attribution now            | active registry 2026.09.1 (`8d192f1d…`), active ruleset 2026.12.2                                                                                         |
| Fixture                    | serves `standard` (`db6ba1e0…`). The bundled schedule has the `baseline-regression` window 12-21 06:00Z → 12-30 06:00Z                                    |

The ruleset difference does not change the expected outcomes listed under "Scheduled tests under
ruleset 2026.12.2". Neither file has a Googlebot group or a `$` rule, and both return 200, so sweep 1
is still expected to give `website_regression`. No due date, baseline or quota was modified.
