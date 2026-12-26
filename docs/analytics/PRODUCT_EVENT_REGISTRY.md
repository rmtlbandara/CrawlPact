# Product Event Registry

**Level 2 document.** The authoritative list of every event `trackEvent()` (`apps/web/src/lib/analytics.ts`)
can write to `product_events`. This is a first-party, aggregate product-measurement system — not a
general logging sink and not the SRS §33 operational-telemetry system (see `apps/web/src/lib/data-retention.ts`
and `docs/operations/` for that). See `docs/analytics/CRAWLPACT_PRODUCT_MEASUREMENT_STRATEGY.md` for
how these feed the North Star/funnel/retention metrics, and `docs/analytics/ANALYTICS_DATA_FLOW.md`
for the write path.

## Global rules (apply to every event below)

- **Anonymous/authenticated**: `userId` is set whenever a session exists, otherwise `null`. No
  long-lived anonymous identifier is generated (`anonymousId` remains an unused, reserved column
  — see `docs/analytics/CONSENT_AND_ANALYTICS_PREFERENCE_MODEL.md` "Anonymous analytics").
- **Prohibited properties** (enforced at runtime, `apps/web/src/lib/analytics.ts`'s
  `PROHIBITED_PROPERTY_KEY_PATTERN` — any property key matching `email`, `domain`, `url`, `token`,
  `ip`, `useragent`, `password`, `secret`, `ssn`, `credit card` throws and is rejected, regardless
  of event): full domain, full URL, email, IP, raw User-Agent, passkey information, session ID,
  authentication token, audit continuation token, feed token, share token, Paddle customer ID,
  subscription ID, transaction ID, raw crawler evidence, robots.txt content, uploaded CSV
  contents, client name, group name, agency note, support communication.
- **Allowed properties**: low-cardinality enums/counts/categories only (e.g. `plan`, `trigger`,
  `status`, `resultCategory`, `interval`, `reason`, `filter`) — every existing call site was
  audited during Phase 13 and confirmed to only ever pass this shape (no PII-shaped key found
  across the 46 call sites that existed at the time).
- **Retention**: 18 months from `createdAt`, purged by `purgeExpiredProductEvents`
  (`apps/web/src/lib/data-retention.ts`), part of the same daily retention cron as every other
  category — see `docs/analytics/PHASE_13_PRODUCT_EVENT_RETENTION_DECISION.md`.
- **Test coverage**: `apps/web/tests/integration/analytics-event-validation.integration.test.ts`
  (real-D1 property validation, including 11 synthetic PII-shaped-key rejection cases),
  `apps/web/tests/integration/product-analytics.integration.test.ts` (aggregation correctness),
  `apps/web/tests/integration/analytics-sharing.integration.test.ts` and other per-phase
  integration suites (individual event write paths). The 200-char string-property cap and
  unknown-event-name rejection are enforced by `POST /api/analytics/track`'s Zod schema, one layer
  above `trackEvent()` itself.

## Acquisition / homepage (Phase 4)

| Event                                | Trigger                                   | Purpose                  |
| ------------------------------------ | ----------------------------------------- | ------------------------ |
| `landing_viewed`                     | Homepage rendered                         | Acquisition volume       |
| `sample_report_clicked`              | Homepage "sample report" link clicked     | Content-conversion path  |
| `homepage_pricing_clicked`           | Homepage pricing CTA clicked              | Conversion path          |
| `homepage_agency_cta_clicked`        | Homepage agency CTA clicked               | Conversion path          |
| `homepage_methodology_clicked`       | Homepage methodology link clicked         | Trust/content engagement |
| `homepage_crawler_directory_clicked` | Homepage crawler-directory link clicked   | Content engagement       |
| `crawler_reference_page_opened`      | A public crawler-reference page is opened | Content engagement       |

## Audit / anonymous-conversion funnel (Phase 5)

See `docs/analytics/PHASE_05_AUDIT_CONVERSION_EVENT_MODEL.md` for full detail.

