# Approved pricing and entitlement matrix (Phase 6)

Authoritative, verbatim from the Phase 6 execution prompt's "Final Verified Pricing Plan." This
document is the single source every other Phase 6 artifact (schema, config, pricing page,
checkout, Super Admin, structured data, Paddle catalog) must trace back to. Do not restate these
values elsewhere without citing this file.

## Pricing

All amounts USD. Yearly amounts are the actual annual charge, not "12× monthly" — each plan's
yearly price is below what 12 months at the monthly rate would cost.

| Plan   | Monthly | Yearly  | Annual saving vs. 12×monthly |
| ------ | ------- | ------- | ---------------------------- |
| Free   | $0      | $0      | —                            |
| Solo   | $9.00   | $89.00  | $19.00                       |
| Pro    | $19.00  | $189.00 | $39.00                       |
| Agency | $39.00  | $389.00 | $79.00                       |

Minor units (cents), the form Paddle's API requires:

| Plan   | Monthly (cents) | Yearly (cents) |
| ------ | --------------- | -------------- |
| Solo   | 900             | 8900           |
| Pro    | 1900            | 18900          |
| Agency | 3900            | 38900          |

Effective monthly-equivalent value when paying yearly (display-only, never replaces the actual
yearly amount):

| Plan   | Yearly ÷ 12    |
| ------ | -------------- |
| Solo   | ≈ $7.42/month  |
| Pro    | $15.75/month   |
| Agency | ≈ $32.42/month |

- Billing toggle label: `Monthly | Yearly — Save up to 18%`.
- **Pro is marked "Recommended." Agency is never marked "Recommended."** (Was "Most Popular" until
  2026-10-01. Renamed in the Phase 1 UI overhaul because popularity is an empirical claim with no
  supporting data — production had 0 external paying customers — and SRS §9.16/§9.21 ask for the
  _recommended_ plan without unsupported superlatives. Placement and styling are unchanged.)
- Currency/tax copy: _"All prices are in USD. Applicable taxes may be calculated during Paddle
  checkout."_ No local-currency overrides, no country-specific price overrides, no public
  country/jurisdiction reference anywhere near pricing.
- No trial on any price, on any plan, ever, in this phase.

## Entitlements (unchanged from what's already live — verified against real seed data)

| Feature                           | Free    | Solo      | Pro       | Agency                            |
| --------------------------------- | ------- | --------- | --------- | --------------------------------- |
| Saved domains                     | 1       | 5         | 25        | 100                               |
| Automatic monitoring              | None    | Monthly   | Weekly    | Weekly                            |
| Manual rescans / domain / month   | 2       | 5         | 10        | 20                                |
| Audit-history retention           | 30 days | 12 months | 24 months | 36 months                         |
| Private Atom change feed          | No      | Yes       | Yes       | Yes                               |
| Domain groups                     | No      | No        | Yes       | Yes                               |
| CSV domain export                 | No      | No        | Yes       | Yes                               |
| Batch domain import               | No      | No        | Up to 10  | Up to 100                         |
| Agency-branded shared reports     | No      | No        | No        | Yes                               |
| Complete, accurate core audit     | Yes     | Yes       | Yes       | Yes (identical across every plan) |
| Print-friendly reports            | Yes     | Yes       | Yes       | Yes                               |
| Private, revocable report sharing | Yes     | Yes       | Yes       | Yes (never Pro/Agency-gated)      |

**Confirmed via `packages/database/seed/reference-data.sql`'s real `INSERT OR IGNORE INTO plans`
values**: every one of these already matches the live `plans` table exactly
(`free`/`solo`/`pro`/`agency` rows, `saved_domain_limit`, `monitoring_frequency`,
`history_retention_days` in days — 30/365/730/1095 — `manual_rescans_per_domain_per_month`,
`domain_groups_enabled`, `csv_export_enabled`, `private_atom_feed_enabled`, `batch_import_limit`,
`agency_branding_enabled`). **This phase makes zero entitlement changes** — only the pricing
representation changes (single annual price → monthly + yearly, with real Paddle price IDs
stored instead of env-var-only mapping).

