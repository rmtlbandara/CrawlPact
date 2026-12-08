# Policy workflows release — production release evidence (2026-12-08)

## Verdict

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

## Follow-ups

- **RISK-061 (owner):** narrow the key to `customer_portal_session.write`, `subscription.write`,
  `product.read` and `price.read`. Also consider setting an expiry: the daily check now alerts
  14 days and 3 days before it.
- **Next deploy:** ship the shared-scenario fixes from `fix/shared-scenario-headers-and-release-evidence`
  (404 status and keeping `no-referrer`).