| Event                                 | Trigger                                                                                                       | Purpose                                |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `audit_started`                       | Anonymous or authenticated audit request accepted                                                             | Audit funnel                           |
| `audit_completed`                     | Audit finished successfully                                                                                   | Audit funnel                           |
| `audit_failed`                        | Audit finished unsuccessfully                                                                                 | Audit funnel / reliability signal      |
| `result_viewed`                       | Audit result page rendered                                                                                    | Audit funnel                           |
| `account_started`                     | Account-creation ceremony begun from a report                                                                 | Conversion funnel                      |
| `account_created`                     | Account created                                                                                               | Conversion funnel                      |
| `domain_saved`                        | A domain saved to an account                                                                                  | Conversion funnel / North Star input   |
| `anonymous_conversion_cta_viewed`     | Conversion CTA shown on an anonymous result                                                                   | Conversion funnel                      |
| `anonymous_conversion_cta_clicked`    | Conversion CTA clicked (client-side only)                                                                     | Conversion funnel                      |
| `audit_continuation_created`          | Server issued a save continuation (opaque journey key)                                                        | Conversion funnel / cross-sign-up join |
| `audit_continuation_expired`          | A save-flow continuation expired unused                                                                       | Funnel-loss diagnostic                 |
| `audit_domain_save_started`           | Domain-save step of the conversion flow begun                                                                 | Conversion funnel                      |
| `audit_baseline_adopted`              | The anonymous scan adopted as the domain's baseline                                                           | Activation                             |
| `audit_baseline_rerun_started`        | A fresh baseline scan started instead of adopting                                                             | Activation                             |
| `audit_baseline_rerun_completed`      | That fresh baseline scan completed                                                                            | Activation                             |
| `monitoring_setup_viewed`             | Monitoring opt-in step shown                                                                                  | Activation funnel                      |
| `monitoring_enabled`                  | **Retired 2026-09-21** (fired before the request succeeded; never truthful) — use `domain_monitoring_enabled` | —                                      |
| `monitoring_skipped`                  | Monitoring opt-in skipped                                                                                     | Activation funnel                      |
| `audit_conversion_plan_limit_reached` | Plan's saved-domain limit hit during conversion                                                               | Conversion-loss diagnostic             |
| `audit_conversion_completed`          | Full conversion flow completed                                                                                | Conversion funnel                      |
| `audit_conversion_failed`             | Conversion flow failed                                                                                        | Conversion-loss diagnostic             |

## Billing (Phase 6)

See `docs/billing/PHASE_06_EXISTING_BILLING_BASELINE.md` and
`docs/baseline/2026-09-21-activation-paid-growth-phase3/CHECKOUT_FUNNEL_INTEGRITY.md` for full
detail (the latter corrected 2026-09-22).

| Event                        | Trigger                                                                                                                                                                                                                                                             | Purpose                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `pricing_viewed`             | Pricing page rendered                                                                                                                                                                                                                                               | Conversion funnel                    |
| `checkout_started`           | Checkout initiation begun                                                                                                                                                                                                                                           | Conversion funnel                    |
| `billing_interval_selected`  | Monthly/annual toggle changed                                                                                                                                                                                                                                       | Conversion funnel                    |
| `plan_selected`              | A plan chosen on the pricing page                                                                                                                                                                                                                                   | Conversion funnel                    |
| `checkout_opened`            | Paddle's own `checkout.loaded` confirms the overlay actually rendered — **corrected 2026-09-22**: previously fired before `Checkout.open()` was even called (an attempt, never proof anything rendered)                                                             | Conversion funnel                    |
| `checkout_canceled`          | Paddle's `checkout.closed` fires without a prior `checkout.completed` — added 2026-09-22, real lifecycle evidence only, never inferred from a timeout                                                                                                               | Conversion-loss diagnostic           |
| `checkout_payment_completed` | Paddle's own `checkout.completed` — client-side signal only; added 2026-09-22. **Diagnostic, never authorization**: entitlement is still only ever granted by a verified webhook (`subscription_activated` below); compare the two to spot a stalled/failed webhook | Conversion-loss diagnostic           |
| `checkout_failed`            | Checkout failed to open/complete — `reason` distinguishes server-side rejection, Paddle init failure, an uncaught client exception, a Paddle checkout/payment error, or no lifecycle signal at all within 10s                                                       | Conversion-loss diagnostic           |
| `subscription_activated`     | A subscription became active (webhook-confirmed)                                                                                                                                                                                                                    | Conversion funnel / North Star input |
| `plan_change_previewed`      | A plan/interval change preview requested                                                                                                                                                                                                                            | Billing engagement                   |
| `plan_change_confirmed`      | A plan/interval change confirmed                                                                                                                                                                                                                                    | Billing engagement                   |
| `plan_change_failed`         | A plan/interval change failed                                                                                                                                                                                                                                       | Reliability diagnostic               |
| `customer_portal_opened`     | Paddle customer portal opened                                                                                                                                                                                                                                       | Billing engagement                   |

