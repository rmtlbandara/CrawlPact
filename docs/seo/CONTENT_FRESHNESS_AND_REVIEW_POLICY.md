# Content freshness and review policy (Phase 7)

Extends `docs/seo/EDITORIAL_SOURCE_AND_CONTENT_POLICY.md`'s existing "How last-verified dates are
assigned" and "How guide updates are reviewed" rules (unchanged, still authoritative for guides
and crawler pages) with the review cadence and status vocabulary Phase 7's new vertical/platform
content needs.

## Review triggers

A vertical or platform page is due for review when any of the following happens:

- The referenced official documentation changes (platform guides).
- The platform ships a feature change relevant to crawler-policy delivery (e.g., a new managed
  `robots.txt` control).
- CrawlPact's own scanner logic changes in a way that affects what "what CrawlPact can verify"
  actually means.
- The crawler registry changes in a way relevant to a page's claims.
- Pricing or plan entitlements change (`docs/billing/APPROVED_PRICING_AND_ENTITLEMENT_MATRIX.md`)
  — vertical pages read pricing live from `getPlanCatalog()`, never a duplicated figure, so this
  triggers a content _review_ (does the recommended-plan reasoning still hold?), not necessarily a
  content _edit_.
- An official source link breaks (see below).
- A user/support-reported inaccuracy.
- A scheduled cadence elapses (below).

## Scheduled cadence

- **Platform guides**: every 90 days, or immediately after a material platform change — whichever
  comes first.
- **Vertical pages**: every 6 months, or immediately after a product/pricing change.
- **Official-source link validation**: monthly (automatable; see
  `docs/seo/SEO_CONTENT_GOVERNANCE.md`'s Phase 7 addendum for the link-check script).
- **Pricing references**: validated automatically, every build — vertical pages never hard-code a
  price, so there is nothing to go stale (see `docs/seo/SEARCH_INTENT_AND_PAGE_MAP.md`'s
  `recommendedPlan` field, which names a plan _key_, not a figure).
- **Product-capability references**: reviewed after any relevant release (i.e., whenever a phase
  changes what a plan includes).

## Status vocabulary

Every Phase 7 page is, at any time, in exactly one of:

| Status               | Meaning                                                                                                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `current`            | Reviewed within its cadence window; no known inaccuracy.                                                                                                         |
| `review-due`         | Cadence window has elapsed; not yet re-checked. Still indexable — a page overdue for review is not automatically wrong, just unconfirmed.                        |
| `under-review`       | An editor/agent is actively re-verifying this page against current sources.                                                                                      |
| `partially-outdated` | A specific, identified claim is known to be stale but the rest of the page remains accurate — the affected section is flagged inline, not the whole page pulled. |
| `archived`           | No longer published; superseded by a merged/renamed page.                                                                                                        |
| `redirected`         | The URL now redirects (see "Redirects" below) — the content itself lives elsewhere or no longer exists.                                                          |

Materially inaccurate content is never left indexable under a `current` or `review-due` status —
it moves to `partially-outdated` (with the inaccuracy corrected or flagged) or `archived`
immediately on discovery, regardless of where it falls in the scheduled cadence.

## Broken official-source handling

1. The broken link is flagged, not silently removed.
2. The claim it supported is re-verified against a fresh search for the platform's current
   documentation (URLs move; the underlying page usually still exists somewhere).
3. If a replacement official source is found, the register (`PLATFORM_CLAIM_SOURCE_REGISTER.md`)
   and the visible page are both updated together.
4. If no replacement exists and the claim can no longer be verified, the claim is removed from the
   page — never silently replaced with a third-party source presented as if it were official (see
   `docs/seo/EDITORIAL_SOURCE_AND_CONTENT_POLICY.md`'s "Not acceptable as a primary source" list).
5. An issue is opened for the broken source (see the GitHub governance section of the Phase 7
   completion report).

## Redirects

Phase 7 does not delete any existing published URL. If a future phase renames or merges a Phase 7
page, the old URL redirects (permanent, no chain, per
`docs/seo/ROUTE_REGISTRY.md`'s existing redirect rules) rather than 404ing or silently
disappearing from the sitemap.

## Phase 19 addendum — content-decay classification (2026-08-14)

This policy predates Phase 16 (Observatory/research content) and didn't originally classify that
material. Every piece of current-authoritative content now falls into exactly one decay category:

| Category           | Examples                                                  | Review trigger                                                                                                                                                                                                                                 |
| ------------------ | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Evergreen          | Methodology explanations, "what is llms.txt" fundamentals | Only on a user-reported inaccuracy or a genuine conceptual correction — no fixed cadence                                                                                                                                                       |
| Registry-dependent | `/crawlers/*` pages                                       | Registry release change affecting that crawler (per `PHASE_19_REGISTRY_MAINTENANCE_POLICY.md`)                                                                                                                                                 |
| Platform-dependent | `/platforms/*` guides                                     | Existing 90-day cadence above, unchanged                                                                                                                                                                                                       |
| Research-dependent | `/observatory/*`, `/research/*`                           | A registry change affecting the underlying statistics, or a research correction/retraction per `docs/research/` governance (Phase 16) — never a fixed calendar cadence, since Observatory publications are event-driven, not scheduled content |

No code or content was changed to add this classification — it's a naming/organizing addendum,
not a new mechanism.

## Insights (`/insights/*`, 2026-09-30)

Two classes (`docs/content/INSIGHTS_CONTENT_STANDARD.md`, "Freshness"):

- **Event-driven analysis** — review when the vendor changes the feature or its documentation,
  when a present-tense recommendation may have become false, and at least every **90 days**
  (`content:validate` warns when `sourceVerifiedDate` is older). `sourceVerifiedDate` moves only
  after every listed source is actually re-read; `updatedDate` (and so sitemap `lastmod`) moves only
  for a substantive content change. Preview features (Bing Intents, Topics, Citation Share,
  Compare) are the most likely to change and are checked first.
- **First-party case studies** — historical observations stay historically true and are not
  re-dated; if newer guidance changes the present-day recommendation, add a labelled update note
  and set `updatedDate`.

`pnpm content:links:check` now also checks every Insight source (and retries a failed HEAD with
GET: support.google.com answers HEAD with 404 for pages it serves).

## Compare (`/compare/*`, 2026-10-03)

- Every competitor source is re-read at least every 90 days and on vendor announcements; each
  source's `verifiedDate` records the read, and `factsVerifiedDate` must equal the oldest official
  source's date (enforced). First full re-read due by **2026-12-31**.
- A re-check that changes nothing updates only the verification dates. A substantive change sets
  `updatedDate` (→ `dateModified`, sitemap `lastmod`) and is followed by an IndexNow submission of
  that URL only.
- A source that disappears or contradicts the page: correct or remove the claim in the same change,
  or mark the capability `not-verified`. `pnpm content:links:check` (network, outside CI) covers
  comparison sources.
