# ADR-0012: Scoped, Expiring Authorization for the 2026-12 Final Closure Program

**Status:** Accepted
**Date:** 2026-12-15
**Owner:** Solo founder / Claude Code
**Expires:** when `docs/release/FINAL_CLOSURE_CONTROLLER_2026-12.md` records the final report
(sections A–J), or on 2027-03-31, whichever comes first. After that this ADR has no effect, and its
status should be changed to `Expired`.

## Context

`CLAUDE.md` says to "never deploy to production, or push to a remote repository, without the
user's explicit, in-the-moment permission", and to ask again even if a previous session had
permission. ADR-0007 keeps that rule. The deploy-production workflow carries it in a comment and in
its typed `DEPLOY PRODUCTION` confirmation.

On 2026-12-15 the owner gave a written instruction in the working session. It authorizes everything
needed for one named program: the final production, repository, dependency and verification
closure. That covers code changes, commits, pushes, PR merges, safe branch deletion,
infrastructure configuration and production deploys. The instruction also says that no further
approval is needed except where identity authentication cannot legitimately be automated.

The program runs across dated, evidence-gated steps, such as the 2026-12-21 → 12-30 regression
window and the January registry release. Some of those steps run as unattended scheduled tasks.
Under the `CLAUDE.md` rule as written, every one of those steps would need a fresh prompt. A
scheduled run would have to stop and wait, even though the owner has already decided.

The SRS outranks this ADR. The SRS says nothing about who authorizes deploys. This is a procedural
governance decision, and this ADR may not lower any SRS requirement.

## Decision

The owner's 2026-12-15 instruction counts as the explicit permission `CLAUDE.md` requires. It
applies only to the actions listed below, taken for the program tracked in
`docs/release/FINAL_CLOSURE_CONTROLLER_2026-12.md`.

**Permitted, while the matching controller gate is recorded as met:**

1. Push branches and merge PRs for this program, through normal PR CI. Includes the `automerge`
   label path.
2. Dispatch `deploy-production.yml` for an exact commit on `main`. That commit must already have
   passed main CI for the exact SHA, and the release-order preflight must pass against the
   **active** production registry. Every workflow guard stays on: typed confirmation, SHA on
   `main`, CI for the exact SHA, preflight, `release:check`, artifact checksum, migrations, binding
   verification and smoke.
3. Deploy the e2e fixture through `deploy-e2e-fixture.yml`, including its reviewed schedule file.
4. Delete local and remote branches that are merged or proven superseded. Record their tips first.
   Never delete `main`, tags or recovery history.
5. Make read-only production checks: D1 `SELECT`, Workers Logs, deployment listings and public
   HTTP.

**Still needs the owner in person (cannot be automated legitimately):**

- **Registry publication.** It needs the Super Admin passkey step-up (controller step 9). Nothing in
  this ADR permits direct SQL on an active registry pointer, an authentication bypass, a
  fabricated WebAuthn assertion, stored owner credentials, or a production test-only endpoint.
- Any step that an actual platform control refuses, for example a client-side permission
  classifier or GitHub. The minimal interaction is that the owner runs or approves that one
  command. The control itself is never worked around.

**Never covered:**

- Deploys or pushes unrelated to the controller's steps.
- Changes to repository visibility, organization settings, subscription tier or billing.
- Rewriting, force-pushing or resetting `main`.
- Weakening a CI, deploy or authentication safeguard.
- Creating, cancelling or refunding billable subscriptions for testing.
- Deploying a commit that contains the premature post-activation registry payload (`a19965c`
  or a descendant) before the registry is active.

**Rollback:** each deploy step names its rollback target in the controller and in the production
evidence before it runs. If a rollback target does not recognize the active ruleset, the ruleset is
rolled back first. The rollback runbook is unchanged.

## Alternatives considered

- **Ask before every step (the status quo).** Rejected for this program only. Unattended
  evidence-gated steps would stall even though the owner had already decided. The default stays
  unchanged everywhere else.
- **Standing authorization in `CLAUDE.md`.** Rejected. It would turn a one-off, bounded decision
  into a permanent rule for unrelated future deploys.
- **A privileged automation endpoint or a cloud runner with owner credentials.** Rejected. It would
  widen the attack surface and violates the closure brief.

## Consequences

- `CLAUDE.md` and ADR-0007 still apply in full, unchanged. This ADR is the only recorded exception,
  and it expires.
- Every deploy under this ADR is recorded in the controller Log and in
  `docs/baseline/2026-12-08-policy-workflows/PRODUCTION_RELEASE_EVIDENCE.md`, with the workflow run,
  exact SHA, Worker version and rollback target.
- Once the program closes, any later production deploy again needs fresh, in-the-moment owner
  permission.
