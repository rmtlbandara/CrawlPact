# Growth release routes and data contract

One row for each new screen and address (SRS §42). "Owner" means the signed-in account that owns the record, checked in the query itself. Every private answer is `private, no-store`. Every write needs a same-origin session request, except token routes. Plan limits are on the server, never only in the screen.

**Shared error states.** Signed out: sign-in page or 401. Another account's record: 404, the same as an unknown id. Over a monthly limit: 429 `FEATURE_QUOTA_EXCEEDED`. Not in the plan: 403 `PLAN_FEATURE_REQUIRED`. A site that cannot be read: 422 `EVIDENCE_UNAVAILABLE`, and the allowance is returned. Switched off: 503 `FEATURE_DISABLED`.

## Signed-in screens (app host)

| Screen                                             | For whom and which right                                           | Data and source                                                                   | Empty or failed state                         | Event                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------- |
| `/app/domains/:id/readiness`                       | Owner, every plan. Important pages: `important_urls_per_domain`    | `readiness_assessments`, `readiness_blobs`, `readiness_issues`, `domain_profiles` | No score below 80% coverage, with the reasons | `readiness_viewed`, `goal_selected`, `fix_copied`                           |
| `/app/domains/:id/performance`, `/app/performance` | Owner, `performance_imports_enabled`                               | `performance_imports` from the customer's own export                              | Column mapping help, nothing saved on error   | `performance_imported`                                                      |
| `/app/compare`, `/app/compare/:id`                 | Owner, `peer_comparisons_per_month`                                | Two safe-fetch scans, `peer_comparisons`. Kept 180 days                           | Either side unread: no result, no charge      | `comparison_created`                                                        |
| `/app/prospects`, `/app/prospects/:id`             | Owner, `prospect_audits_per_month`                                 | One safe-fetch scan, `prospects`. Kept 180 days                                   | As above                                      | `prospect_audit_created`, `prospect_shared`                                 |
| `/app/prospects/pages`                             | Owner, `hosted_pages_limit`, `widgets_limit`                       | `prospect_pages`, `leads`                                                         | Over the limit: newest pages pause            | none                                                                        |
| `/app/reports`, `/app/reports/:id`                 | Owner, `client_portal_level`, `report_destinations_limit`          | `report_deliveries` (frozen), `report_schedules`, `client_portals`                | No readiness result yet: asks for a scan      | `client_report_created`, `report_schedule_created`, `client_portal_created` |
| `/app/logs`                                        | Owner, `log_analysis_level`                                        | The chosen file, read in the browser. Published address ranges, dated             | Unknown format named, nothing guessed         | `log_analysis_completed` (file format only)                                 |
| `/app/settings/integrations`                       | Owner. Tokens on every plan. Live CI: `guard_level` 2. Webhooks: 3 | `api_tokens` (hash), `webhook_endpoints` (address encrypted), `outbox`            | A test event shows the receiver's status      | `integration_connected`                                                     |
| `/admin/deliveries`                                | Super Admin roles, replay needs a reason                           | `outbox` without full address or body                                             | Uncertain rows need a decision                | audit log                                                                   |

The APIs behind these screens are `/api/growth/*`. The matching write uses the same right as the screen.

## Private links (no account)

| Address                    | For whom                    | Shows                                                    | Ends                                    |
| -------------------------- | --------------------------- | -------------------------------------------------------- | --------------------------------------- |
| `/shared/prospect/:token`  | The person who got the link | The prospect's result, provider name, one call to action | Expiry, owner ends it, record deleted   |
| `/shared/report/:token`    | A client                    | One frozen report, PDF, acknowledgement                  | 90 days, or owner ends it               |
| `/shared/portal/:token`    | A client                    | Chosen sites, reports, a short questionnaire             | 180 days, owner ends it, or plan change |
| `/shared/recipient/:token` | A report recipient          | Confirm or stop emails. A visit alone changes nothing    | When the schedule is deleted            |
| `/shared/withdraw/:token`  | A visitor who left details  | Remove the details. A visit alone changes nothing        | 180 days                                |

These pages are 256-bit tokens stored as SHA-256, `noindex`, `no-referrer`, outside the sitemap, and answer 404 for an unknown, ended or expired link. Page views count a number and store nothing about the visitor.

## Public

| Address                                          | Purpose and data                                                                       | Cache       | Errors and limits                                                    | Event                                  |
| ------------------------------------------------ | -------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------- | -------------------------------------- |
| `/tools/ai-search-readiness-checker/`            | One free check. Same engine as the app                                                 | Static page | Existing anonymous audit limits                                      | existing audit events                  |
| `/tools/ai-training-preference-checker/`         | Reads the training part of one check                                                   | Static page | As above                                                             | existing audit events                  |
| `/tools/robots-txt-editor/`                      | Edits and compares in the browser. Nothing is sent                                     | Static page | Says when a proposed file blocks search                              | `scenario_opened` is not used          |
| `/demo/`                                         | Video, transcript and nine screens, all with example data                              |
| `/sample-dashboard/`                             | Invented accounts, labelled on every section                                           | Static page | none                                                                 | none                                   |
| `/sample-prospect-report/`                       | The page a prospect receives, with invented data                                       | Static page | none                                                                 | none                                   |
| `/check/`, `/check/:slug`, `/embed/:slug`        | A customer's hosted check. The embed answers only for the sites the customer listed    | `no-store`  | 5 checks a day per network. The owner's allowance is never mentioned | `prospect_audit_created`, `lead_saved` |
| `/downloads/crawlpact-1.0.0.mjs`, `…chrome….zip` | Command line and Chrome extension. A version never changes. Checksums are in the guide | Static      | none                                                                 | none                                   |

## Token API

| Address                  | Right                       | Notes                                                                      |
| ------------------------ | --------------------------- | -------------------------------------------------------------------------- |
| `GET /api/v1/sites`      | `read`                      | The token owner's sites only                                               |
| `GET /api/v1/sites/:id`  | `read`                      | Latest saved result. Never starts a scan                                   |
| `POST /api/v1/sites/:id` | `scan`, and `guard_level` 2 | Uses the normal manual scan allowance. `changes: null` means no comparison |

A token is shown once, stored as a hash, expires and can be ended at once. A failed token never says whether the site exists.

## Tests

`apps/web/tests/integration/growth-release.integration.test.ts` (rights, limits, ownership, delivery, retention), `apps/web/tests/e2e/growth.spec.ts` and `growth-tools.spec.ts` (journeys, downloads, tokens), `apps/web/tests/a11y/growth.spec.ts` (every page at three widths), and the unit tests in `packages/readiness` and `packages/guard`.
