# ADR-0014. Growth release: readiness, client delivery, change guard and history archive

**Status** Accepted, 2026-12-26. The owner's written order of December 2026 authorises the additions to SRS scope recorded in SRS §42.

## Context

CrawlPact answered one question: what does this site's published policy say to each AI crawler. Agencies also asked whether important pages can appear in AI search, how a site compares with another, how to show a client the result, and how to stop a deployment from blocking crawlers by accident. SRS §2.6, §29 and §41 did not cover those, and an earlier decision (Phase 9) excluded a client portal.

## Decision

**A second score, never mixed with the first.** The policy score, its rules and every stored value stay as they were. AI search readiness is a separate model (`packages/readiness`, version `readiness/2026.12.1`) with six published dimensions, fixed weights, a coverage figure and a separate training-preference result. Blocking a training crawler never lowers readiness. A check that could not be completed is "unknown", lowers coverage and is never scored as a failure. A model change needs a new version string, and stored assessments keep the version that produced them.

**One fetch path.** Page samples, prospects, comparisons, hosted checks and live change checks all call the scanner's safe-fetch (ADR-0005). No new code fetches a customer-supplied URL. Webhook delivery is an outbound POST to a URL the customer saved. It goes through the same address checks and never follows redirects.

**Entitlements.** Twelve new `plans` columns (migration 0057) hold limits and ordered levels. An account with several sources of access gets the strongest value in each dimension, as in ADR-0013. Limits never add together and one refund never removes another source. Work allowances are reserved, finalised or released with an idempotency key, per UTC month.

**Client delivery.** Reports are frozen snapshots behind 256-bit tokens stored as hashes. A client portal is a read-only page for one client, also behind a token. It has no client accounts, roles or messages. This supersedes "no client portal" in the Phase 9 client-entity decision for that narrow form only.

**Outbound messages use a D1 outbox.** Producing an event is one insert with a unique key. An hourly job takes a lease on due rows and sends them, with at most six attempts. A send whose outcome is unknown is marked `uncertain` and is not repeated for email, because the provider has no idempotency key. Cloudflare Queues was considered. It adds a second store to reconcile and would not remove the need for the table that support reads.

**The change guard compares two versions.** One module decides whether a proposed change blocks search. The browser tool, the command line, the CI recipes and the AI-assistant server all use it, so they agree. It is advisory unless the customer turns enforcement on. The command line is one file with no dependencies, served from `/downloads/` with a version in its name. A published version never changes.

**Old scan evidence can move to object storage.** Two tables, `scan_resources` and `baseline_verifications`, make up most of the bytes an account adds over 36 months. Migration 0058 can move evidence older than about 120 days to a private R2 bucket, one compressed object per site and month, with a checksum in D1. Partitioning customers across several databases was considered. It would touch every query, move live billing data and need a cross-database account lookup. The archive leaves accounts, billing, quotas, scores and trends in one database and changes how four readers load one table. It is off until the storage trigger is reached.

## Consequences

- Two scores must be named each time. `/scoring/` explains both.
- An hourly cron runs beside the daily one. It also finishes sites the daily sweep left over.
- Email depends on a sending domain and stays off until a controlled delivery has arrived.
- After the first archive run, a Worker older than migration 0058 cannot open archived reports. Restore them first ([runbook](../../operations/STORAGE_EXPANSION_RUNBOOK.md)).
- Webhook addresses, webhook secrets and recipient links are derived from `SESSION_SIGNING_SECRET`. Rotating it invalidates them (`KNOWN_RISKS.md`).
- Native Search Console and Bing connections are not part of this release. Customers import the files those tools export.
