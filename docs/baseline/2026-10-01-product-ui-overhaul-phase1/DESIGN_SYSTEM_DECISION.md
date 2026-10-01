# Design system decision — Evidence Observatory 2.0 (2026-10-01)

## Retained (deliberately)

- The navy/teal/neutral palette and every contrast-tested status colour. Replacing a correct,
  tested palette to make the redesign "look different" would be churn.
- Native system font stacks (no webfont request, no privacy or performance cost).
- The 35+ `packages/ui` components, including `ProvenanceHeader`, `StatusChip` (never colour
  alone) and `ScoreComponent` (a band, never a gauge).

## Added (each at a real point of need)

| Token / pattern                               | Why                                                                                                                                                                        |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `brand-200/300/400`                           | Already referenced (hover borders) but undefined — classes generated nothing.                                                                                              |
| `text-h4`, `text-caption`                     | Same: referenced by auth/admin chrome, undefined.                                                                                                                          |
| `text-display-lg`, `text-h1-lg`, `text-h2-lg` | Only mobile sizes existed; desktop headings never reached SRS §10.7's desktop range.                                                                                       |
| `paper` / `paper-line` colours                | A warm, low-chroma editorial surface for hero and evidence bands — reads as a technical document, not a SaaS gradient. AA verified (neutral-500 4.6:1, neutral-600 5.1:1). |
| `container-site` (1240px)                     | Replaces 25 repetitions of `max-w-[1240px]`.                                                                                                                               |
| `.cp-prose`                                   | One reading system for all Markdown (RISK-041), generalised from the proven Insights styles.                                                                               |
| `.cp-eyebrow`, `.cp-grid-bg`                  | Section labels and the faint technical grid (CSS only, zero image bytes).                                                                                                  |

## Signature patterns

1. **Policy Signal Map** — signals → deterministic evaluation → declared outcome per purpose →
   proof boundary. Inline HTML on the homepage; rasterised for social/SEO images.
2. **Proof boundary** — Declared policy · Observed response (in the audit) vs Actual crawler
   behaviour (outside it, dashed). Homepage section, signal map, report limitations block.
3. **Policy Purpose Lanes** — homepage (real tokens per purpose), crawler directory sections,
   report impact summary. Always a complement to the accessible matrix table, never a replacement.
4. **Trust Ledger** — `FactSheet` (entity records on crawler/guide/platform pages) and the
   homepage evidence ledger; honest "Not available" for missing values.
5. **Provenance header + labelled findings** — report header (UTC scan time, registry, ruleset,
   objective) and SRS §10.51 finding cards.

## Surfaces

- Public: light, editorial, generous; navy reserved for the footer and the agency band.
- Customer app: light left sidebar — related to the brand, optimised for tasks.
- Super Admin: dark sidebar, denser headers, explicit environment text — visibly a different
  operational surface (SRS §10.17).

## Avoided on purpose

Gradients as decoration, glass, glow, robots/brains/circuitry, 3D, animation libraries, fake
dashboards, invented metrics. No new runtime dependency was added.