## Content / SEO (Phase 7)

| Event                              | Trigger                                       | Purpose                  |
| ---------------------------------- | --------------------------------------------- | ------------------------ |
| `vertical_page_viewed`             | An audience-vertical landing page rendered    | Acquisition              |
| `vertical_audit_cta_clicked`       | Audit CTA clicked on a vertical page          | Conversion path          |
| `vertical_sample_report_clicked`   | Sample-report link clicked on a vertical page | Conversion path          |
| `vertical_pricing_clicked`         | Pricing link clicked on a vertical page       | Conversion path          |
| `platform_guide_viewed`            | A platform guide page rendered                | Acquisition              |
| `platform_audit_cta_clicked`       | Audit CTA clicked on a platform guide         | Conversion path          |
| `platform_official_source_clicked` | An official-source citation link clicked      | Content trust engagement |
| `platform_related_guide_clicked`   | A related-guide link clicked                  | Content engagement       |
| `content_correction_clicked`       | The "report a correction" link clicked        | Content-quality feedback |

## Monitoring page and free tools (2026-10-15)

No audited domain, URL or report content is ever sent as a property.

| Event                          | Trigger                                                    | Purpose         |
| ------------------------------ | ---------------------------------------------------------- | --------------- |
| `monitoring_page_viewed`       | `/monitoring/` rendered                                    | Acquisition     |
| `monitoring_audit_cta_clicked` | An "Audit a domain" link clicked on `/monitoring/`         | Conversion path |
| `monitoring_pricing_clicked`   | A pricing link clicked on `/monitoring/`                   | Conversion path |
| `tool_page_viewed`             | A free-tool page rendered (property: `tool`, its own slug) | Acquisition     |

## Saved-domain experience (Phase 8)

See `docs/analytics/PHASE_08_SAVED_DOMAIN_EVENT_MODEL.md` for full detail.

| Event                          | Trigger                                                                                                                                                                                                                                                                  | Purpose                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| `saved_domains_viewed`         | The saved-domains list rendered                                                                                                                                                                                                                                          | Engagement                       |
| `saved_domain_opened`          | A single domain's detail page opened                                                                                                                                                                                                                                     | Engagement                       |
| `domain_current_state_viewed`  | A domain's current-state summary viewed                                                                                                                                                                                                                                  | Engagement                       |
| `domain_change_summary_viewed` | A domain's change summary viewed                                                                                                                                                                                                                                         | Engagement                       |
| `domain_timeline_viewed`       | A domain's change timeline viewed                                                                                                                                                                                                                                        | Engagement                       |
| `domain_timeline_filtered`     | The timeline filter applied                                                                                                                                                                                                                                              | Engagement                       |
| `domain_change_event_opened`   | A single timeline event opened                                                                                                                                                                                                                                           | Engagement                       |
| `domain_comparison_opened`     | A scan-to-scan comparison opened                                                                                                                                                                                                                                         | Engagement                       |
| `domain_evidence_opened`       | Raw scan evidence opened                                                                                                                                                                                                                                                 | Engagement                       |
| `domain_scan_history_viewed`   | A domain's scan history viewed                                                                                                                                                                                                                                           | Engagement                       |
| `domain_rescan_started`        | A manual rescan started                                                                                                                                                                                                                                                  | Engagement                       |
| `domain_rescan_completed`      | That rescan completed                                                                                                                                                                                                                                                    | Engagement / reliability signal  |
| `domain_rescan_failed`         | That rescan failed                                                                                                                                                                                                                                                       | Reliability diagnostic           |
| `domain_monitoring_enabled`    | Monitoring switched on (server-side, real change only; first emitted 2026-09-21)                                                                                                                                                                                         | Monitoring adoption              |
| `domain_monitoring_disabled`   | Monitoring disabled for an existing domain                                                                                                                                                                                                                               | Monitoring adoption              |
| `domain_monitoring_reconciled` | The billing webhook re-derived an already-active domain's monitoring cadence (or paused it) after the owner's plan itself changed — never a user action; first emitted 2026-09-22. Aggregate counts only (`pausedCount`, `frequencyChangedCount`), no domain identifier. | Entitlement integrity diagnostic |
| `domain_share_started`         | Report-share flow started                                                                                                                                                                                                                                                | Sharing                          |
| `domain_report_printed`        | Print-ready report view opened                                                                                                                                                                                                                                           | Engagement                       |
| `domain_retention_info_viewed` | History-retention info viewed                                                                                                                                                                                                                                            | Engagement                       |

