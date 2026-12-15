# Runbook

Operational procedures, citing real routes/functions/commands only — nothing here is
hypothetical. Updated Part 3 Step 20 to correct sections that were placeholders in Part 1 and are
now real, built features.

## Deploying (automated — normal path)

**This section is stale as of 2026-07-27 and kept only for the manual/emergency procedure below.**
The normal deploy path since then is GitHub Actions: `.github/workflows/deploy-preview.yml` runs
automatically after `CI` succeeds on `main`; `.github/workflows/deploy-production.yml` is
`workflow_dispatch`-only, requiring a commit SHA and a typed `"DEPLOY PRODUCTION"` confirmation —
see `docs/deployment/GITHUB_ACTIONS_DEPLOYMENT.md`. Never use direct local `wrangler deploy` as a
shortcut around that gate; it bypasses the CI/binding/smoke-test verification the workflow
provides. The manual steps below remain as a genuine emergency fallback (e.g. GitHub Actions
itself is down) and for local diagnosis.

## Deploying (manual — emergency fallback only)

Project rule: no production deployment without explicit, in-the-moment permission, whether via
the workflow above or manually. To deploy manually once authorised:

```bash
pnpm install
pnpm build
wrangler d1 migrations apply crawlpact-db --remote --config apps/web/wrangler.jsonc
wrangler deploy --config apps/web/dist/server/wrangler.json
```

**The deploy target is `apps/web/dist/server/wrangler.json`, not `apps/web/wrangler.jsonc`.**
`apps/web/wrangler.jsonc` is the hand-authored _source_ config (bindings, vars, secret names,
cron); `@astrojs/cloudflare` reads it during `astro build` and regenerates a fully-resolved,
already-bundled deploy config at `dist/server/wrangler.json` (with `main: "entry.mjs"` and
`no_bundle: true`). Running `wrangler deploy` directly against `wrangler.jsonc` (with `main:
"./src/worker.ts"`) fails — Wrangler's own esbuild pass cannot resolve Astro's internal virtual
module specifiers (`virtual:astro-cloudflare:config`, `astro:static-paths`, `virtual:astro:app`),
which only resolve inside Astro's own Vite build. Confirmed by an actual failed deploy attempt,
2026-07-26 — this was previously an open, unconfirmed suspicion in `IMPLEMENTATION_STATUS.md`.

For **preview**, set `CLOUDFLARE_ENV=preview` before building so Astro reads `env.preview`'s
vars/D1/KV from `wrangler.jsonc` and bakes the correctly-scoped values (including the worker name
`crawlpact-web-preview`) into the regenerated config:

```bash
CLOUDFLARE_ENV=preview pnpm --filter @crawlpact/web build
wrangler d1 migrations apply crawlpact-db-preview --remote --config apps/web/wrangler.jsonc --env preview
wrangler deploy --config apps/web/dist/server/wrangler.json
```

Rebuild (without `CLOUDFLARE_ENV`) before deploying production again — the generated config is
overwritten by whichever environment was last built.

## Rotating secrets

Set via `wrangler secret put <NAME> --config apps/web/wrangler.jsonc`. Never in `wrangler.jsonc`
itself (that file is committed) — only non-secret `vars` belong there.

### Paddle server API key (`PADDLE_API_KEY`)

Paddle API keys can expire. The first live key expired on 2026-10-24 and broke the billing
portal, plan changes and admin resync for six weeks (RISK-060). To replace the key:

1. In Paddle, go to Developer tools → Authentication and create a key with
   `customer_portal_session.write` and `subscription.write`, plus `product.read` and `price.read`
   for `scripts/paddle-catalog-verify.ts`. Grant nothing else. If you set an expiry, add a
   reminder for two weeks before it.
2. From your own terminal, in `apps/web`, run
   `npx wrangler secret put PADDLE_API_KEY --name crawlpact-web` and paste the key at the hidden
   prompt. Never put the key in chat, a doc or a commit.
3. Revoke the old key in Paddle.
4. Record the new key id and expiry in `docs/deployment/PADDLE_LIVE_CONFIGURATION.md`.
5. The next daily `paddle_api_key_check` run, at 03:00 UTC, records the new key. Any
   `billing.paddle_api_key_*` alert resolves on its own once a healthy check is recorded.

A secret change creates a new Worker version. Any later rollback must target a version that
carries the current secret.

## Maintenance mode (SRS §28.17)

