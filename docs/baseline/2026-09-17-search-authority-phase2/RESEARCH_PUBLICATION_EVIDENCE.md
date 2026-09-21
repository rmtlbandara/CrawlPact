---
Document owner: Engineering owner
Status: current-authoritative (Phase 2 — first research publication: readiness history, live state, and table polish)
---

# First Research Publication Readiness — "AI Crawler Registry Landscape" — 2026-09-17

Phase 2 §15-16 asks whether CrawlPact should publish its first original research asset this
phase, and requires that decision be evidence-based, not a scaled/fabricated content exercise.

## Update — 2026-09-20: published, verified live, and one presentation defect fixed

Everything below this section is the **pre-publication readiness record from 2026-09-17** (its
23-crawler numbers are historical, not current). What actually shipped:

**Live state, read directly from Production D1 and the public page (2026-09-20):**

- Registry release `2026.09.1` is active (24 crawlers, 9 operators, published
  `2026-09-20T11:46:53Z`); `2026.07.3` is inactive. Published by the owner through the governed
  admin workflow, not by direct database write.
- One research publication, status `published` (`2026-09-20T11:53:53Z`), slug
  `ai-crawler-registry-landscape-september-2026`, generated **after** the release became active
  (so the stale-denominator risk this doc originally warned about did not occur).
- Public page: title/H1 "AI Crawler Registry Landscape — September 2026"; self-referencing
  canonical `https://crawlpact.com/research/ai-crawler-registry-landscape-september-2026/`; no
  `noindex` meta; Registry version `2026.09.1`; Methodology `policy-observatory-methodology-v1`;
  sections Key findings / Dataset / Methodology / Results / Registry-ruleset provenance /
  Limitations / Corrections.
- 12 findings, denominators all 24. The eight purpose counts sum to exactly 24
  (advertising validation 2, agent 2, mixed 2, research 1, search 7, training 5, unknown 1,
  user triggered 4); 24/24 carry a source-verification date; 0/24 are due for re-verification;
  9 distinct operators.
- One observation, not acted on (the owner asked that findings not be altered): the operators
  finding renders its Count as "9 / 24", which reads like a proportion although it is operators
  versus crawler records. The sentence beside it is unambiguous; a future generator revision
  could show "9" alone.

**Presentation defect (Key findings table) — root cause, fix, evidence.**

- _Symptom:_ `Count` and `Scope` ran together ("CountScope"). _Measured in a real browser on the
  original template: the gap between the Count and Scope header text was 0px._
- _Root cause:_ every cell had `py-2` and **no horizontal padding**, so the right-aligned Count
  column sat flush against the left-aligned Scope column; column widths were content-driven.
  Data and semantics were already correct (`<caption>`, `<th scope="col">`); nothing was wrong
  with the publication.
- _Fix (`apps/web/src/pages/research/[slug].astro`, presentation only — no content, finding,
  number, or publication-state change):_ `px-4 py-3` cells, explicit `<colgroup>` widths
  (48% / 14% / 38%), `table-fixed`, `align-top`, tabular numerals, header background. Real
  `<table>` markup kept. Measured after: Count-to-Scope gap **32px** at every width; at 1280px
  and 768px the 670px table fits its 670px container with no scrolling; at 390px the 640px table
  scrolls inside its container.
- _Accessibility, same spot:_ the scroll wrapper was a bare `overflow-x-auto` div with no role,
  name, or `tabindex` (visible in the live production HTML), so a keyboard user could not scroll
  it where it overflows. It is now a labeled, focusable `role="region"` — the pattern
  `packages/ui`'s `DataTable` and `AuditReportView` already use. I did not run axe against the
  original article template (dev-server reload interference twice), so I do not claim axe flagged
  it; the claim is from the markup plus the identical rule firing on the Observatory table below.
- _Mobile trade-off, stated plainly:_ at 390px the table is horizontally scrollable, with the
  next column visibly peeking at the edge; Count and Scope are reachable by swipe or keyboard,
  not hidden or truncated. This is one of the outcomes the owner's brief named as acceptable and
  matches the existing site pattern; the Finding sentence itself already carries each number.