## Agency workspace (Phase 9)

See `docs/analytics/PHASE_09_AGENCY_WORKSPACE_EVENT_MODEL.md` for full detail.

| Event                                | Trigger                                 | Purpose                    |
| ------------------------------------ | --------------------------------------- | -------------------------- |
| `agency_workspace_viewed`            | Agency workspace rendered               | Agency adoption            |
| `portfolio_summary_viewed`           | Portfolio summary viewed                | Agency engagement          |
| `portfolio_attention_filter_applied` | Attention filter applied                | Agency engagement          |
| `portfolio_change_feed_viewed`       | Portfolio change feed viewed            | Agency engagement          |
| `portfolio_domain_opened`            | A domain opened from the portfolio view | Agency engagement          |
| `domain_group_created`               | A domain group created                  | Agency adoption            |
| `domain_group_updated`               | A domain group updated                  | Agency engagement          |
| `domain_group_deleted`               | A domain group deleted                  | Agency engagement          |
| `domain_group_assignment_changed`    | A domain's group assignment changed     | Agency engagement          |
| `saved_view_created`                 | A saved portfolio view created          | Agency engagement          |
| `portfolio_import_previewed`         | CSV import preview requested            | Agency adoption            |
| `portfolio_import_confirmed`         | CSV import confirmed                    | Agency adoption            |
| `portfolio_import_completed`         | CSV import completed                    | Agency adoption            |
| `portfolio_import_failed`            | CSV import failed                       | Reliability diagnostic     |
| `portfolio_export_started`           | CSV export started                      | Agency adoption            |
| `portfolio_export_completed`         | CSV export completed                    | Agency adoption            |
| `bulk_action_started`                | A bulk action started                   | Agency engagement          |
| `bulk_action_completed`              | That bulk action completed              | Agency engagement          |
| `agency_branding_updated`            | Agency branding profile updated         | Agency adoption            |
| `agency_logo_uploaded`               | Agency logo uploaded                    | Agency adoption            |
| `agency_logo_removed`                | Agency logo removed                     | Agency engagement          |
| `agency_report_share_created`        | A branded report share created          | Agency adoption            |
| `agency_report_share_revoked`        | A branded report share revoked          | Agency engagement          |
| `plan_limit_reached_from_portfolio`  | Plan limit hit from the portfolio view  | Conversion-loss diagnostic |

## Notifications and monitoring reliability (Phase 10)

See `docs/analytics/PHASE_10_NOTIFICATION_EVENT_MODEL.md` for full detail.

| Event                           | Trigger                               | Purpose                    |
| ------------------------------- | ------------------------------------- | -------------------------- |
| `notifications_viewed`          | Notification centre opened            | Engagement                 |
| `notification_marked_read`      | A notification marked read            | Engagement                 |
| `notifications_marked_all_read` | All notifications marked read         | Engagement                 |
| `notification_filter_applied`   | Notification filter applied           | Engagement                 |
| `notification_deep_link_opened` | A notification's deep link opened     | Engagement                 |
| `notification_opened`           | A notification opened (general)       | Engagement                 |
| `atom_feed_created`             | Private Atom feed token created       | Engagement                 |
| `atom_feed_regenerated`         | Atom feed token regenerated           | Engagement                 |
| `atom_feed_revoked`             | Atom feed token revoked               | Engagement                 |
| `atom_feed_entitlement_blocked` | Atom feed blocked by plan entitlement | Conversion-loss diagnostic |
| `monitoring_paused_viewed`      | Paused-monitoring state viewed        | Reliability engagement     |
| `monitoring_resume_started`     | Monitoring-resume flow started        | Reliability engagement     |
| `monitoring_resume_completed`   | Monitoring resumed                    | Reliability engagement     |
| `report_shared`                 | A report share created (general)      | Sharing                    |