Implemented since Part 3 Step 11. Toggled via the runtime-configuration key `maintenance_mode`
(one of two `HIGH_IMPACT_KEYS` requiring extra confirmation in the admin UI). When on: the public
site stays online, the customer dashboard becomes read-only (enforced in
`lib/auth/require-session.ts` for every non-safe HTTP method), new anonymous audits are blocked
(`pages/api/audit/index.ts`), the scheduled monitoring sweep is skipped (`worker.ts`), Paddle
webhooks keep processing, and Super Admin itself stays fully operational (administrators are
exempt from the dashboard-read-only check, so the person managing the incident isn't locked out).

**To activate**: go to `/admin/settings` (Runtime settings) and toggle "Maintenance mode," or call
the underlying route directly:

```
POST /api/admin/settings/maintenance_mode
{ "value": "true", "reason": "<why — required, min 3 chars, goes to the audit log>" }
```

This route requires an authenticated Super Admin session with a **recent** passkey
authentication (step-up) — it cannot be scripted with a bare API key or curl alone; use the admin
UI, which handles the WebAuthn re-authentication prompt.

## Pausing the scheduled monitoring sweep

Separate from maintenance mode — use this when the scanner itself is misbehaving (e.g. causing
abuse complaints or hammering a target) but the rest of the product should stay normal. Toggled
via the runtime-configuration key `scheduler_paused` (also a `HIGH_IMPACT_KEY`), same route shape:

```
POST /api/admin/settings/scheduler_paused
{ "value": "true", "reason": "..." }
```

Enforced in `worker.ts`'s `scheduled()` — the cron sweep records a "skipped" `scheduled_job_runs`
row with this reason instead of claiming/scanning domains. Paddle webhooks and the public site
are unaffected.

## Scheduled job monitoring

`worker.ts`'s `scheduled()` writes a row to `scheduled_job_runs` on every cron tick, for both the
monitoring sweep and the daily data-retention purge (plus notification reconciliation, scheduled
plan changes, and — Phase 14 — operational-alert evaluation). Since Part 3 Step 7, this is surfaced
in the admin UI at `/admin/jobs` (list of runs) and `/admin/health` (missed/overlapping/stuck/
high-failure-rate anomaly detection — `lib/admin/scheduler.ts`'s `detectSchedulerAnomalies`), not
just a raw table. **Phase 14**: `/admin/operations` additionally surfaces the same anomalies
alongside capacity, deduplicated operational alerts, and reliability trends in one unified view —
see `docs/operations/OPERATIONAL_ALERT_MODEL.md`. Manual query if needed:

```bash
wrangler d1 execute crawlpact-db --remote --config apps/web/wrangler.jsonc \
  --command "SELECT * FROM scheduled_job_runs ORDER BY started_at DESC LIMIT 10;"
```

## Rolling back a bad deploy

`wrangler deploy` has no built-in rollback; redeploy the previous known-good commit. Database
migrations are forward-only (see `docs/data/MIGRATION_POLICY.md`) — a bad migration needs a new
forward-fix migration, never editing or deleting an applied one.

## Rolling back a bad registry or ruleset release

Since Part 3 Step 8, this has real admin tooling instead of requiring a raw D1 edit:

```
POST /api/admin/registry/releases/:versionId/rollback   { "reason": "..." }
POST /api/admin/registry/rulesets/:versionId/rollback   { "reason": "..." }
```

(`lib/admin/registry.ts`'s `rollbackRegistryVersion`/`rollbackRulesetVersion` — repoints
`is_active` back to the target version; never deletes the bad release, since release history is
immutable per FR-REG-007). Use `/admin/registry/releases` (or `/rulesets`) in the UI, which also
shows `compareRegistryVersions`'s diff and lets you run `getAffectedDomains`/
`scheduleReEvaluation` to force a fresh re-scan of every domain the bad release affected.

## Scheduled e2e fixture variants

The e2e fixture (`e2e-fixture.crawlpact.com`, Worker `crawlpact-e2e-fixture`) is a
CrawlPact-owned scan target. Production acceptance tests of Policy Baseline & Verify (RISK-063)
switch its robots.txt between version-controlled variants (`apps/e2e-fixture/src/worker.ts`).

- **Schedule:** `apps/e2e-fixture/robots-schedule.json` lists UTC windows `[from, to)` with a
  variant and a purpose. Outside every window the fixture serves `standard`. Windows may not
  overlap or last more than 14 days. The file also pins each variant's SHA-256, and a unit test
  keeps those hashes equal to the served content. Past windows stay in the file as history.
- **Request-time switching (since 2026-12-14):**
  - The schedule is bundled into the fixture Worker, which evaluates it on every robots.txt
    request against the request's UTC time (`selectRobotsVariant`, logic in
    `apps/e2e-fixture/src/schedule.mjs`).
  - Switching into a window and restoring `standard` at its end need no deploy, cron, laptop or
    manual step.
  - Anything invalid fails safe to `standard`: the schedule, the clock, or a variant this build
    lacks.
  - Responses carry `Cache-Control: no-store`, `X-Fixture-Robots-Variant`, and
    `X-Fixture-Robots-Source` (`schedule`, `default`, `override` or `failsafe`).
  - Nothing in a request can change the choice: query, header, cookie and method are all ignored.
- **Changing the schedule** needs a reviewed PR to `main`. The merge deploys the fixture through
  `deploy-e2e-fixture.yml` (push trigger, fixture paths only). That run verifies the live response
  against the schedule (GET and HEAD, SHA-256, cache header) with `scripts/e2e-fixture-check.mjs`.
  Preview what the schedule says at any time with
  `CHECK_NOW=2026-12-22T03:00:00Z node scripts/e2e-fixture-check.mjs`.
- **Check the live fixture any time:** `node scripts/e2e-fixture-check.mjs`. It is read-only and
  exits 1 on a mismatch.
- **Manual override:** dispatch `deploy-e2e-fixture.yml` from `main`, with:
  - the typed confirmation `DEPLOY FIXTURE`;
  - an allowlisted `override_variant`;
  - `override_minutes` from 1 to 240.

  The override:
  - is written as deploy-time vars with its approved `[from, until)`;
  - is recorded in the run's summary (who and when);
  - expires by itself;
  - is ignored while a schedule window is active, so it cannot hold up a scheduled test or its
    restoration.

  Dispatching with `none` redeploys the schedule alone, which ends any override immediately.

- **Monitor (read-only):** `.github/workflows/check-e2e-fixture.yml` runs the check hourly
  (minute 23) and on demand. It has no environment, no secrets and no deploy step, and it accepts
  an active bounded override. A failed run means the live fixture does not serve what the schedule
  requires (stale deployment, rollback or outage). Fix it by dispatching `deploy-e2e-fixture.yml`
  with `none`. Nothing depends on this schedule firing: GitHub's scheduler is best-effort, and on
  2026-12-14 it fired none of the first four hourly runs of the deploying reconciler that this
  monitor replaced.
- **Emergency stop:** revert the schedule change (the revert's merge redeploys), or dispatch
  `deploy-e2e-fixture.yml` with `none` after a schedule PR removes the window. The previous
  fixture version can also be restored with `wrangler rollback` for `crawlpact-e2e-fixture` only.
  Never touch `crawlpact-web`.

## Reconciling a subscription against Paddle

Since Part 3 Step 4. If `/admin/subscriptions` shows an `entitlementMismatch` (local `plan_id`
disagrees with the subscription's real plan) or a recorded `syncError`:

```
POST /api/admin/subscriptions/:subscriptionId/resync   { "reason": "..." }
```

(`lib/admin/subscriptions.ts`'s `resyncSubscription` — makes a real Paddle API call via
`getSubscription`, not a local-only guess; on failure it honestly records `syncError` rather than
claiming success.)

## Held subscription: checkout account mismatch

Since #276 (2026-12-14). Paddle reuses an existing Paddle customer when the email typed into
checkout already belongs to one. When a **new** subscription arrives whose checkout account
(`custom_data.userId`) differs from the account that owns that Paddle customer, the webhook
processor holds it (`lib/billing/webhook-processor.ts`, outcome `held_checkout_account_mismatch`):
no subscription row is written and **neither** account's entitlement changes. The payment itself
has still been taken by Paddle, so a held subscription always needs a human decision.

**Detect.** A critical `billing.checkout_account_mismatch` alert on `/admin/operations` (it counts
held events from the last 14 days). The matching `webhook_events` row has
`status = 'permanently_failed'` and an `error` starting `checkout_account_mismatch:`; the
`payload_redacted` column carries the Paddle subscription id and the checkout account id.

**Confirm (read-only).**

1. From the held event: the Paddle subscription id, the checkout account (`custom_data.userId`),
   and `related_billing_customer_id` (the account that owns the Paddle customer).
2. In the Paddle dashboard (Customers → Subscriptions), confirm the subscription's status, plan,
   discount and next billing date, and the transaction that paid for it.
3. In `/admin/users`, open both accounts. Note whether either is an internal test account and
   whether the account owning the Paddle customer already has an active subscription.

**Decide with the payer.** Support contacts the email on the **checkout account**. Do not reveal
anything about the other account unless the payer has shown they control it (the usual case is
one person with two CrawlPact accounts using the same email). Ask which account should hold the
plan and whether they want to keep this subscription.

**Resolve (owner-authorised actions only).**

- **Payer does not want it, or it duplicates an existing subscription:** the owner cancels the
  held subscription in the Paddle dashboard and, if a refund is due, refunds the transaction there.
  Refunds and cancellations are owner decisions; never make them automatically.
- **Payer wants the plan on the checkout account:** there is no in-app re-link tool. The owner
  cancels the held subscription (and refunds if appropriate). The payer then checks out again from
  the intended account, using an email that is not already a Paddle customer of another CrawlPact
  account. As a stop-gap for the period already paid, an admin may grant a temporary entitlement
  on `/admin/entitlements` (passkey step-up, with a reason that names this runbook).

**Never:** insert or edit `subscriptions`, `billing_customers` or `webhook_events` rows by hand;
replay the held event (the result is deterministic, so it is held again); edit the subscription's
`custom_data` to make the event pass; or apply a plan to the account that owns the Paddle
customer when that account did not pay.

**Close.** Record the decision in the support thread and in `/admin/users` internal notes for
both accounts. The alert clears by itself once no held event is younger than 14 days. If the hold
fired for an account that is not internal, add a dated entry to `docs/status/ACTIVE_RISKS.md`.
