# Content Signals and RSL conformance (ruleset 2026.10.1)

## Sources (re-read 2026-10-15)

- Cloudflare, Content Signals Policy — https://blog.cloudflare.com/content-signals-policy/
- Cloudflare, Managed robots.txt — https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/
- Cloudflare API, AI Audit robots — https://developers.cloudflare.com/api/resources/ai_audit/subresources/robots/
  (models `contentSignals` per user-agent group, keys `search`/`ai-input`/`ai-train`, values yes/no)
- RSL 1.0 (RSL-SPEC-1.0, 2025-12-10) — https://rslstandard.org/rsl, errata through 2026-08-07 —
  https://rslstandard.org/rsl/errata, getting-started templates — https://rslstandard.org/guide/getting-started
- RFC 9309 (robots.txt grouping, used to scope extension lines)

## Content Signals — what is implemented

| Behaviour                                                     | Implementation                                                                                                                   |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Documented transport: `Content-Signal` lines in robots.txt    | `evaluateRobotsContentSignals` (`packages/scanner/src/signals/content-signals.ts`)                                               |
| Scope per User-agent group (RFC 9309 group span)              | `directiveScope` (`packages/robots/src/extension-directives.ts`)                                                                 |
| `search`, `ai-input`, `ai-train` = yes / no                   | resolved per group with evidence line numbers                                                                                    |
| Omitted signal                                                | reported as _unspecified_ — never as a block or consent                                                                          |
| Same signal declared yes and no in one group                  | `conflicting` + `CONFLICTING_VALUES` warning                                                                                     |
| Line before any User-agent line                               | `OUTSIDE_GROUP` warning; applied to no group                                                                                     |
| Line after a group's rules, separated by blank/comment lines  | `DETACHED_FROM_GROUP` warning; still scoped to that group per RFC 9309 (found live on www.cloudflare.com/robots.txt, 2026-10-15) |
| Invalid value, malformed pair, empty directive, duplicate key | warnings; value treated as unspecified                                                                                           |
| Non-lowercase key/value                                       | read case-insensitively; `NON_CANONICAL_CASE` note                                                                               |
| Unknown key                                                   | preserved, `UNKNOWN_KEY` note, not interpreted                                                                                   |
| `use=immediate/reference/full` (Cloudflare: "testing")        | reported as a testing-stage extension, never folded into core signals                                                            |
| Homepage `Content-Signal` response header                     | still read and shown, labelled as a transport Cloudflare does not document                                                       |

Crawl permission is never read as use consent: no conflict compares a robots.txt Allow/Disallow
with a Content Signal. The only cross-signal comparison is RSL `ai-train` vs the `User-agent: *`
group's `ai-train` (header value used only when robots.txt declares no Content Signals).

## RSL — what is implemented

| RSL 1.0 area                                                                                             | Status                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Discovery: robots.txt `License:` (global, group-scoped; `*` group overrides global)                      | implemented                                                                                                                                  |
| Discovery: homepage HTTP `Link: <…>; rel="license"; type="application/rsl+xml"`                          | implemented                                                                                                                                  |
| Discovery: homepage `<link rel="license" type="application/rsl+xml">`                                    | implemented                                                                                                                                  |
| Discovery: homepage inline `<script type="application/rsl+xml">` (empty `url` allowed)                   | implemented                                                                                                                                  |
| Discovery: RSS items, embedded file metadata, non-homepage HTML                                          | not implemented (out of scanner scope)                                                                                                       |
| `/.well-known/rsl.xml`                                                                                   | not an RSL 1.0 mechanism; checked only as a labelled legacy fallback when nothing is declared                                                |
| Retrieval                                                                                                | one licence per scan (the association that applies to crawlers in general), via safe-fetch; others listed                                    |
| Namespace `https://rslstandard.org/rsl` required; other namespaces not evaluated as 1.0                  | implemented                                                                                                                                  |
| `<rsl>` `max-age` (default 30), `<content>` `url`/`server`/`encrypted`/`lastmod`                         | validated                                                                                                                                    |
| `<license>` children; `permits`/`prohibits` `type` usage/user/geo, ≤1 per type                           | validated                                                                                                                                    |
| Usage and user vocabularies (errata 2026-01-16 §3.4.1), geo ISO 3166-1 alpha-2                           | validated; unknown tokens warned and ignored                                                                                                 |
| Prohibition precedence; `ai-all` / `all` expansion; allow-list semantics of `permits`                    | implemented in the usage summary                                                                                                             |
| `<payment>` types and `standard`/`custom`/`amount`(+`currency`)/`accepts`                                | validated; absent payment = free                                                                                                             |
| `<reporting>` (errata 2026-06-12) type/profile/endpoint                                                  | validated                                                                                                                                    |
| `<legal>` types and values                                                                               | validated                                                                                                                                    |
| Unknown RSL-namespace element → non-conformant; foreign-namespace extensions ignored (errata 2026-08-07) | implemented                                                                                                                                  |
| OLP licence acquisition, CAP tokens, EMS decryption, payment execution                                   | **not supported, by design** — reported (licence server noted), never contacted                                                              |
| XML safety                                                                                               | in-repo parser: any DOCTYPE rejected (no XXE, no entity expansion), predefined/numeric entities only, depth ≤ 64, nodes ≤ 10,000, 200 KB cap |

## Versioning

All of the above applies to scans recorded under ruleset `rules_2026_10_1` (migration 0045).
Scans recorded under `rules_2026_07_2` (or without a ruleset) are rendered exactly as before,
with a note that the newer checks did not apply. `rollbackRulesetVersion` restores the old
behaviour for new scans. Test fixtures: `content-signals.robots.test.ts`, `rsl10.test.ts`,
`conflicts.test.ts`, `scoring.test.ts`, `tool-pages.test.ts`.