## Analytics consent (Phase 13)

See `docs/analytics/CONSENT_AND_ANALYTICS_PREFERENCE_MODEL.md` for full detail. Aggregate counters
only — never a cookie value, IP, or any visitor identifier as a property.

| Event                        | Trigger                                       | Purpose            |
| ---------------------------- | --------------------------------------------- | ------------------ |
| `analytics_consent_granted`  | Visitor accepts analytics for the first time  | Measurement health |
| `analytics_consent_declined` | Visitor declines analytics for the first time | Measurement health |
| `analytics_consent_changed`  | Visitor changes an existing choice            | Measurement health |

## Policy Observatory (Phase 16)

See `docs/analytics/PHASE_16_OBSERVATORY_EVENT_MODEL.md` for full detail. Page-view-style beacons
only — no corpus domain, research study internal ID, or private filter value as a property.

| Event                            | Trigger                               | Purpose    |
| -------------------------------- | ------------------------------------- | ---------- |
| `observatory_viewed`             | `/observatory` hub viewed             | Engagement |
| `observatory_registry_viewed`    | `/observatory/registry` viewed        | Engagement |
| `observatory_methodology_viewed` | `/observatory/methodology` viewed     | Engagement |
| `research_index_viewed`          | `/research` index viewed              | Engagement |
| `research_publication_viewed`    | A published `/research/[slug]` viewed | Engagement |

## Customer pilot (Phase 17)

See `docs/pilot/PHASE_17_PILOT_DATA_MODEL_DECISION.md` for full detail. Fired server-side only, on
the authenticated user's own action — never a property that could identify which pilot cohort a
given anonymous visitor belongs to.

| Event                      | Trigger                                                                                               | Purpose    |
| -------------------------- | ----------------------------------------------------------------------------------------------------- | ---------- |
| `pilot_joined`             | A Super Admin associates a user with a pilot cohort (`POST /api/admin/pilots/:cohortId/participants`) | Engagement |
| `pilot_feedback_submitted` | A pilot participant submits feedback via `PilotFeedbackLink`                                          | Engagement |

## Insights (Insights Phase 1, 2026-09-30)

Fired by `apps/web/src/components/InsightsAnalytics.astro`, a bundled, unhydrated script (no client
framework island) on `/insights/` and `/insights/<slug>/` only: one view event on load, and click
events delegated from `data-insight-event` links. Written through `POST /api/analytics/track`, so
the Phase 3 `sample_source` classification (Lighthouse/headless → `synthetic`) applies. Search
crawlers never reach that endpoint: `/api/` is disallowed for every user agent in production
robots.txt, asserted for `*`, Googlebot and bingbot by `lib/indexability-invariant.test.ts`.

| Event                             | Trigger                                                                  | Properties                                        | Purpose            |
| --------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------- | ------------------ |
| `insights_hub_viewed`             | `/insights/` rendered                                                    | none                                              | Acquisition        |
| `insight_viewed`                  | An Insight article rendered                                              | `insight_id`, `category`                          | Acquisition        |
| `insight_audit_cta_clicked`       | The closing CTA clicked (audit or free tool)                             | `insight_id`, `cta_variant`, `destination_family` | Conversion path    |
| `insight_related_content_clicked` | A curated related-resource link clicked (Insight/guide/crawler/platform) | `insight_id`, `destination_family`                | Content engagement |
| `insight_source_clicked`          | A link in the rendered "Sources" section clicked                         | `insight_id`, `source_type`                       | Content trust      |

`insight_id` is the article's public slug (already in the URL; never a private identifier).
`destination_family` is one of `insight`, `guide`, `crawler`, `platform`, `audit`, `tool`;
`source_type` is `official`, `first-party` or `supporting`. The external source URL, the visitor's
referrer and any identifier are never sent. The corrections link reuses the existing
`content_correction_clicked` event.

