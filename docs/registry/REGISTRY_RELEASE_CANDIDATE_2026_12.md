# Registry release candidate (prepared 2026-12-14): procedure, holds and rollback

**Status:** prepared, **not published**. Production stays on registry `2026.09.1` (24 crawlers,
9 operators, release id `8d192f1d…`, checksum `9a4f1430…`). Nothing in this document has been executed yet. Every
numbered production step is an owner action that needs fresh, in-the-moment approval. The
registry publication itself needs the owner's passkey step-up in the Super Admin UI, and there is
no other route.

Evidence and change list: `REGISTRY_REVERIFICATION_2026-12-14.md` (§6.1 E1/E2, V1–V6, the
Bingbot addendum). Governing runbooks: `REGISTRY_RELEASE_PUBLICATION_RUNBOOK.md` and
`REGISTRY_ROLLBACK_RUNBOOK.md`. Risk: RISK-063 (`docs/risks/ACTIVE_RISKS.md`).

## 1. Holds: what must happen first

| Hold                                                                                                                                                            | Why                                                                                                                                                                                                    | Lifted when                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Scheduled notification program: sweeps 2026-12-22 and 2026-12-29, Free recovery 2027-01-01/02, owner recovery sweep about 2027-01-05, result written 2027-01-06 | Its expected outcomes (`website_regression` ×2, one `baseline_verification` notification, then `match`) assume registry 2026.09.1. A new registry would change them into registry-attributed outcomes. | The 2027-01-06 result is written to `PRODUCTION_RELEASE_EVIDENCE.md`, whatever it is.                                               |
| Google-Agent robots caveat                                                                                                                                      | Without the caveat, an audit would show a `Disallow` for Google-Agent as effective, although Google says such fetchers "generally ignore robots.txt rules".                                            | Caveat deployed in `crawlpact-web` (Phase A) and verified live.                                                                     |
| Public crawler pages for DuckAssistBot and Google-Agent                                                                                                         | Pages are prerendered from `apps/web/src/content/crawlers/` and must not describe crawlers the active registry does not evaluate.                                                                      | Registry activation verified (Phase B step 9).                                                                                      |
| Source freshness (V6)                                                                                                                                           | `lastVerifiedAt` must reflect a real re-read.                                                                                                                                                          | Every source in §3 of the reverification report re-fetched within about 2 weeks of publication. Bing needs a rendered-browser read. |

There must be no artificial release. This release is warranted by primary-source evidence (E1,
E2, V1–V6). It is published because the registry needs it, not to obtain an acceptance verdict.

## 2. Prepared branches (draft PRs #285 and #286; not merged)