**Second finding, same class, different page.** Checking whether the Observatory registry page
shared the layout defect (it does not: tightest header gap 16px, none under 12px) turned up a
real accessibility failure instead: **`/observatory/registry/` fails axe
`scrollable-region-focusable` (WCAG 2.1.1, Level A) at desktop and mobile** — its 720px
release-history table always overflows its ~672px container, and the wrapper was not focusable.
The page was not in the accessibility suite (only the `/observatory` hub was) and is the page the
footer link now sends visitors to. Fixed with the same attribute-only change (no visual change),
and the route is now covered.

**Regression coverage added.**

- `apps/web/tests/a11y/research-publication.spec.ts` renders the real published page (fixture
  route `api/test-only/seed-research-publication`, which publishes through the same
  generate → review → publish library functions as the admin workflow, from the database's real
  active registry; `INTERNAL_ONLY`, hard-404 outside `PUBLIC_APP_ENV=local`) at 1280/768/390px
  and asserts: named column headers and one cell per header per row; the **measured text gap**
  between Count and Scope ≥ 16px; every cell keeps ≥ 12px horizontal padding; the scroll region
  is labeled and keyboard-focusable; no scrolling at desktop width; axe WCAG 2.2 AA clean.
- **Proven to catch the defect, not just to pass:** run against the original template it failed
  on `Count and Scope header text must not touch` with a received gap of 0; run against the fix it
  passes.
- `/observatory/registry` and `/research` added to the accessibility route sweep in `home.spec.ts`.
  Before the Observatory fix the registry route failed with `scrollable-region-focusable`; after,
  it passes.

**Local-environment notes (not product issues).** Another project's dev server was already
listening on `localhost:4321`/`4322` on the development machine, and Playwright's
`reuseExistingServer` silently ran the first attempts against that unrelated site (its 404 page
said "Echo Buddha"); verification was redone against CrawlPact's own server on a free port after
confirming its page title. Separately, the existing saved-domain accessibility test fails
locally in this environment on **unmodified `main`** as well (verified by stashing my changes),
so it is a pre-existing local condition, not caused by this work.

## Infrastructure check (real, live)

- `research_publications` table: confirmed empty in Production (`SELECT id, title, slug, status,
published_at FROM research_publications LIMIT 10` → `[]`). The research-publication feature has
  never been used for a real publication — this would be the first.
- `generateRegistryLandscapeDraft(db, { createdByUserId })` in
  `apps/web/src/lib/admin/research.ts` deterministically builds the entire report from
  `getRegistryObservatorySnapshot()` — no hand-authored content, no scaled/templated filler. It
  requires only a real user id (the same governed-action pattern as the registry release above).
- `buildRegistryLandscapeContent()` in `apps/web/src/lib/research/publication-content.ts`
  produces, from real registry data: a `findings` array (evaluation-eligible count, purpose
  distribution per category with exact numerator/denominator/scope, verification counts,
  review-due counts on a 180-day threshold, operator count), a `sections` array (Dataset,
  Methodology, Results/release history, Registry/ruleset provenance), and a `limitations` array
  (four explicit caveats about what the data does and does not prove). This structure already
  satisfies Phase 2's anti-fabrication bar — it cannot produce a claim the registry data doesn't
  support, because it's computed, not written.

## What the report would actually say, using real production data (previewed this pass)

Queried live against the current published release (`2026.07.3`, 23 crawlers, 9 operators):

- **Purpose distribution**: search 7 (30%), training 5 (22%), user_triggered 4 (17%), agent 2
  (9%), advertising_validation 2 (9%), unknown 1 (4%), research 1 (4%), mixed 1 (4%) — sums to 23.
- **Verification health**: 23/23 evaluation-eligible crawlers verified (100%), 0 past the
  180-day review-due threshold. This is a genuinely strong, reportable finding — every governed
  entry is currently fresh, none overdue.
