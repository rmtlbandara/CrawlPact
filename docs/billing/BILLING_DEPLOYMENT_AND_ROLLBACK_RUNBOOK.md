# Billing deployment and rollback runbook (Phase 6)

Deployment-specific guidance for the pricing/checkout/plan-change work. This supplements, and does
not replace, the standard pipeline (`docs/deployment/DEPLOYMENT.md`,
`docs/deployment/GITHUB_ACTIONS_DEPLOYMENT.md`) and the general rollback runbook
(`docs/release/ROLLBACK_RUNBOOK.md`) — read those first for the mechanics of `deploy-preview.yml`/
`deploy-production.yml` themselves. Nothing here bypasses CLAUDE.md's rule that production
deployment always requires a fresh, explicit, in-the-moment confirmation.

## The reference-data seed step is now automatic — why that changed

**Finding during Phase 6's own deployment prep**: migration `0021_plan_prices.sql` creates the
`plan_prices` table, but a migration only creates schema — it never contains data. The actual
price rows live in `packages/database/seed/reference-data.sql`, which historically had to be run
**manually** via `pnpm db:seed:reference-data:remote` after a migration that adds seed-dependent
data (this is how `plans`/`admin_roles`/the crawler registry were originally seeded into
production). Neither `deploy-preview.yml` nor `deploy-production.yml` ran this automatically.

Because `/pricing` is now SSR and reads `plan_prices` on every request (`getPlanCatalogEntry`
throws if an active price row is missing for a paid plan — see `plan-catalog.ts`), an unseeded
`plan_prices` table doesn't fail quietly: **the pricing page 500s**, and so does `/app/billing`,
`/api/billing/checkout`, and both plan-change endpoints. Worse, `deploy-preview.yml` auto-triggers
on every successful `main` CI run and its own `smoke:preview` step checks `/pricing/` for a 200 —
so merging Phase 6 without fixing this would have caused the very next automatic preview deploy to
fail its own smoke test, autonomously, with no human in the loop at that moment.

**Fix**: both `deploy-preview.yml` and `deploy-production.yml` now run the reference-data seed
step immediately after migrations, on every deploy:

```yaml
- name: Apply pending migrations to production D1
  run: pnpm exec wrangler d1 migrations apply crawlpact-db --remote --config apps/web/wrangler.jsonc
- name: Seed reference data into production D1
  run: pnpm run db:seed:reference-data:remote
```

This is safe to run unconditionally on every deploy because `reference-data.sql` is entirely
`INSERT OR IGNORE` (verified: every statement in the file uses this form) — it never overwrites or
deletes an existing row, so a deploy where nothing reference-data-related changed is a no-op here.
This closes the gap for good, not just for Phase 6's own new table — any future migration that
adds seed-dependent data now gets it automatically on the next deploy, for both environments.