| Branch                                                                  | Content                                                                                                                                                                                                                                                                                         | Merge with                                                                                                                                                          |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `release/registry-rc-google-agent-caveat`                               | Adds the `Google-Agent` entry to `ROBOTS_COMPLIANCE_CAVEATS` (`packages/registry/src/robots-compliance-caveats.ts`). Also adds `CAVEATS_PENDING_REGISTRY_ACTIVATION`, which lets the consistency test accept a caveat with no public page until the registry entry is active.                   | Phase A (application deploy, fresh owner authorization). Harmless while Google-Agent is absent from the registry: the caveat is looked up per scanned crawler name. |
| `release/registry-rc-crawler-pages` (#286, on top of the caveat branch) | Adds `google-agent.md` and `duckassistbot.md` crawler pages, quoting only the 2026-12-14 primary sources. Adds the local seed mirror (operator `op_duckduckgo`, `crw_duckassistbot`, `crw_google_agent`) and empties the pending list. `registry:public:validate`: 24 pages against 26 records. | Phase C, after activation (application deploy, fresh owner authorization).                                                                                          |

Before Phase C, rebase the pages branch and re-check the page quotes against the sources that
were re-fetched for V6.

**2026-12-15 sequencing correction.**

- #285 was merged to `main` (`f7de747`). It is inert until activation and has not been deployed.
- #286 was then merged early (`a19965c`), before the registry release it depends on. Production
  was never deployed with it: production D1 had no new rows, and both pages returned 404.
- #294 reverts it exactly. The patch is preserved as `a19965c` and is re-applied in a fresh
  successor PR in Phase C.
- `deploy-production` now runs `scripts/release-order-preflight.mjs` before any migration,
  seed or Worker deploy. It refuses a candidate whose crawler pages or seed crawler rows are not
  all in the **active** production registry. It also refuses one that still lists an
  already-active crawler as pending, or whose caveats disagree with the active and pending
  crawlers. An unreadable registry state fails closed.

## 3. Phase A: caveat deploy (before publication)

1. Merge the caveat PR after CI. A merge to `main` does not deploy.
2. With fresh production-deploy authorization, run the guarded `deploy-production` workflow.
   Roll back the ruleset before the Worker if rollback is ever needed. The current rollback
   Worker is recorded in `CURRENT_STATE.md`.
3. Verify the deploy: the `crawlpact-web` deployment shows the new version and the workflow smoke test passes, migrations are unchanged, the ruleset
   is unchanged, and the registry is still `2026.09.1`.
4. Customer-visible change: none. Google-Agent is not in the active registry yet.

## 4. Phase B: registry publication (owner, passkey)

Follows `REGISTRY_RELEASE_PUBLICATION_RUNBOOK.md`, steps 1–11. Each step's expected result is
given here.

1. **Re-fetch** every source (V6). Read Bing in a real browser. If any source changed, amend
   §6.1 of the reverification report before going on.
2. Run `pnpm registry:validate`. Review stale warnings; 7 entries become stale on 2026-12-29 if
   the production dates equal the seed.
3. **Master data** (Super Admin UI, passkey step-up):
   - create operator DuckDuckGo;
   - `createCrawlerDraft` DuckAssistBot (`search`) and Google-Agent (`agent`), then
     `verifyCrawler` each with the sources in E1/E2;
   - apply evidence edits V1–V6 to the live rows.
4. **Create the release** (`POST /api/admin/registry/releases`). The label comes from the real
   publication date: `2027.01.1` if published in January. The release notes cite each source.
5. **Compare** with `GET /api/admin/registry/releases/compare?from=<2026.09.1 id>&to=<candidate>`.
   Expect:
   - 0 blocking errors;
   - 2 added crawlers;
   - 0 evaluation-semantic changes to existing crawlers;
   - evidence-only changes on up to 24 crawlers;
   - a checksum present.

   Record the affected-domain estimate. From reading the code it is probably 0, because added
   crawlers have no prior `scan_crawler_results`. Confirm the number here; do not assume it.

6. **Record the rollback target:** the `2026.09.1` release id.
7. **Owner approval:** explicit, fresh, in chat and in the UI.
8. **Publish** (`POST …/releases/:id/publish` with a reason), with passkey step-up.
9. **Verify:**
   - exactly one active release, with the new label;
   - `registry:checksum:verify` and `registry:integrity:verify` pass;
   - `domainsScheduledForReEvaluation` matches the preview;
   - one real audit shows the new `registryVersion` and 26 crawler rows;
   - the Google-Agent row carries the caveat;
   - `/observatory/registry/` and `/changelog` update within their cache TTL;
   - scan failures and the re-evaluation backlog are flat for an hour.

## 5. Registry-only acceptance (closes the RISK-063 registry-only item)

- **Baseline:** the owner's fixture domain `de1936d0…`, baseline `5e903242…`. It was approved
  under `2026.09.1` and is monitored weekly. The Free QA domain `75d23ec0…` is not used here: it
  is deleted in the 2027-01-01/02 recovery cleanup, as already scheduled.
- **Fixture state:** `standard`. The Worker serves it by itself outside schedule windows. Confirm
  with `node scripts/e2e-fixture-check.mjs` immediately before the check.
- **Action (recommended):** the owner is already signed in with a passkey for the publication, so
  they run a manual **Verify** on that baseline straight away. Alternative: wait for the domain's
  next scheduled sweep. That gives the same outcome through the scheduled path, but then that
  sweep cannot also serve as the §7 mixed check.
- **Expected:**
  - `registry_only_change`, cause `registry`, ruleset cause absent (the replay test pins 0 cells
    changed under 2026.12.2), 0 website mismatches;
  - DuckAssistBot and Google-Agent listed as registry additions, not website changes;
  - 0 notifications: a manual Verify never notifies, and `registry_only_change` is not a
    notifiable outcome (`isNotifiableBaselineOutcome`).
- **Do not re-approve the baseline** afterwards. §7 needs it to stay on `2026.09.1`.
- **If the result differs:** record it as a genuine failure. Do not re-run until it passes. Roll
  back the registry (§8) only if customer evaluations are wrong, not just because the acceptance
  check failed.

## 6. Phase C: crawler pages (after activation)

1. Re-apply `a19965c` (#286) in a fresh successor PR from `main`. The original branch was
   merged early and reverted (#294). In the same PR, update `REGISTRY_2026_09_1` in
   `scripts/release-order-preflight.test.mjs` to the crawler names of the newly active release.
   Re-run `pnpm quality`, `pnpm registry:public:validate` and `pnpm test:a11y` (360/768/1280).
   The production release-order preflight must pass against the active registry before the
   deploy.
2. Merge, then deploy with fresh production-deploy authorization.
3. Verify that `/crawlers/google-agent/` and `/crawlers/duckassistbot/` return 200 and are in the
   sitemap, and that the Google-Agent page states the robots caveat.
4. Update the docs:
   - `CURRENT_STATE.md`: registry version, 26 crawlers, 10 operators.
   - `CRAWLER_REGISTRY_GOVERNANCE.md`: current content.
   - `SOURCE_VERIFICATION_POLICY.md`: new URLs; retire the Bingbot exception.
   - The reverification report: mark it executed.

## 7. Scheduled mixed-change acceptance (closes the RISK-063 scheduled-mixed item)

The manual mixed attribution verified on 2026-12-14 (Pro QA account, ruleset 2026.12.2) proves
the **attribution**, not the **scheduled notification**. This procedure tests the notification
path, using the genuine registry release above.

1. **Baseline:** the owner's fixture domain `de1936d0…`, baseline `5e903242…`. It is weekly
   monitored and was approved under `2026.09.1`, before the release. Do not re-approve it before
   this check, because re-approval would move it onto the new registry.
2. **Find the first post-release sweep:** read the domain's `next_scan_at` from D1 (read-only). The
   daily sweep that picks it up is the target.
3. **Schedule a window:** a reviewed PR to `apps/e2e-fixture/robots-schedule.json` with a
   `baseline-regression` window that covers that sweep, plus at least 3 hours either side and no
   more than 14 days. Merging deploys the fixture Worker only. The Worker switches at request
   time with no cron, and restores itself when the window ends.
4. **Expected at the sweep:**
   - one scheduled `mixed_change`, causes `website` + `registry`, with GPTBot the only website
     mismatch;
   - exactly **one** `baseline_verification` notification, with dedupe key
     `baseline:<id>:mixed_change:<robotsHash>`. This differs from the earlier
     `website_regression` key, so it is a new notification and not a duplicate.
5. **Recovery:** after the window, the next sweep should read `registry_only_change` (website back
   to `match`), with no notification, because `registry_only_change` is not notifiable.
6. **Evidence:** the `baseline_verifications` rows, the `notifications` row, and fixture-check
   output for before, during and after.

The owner decides whether the scheduled-mixed check runs after the registry-only check
(recommended, since it reuses the same release) or waits for a later genuine release. Never
publish a release only to run it.

## 8. Rollback

- **Registry:** `POST /api/admin/registry/releases/<2026.09.1 id>/rollback` with a reason, with
  passkey step-up. It is atomic and keeps history. Domains whose latest scan includes the 2 added
  crawlers are scheduled for re-evaluation. Never edit or delete the bad release. Publish a
  changelog correction if customers were affected.
- **Caveat code (Phase A):** no rollback needed. It is inert while the crawler is absent.
- **Pages (Phase C):** if the registry is rolled back, revert the pages PR and redeploy with fresh
  authorization. Pages must not outlive their registry entries.
- **Fixture window (§7):** revert the schedule PR; the merge redeploys the fixture. In an
  emergency, dispatch `deploy-e2e-fixture` with `override_variant=none`.

## 9. Cleanup (only after every check above is recorded)

- **Free QA domain `75d23ec0…`:** deleted by the scheduled 2027-01-01/02 recovery run, after its
  `match` is recorded, through the app API as the QA account. It is not needed for §5.
- **QA store:** keep the private store until the last acceptance check. It is outside iCloud and
  synced folders, the directory is 0700 and the files 0600, and it holds no admin credentials.
  Then delete it deliberately and record that it was deleted.
- **Fixture:** past windows in `robots-schedule.json` may be pruned in a reviewed PR. The Worker
  stays; it is also used for future acceptance checks.
- **Owner domain `de1936d0…`:** keep it until §5 and §7 are recorded, because it carries the only
  baseline approved before the release. After that, deleting it is the owner's decision, through
  the app UI.
