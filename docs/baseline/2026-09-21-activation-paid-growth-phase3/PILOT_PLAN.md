---
Document owner: Engineering owner
Status: current-authoritative
---

# Pilot plan — External Activation & Pilot Customer Acquisition

Work package 4 of Phase 3, 2026-09-23. Companion to `PILOT_ICP_SELECTION.md`. Covers everything
needed before and during real outreach: the pilot record itself, how to add a real participant,
the invitation the owner sends, the feedback questions, and the blocker taxonomy — all built on
the existing Phase 17 pilot system (`pilot_cohorts`/`pilot_participants`/`pilot_feedback`), reused
as-is per §11's instruction not to build a second system.

**No outreach has been sent as of this document.** Identifying real prospects and contacting them
is the owner's own action; this document is what supports that action, not a record that it has
happened yet.

## 1. Pilot cohort (created, ready)

|            |                                              |
| ---------- | -------------------------------------------- |
| Cohort ID  | `00cbd821-973a-447a-a590-71e2e742921e`       |
| Name       | Publisher & Agency Pilot — Phase 3 (2026-09) |
| Status     | `recruiting`                                 |
| Visible at | `/admin/pilots`                              |

## 2. Size and volume (§8, §25)

- Target **3–5 genuinely qualified participants**, not a statistically representative sample.
- Recommended outreach volume: **5–15 highly qualified prospects** to reach that. Do not send
  volume outreach — the purpose is learning, not campaign-scale acquisition.
- Do not expand past this first cohort before learning from it (§8).

## 3. How to add a real participant (once someone signs up)

The pilot system deliberately requires a real CrawlPact account first — it never stores a
prospect's contact details itself, only a reference to their existing account:

1. The prospect creates their own CrawlPact account normally (passkey or Google sign-in) — same
   path as any real user, nothing pilot-specific to build or change.
2. From `/admin/pilots`, open the cohort above and add them by their account, choosing:
   - **segment**: `individual` / `professional` / `agency` / `multi_site` / `other` (closest fit
     to the two selected ICPs: a solo publisher is usually `individual` or `professional`; a
     multi-domain agency contact is `agency` or `multi_site`).
   - **acquisition source**: `direct_owner_outreach` for anyone reached through this pilot's
     outreach; `referral` if a pilot participant refers someone else; `organic_interest` only if
     someone reaches out unprompted.
3. Status starts at `joined` automatically and is updated as they progress:
   `joined → active → completed`, or `withdrew` / `inactive` / `disqualified` if that's the real
   outcome. This maps onto the directive's proposed `invited → qualified → engaged → activated →
…` flow closely enough that extending the schema isn't warranted — the existing states already
   distinguish "in the pilot and progressing" from every negative outcome that matters
   (`withdrew`, `inactive`, `disqualified`), and the _evidence_ of where they are in the funnel
   (audit done, domain saved, baseline reached, pricing viewed, checkout opened, paid) comes from
   the authoritative product tables via `getPilotCohortMetrics`, never a separate pilot-only field
   that could drift from reality.
4. After a meaningful session, record structured feedback via `submitPilotFeedback` (or the
   `/admin/pilots` UI) using the categories in §6 below — never free-text personal notes beyond
   the structured `comment` field, and never anything that could identify a third party who isn't
   the pilot participant themselves.

## 4. The invitation

Written for: a real, individually-researched external prospect who fits the ICP criteria in
`PILOT_ICP_SELECTION.md`. The owner sends this personally, once per qualified prospect, adapted
with a genuine, specific observation about that prospect's own site — never sent as a template
verbatim to a list (§23: "based on a real public observation").

> Hi [name],
>
> I noticed [specific, true, publicly-observable detail about their site — e.g. "your docs site
> publishes a fairly detailed robots.txt" or "[Publication] has been explicit about AI training
> access in your terms"]. I'm building CrawlPact, a tool that audits what a site's declared policy
> actually tells different AI crawlers — training, search, and agent crawlers often get treated
> differently even under one robots.txt — and shows the evidence behind that, not just a crawler
> list.
>
> I'd like to run a free audit on [their domain] and share exactly what it found, no obligation.
> If it's useful, CrawlPact can also keep watching for changes over time — that part's part of the
> paid plans, the audit itself isn't.
>
> Would that be useful to you?
>
> [owner name]
>
> CrawlPact will not send a scan against any domain without the recipient's own consent to be
> audited under this outreach.

Guardrails already satisfied by this wording, per §23/§28:

- No claim CrawlPact doesn't have evidence for ("noncompliant", "AI bots are stealing your
  content", "we detected crawler traffic" are all explicitly avoided).
- No fake urgency or scarcity ("only 3 spots left", "exclusive invitation").
- States plainly that monitoring (not the audit) is the paid part — matches the CTA fix already
  shipped in `AuditConversionCta.tsx`.
- No promise of custom feature development.

## 5. Qualitative feedback (§21) — after the first meaningful session

Ask a small number of specific questions, not a long survey:

- What were you trying to learn about your site's AI crawler policy?
- Was anything in the audit unclear?
- What would make you want CrawlPact to keep monitoring this domain?
- What would stop you from paying for ongoing monitoring?
- (If they considered a paid plan) What made you choose or reject that plan?

Record the answer against the closest structured category in `pilot_feedback` (§6) plus, if
useful, a short `comment` — never the verbatim exchange, never anything identifying a third party.

## 6. Blocker taxonomy — already built, reused as-is

`pilot_feedback.non_purchase_reason` already covers this directive's exact taxonomy:
`no_current_need`, `free_is_sufficient`, `price`, `missing_capability`, `trust`, `unclear_value`,
`too_few_domains`, `existing_solution`, `billing_friction`, `not_decision_maker`, `other`. Do not
infer a value here from inactivity alone (§22) — only record it when the participant actually said
something that maps to it.

## 7. Commercial milestones (§9) — targets, not requirements to force

- 3–5 qualified external pilot participants.
- At least 2 reach meaningful Free activation (useful audit + account + domain retained).
- At least 1 seriously evaluates a paid plan (pricing viewed, plan selected, or explicit ask).
- Ideally 1–2 genuine external paid conversions — never manufactured, never counted from an
  internal/test or synthetic interaction (see `CHECKOUT_FUNNEL_INTEGRITY.md`'s existing
  `is_internal_test` exclusion, unchanged and reused here).

Zero paid conversions is a valid, reportable outcome if that's what real evidence shows (§9, §60).

## 8. What happens next

Nothing further happens automatically. Once the owner has identified and contacted real qualified
prospects and at least one has signed up, the next step is adding them to the cohort (§3) and
letting `getPilotCohortMetrics` and the qualitative feedback record what actually happens —
followed by `EXTERNAL_ACTIVATION_EVIDENCE.md` / `CUSTOMER_FEEDBACK_SUMMARY.md` /
`COMMERCIAL_INTENT_EVIDENCE.md` once there's real evidence to put in them, per §55. No such
document is created yet because no real participant exists yet.
