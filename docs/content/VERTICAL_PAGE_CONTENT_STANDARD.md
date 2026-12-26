# Vertical page content standard

Requirements every entry in the `verticals` content collection (`apps/web/src/content/verticals/*.md`,
served at `/for/<slug>`) must meet before publication. Enforced by `pnpm content:validate` where
automatable; the rest is a human/agent review checklist.

## Required frontmatter (`apps/web/src/content.config.ts`)

`title`, `description`, `audience`, `primaryProblem`, `recommendedPlan` (must be `solo`, `pro`, or
`agency` — never `free`, since the entitlement matrix has no meaningful "recommended free plan"
framing), `publishedDate`, optional `updatedDate`/`relatedPlatformSlugs`/`relatedGuideSlugs`/
`relatedCrawlerSlugs`.

Landing-page structure (since the 2026-10-04 audience-page redesign — the page renders these as
designed sections, so they are frontmatter rather than prose):

- `planFit` — one or two sentences on why the recommended plan suits this audience. It must not
  restate the heading ("<Plan> is the usual fit"), and never contains a price or a number of
  domains, months or scans.
- `alternativePlan` — `{ plan, when }`: one other paid plan (must differ from `recommendedPlan`)
  and a full sentence saying when it fits better.
- `risks` — 3–6 `{ title, body }` cards: the audience-specific ways policy goes wrong.
- `workflow` — 3–6 `{ title, body }` steps: the CrawlPact workflow for this audience (audit →
  evidence → monitor), always leaving the change decision with the customer.
- `boundary` — `{ does, doesNot, note? }`: at least two of each. `doesNot` carries the per-vertical
  "Do not claim" list (no client login or client accounts, team roles, daily/real-time monitoring, enforcement…).
- `faqs` — at least two `{ question, answer }` pairs. Answers point to the live plan section for
  any limit or price instead of repeating a number.

## Required sections (rendered page)

`apps/web/src/pages/for/[slug].astro` renders, in order:

1. Hero — audience switcher, `For <audience>` eyebrow, the `title` as the only `<h1>`,
   `primaryProblem` as the lede, "Audit a domain" and "View a sample report" CTAs, and a live
   "Typical starting point" plan card.
2. "Where it usually goes wrong" — `risks`.
3. "How CrawlPact fits the work" — `workflow`.
4. In depth — the Markdown body: the audience's own narrative sections (why this audience's problem
   is distinct, how evidence or monitoring applies to them). Do not repeat the workflow,
   capability lists, FAQs or the does-not list in the body — they render from frontmatter.
5. Proof boundary — `boundary`, with links to Methodology, the Policy Health Score and Limitations.
6. Plan fit — `planFit`, `alternativePlan`, and a recommended-vs-alternative table whose every
   price and entitlement is read live via `getPlanCatalog()` and formatted by the same row
   definitions as `/pricing` (`COMPARISON_SECTIONS`). Never a hard-coded figure.
7. FAQ — `faqs` as native `<details>` (no `FAQPage` structured data: the content is genuine, but
   Google limits FAQ rich results to government and health sites, so it would add nothing).
8. Related platform guides, related guides, the other audiences, and a closing audit CTA.

`pnpm content:validate` enforces: no literal `$<number>` in the body or frontmatter, at least two
`boundary.doesNot` entries, the presence of every structured field, and an `alternativePlan` that
differs from `recommendedPlan`.

## Prohibited content (sitewide product-claim rules, applied here)

- Any capability listed in the phase prompt's per-vertical "Do not claim" list (e.g., client
  portal, team roles, cross-domain comparison, daily/hourly/real-time monitoring, unlimited users,
  ownership verification — see the phase prompt §14–17 for the exact per-vertical list).
- A public country, jurisdiction, address, registration number, tax information, or phone number.
- Negative wording about absent support channels (e.g. "we don't offer live chat") — simply state
  what _is_ offered.
- A fabricated statistic, customer story, or testimonial.
- A claim that CrawlPact blocks, monetises, licenses, or enforces anything — CrawlPact audits and
  monitors published policy signals only (`BRAND.approvedBoundaryStatement`).

## Uniqueness requirement

Each vertical page must be substantively different from the other three — not a template with the
audience noun swapped. At minimum, the "primary problem," "required sections" content, and
"approved outcome themes" must reflect genuinely different concerns per audience (verified
manually against `docs/seo/SEARCH_INTENT_AND_PAGE_MAP.md`'s per-page problem statements, and
checked by `pnpm content:validate`'s thin-template-similarity warning).

## Review

See `docs/seo/CONTENT_FRESHNESS_AND_REVIEW_POLICY.md` — vertical pages: every 6 months or after a
product/pricing change.