Funnel reading (see the Insights Phase 1 completion report): `insight_viewed` →
`insight_related_content_clicked` / `insight_audit_cta_clicked` → `audit_started` →
`audit_completed` → `account_started` → `account_created` → `domain_saved`. Search visibility
(Search Console, Bing Webmaster Tools) is reported separately and is never presented as product
growth without these downstream events.

## Compare (`/compare/`, 2026-10-03)

Fired by `apps/web/src/components/CompareAnalytics.astro` — the same unhydrated pattern as
Insights — on `/compare/`, `/compare/methodology/` and `/compare/<slug>/`: one view event per page
load, plus clicks delegated from `data-compare-event` links. First-party only (`POST
/api/analytics/track`, Phase 3 `sample_source` classification applies). GA4 and Clarity are not
touched: they stay behind the existing consent gate and route allowlist (`/compare/*` added; the hub
excluded like other hubs). No UTM parameters are added to internal links.

| Event                                | Trigger                                                              | Properties (beyond the base set)    | Purpose            |
| ------------------------------------ | -------------------------------------------------------------------- | ----------------------------------- | ------------------ |
| `compare_hub_viewed`                 | `/compare/` rendered                                                 | —                                   | Acquisition        |
| `compare_methodology_viewed`         | `/compare/methodology/` rendered                                     | —                                   | Content trust      |
| `comparison_viewed`                  | A comparison rendered                                                | —                                   | Acquisition        |
| `comparison_source_clicked`          | A link in "Methodology and sources" clicked                          | `source_type`                       | Content trust      |
| `comparison_related_content_clicked` | A related comparison/guide/Insight/platform/tool or hub link clicked | `destination_type`                  | Content engagement |
| `comparison_methodology_clicked`     | A link to `/compare/methodology/` clicked                            | `cta_location`                      | Content trust      |
| `comparison_sample_report_clicked`   | A sample-report link clicked                                         | `destination_type`, `cta_location`? | Conversion path    |
| `comparison_audit_cta_clicked`       | "Audit your domain" clicked (hub or article)                         | `destination_type`, `cta_location`  | Conversion path    |

Base set on every event: `page_type` (`hub`, `methodology`, `comparison`), plus on articles
`comparison_key` (the public slug) and `competitor_category`. `destination_type` is one of
`comparison`, `guide`, `insight`, `platform`, `tool`, `sample-report`, `compare-hub`, `audit`;
`cta_location` is `disclosure`, `sources`, `closing` or `hub`; `source_type` is `official`,
`first-party` or `supporting`. Never sent: the external URL, referrer, audited domain or any
identifier. Deliberately **not** added: a compare-specific audit-start or sign-up event — the audit
start is already the server-side `audit_started`, and duplicating it would double-count the funnel.
Funnel reading: `comparison_viewed` → `comparison_audit_cta_clicked` / `comparison_sample_report_clicked`
→ `audit_started` → `audit_completed` → `account_created` → `domain_saved`.

## Phase 3 revision — 2026-09-21 (activation continuity)

Found while tracing the anonymous audit → monitored-domain journey end to end:

- **Duplicate firing fixed.** `anonymous_conversion_cta_clicked` was recorded twice per click — once
  by `AuditConversionCta` (client, with `variant`) and again by `POST /api/audit/:id/continuation`
  (server, without). Three real clicks on 2026-09-09 appeared as six events. The client event is now
  the only one; the server records its own fact, `audit_continuation_created`.
- **Dead events found.** `domain_monitoring_enabled` / `domain_monitoring_disabled` were in the
  catalog but fired nowhere. `PATCH /api/domains/:id` now records them, server-side, only when
  monitoring actually changed.
- **Untruthful event retired.** `monitoring_enabled` fired on click, before the request had run, and
  regardless of its outcome. It is no longer emitted (kept in the catalog only so historical rows
  and the closed-union validation stay valid); `domain_monitoring_enabled` replaces it.
  `monitoring_setup_viewed` and `monitoring_skipped` remain: both describe a real, explicit user
  decision the product actually presents.
