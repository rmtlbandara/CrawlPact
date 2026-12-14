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
  Never use a real subscription.
- **Data:** only test-owned domains and synthetic policy text. Never use real customer domains.
- **Credentials:** a QA account's passkey is held only by whoever runs the verification session.
  It is never committed, shared or stored in docs.
- **Cleanup:** revoke temporary grants and share links after each verification. Keep the
  classified accounts for reuse, or delete them through the normal account deletion flow.
- **Passkey counters:** a virtual authenticator must keep its signature counter between sessions.
  The server refuses an assertion whose counter is not higher than the stored one (clone
  protection), so save the authenticator's credential state after every sign-in.
- **Only the documented accounts:** a QA account created outside the four names above must be
  classified straight away. `CrawlPact Internal QA` (`0c87b0d7…`, 2026-12-10) was not; see
  RISK-064.
- **Fixture policy changes:** change `e2e-fixture.crawlpact.com`'s robots.txt only with the
  `deploy-e2e-fixture.yml` workflow, and always restore the `standard` variant.