- **Operator count**: 9 distinct operators governing the 23 published crawlers.
- **Release history**: exactly 1 published release ever (`2026.07.3`) — so this first report
  cannot yet describe a release-over-release trend (e.g. "crawlers added per quarter"); it can
  only describe a single snapshot. This is an honest limitation the generator's own `limitations`
  array is built to surface, not something to paper over.

## Should Phase 2 publish it this pass?

**Recommend yes, but sequenced after the registry release decision above, not before it.**
Publishing the research report first, then the `Applebot` release second, would mean the report's
own headline numbers (23 crawlers / 9 operators) go stale within the same phase — undermining the
"authoritative reference" positioning this content is meant to establish. Recommended order:

1. Publish registry release `2026.09.1` (24 crawlers, 9 operators) — see
   `REGISTRY_RELEASE_DECISION.md`.
2. Generate the research draft against the **updated** release (so its numbers are 24/9, not
   23/9), review it, and publish.

## Why this pass does not generate or publish the draft directly

Same governance boundary as the registry release: `generateRegistryLandscapeDraft` requires a
real `createdByUserId`, and the subsequent publish step requires audit-trail attribution to a
real authenticated admin. Inserting a `research_publications` row directly via D1 with a
synthetic user id would fabricate the audit trail this feature is designed to preserve, and is
the same category of action already correctly deferred for the Production deploy and the
registry release in this session.

## Concrete next step (owner action required, after the registry release is published)

1. Sign in as a Super Admin and trigger the "Generate Registry Landscape draft" action (calls
   `generateRegistryLandscapeDraft` with the real session's user id).
2. Review the generated draft against this document's preview — headline numbers should read
   24 crawlers / 9 operators / 24 verified / 0 review-due once the new release is live.
3. Decide the exact title/publication date at that time (Phase 2 §15 leaves title selection to
   publication time, based on the evidence available then) and publish through the governed
   review→publish workflow.
4. Once live, this content becomes a real internal-linking and distribution asset for the
   remaining Phase 2 sections (§6 internal architecture, §8 distribution) — those sections should
   link to the actual published URL, not a placeholder.

## Production verification — 2026-09-21

Checked live against Production after the guarded deploy of `7dac8cd` (Worker
`2953ed9d-c9fa-4d76-a9eb-a8a309e73777`), independently of the earlier evidence above:

- `GET /research/ai-crawler-registry-landscape-september-2026/` → `200`, no `x-robots-tag`,
  self-referential canonical, no `noindex`; Article + BreadcrumbList JSON-LD present.
- The Key findings table is the fixed markup: a real `<table>` with caption and three
  `scope="col"` headers, `px-4 py-3` cells, the 48/14/38 `colgroup`, inside a labeled,
  keyboard-focusable `role="region"`. (Rendered widths at 1280/768/390 px were measured by the CI
  spec against a real generated publication; the live page has the identical template.)
- Content: 24 tracked crawler records across 9 operators, registry release 2026.09.1, methodology
  `policy-observatory-methodology-v1`, 12 key findings — unchanged since publication.
- **Checksum independently recomputed** from the content stored in Production D1 with separate
  code (key-sorted canonical JSON minus `generatedAt`/`correctionLog`, SHA-256):
  `6094fdeceb46a3d62a537d4a724a11e263e72e2889c7bb051df4f29f1531a272` = the stored value. Match.
- **Numbers independently recounted** from `registry_version_entries` (not from the publication):
  24 entries, 9 distinct operators, purposes 7 search / 5 training / 4 user-triggered / 2 mixed /
  2 agent / 2 advertising validation / 1 research / 1 unknown (= 24), `Applebot` present.
- Sitemap: the article is listed exactly once (`lastmod` 2026-09-20); all 81 sitemap URLs return
  `200` with no redirect.

Distribution material: `RESEARCH_DISTRIBUTION_PACK.md`. Nothing has been distributed, and no
backlinks or third-party coverage exist.