## Policy-workflow entitlements (added 2026-12-08 — SRS §41, ADR-0011)

Owner-approved additions; **prices and every entitlement above are unchanged**. Stored as `plans`
columns (migration `0046_policy_workflows.sql`, mirrored in `packages/database/seed/reference-data.sql`)
and read through `getPlan()` / `getPlanCatalog()` — never hard-coded in UI copy.

| Feature                                | Free                                                                                        | Solo    | Pro    | Agency | `plans` column                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------- | ------- | ------ | ------ | -------------------------------- |
| Scenario evaluations / UTC month       | 15                                                                                          | 75      | 300    | 1,200  | `scenario_evaluations_per_month` |
| Paths per scenario (root `/` included) | 3                                                                                           | 10      | 25     | 50     | `scenario_paths_per_run`         |
| Saved scenarios                        | 1                                                                                           | 15      | 100    | 500    | `saved_scenarios_limit`          |
| Prior baseline versions kept (full)    | 0                                                                                           | 3       | 5      | 10     | `baseline_revisions_retained`    |
| Active baseline per saved domain       | 1                                                                                           | 1       | 1      | 1      | product invariant (unique index) |
| Automatic baseline monitoring          | None                                                                                        | Monthly | Weekly | Weekly | existing `monitoring_frequency`  |
| Fix Pack copy / download               | Yes                                                                                         | Yes     | Yes    | Yes    | product invariant                |
| Verify live (uses one manual rescan)   | Yes                                                                                         | Yes     | Yes    | Yes    | existing manual-rescan allowance |
| Anonymous Scenario Lab (no account)    | 3 unsaved runs / UTC day / network — `runtime_configuration.scenario_anonymous_daily_limit` |

A Fix Pack generation counts as one scenario evaluation. Opening, exporting, sharing and replaying
a saved scenario are never counted.

### Grouped review, client views and export (owner closure order, 2026-12-08)

Prices and every entitlement above are unchanged; these reuse existing `plans` flags (SRS §41.6).

| Capability                                     | Free | Solo | Pro | Agency | `plans` column            |
| ---------------------------------------------- | ---- | ---- | --- | ------ | ------------------------- |
| Grouped baseline review                        | No   | No   | Yes | Yes    | `domain_groups_enabled`   |
| Client-scoped group views / outputs            | No   | No   | No  | Yes    | `agency_branding_enabled` |
| Agency branding on client outputs              | No   | No   | No  | Yes    | `agency_branding_enabled` |
| Owner self-service policy-workflow data export | Yes  | Yes  | Yes | Yes    | product invariant         |

### Growth release (owner's order, 2026-12-26)

Prices and every entitlement above are unchanged. The full table for the four recurring plans and
the four AppSumo tiers is SRS §42.9. It mirrors the `plans` columns added by migration 0057, and
`apps/web/src/lib/pricing-comparison.ts` reads the same columns for the public table.

## CTA labels

| Plan   | CTA              |
| ------ | ---------------- |
| Free   | Scan a website   |
| Solo   | Start monitoring |
| Pro    | Choose Pro       |
| Agency | Choose Agency    |

## Explicitly absent (do not implement, do not advertise)

Daily/hourly/real-time/custom-frequency monitoring; any free trial; unlimited/paid-tier-gated
ordinary private report sharing (private sharing is generally available, only Agency _branding_
on a shared report is Agency-only); portfolio risk overview, saved
policy presets, client logins, client accounts or team roles (client reports and the read-only client
page in SRS §42.6 are included); automatic downgrade-domain selection or guaranteed
auto-pausing; separate support tiers; usage-based/overage billing; per-user or seat-based
pricing; add-on products; setup fees; Paddle lifetime plans; coupon campaigns; introductory pricing;
location-based price overrides; "Basic report"/"Full report" artificial tiers.

## Marketplace entitlements

The recurring prices above apply to Paddle. The separate AppSumo catalog is defined in migration 0051. Account-facing entitlement checks pass the authenticated owner to `getPlan`. License identity, combined access, monitoring overages and retention transitions follow [ADR-0013](../architecture/adr/ADR-0013-APPSUMO-LIFETIME-GRANTS.md).
