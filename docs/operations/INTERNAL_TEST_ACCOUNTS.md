# Internal test accounts (production QA fixtures)

**Status:** current. Added 2026-12-10.

`users.is_internal_test` (migration 0044) marks an account as owner- or team-controlled. It removes
that account from the external-customer and commercial metrics in
`apps/web/src/lib/admin/product-analytics.ts`, which exclude `is_admin` and `is_internal_test`
accounts at query time. Because the exclusion happens at query time, classifying an account also
removes its earlier activity from those metrics.

## How to classify

1. Go to **Super Admin → Users → the account**.
2. Under "Internal test classification", choose **Classify as internal test**.
3. Give a reason of at least 10 characters.

The route is `POST /api/admin/users/:userId/internal-test` with body
`{ internalTest: boolean, reason }`. It uses the same admin pipeline as every other admin write:

- `super_admin` role, checked on the server;
- step-up: a passkey sign-in within the last 5 minutes;
- the same-origin (CSRF) check;
- a per-IP admin rate limit;
- an audit entry `user.classify_internal_test` or `user.unclassify_internal_test`, recording the
  admin, the reason, and the previous and new state.

## Guards: who can be classified

Classifying an account is refused unless **all** of these hold (`internalTestEligibility` in
`apps/web/src/lib/admin/users.ts`):

- the account is active;
- it is not the acting administrator's own account;
- it is not an administrator (`is_admin`) and holds no active admin role;
- its display name starts with **`CrawlPact Internal QA`**. This is a deliberate visible marker:
  a mistyped user id can never hide a real customer;
- it has **no billing activity**, meaning no `billing_customers` row. An account that has ever
  reached Paddle is treated as commercial, so this control cannot hide revenue, a checkout or a
  subscription that already exists.

The billing check runs only at the moment of classification. If a classified account later
reaches Paddle, its subscription and revenue are excluded from the external metrics like the rest
of its activity. That is why the QA convention below forbids real subscriptions on QA accounts. If
one ever reaches Paddle, remove its classification.

Removing the classification is always allowed, because it can only make the metrics more
inclusive. A refused request writes no audit entry and changes nothing.

There is no API, UI or test-only route that sets `is_internal_test` any other way. The one
historical exception is migration 0044, which classified one owner-confirmed account with an
existing subscription. That account cannot be re-classified through this control because it has
billing activity.

## Production QA fixture convention

- **Accounts:** `CrawlPact Internal QA — Free`, `— Solo`, `— Pro` and `— Agency`. Create them
  through the normal public sign-up; never with database inserts.
- **Plans:** give paid tiers through **Super Admin → Entitlements** as temporary grants. Use the
  shortest practical expiry and a verification reason, and revoke each grant after verification.
  Never use a real subscription. **Never open a live Paddle checkout from a QA account.** On
  2026-12-10 one did, and the real subscription landed on the owner's Paddle customer (RISK-064).
  Since #276, `POST /api/billing/checkout` refuses classified internal test accounts in the
  production Paddle environment. Test checkout flows only in the Paddle sandbox.
- **Grant length for scheduled checks:** a grant meant to observe scheduled monitoring must cover
  every sweep the test needs, plus margin. Weekly monitoring rescans 7 days after the previous
  scheduled scan (#276); a manual scan or Verify pushes the next one to 7 days after it. A grant of
  a few hours cannot cover a scheduled sweep. Where the owner permits it, the owner's own account
  (which already has a monitoring plan) can carry a scheduled check instead of a grant, as for the
  December 2026 notification run. Use only CrawlPact-owned fixture domains, and remove them
  afterwards.
- **Data:** only test-owned domains and synthetic policy text. Never use real customer domains.
- **Credentials:** a QA account's passkey is held only by whoever runs the verification session.
  It is never committed, shared or stored in docs. Between sessions, the virtual QA passkeys live
  in one local store outside the repository:
  - a 0700 directory with 0600 files, outside iCloud-synced folders and any repo checkout;
  - QA accounts only, never an owner or administrator passkey;
  - the harness reads and writes it directly, so no second copy is needed.
- **Credential lifecycle:** keep the store only while a scheduled verification still needs it (the
  recovery and scheduled-notification runs planned for January 2027). After the last one, either
  delete the store or delete the four QA accounts' passkeys through the normal flow, and record
  which in the release evidence.
- **Cleanup:** revoke temporary grants and share links after each verification. Keep the
  classified accounts for reuse, or delete them through the normal account deletion flow.
- **Passkey counters:** a virtual authenticator must keep its signature counter between sessions.
  The server refuses an assertion whose counter is not higher than the stored one (clone
  protection), so save the authenticator's credential state after every sign-in.
- **Only the documented accounts:** a QA account created outside the four names above must be
  classified straight away. `CrawlPact Internal QA` (`0c87b0d7…`, 2026-12-10) was not until
  2026-12-14 (RISK-064, archived as ARC-047). It is now classified and its grant revoked.
- **Unclassified accounts reviewed 2026-12-14 (left as they are):**
  - `d651231b…` (created 2026-09-07, Free, one saved domain, regular sign-ins). The 2026-12-10
    billing reconciliation describes it as a second owner-held account whose 2026-09-11 checkout
    landed on the owner's Paddle customer. It is not a dedicated QA account: its name does not
    start with `CrawlPact Internal QA` and it has billing history, so the classification rule
    forbids it. If the owner confirms it is theirs, it stays counted as an ordinary account or is
    closed through the normal deletion flow; it is not reclassified.
  - `5bbc368f…` (created 2026-09-11, Free, no domains, one session, no grants or admin history).
    Nothing establishes who owns it, so it is treated as a genuine external account.
    Low activity or no subscription is never a reason to classify an account.
- **Fixture policy changes:** change `e2e-fixture.crawlpact.com`'s robots.txt only through the
  reviewed schedule (`apps/e2e-fixture/robots-schedule.json`, applied hourly by "Reconcile e2e
  fixture") or, for a test of a few minutes, the manual `deploy-e2e-fixture.yml` workflow. The next
  hourly reconcile returns a manual switch to the schedule, so keep manual tests short and confirm
  the `standard` variant afterwards (see `docs/operations/RUNBOOK.md`, "Scheduled e2e fixture
  variants").
- **Free-plan quota for Verify:** Verify uses the manual-rescan allowance, counted per domain per
  UTC month (Free: 2). A two-step check (approve + match, then the outcome under test) fits one
  fresh Free domain; a three-step check does not. On 2026-12-14 the ruleset-only and mixed checks
  therefore ran on two accounts (Agency QA and Pro QA, both on the Free plan, one fixture domain
  each), and both domains and scenarios were deleted afterwards (history kept).
