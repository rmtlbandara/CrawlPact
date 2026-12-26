# Data Retention

Mirrors SRS §34. Enforced by a daily scheduled job as of Part 2 Step 19 —
`apps/web/src/lib/data-retention.ts`, run from the same cron as monitoring
(`apps/web/src/worker.ts`'s `scheduled()`, unconditionally — it's a privacy/compliance job, not
gated behind `AUDIT_ENGINE_ENABLED` the way scanning is). Tested against a real D1 database in
`apps/web/tests/integration/data-retention.integration.test.ts`.

AppSumo scan and baseline-verification purges check the owner’s claimed roots against their indexed grants. Missing grant projections hold history until reconciliation. A signed refund or accepted downgrade keeps the policy row and starts a 30-day transition before the remaining sources’ retention window applies. For a manual repair, record the transition time on the affected leaf before resuming purge. See the [billing runbook](../billing/BILLING_DEPLOYMENT_AND_ROLLBACK_RUNBOOK.md#support-reconciliation).

| Data                           | Retention                             | Enforcement                                                                                                                                                                                                                                 |
| ------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anonymous scan cache           | 24 hours to 7 days                    | ✅ Purged after 7 days (`purgeAnonymousScans`)                                                                                                                                                                                              |
| Free account scan history      | 30 days                               | ✅ Per the owning user's current plan (`plans.history_retention_days`)                                                                                                                                                                      |
| Solo plan history              | 12 months                             | ✅ Same mechanism as above                                                                                                                                                                                                                  |
| Pro plan history               | 24 months                             | ✅ Same mechanism as above                                                                                                                                                                                                                  |
| Agency plan history            | 36 months                             | ✅ Same mechanism as above                                                                                                                                                                                                                  |
| Raw IP security logs           | Minimum operational period            | ✅ Never stored raw at all — only a salted hash (`ip_hash`), by design                                                                                                                                                                      |
| Administrative logs            | At least 24 months                    | ✅ `admin_audit_logs` has had a real writer (`writeAdminAuditLog`) since Part 3 Step 1; kept indefinitely today, which trivially satisfies a 24-month floor — no purge job exists or is required                                            |
| Billing reconciliation records | As legally and operationally required | ✅ Kept indefinitely and now **provably survives account deletion** (see below) — `transactions`/`webhook_events` were never purged, but see the Part 3 Step 21 fix note for why "never purged" alone wasn't actually true before this pass |
| Deleted account private data   | Purge within 30 days where permitted  | ✅ Hard-deleted after the 30-day cancellable grace period, cascading through every owned table via `ON DELETE CASCADE`                                                                                                                      |

### Paddle API key checks (migration 0047)

`paddle_api_key_checks` holds one row per daily self-check of the Worker's Paddle API key:
whether it was accepted, the public `apikey_` id, status, expiry, exposure date and missing
permissions. It never holds the key. Rows older than 90 days are deleted by the check job itself
(`recordPaddleKeyCheck`). No user data is stored, so account deletion is unaffected.

### Policy workflows (SRS §41, migration 0046)

| Data                                              | Retention                                                                                                          | Enforcement                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Saved scenarios (`policy_scenarios`)              | Until the user deletes them or the account is purged                                                               | Bounded by plan `saved_scenarios_limit`; `ON DELETE CASCADE` from users/domains |
| Scenario share links                              | ≤ 30 days; row deleted 7 days after expiry/revocation (only a hash is kept)                                        | ✅ `expired_scenario_shares` category                                           |
| Agency group client links (`group_review_shares`) | ≤ 90 days; row deleted 7 days after expiry/revocation (only a hash is kept); cascades with the owner and the group | ✅ `expired_group_review_shares` category                                       |
| Policy-workflow data export                       | Not stored: generated per request, `Cache-Control: no-store`                                                       | n/a                                                                             |
| Scenario usage ledger                             | ~13 months (400 days)                                                                                              | ✅ `expired_scenario_usage` category                                            |
| Fix Packs                                         | Latest 20 versions per domain                                                                                      | ✅ pruned on each generation (`pruneFixPacks`); cascade on user/domain deletion |
| Approved baselines                                | Active + plan's prior versions in full (0/3/5/10); older keep approval metadata only                               | ✅ `pruneBaselineRevisions` on each approval                                    |
| Baseline verifications                            | The owner's plan history retention (30 d / 12 m / 24 m / 36 m)                                                     | ✅ `expired_baseline_verifications` category                                    |
| Anonymous Scenario Lab input                      | Not stored                                                                                                         | Evaluated in memory; only a hashed-IP `rate_limit` security event is recorded   |

### Growth release (SRS §42, migrations 0057 and 0058)

| Data                                       | Class and purpose                                           | Retention                                                  | Enforcement                                                                       |
| ------------------------------------------ | ----------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Readiness results                          | Public website signals                                      | Same as the scan they belong to                            | Cascade from the scan, then `orphaned_readiness_blobs`                            |
| Goals, important pages, platform           | Customer input                                              | Until changed, or the site is removed                      | Cascade from the domain                                                           |
| Prospect results                           | Public website signals, customer notes                      | 180 days                                                   | `expired_prospects`                                                               |
| Contact details from a hosted check        | Personal data. Consent wording and time are stored with it  | 180 days, or when the visitor or the customer removes them | `expired_leads`, `/shared/withdraw/:token`                                        |
| Comparisons                                | Public website signals                                      | 180 days                                                   | `expired_comparisons`                                                             |
| Imported search performance                | Customer's own business data. At most 25 MB for one account | 490 days after the period ends                             | `expired_performance_imports`                                                     |
| Client reports                             | Frozen copy of results                                      | Link 90 days. Row deleted 30 days after it ends            | `expired_report_deliveries`                                                       |
| Client pages and questionnaire answers     | Customer and client input                                   | Link 180 days. Row deleted 30 days after it ends           | `expired_client_portals`                                                          |
| Report recipient address                   | Personal data, confirmed by the recipient                   | Until the schedule is deleted                              | Cascade from the user and the domain                                              |
| Webhook addresses                          | Secret. Encrypted                                           | Until deleted                                              | Cascade from the user                                                             |
| Access tokens                              | Secret. Only a hash is stored                               | 30 days after they end                                     | `expired_api_tokens`                                                              |
| Outbound messages                          | Site name, one-line summary, path                           | 30 days after sending. 90 days at most                     | `expired_outbox`                                                                  |
| Usage counts                               | Metering                                                    | 400 days                                                   | `expired_feature_usage`                                                           |
| Log files                                  | Never received. The browser reads them                      | Not stored                                                 | n/a                                                                               |
| Archived scan evidence (private R2 bucket) | Public website signals, baseline results                    | The plan's history period, and up to 31 days more          | `expired_history_archives`, then the file 30 days later (`history_archive_sweep`) |

An archive covers one calendar month, which is why its oldest day can outlive the plan period by up
to 31 days. When an account is deleted its archive records go in the same purge, and the files are
deleted 30 days after the next daily check. That is the same window in which D1 Time Travel can still
restore the database.

A domain's _current_ scan (`domains.last_scan_id`) is always kept regardless of age, even past
the retention cutoff — deleting it would leave the domain's displayed score/report pointing at a
row that no longer exists. Only older, superseded scans for that domain are purged.

## What is stored vs. not stored

CrawlPact stores bounded snapshots of specific policy resources (`robots.txt`, `llms.txt`, RSL,
relevant headers, relevant HTML policy snippets, sitemap metadata) via `scan_resources.
snapshot_text`, capped by the `max_body_size_bytes` runtime setting. It never stores a copy of
an entire website.

Since migration 0054 (2026-12-22) a scan stores each snapshot once per distinct content, in
`snapshot_blobs` keyed by the SHA-256 of the stored text, and `scan_resources.snapshot_hash`
points at it; rows written earlier keep their inline `snapshot_text`. Retention is unchanged: a
scan's history lasts exactly as long as before. Once no remaining scan resource references a
blob, the daily purge's `orphaned_snapshot_blobs` category deletes it, so an expired scan, an
expired anonymous scan or a deleted account leaves no snapshot text behind beyond the next run.
The `snapshot_hash` foreign key makes it impossible to delete a blob that a report still uses.
Two customers who scan byte-identical public files share one blob; it is only ever read through
a scan resource the reader is already allowed to see, and it outlives one customer's deletion
only while another customer's retained scan still references it.

Since migration 0055 (2026-12-22) a scan also stores its crawler results and findings once per
distinct evaluation, in `evaluation_blobs`, and `scans.evaluation_hash` points at it; scans
written earlier keep their `scan_crawler_results` and `findings` rows. The hash covers the
ruleset version, registry version, preset, every crawler result and every finding, so a new
ruleset or registry release always produces a fresh evaluation even when the website's files are
identical. Each scan keeps its own timestamp, outcome, score, history entry and alerts; only the
evaluation content is shared. The daily purge's `orphaned_evaluation_blobs` category deletes a
blob once no scan references it, and the `evaluation_hash` foreign key refuses to delete a blob
a retained scan still uses, so pruning one scan cannot remove evidence another scan needs. An
evaluation over 1,000,000 bytes (D1 limits a row to 2,000,000) keeps per-scan rows instead.

## IP addresses

`ip_hash` columns (`sessions`, `security_events`) store an HMAC-SHA256 hash (keyed by
`SESSION_SIGNING_SECRET`, see `apps/web/src/lib/ip-hash.ts`), never a raw IP — implemented in
Part 2 and used consistently across auth rate limiting, recovery-code redemption, webhook
signature failures, and unsafe-scan-attempt logging.

## Part 3 Step 21 fix: account deletion was silently destroying (or crashing on) actor-linked history

Verification for this step included writing a real integration test that creates a user with a
`billing_customers`/`subscriptions`/`transactions`/`webhook_events` trail and then runs the real
deletion purge against it — something no prior test had exercised. The test failed against the
existing schema: `billing_customers.user_id` had `ON DELETE CASCADE`, and `webhook_events`'s FK
to `billing_customers` had no cascade at all, so deleting a user whose billing customer had ever
had a webhook processed threw `SQLITE_CONSTRAINT_FOREIGNKEY` and aborted the **entire** daily
retention job (including the unrelated entitlement-expiry step that runs after it in the same
job) — every day, indefinitely, for that account. For a billing customer with no webhook history,
the same cascade would instead have silently deleted their `subscriptions`/`transactions` rows,
contradicting the retention table above.

Fixed in `migrations/0013_billing_customer_survives_account_deletion.sql`:
`billing_customers.user_id` is now nullable with `ON DELETE SET NULL` instead of `CASCADE` — the
billing/transaction trail survives account deletion, only its link to the (now-gone) user is
severed. Proven by
`apps/web/tests/integration/data-retention.integration.test.ts`'s billing-retention test, which
fails against the old schema and passes against the fix.

The same verification pass found the identical bug in `product_events.user_id` (no `ON DELETE`
clause at all, defaulting to SQLite's `NO ACTION`) — fixed in
`migrations/0014_product_events_survive_account_deletion.sql`, same `SET NULL` treatment, covered
by the same test's `product_events` assertions.

An exhaustive `grep -n "REFERENCES users" packages/database/migrations/*.sql` sweep then found 12
more "who did this" (actor-reference) columns with the same latent bug, across `crawlers`,
`registry_versions`, `ruleset_versions`, `admin_role_assignments`, `temporary_entitlements`,
`scans`, `system_notices`, `security_events` (two columns), `admin_audit_logs`, `blocked_targets`,
`runtime_configuration`, and `internal_user_notes` — any of these would have thrown the same
constraint error and aborted the retention job the first time an account with a matching
historical row (e.g. a customer's own past scan, or an admin who had ever approved a crawler,
published a registry release, or written an audit log entry) was purged. Fixed in a single
migration, `migrations/0015_actor_references_survive_account_deletion.sql`, applying the same
"the record survives, only the actor link is severed" `ON DELETE SET NULL` treatment to every one
of them (four of which — `temporary_entitlements.granted_by_user_id`,
`admin_audit_logs.administrator_user_id`, `blocked_targets.blocked_by_user_id`,
`internal_user_notes.author_user_id` — also had to become nullable, since they were `NOT NULL`).
`internal_user_notes.user_id` (the note's _subject_, as opposed to its author) deliberately keeps
`ON DELETE CASCADE` unchanged: a note about a deleted customer is that customer's PII and should
go; only the _author_ reference (an admin) survives.

**Migration-authoring note for anyone writing a future SQLite table-rebuild migration against
D1**: `PRAGMA foreign_keys=OFF` — the first clause of SQLite's documented 12-step table-rebuild
procedure — is silently a no-op when run inside D1, because both `wrangler d1 execute --file` and
`wrangler d1 migrations apply` run an entire migration file as one implicit transaction, and
SQLite ignores `foreign_keys` pragma changes made mid-transaction (this is standard SQLite
behavior, not a D1 bug). Migrations 0013–0015 originally shipped with `foreign_keys=OFF` and
passed when tested against a fresh, autocommit-mode `sqlite3` CLI database — but failed with
`SQLITE_CONSTRAINT_FOREIGNKEY` when applied to a real D1 database that already had rows in tables
downstream of the ones being rebuilt (e.g. `crawlers` is a parent of `registry_version_entries`).
The fix, applied to all three migrations, is `PRAGMA defer_foreign_keys=ON` instead: unlike
`foreign_keys`, SQLite explicitly allows `defer_foreign_keys` to be toggled mid-transaction, and it
defers every FK check in the file to the final implicit `COMMIT` — by which point each rebuilt
table exists again under its original name with valid data, so every deferred check passes. Any
future migration using this rebuild pattern must use `defer_foreign_keys`, not `foreign_keys=OFF`.
Validate new migrations of this shape against a **fresh D1 database** via
`wrangler d1 execute --local --persist-to <scratch-dir> --file <migration>` (which faithfully
reproduces D1's transaction-wrapping behavior), not just a raw `sqlite3 db < file` run — the two
environments genuinely disagree on this specific case.

**Known follow-on gap, disclosed rather than fixed in the same pass**: `lib/admin/subscriptions.ts`'s
`listSubscriptions`/`listTransactions` use an `INNER JOIN` to `users` to show the owner's name —
a billing customer whose account has been deleted (so `user_id` is now `NULL`) will no longer
appear in those admin list views, even though the underlying rows are intact and queryable
directly. This is a real UX/completeness gap (the record isn't lost, just not surfaced in that
one view) — see `docs/status/KNOWN_RISKS.md`.

## Object storage cleanup

R2 was adopted 2026-07-30 for one narrow use case: agency-branding logo uploads
(`docs/data/D1_R2_DATA_PLACEMENT_POLICY.md`'s 2026-07-30 entry, `AGENCY_LOGOS` bucket). The rule
for any code that deletes a D1 row/reference alongside an R2 object it points to: **R2 deletion
must never precede the D1 reference** — update/delete the D1 row first, and only delete the R2
object after that write has actually committed. A failed R2 delete after a successful D1 update
just leaves an orphan object for a future cleanup pass; deleting the R2 object first and then
failing the D1 write would leave a live D1 reference pointing at nothing.

- **Handled**: `POST /api/admin/shared-reports/:shareId/revoke` (`adminRevokeShare` in
  `lib/sharing.ts`) follows this order — the D1 `revokedAt` update runs and returns the logo's R2
  object key (if any) from the row it just updated, and only then is `AGENCY_LOGOS.delete(...)`
  called.
- **Kept on purpose**: `DELETE /api/app/report-shares/:shareId` (`revokeReportShare`), the owner's
  own revocation, ends access to the report but does not delete the logo. The same object can also
  be the owner's branding profile logo or be used by another working link. The revoked row still
  references it, so the orphan cleanup below keeps it as well.
- **Known gap, still not fixed at the source**: bulk revocation
  (`revokeAllSharedReportsForUser` in `lib/admin/users.ts`, used by
  `POST /api/admin/users/:userId/revoke-shared-reports`) does not look up or delete any logo
  objects for the shares it revokes — those R2 objects become orphaned. Similarly, nothing in
  `lib/data-retention.ts`'s daily purge (domain/account deletion) deletes a departing user's
  uploaded logo objects. Given this feature's low expected volume (one small image per
  agency-branded share, capped at 1 MiB), the practical storage impact today is small — see
  `docs/status/KNOWN_RISKS.md`.
- **Phase 11 mitigation — after-the-fact cleanup, not a source fix**: `lib/r2-orphan-cleanup.ts`
  (`POST /api/admin/settings/r2-orphan-cleanup`) is a bounded, D1-reference-verified, dry-run-
  capable admin action that inventories `AGENCY_LOGOS` for objects no `shared_reports` row
  references any more (past a grace period, so an upload mid-flight is never mistaken for an
  orphan) and can delete them. This closes the _storage_ consequence of the gap above without
  closing the gap itself — the two source code paths still don't proactively delete on revoke —
  so this remains an admin-triggered safety net, not a scheduled job, until/unless the source
  paths are fixed directly.

## What's still open

- Billing records (`transactions`, `webhook_events`) have no purge job — SRS leaves their exact
  retention to "legally and operationally required," which needs a real decision (likely
  finance-adjacent) rather than an arbitrary cutoff invented here. This is now moot in the sense
  that these records are also never _accidentally_ deleted alongside an account (fixed above).
- `product_events` (Phase 13), pilot-feedback comments (Phase 17), `security_events`, and
  `notifications` (both Phase 0-18 final release, 2026-08-14 — RISK-006, archived) **all now have
  real purge jobs**, closing the gap this section originally described:
  - `product_events`: 548 days (~18 months) from `created_at`.
  - `pilot_feedback.comment`: nulled (not deleted) after the same 548-day window; structured
    fields survive indefinitely.
  - `security_events`: 730 days (24 months) from `created_at` — matches SRS §34's "administrative
    logs, at least 24 months." See `docs/data/PHASE_14_SECURITY_EVENT_RETENTION_DECISION.md`.
  - `notifications`: 90 days after `read_at` — **only for read notifications**. An unread
    notification is never purged on age alone, regardless of how old it is. See
    `docs/data/PHASE_14_NOTIFICATION_RETENTION_DECISION.md`.
  - Billing records (`transactions`, `webhook_events`) remain the one category with genuinely no
    purge job — SRS leaves their exact retention to "legally and operationally required," which
    still needs a real, likely finance-adjacent decision rather than an arbitrary cutoff invented
    here.