`packages/database/package.json` gained one new script for this:
`seed:reference-data:remote:preview` (targets `crawlpact-db-preview`, mirroring the existing
`seed:reference-data:remote` which targets production's `crawlpact-db`) — exposed at the root as
`db:seed:reference-data:remote:preview`.

## Deployment order for this phase specifically

Standard order (`deploy-production.yml`'s existing step sequence, unchanged in shape): quality
gate → environment contract validation → build → **migrate** → **seed** (new) → deploy Worker →
verify bindings → smoke test. For Phase 6, this means:

1. Migration `0021_plan_prices.sql` creates `plan_prices` and the 5 new nullable `subscriptions`
   columns — additive only, no destructive change, safe to run against a live database with
   traffic (expand side of expand-and-contract; there is no contract side needed here since
   nothing is being removed).
2. The seed step populates `plan_prices` with the real production Paddle price IDs (already
   created live — see `docs/billing/PADDLE_LIVE_CATALOG_MAP.md`) and the sandbox placeholder rows.
   **This must succeed before the new Worker code serves traffic** — if the Worker deploy step ran
   before seeding, there would be a window where new code reads an empty table. The workflow order
   (seed before deploy) already prevents this; do not reorder it.
3. The Worker deploy itself is the point every checkout/plan-change/pricing-page code path
   actually goes live.

## Rollback specifics for this phase

- **Application code rollback** (a bad `plan-catalog.ts`/checkout/plan-change bug): follow
  `docs/release/ROLLBACK_RUNBOOK.md`'s standard "redeploy a known-good commit" procedure —
  unchanged. The `plan_prices` table and its data are additive and harmless to leave in place even
  if the _code_ is rolled back to a pre-Phase-6 commit; a rolled-back Worker simply won't read that
  table (the old `plan-mapping.ts`/env-var routing no longer exists in a rolled-back build only if
  rolling back past the commit that removed it — see below).
- **Do not roll back past the commit that removed `plan-mapping.ts` and the env-var price
  routing** without also reverting the webhook/checkout code that depends on `plan_prices` — the
  two were replaced together, not incrementally, so a partial rollback (new schema, old routing
  code) would leave checkout resolving prices via `PADDLE_PRICE_ID_SOLO`/`PRO`/`AGENCY` env vars
  again, which have been effectively frozen at their original single-annual-price values and would
  silently ignore the new monthly prices and the 3 legacy rows entirely.
- **Never delete or archive a live Paddle price as a rollback step.** If Phase 6's live catalog
  writes (the 6 new prices) ever need to be "undone," the correct action is to set
  `active_for_new_checkout = 0` on the affected `plan_prices` rows (a local, reversible,
  non-destructive change) — never to archive or delete the price in Paddle itself, which is
  irreversible and would break any subscriber who already purchased it. See
  `docs/billing/LEGACY_PRICE_AND_SUBSCRIBER_POLICY.md`.
- **The scheduled-downgrade cron job** (`applyDueScheduledDowngrades`, wired into `worker.ts`'s
  `scheduled()` handler) is gated behind `BILLING_ENABLED === "true"`, matching every other
  billing surface — a rollback of the whole Phase 6 Worker automatically stops this job from
  running (no separate toggle needed), and any subscription with a pending
  `scheduled_change_effective_at` simply stays pending (never partially applied) until a working
  deploy resumes the sweep.

## Post-deployment verification checklist (billing-specific, beyond the standard smoke test)

1. `smoke:production`'s existing `/pricing/` check confirms the page renders (200) — this alone
   confirms `plan_prices` is non-empty for the running environment, since a missing active price
   row throws inside `getPlanCatalogEntry` and would surface as a 500.
2. Manually spot-check `/admin/plans` in the deployed environment: `computeCatalogStatusFlags`
   should show zero flags (see `docs/billing/PADDLE_CATALOG_RECONCILIATION_RUNBOOK.md` for the
   fuller reconciliation process, including the live-Paddle-comparing `paddle:catalog:verify`
   script).
3. Confirm the existing pre-Phase-6 subscriber (see
   `docs/billing/PHASE_06_EXISTING_BILLING_BASELINE.md`) still resolves correctly: their
   `subscriptions.paddle_price_id` should already be backfilled the next time any webhook event
   fires for them (no backfill migration was run — the column is nullable and only populated
   going forward, by design, since a backfill would require calling Paddle's API for every
   existing subscription and was judged unnecessary given there is exactly one).

## AppSumo release and rollback

1. Deploy migrations 0051–0053 in numerical order with the guarded pipeline. Record the environment, migration list, Worker version and previous version. Use `setup` for initial endpoint reachability checks. Preview remains at `setup`. The production manifest selects `test` for signed partner QA after the setup release and credential provisioning. Keep purchases closed.
2. The bare app-host callback must return 200 with the expected stage. In setup it reports `ready: false`. An unsigned app-host webhook returns 401 and both APIs return 404 on the public host. A code cannot be exchanged during setup. A signed delivery receives 503 in setup. The partner URL-configuration API can store the URLs at this point. The portal sends a signed test before saving the webhook, so wait until test stage to register through the portal. Changing either URL invalidates the previous registration check.
3. For partner QA, provision separate target-specific Worker secrets `APPSUMO_CLIENT_ID`, `APPSUMO_CLIENT_SECRET` and `APPSUMO_PRIVATE_KEY` through the protected secret channel. Release `APPSUMO_STAGE=test`, verify bindings, run the smoke checks and confirm `ready: true`. Every signed delivery in this stage is stored in the QA namespace, including the portal's free "Test as a customer" orders, which AppSumo sends without a test flag. A designated internal account can redeem them without limit. With `APPSUMO_REVIEWER_ACCESS_DAYS` set (1–30; the production manifest leaves it unset now that fulfillment is live), an ordinary account, such as an AppSumo reviewer's, can redeem one for that many days (migration 0056, ADR-0013 amendment); the activation page shows the end date, and the account then returns to its own billing source. The license cannot be linked again after its window, and the next monitoring sweep moves that account's monitored domains to the surviving plan. The restricted support lookup shows `reviewerUntil` and `effectiveState` for the key. To stop new reviewer links, remove the variable and release. To end an existing window early, follow the reviewed forward-repair procedure and set that claimed key's `reviewer_until` to the current time; never set it on a `live:` key (the schema refuses). Never run `test` while the listing can be purchased: a real buyer's license would be held in the QA namespace. Before releasing `live`, refund every partner test order in AppSumo and confirm each deactivation arrived, because a key recorded in one namespace cannot be redeemed in the other. The plan names on these receipts are evidence for `APPSUMO_PLAN_NAMES`. If activation returns to the recovery message, read the `AppSumo activation callback failed` log entry for its fixed reason. Run the registration check and the separate conformance procedure below. For production fulfillment, confirm all four issuer names, provision `APPSUMO_PLAN_NAMES` as a secret containing a four-entry JSON array in tier order (individual names or lists of historical aliases), and release `APPSUMO_STAGE=live`, normally without `APPSUMO_REVIEWER_ACCESS_DAYS`: in live, AppSumo's own $0 review orders arrive named and link like sales. Production went live on 2026-12-22 with the names AppSumo confirmed (`CrawlPact LTD Starter`, `CrawlPact LTD Portfolio`, `CrawlPact LTD Pro`, `CrawlPact LTD Agency`). Preview must stay setup or test. Confirm each buyer tier, schedules and independent Paddle rights through the official portal before selling.
4. Before rollback, query the target D1 for `SELECT count(*) FROM appsumo_licenses WHERE key_hash LIKE 'live:%' AND claimed=1`. Include inactive, deleted-owner and replaced keys. Check retained claim and incident records as well. **A positive count, unavailable evidence or any prior external claim prohibits rollback to a pre-lifetime Worker.** Its retention job can permanently purge paid history. Preserve D1 and scheduled-job evidence. Roll forward with a lifetime-aware fix or a verified compatible version that preserves the current ledger, projections and retention. Once 0053 is installed, 0051-only writers cannot maintain its indexed grants. Freeze licensing writes until a compatible writer is serving. Never undo the migrations. Before the first external claim, only use the pre-lifetime version with fulfillment held, a verified backup and the specific release authorization. Reconcile signed events with the partner before reopening.
   Once 0056 is installed and any ordinary account has claimed a review window (`SELECT count(*) FROM appsumo_licenses WHERE reviewer_until IS NOT NULL AND claimed=1`), roll back only to a Worker that includes the reviewer-expiry reconciliation (PR #337 or later). An older Worker reads the schema correctly but never moves an expired reviewer's monitored domains back to the surviving plan, so a weekly cadence left by the window blocks those domains' scans. If an older Worker must run, after each window ends apply the same statement as `reconcileExpiredReviewerDomains` in `apps/web/src/lib/billing/appsumo.ts` through the reviewed forward-repair procedure, and verify each affected domain's `monitoring_frequency` matches `appsumo_domain_policy`.
5. After recovery verify the recorded Worker and schema, test and live namespace separation, held receipts, test redemption, effective limits, the next scheduled scan and retention dry-run. Verify the surviving Paddle subscription after a test refund.

### Partner conformance

Use the target approved for partner QA. `test_licensing` validates registration. `run_licensing_conformance` exercises the callback, signing and freshness checks, activation and its duplicate, upgrade, downgrade, deactivation, OAuth and timing. Complete the returned callback and read the OAuth test result. Save the redacted outcome for each step.

After **each** of two runs, group the returned lifecycle steps by `test_license_key`. In **Search partner test licenses** on `/admin/appsumo`, compare each key with the **last** `expected_state` for that key. Check the tier, replacement status, open holds and the designated account’s effective access. The runner reuses fixed keys. Copy the actual key relationships and expectations from its results into restricted QA evidence. The published instructions omit the per-step key assignments.

For an independent clean replay, bind a dedicated test-stage Worker to a fresh, separately migrated and seeded QA D1 database. Record its database ID and Worker version and use internal fixture accounts. Keep the previous QA database and its receipts for comparison. Do not delete ledger or claim rows from a shared database. If a cycle or disputed edge recurs within a fresh run, keep the failure and contact AppSumo with the redacted sequence before enabling fulfillment. [AppSumo partner instructions](https://partners.appsumo.com/docs/agent-setup.md)

### Support reconciliation

Open the critical AppSumo quarantine alert and review the oldest open receipts on `/admin/appsumo` after recent administrator authentication. Compare issuer transaction evidence, key lineage, effective rights and event order. Record an opaque support case reference. Keep buyer identifiers, raw keys and OAuth URLs out of evidence exports.

- **Unmapped event.** Confirm the plan with AppSumo, update the approved aliases through the release procedure, then open the receipt on `/admin/appsumo` as a recently authenticated super administrator. Enter the case reference and choose **Apply verified tier**. For a sale that predates issuer naming, obtain written item-specific confirmation of its tier and enter the matching issuer-confirmed tier. Older 0051 receipts need an authenticated redelivery to populate the missing facts. Compare the resolved receipt’s request reference with the admin audit record, then recheck actual access. A newer event or successor takes precedence. A prior ownership dispute on the same chain also prevents a plan-name remap. Follow the conflict procedure below for issuer-authorized reissue or a reviewed repair.
- **Replacement conflict.** Confirm the accepted chain with the issuer. If the proposed fork is erroneous, enter the case reference and choose **Dismiss receipt**. The proposed edge and refusal remain on record. Dismissal acknowledges the refusal and leaves the disputed edge detached. Redelivering the same key with a different predecessor cannot clear its quarantine. If a different successor is required, obtain an independently issued fresh key and authenticate its claim, or use the reviewed forward-repair procedure below. Verify both accounts’ independent sources and retained history before closing a cross-owner case.
- **Wrong or deleted owner.** Open a restricted ownership case, verify the transaction and license control independently with AppSumo, and authenticate the intended CrawlPact account. For an existing owner obtain their authenticated consent or complete the account recovery process. Record approver, target account ID, redacted chain, affected effective plans and entitlement/history impact. A deleted owner still has a claimed tombstone. Prefer an issuer-authorized deactivation of the old license and new independent activation with a fresh OAuth claim. Confirm that the replacement is independent before proceeding. This keeps both signed receipt histories and avoids rewriting historical ownership. If the issuer cannot reissue, hold the transfer for a reviewed, case-specific forward repair with a verified backup, before/after ownership evidence and a transaction updating the full chain and indexed grant together. Rehearse on a copy and verify source and destination retention, domains, other licenses and Paddle access. Never clear a claim or edit a Paddle subscription based on an email match. Close the case only after the buyer confirms their displayed identity and effective rights.
- **Paused sites and first audit.** In Manage saved domains the buyer can select Paused to resume an included origin. The initial baseline included in the listing is the first audit successfully saved through the report. Adding a domain directly or manually retrying a failed baseline uses the ordinary manual-rescan allowance.
