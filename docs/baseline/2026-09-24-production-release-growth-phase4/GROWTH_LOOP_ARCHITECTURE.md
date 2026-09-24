---
Document owner: Engineering owner
Status: current-authoritative
---

# Compounding Growth Loops — Live Infrastructure vs. Observed Outcome

Phase 4 work package §63-64, §94-95. Every claim below is backed by a specific query against
Production D1, run for this document. Per §95's explicit instruction, infrastructure readiness and
business outcomes are recorded as separate, distinct claims — never conflated.

## Loop 1 — Audit activation loop

**Mechanism**: anonymous audit → real scan → result → auth → continuation preserved → saved
domain. Instrumented end-to-end via first-party `product_events`.

**Live evidence** (real, non-synthetic events, all-time):

| Step                   | Event                 | Count |
| ---------------------- | --------------------- | ----- |
| Landing                | `landing_viewed`      | 1,065 |
| Audit started          | `audit_started`       | 34    |
| Audit completed        | `audit_completed`     | 33    |
| Account created        | `account_started`     | 84    |
| Domain saved           | `domain_saved`        | 11    |
| Saved-domain revisited | `saved_domain_opened` | 20    |

**Capability claim (supported)**: the audit-to-account-to-saved-domain mechanism is live and
instrumented end-to-end; every step has fired for real users at least once.

**Outcome claim (not supported, and not made)**: this is not "activation is compounding." Per the
Phase 3/4 baselines, only 1 distinct user account has ever saved a domain — the product owner's
own admin account. The volume above is real but overwhelmingly internal/test activity, not
external adoption. See `PHASE_4_BASELINE.md` §3 and `PHASE_3_BASELINE.md` for the full commercial
context.

## Loop 2 — Monitoring retention loop

**Mechanism**: saved domain → scheduled scan → comparison → meaningful-change classification →
notification → user returns.

**Live evidence, checked directly against the underlying tables (not the analytics layer)**:

- All 4 currently-monitored domains have a healthy weekly cadence, `next_scan_at` correctly 7 days
  after `last_scan_at`, zero consecutive scan failures (`PHASE_4_BASELINE.md` §4).
- `domain_change_events`: **12 real rows**, correctly spread across the classification taxonomy —
  2 `baseline`, 3 `operational_change` (informational — correctly not escalated), 4
  `website_policy_change` (informational), and **3 `mixed_change` events classified
  `high_attention`**. This proves the meaningful-change classification mechanism (§41) has fired
  for real, not just in tests.
- `notifications`: **3 real rows**, all unread — matching the 3 `high_attention` events exactly.
  The notification-creation step of the loop has genuinely completed end-to-end at least 3 times.

**Observability gap found and recorded (minor, not a functional defect)**: the
`notification_created`/`notification_opened` `product_events` are not recorded when these 3 real
notifications were created — the notification itself exists and is correct in the authoritative
`notifications` table, but the analytics dashboard undercounts this specific step because that one
event isn't also mirrored into the product-events stream. Recorded here rather than silently
noticed and dropped; a candidate for a small P1 fix in a future pass, not release-blocking.

**Capability claim (supported)**: the full monitoring→change→notification mechanism is live and
has been exercised by real (if low-volume) production data, including genuine `high_attention`
escalations — not merely designed or unit-tested.

**Outcome claim (not supported, and not made)**: no evidence yet of a user _returning_ because of a
notification (no click-through/re-engagement event exists to check, given how new and low-volume
this activity is). "Retention has improved" would be unsupported; not claimed.

## Loop 3 — Organic acquisition / search-authority loop

**Mechanism**: authoritative crawler research/registry → original public reference content →
search discovery → audit.

**Live evidence** (`PHASE_4_BASELINE.md` §3, and this document's own GSC/GA4 queries):

- Registry `2026.09.1` (24 crawlers, 9 operators) independently reconfirmed accurate against live
  vendor sources this phase (`CRAWLER_REGISTRY_REVALIDATION.md`) — the authoritative-source input
  to this loop is current.
- 1 published original research piece ("AI Crawler Registry Landscape — September 2026").
- Real Google Search Console impressions: **76 total, across 15 distinct pages**, over the 9-day
  tracked window — including crawler-reference pages (`/crawlers/amazonbot/`,
  `/crawlers/amzn-searchbot/`) and guide content (`/guides/`, `/guides/metas-four-crawlers-explained/`).
  This is real evidence Google is finding, crawling, and surfacing this content in search results.
- Real clicks: **2**, over the same window.
- GA4: 9 total sessions, 3 users via "Direct", 3 via "Unassigned" — no "Organic Search" channel
  appears in the top channel-group breakdown at this volume.

**Capability claim (supported)**: the organic/SEO mechanism is genuinely live — real, indexable
content exists, Google is crawling and surfacing it in impressions, and the registry input feeding
that content is independently confirmed current and accurate.

**Outcome claim (not supported, and not made)**: "organic acquisition is compounding" is not
supported by 2 clicks over 9 days. This is a mechanism that exists and functions, at a traffic
level too early to demonstrate a compounding outcome yet. No query-level opportunity analysis
(§21) is possible at 13 distinct queries averaging ~1 impression each — that would be fitting
noise, not signal; recorded honestly as insufficient data rather than manufactured.

## Loop 4 — Research authority loop

**Mechanism**: authoritative crawler-source change → registry update → original research →
discoverable resource → audit/product discovery.

**Status**: infrastructure exists (registry versioning with `registry_versions`/
`registry_version_entries`/`registry_version_activations`, a published research pipeline with
checksummed publications). No new registry-driven research update was published this phase because
none was warranted — this phase's own independent registry revalidation (§12) found zero real
changes to re-report. This is the loop working as intended (§14: "Do not create repetitive
monthly articles when nothing meaningful changed"), not the loop being unused.

## Summary — capability vs. outcome, stated plainly

| Loop                 | Mechanism live?                                                  | Business outcome demonstrated?                                                |
| -------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Audit activation     | Yes                                                              | No — 1 external-adjacent user ever, effectively internal-only usage           |
| Monitoring retention | Yes, including real `high_attention` escalations                 | No — too early for a return-driven-by-notification signal                     |
| Organic acquisition  | Yes — indexed, crawled, generating real impressions              | No — 2 clicks in 9 days, too early to claim compounding                       |
| Research authority   | Yes, working as designed (no unnecessary publication this cycle) | Not yet measurable — no second registry-driven publication cycle has occurred |

Every "Yes" above is backed by a real row in Production data queried for this document, not a
design intention. Every "No" is stated because the required evidence does not exist yet, not
because it was not looked for.
