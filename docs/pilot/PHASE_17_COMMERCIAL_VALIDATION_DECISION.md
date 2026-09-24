# Phase 17 Commercial Validation Decision

Status: **pending — not yet decidable.** This document must not claim commercial validation is
complete when the external participant count is `0`. **Updated 2026-08-14**: the product owner
has separately decided that this pending state no longer blocks the first production release —
see `docs/pilot/PHASE_17_OWNER_APPROVED_COMMERCIAL_VALIDATION_DEFERRAL.md`. That is a distinct
decision from the one below; read both together.

## Three separate questions, three separate answers

| Question                                                                         | Answer                                            |
| -------------------------------------------------------------------------------- | ------------------------------------------------- |
| Pre-launch launch dependency (must this be resolved before Phase 18 can proceed) | **Waived by explicit owner decision, 2026-08-14** |
| Commercial validation outcome (has market demand actually been validated)        | **Not yet validated** — unchanged                 |
| Post-launch validation (is it still required at some point)                      | **Required** — owned by Phase 19                  |

Do not read the waiver in row one as an answer to row two. They are independent.

## Decision

**Outcome C — insufficient evidence**, per `docs/pilot/COMMERCIAL_VALIDATION_DECISION_FRAMEWORK.md`.
This remains the honest answer to "has commercial validation happened" — it has not. It is simply
no longer the answer to "can Phase 18 proceed."

## Evidence

- External pilot participants: **0**.
- Real external paying customers: **0** (the two existing production subscriptions belong to the
  product owner's own account — see `docs/pilot/REAL_PAID_CHECKOUT_VALIDATION_PROTOCOL.md` —
  and are explicitly excluded from commercial evidence per §9/§24).
- Observation period: none has begun.

## Limitations

The technical pilot-readiness framework (cohort/participant/feedback infrastructure, Super Admin
workspace, documentation, tests) is complete this session. No real external human has used it
yet. Every hypothesis in `docs/pilot/PHASE_17_PILOT_HYPOTHESES.md` remains untested.

## Owner sign-off

Not sought this session — there is nothing yet to sign off on. This document will be updated (not
silently overwritten — see the amendment discipline in
`docs/pilot/PHASE_17_SUCCESS_CRITERIA.md`) once real participant recruitment and observation
begin.

## Next action

See `docs/pilot/PHASE_17_PILOT_READY_AWAITING_EXTERNAL_EVIDENCE.md` for exactly what the product
owner needs to do next.

## Update — 2026-09-21 (Phase 3 baseline re-check)

Re-confirmed, not just carried forward: Production now shows 4 active subscriptions (up from 2),
across 2 non-free accounts. Investigated both directly with the product owner rather than
assuming either way, since one of the two accounts (a non-admin, agency-plan account created
2026-09-15) had no technical signal distinguishing it from a genuine external customer. The owner
confirmed it is also their own account, used to test the customer-facing product/checkout
experience — not an external customer. Recorded in `packages/database/migrations/0044_users_internal_test_classification.sql`
(`users.is_internal_test`) so this no longer needs to be re-asked for this account.

**Real external paying customers: still 0.** The technical classification infrastructure this
answer needed (`is_internal_test`, `/admin/analytics`'s "External paid accounts"/"External
estimated MRR") is new this pass; the commercial answer itself is unchanged from 2026-08-14.

Separately found: 3 of the owner's 4 subscription rows are simultaneously `active` in the
database (repeated real checkouts across July-September testing without the prior subscription
ever being cancelled) — a real billing-hygiene issue, not a measurement bug (the dashboard fix
above already counts the owner as 1 account regardless). Flagged for the owner to clean up
directly in Paddle (cancel the two stale rows) at their convenience; not done here, since this
session does not act on live Paddle subscription state.

**Resolved 2026-09-24** (Phase 3 closure segment): the owner cancelled both stale duplicate
subscriptions directly in Paddle — see `docs/baseline/2026-09-21-activation-paid-growth-phase3/CHECKOUT_FUNNEL_INTEGRITY.md`
§10-12 for the full sequence. Production now shows exactly 2 active subscriptions (both the
owner's own — 1 admin account, 1 internal-test account), each on a distinct billing customer, with
no ambiguous or duplicate-active state — independently reconfirmed by direct D1 query in
`docs/baseline/2026-09-24-production-release-growth-phase4/PHASE_4_BASELINE.md` §3. The
billing-hygiene issue is closed; the commercial answer below (0 external paid customers) is
unaffected and unchanged.
