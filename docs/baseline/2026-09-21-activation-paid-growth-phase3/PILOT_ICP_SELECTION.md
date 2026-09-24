---
Document owner: Engineering owner
Status: current-authoritative
---

# Pilot ICP selection — External Activation & Pilot Customer Acquisition

Work package 4 of Phase 3, 2026-09-23. Chooses the two primary ICPs for the first external pilot,
from current product capability and the current commercial baseline — not from aspiration. No
outreach has happened yet; this document is preparation only.

## Current commercial baseline (re-verified, not carried over from earlier checkpoints)

- `main` / Production: `755d573ae23096a05f4da842419ad0c3ac479b3b`, Worker
  `700bb876-080c-4ba5-bcd9-3a10a3b32237`, 44/44 migrations, 100% traffic.
- External accounts: **2** (Accounts B and D — A and C are now `is_internal_test`, both confirmed
  by the owner during the checkout-integrity work package).
- External accounts on a paid `plan_id`: **0**. External accounts with a real Paddle subscription:
  **0**. External paying customers: **0** — matches this work package's own stated starting point.
- Existing pilot infrastructure (`pilot_cohorts`/`pilot_participants`/`pilot_feedback`, Phase 17):
  built, admin-visible at `/admin/pilots`, metrics derived from authoritative tables — and **never
  used**. Zero cohorts, zero participants exist today.
- Instrumentation audit: every event this work package needs to measure a pilot already exists and
  is registered (`audit_started/completed`, `result_viewed`, `anonymous_conversion_cta_viewed/
clicked`, `account_created`, `audit_continuation_created`, `domain_saved`,
  `audit_baseline_adopted`, `pricing_viewed`, `plan_selected`, `checkout_started/opened/canceled/
failed`, `checkout_payment_completed`, `subscription_activated`, `domain_monitoring_enabled/
disabled`, `saved_domain_opened`, notification events) — no measurement gap found.
- The Free-plan CTA already states the true limitation ("scheduled monitoring and change alerts
  are part of the paid plans" — `AuditConversionCta.tsx`, fixed in the activation-continuity work
  package) — nothing to fix here before pilot launch.

## ICP evaluation

| Candidate                            | Product-capability evidence                                                                                                                                                                                                                                                                                                                    | Risk                                                                                                                                                                                                                                   |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Publishers / content-heavy sites** | The entire product — the crawler registry, training/search/agent distinctions, Policy Health Score, change timeline — is built around exactly this question: "what do AI crawlers see, and did that change?" No plan-tier feature is agency-specific to make this ICP work; a single Free or Solo account already demonstrates the core value. | Lowest — the core product already targets this need directly.                                                                                                                                                                          |
| **Agency / multi-domain operators**  | Agency plan has the most differentiated feature set: domain groups, CSV export, batch import (100 domains), agency branding, private Atom feed. Real, built capability aimed squarely at this segment.                                                                                                                                         | Higher — this ICP's value depends on portfolio-scale features (groups, branding, bulk import) that have **never been exercised by a real external user**; a pilot here tests both the audit value and those specific features at once. |
| SaaS / documentation operators       | Plausible use case (subdomain/CDN drift, docs discoverability) but no plan feature specifically built for it — it's a framing on top of the same core audit, not a distinct capability.                                                                                                                                                        | Not selected as primary — revisit only if a publisher/agency pilot surfaces multi-hostname needs directly.                                                                                                                             |

## Selected primary ICPs (two, per §7's limit)

1. **Publishers / content-heavy websites** — the lowest-risk, most direct test of the core value
   proposition, with the fewest product dependencies.
2. **Agency / multi-domain operators** — the highest-leverage segment if it works (recurring,
   portfolio-scale, the plan tier CrawlPact has invested most in), and the pilot doubles as the
   first real exercise of domain groups/branding/import/export.

SaaS/documentation operators are explicitly deferred, per §7's "do not attempt to market equally
to every segment" — not ruled out, just not a first-cohort target.

## Qualification criteria

A prospect qualifies for outreach if they satisfy **at least one** of (mirroring §6, made concrete
for the two selected ICPs):

- manages a publisher/content site with meaningful editorial or reference content;
- operates a SaaS/documentation site (secondary signal, not disqualifying on its own);
- manages multiple client domains professionally (agency ICP);
- works at a web/digital agency;
- owns/operates a site where AI-crawler access (training, search, or agent) plausibly matters to
  their business (licensing, competitive content, paywall, brand control);
- actively maintains `robots.txt` or a declared crawler policy already (a strong positive signal —
  they already care about this problem);
- is responsible for multiple websites and would value portfolio-level monitoring rather than a
  one-time report.

A prospect is **not** qualified merely because they are a friend, a random contact, or convenient
to reach — per §6, do not recruit generic or unqualified users to inflate the pilot count.

## What this document does not do

It does not identify a single real prospect, and no outreach has been sent. Prospect research and
outreach are the owner's own action (see `PILOT_PLAN.md` for the invitation template and process);
this document exists to record the evidence-based reasoning behind which two segments to target,
so that reasoning is auditable rather than assumed.