- **`anonymous_id` is now populated — for one journey only.** It carries an opaque _journey key_
  (`lib/journey-key.ts`): a keyed HMAC of the single-use, 60-minute continuation id, truncated. It
  is written only on the server-side conversion-path events (`audit_continuation_created`,
  `audit_continuation_expired`, `audit_domain_save_started`, `audit_baseline_*`,
  `audit_conversion_*`) so the anonymous half of the funnel can be joined to the authenticated half
  (the post-sign-up events also carry `user_id`). It is **not** a visitor identifier: it cannot link
  two journeys, derives from no IP/cookie/user agent, is not reversible to the continuation id (a
  bearer capability that is never stored in an event), and is never a property. Page-view beacons
  (`landing_viewed`, `result_viewed`, `pricing_viewed`, …) still carry no identifier at all.

## Policy workflows — 2026-12-08 (Scenario Lab, Fix Packs, Baselines)

| Event                             | Fires when                                                                        | Properties (controlled)                 | Funnel role       |
| --------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------- | ----------------- |
| `scenario_opened`                 | The public or in-app Scenario Lab is opened (beacon)                              | `surface`                               | Acquisition       |
| `scenario_executed`               | A simulation completed (server-side)                                              | `surface`, `preset`, `paths`, `changed` | Activation        |
| `scenario_saved`                  | A signed-in user saved a scenario                                                 | `plan`                                  | Activation        |
| `fix_pack_viewed`                 | A Fix Pack was opened in the app (beacon)                                         | `state`                                 | Conversion bridge |
| `fix_pack_copied`                 | Proposed text or the plain-text pack was copied or downloaded (beacon)            | `state`, `format`                       | Conversion bridge |
| `fix_pack_validated`              | A Fix Pack was generated (server-side), whatever its state                        | `state`, `plan`, `targets`              | Conversion bridge |
| `baseline_approved`               | The owner explicitly approved an intent baseline                                  | `plan`, `reference`, `replacement`      | Retention         |
| `baseline_live_verify_requested`  | Verify live was requested (uses one manual rescan)                                | `plan`                                  | Retention         |
| `baseline_verify_matched`         | A verification matched (or changed only by registry/ruleset)                      | `trigger`, `outcome`                    | Retention         |
| `baseline_verify_regressed`       | A verification found a website regression, mixed change or not-yet-matching state | `trigger`, `outcome`                    | Retention         |
| `baseline_verify_inconclusive`    | A verification could not observe the policy                                       | `trigger`                               | Retention         |
| `monitoring_enabled_after_verify` | Monitoring was enabled on a domain that has an approved baseline                  | `plan`                                  | Paid conversion   |

Never sent: robots.txt text, candidate text, test paths, origins, scenario names, share tokens or
any identifier. `surface` is `public` or `app`. Funnel: public audit → `scenario_opened` →
`scenario_executed` → `fix_pack_validated` → `account_created`/`scenario_saved` →
`baseline_approved` → `baseline_live_verify_requested` → `monitoring_enabled_after_verify`.
Synthetic/owner traffic is separated by the existing `sample_source` and internal-test account
classification (since migration 0056, an account holding an AppSumo review window is also
classified `synthetic`); simulated results are never counted as customer outcomes.

## Growth release (December 2026, ADR-0014)

No event carries a website, address, contact, token, file content or score.

| Event                     | Trigger                                                       | Properties        | Use        |
| ------------------------- | ------------------------------------------------------------- | ----------------- | ---------- |
| `goal_selected`           | A goal on the start screen was chosen (beacon)                | `goal`            | Activation |
| `readiness_viewed`        | The readiness page of a saved site was opened                 | none              | Activation |
| `fix_copied`              | A suggested fix was copied (beacon)                           | `check`, `format` | Activation |
| `prospect_audit_created`  | A prospect audit finished, in the app or on a hosted page     | `surface`         | Agency use |
| `prospect_shared`         | A prospect report link was made                               | none              | Agency use |
| `lead_saved`              | A visitor left contact details with consent                   | none              | Agency use |
| `comparison_created`      | A comparison finished                                         | none              | Agency use |
| `performance_imported`    | A search performance export was saved                         | `source`          | Retention  |
| `client_report_created`   | A client report was prepared by hand                          | none              | Agency use |
| `report_schedule_created` | A report schedule was saved                                   | `frequency`       | Retention  |
| `client_portal_created`   | A client page was made                                        | none              | Agency use |
| `integration_connected`   | An access token or webhook was made                           | `kind`            | Retention  |
| `log_analysis_completed`  | A log file was analysed in the browser (beacon). No file data | `format`          | Activation |
