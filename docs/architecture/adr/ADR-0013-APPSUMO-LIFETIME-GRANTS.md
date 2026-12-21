# ADR-0013. AppSumo lifetime grants

**Status** Implemented for partner testing. Live offer binding requires confirmation from AppSumo.

## Context

A CrawlPact buyer can own a lifetime license and a Paddle subscription simultaneously. The marketplace offer has four saved-origin ceilings. Three recurring subscriptions have different ceilings. Using a public plan name as a license identifier or overwriting the account's Paddle entitlement on refund would change previously purchased rights.

## Decision

Migration 0051 adds four separately identified catalog rows. The checkout catalog continues to enumerate Free, Solo, Pro and Agency. The signed AppSumo ledger stores the digest of a license key, a replacement edge, event creation time and rank. Receipts, conditional transitions and monitoring reconciliation commit in one D1 batch. Only an active leaf of a consistently owned chain supplies access. A duplicate is acknowledged and a late deactivation applies to its specific key. Test events occupy a separate key namespace and only a designated internal test account can claim them. In the `test` stage every signed delivery uses that namespace, because the portal's free customer-test orders carry no test flag. No live row can be written before the `live` stage.

Each live tier needs a confirmed partner plan name and number. Migration 0053 records the signed tier, name, quantity and proposed predecessor digest on each receipt. An unrecognized mapping holds the new entitlement and preserves the prior known active tier of an already bound chain. For successive unrecognized replacements the current leaf uses the nearest accepted tier in its lineage at the time of replacement. A later verified downgrade takes precedence. Deactivation still removes access. Conflicting owners, deleted-owner claims and competing replacement edges enter a durable support queue without replacing the accepted successor. A recent super administrator can reconcile a current receipt against confirmed aliases or an issuer-confirmed unnamed sale. The committed resolution points back to the administrative audit request. Redelivery alone cannot make a second grant. Previously confirmed names can be retained as aliases when an offer is renamed. A signed test event uses the numeric tier in the test namespace. This offer has no subscription add-ons.

The marketplace-initiated activation callback exchanges the single-use code at AppSumo's fixed HTTPS endpoints. The marketplace supplies the buyer's license key. A 15-minute HttpOnly browser proof lets the buyer complete a separate, explicit, same-origin link after recent CrawlPact authentication. Email plays no part in account selection. AppSumo OAuth supplies proof of license control only. Passkeys and Google continue to authenticate CrawlPact accounts.

The indexed root on each key and the unique current leaf per bound root are backfilled in migration 0053. Each claim and edge mutation refreshes the affected grant in the same D1 transaction. The retention job joins the per-account policy once per window. The recurring plan stays sourced from the user’s Paddle or administrative entitlement.

An account with multiple entitlements receives the strongest capability in each dimension. Limits do not add together. Purchase and refund never create subscriptions or Paddle revenue. Saving a new lifetime buyer’s domain from an audit includes its first baseline. Manual rescans and Verify live draw from the per-origin UTC-month allowance after that. A save for an already-owned lifetime domain returns its existing record and directs further rescans through the quota-checked domain page. The oldest saved origins retain the available monitoring slots. Excess origins stay saved and can be removed or exported according to current permissions. Scan and verification history have a 30-day transition before the shorter retention window applies. Baseline revision payloads follow the current revision cap at the next explicit approval.

## Consequences

Support looks up a supplied license through a recent, authorized administrative session. Logs and support results omit the raw key, token and buyer email. Transferring a license to another account requires reviewed account recovery. The ordinary claim flow cannot reassign it.

Older Workers can operate on the additive schema but cannot fulfill lifetime rights or honor their longer retention window. Before the first external claim, the established Worker rollback can be used with D1 retained. After external activation, forward-fix from a compatible resolver or use a previously verified lifetime-aware Worker. During an incident, preserve the entitlement tables, review missed events against AppSumo and recheck a dedicated QA license before reopening activation.

References: [Webhook contract](https://docs.licensing.appsumo.com/webhook/webhook__connect.html), [webhook security](https://docs.licensing.appsumo.com/webhook/webhook__security.html), [activation OAuth](https://docs.licensing.appsumo.com/licensing/licensing__connect.html).
