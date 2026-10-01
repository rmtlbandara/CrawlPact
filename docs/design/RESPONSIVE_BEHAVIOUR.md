# Responsive Behaviour

## Breakpoints (SRS §10.14, tokens.css)

| Name          |  Width | Tailwind prefix |
| ------------- | -----: | --------------- |
| Small mobile  |  360px | `xs:`           |
| Mobile        |  480px | `sm:`           |
| Large mobile  |  640px | `md:`           |
| Tablet        |  768px | `lg:`           |
| Small desktop | 1024px | `xl:`           |
| Desktop       | 1280px | `2xl:`          |
| Wide desktop  | 1440px | `3xl:`          |

Note these Tailwind prefix names are remapped from Tailwind's own defaults to match the SRS's
named breakpoints exactly (see `tokens.css` `--breakpoint-*`) — components should reason in
SRS terms, not Tailwind's default `sm/md/lg` meanings.

## Marketing pages

Single-column mobile layout; max content width `1200px` (`--container-marketing`) above
desktop breakpoints, per SRS §10.14.

## Navigation

**Rebuilt 2026-10-01 (Phase 1 UI overhaul).** All three navigations are driven by a config shared
between desktop and mobile (`apps/web/src/config/*-nav.ts`).

- **Public** (`SiteHeader.astro`, sticky): five entries with native `<details>` disclosure menus
  from `xl:` (1024px); below that `MobileNav.tsx` (a `Drawer` island) renders the same entries as
  direct links plus labelled group sections, the audit CTA and Sign in. From `md:` (640px) to
  1023px the audit CTA also stays visible in the bar beside the menu button. The `xl:hidden` /
  `xl:flex` pair must stay mirrored.
- **Customer app** (`AppNav.astro`): a 248px light left sidebar (sticky, full height) from `xl:`;
  a sticky top bar at every width (page context, notifications, pilot feedback, Sign out); below
  `xl:` a left `Drawer` (`AppMobileNav.tsx`) with the same groups. The sidebar is never shown
  permanently on mobile.
- **Super Admin** (`AdminNav.astro`): a 240px dark sidebar from `lg:` (768px); below that
  `AdminMobileNav.tsx`. The top bar keeps the environment indicator, "Customer view" (icon-only
  below `xl:`), public-site link (from `sm:`) and Sign out. The breadcrumb appears from `xl:`.

Regression coverage: `tests/e2e/responsive-smoke.spec.ts` (no horizontal overflow, 360–1920px,
public + customer + admin) and `tests/e2e/navigation.spec.ts` (menus, drawer, current-page state).

## Tables

`DataTable` hides columns below configurable breakpoints (`hideBelow: "sm" | "md" | "lg"`) and
scrolls horizontally as a last resort, per SRS §10.22. No table in Part 1 has enough columns to
need this yet — it exists as a foundation for Part 3+'s domain/admin tables.

## Verification status

Automated checks: `apps/web/tests/e2e/responsive-smoke.spec.ts` asserts real functional behaviour
(no horizontal overflow, key content reachable, mobile nav usable) at the three SRS breakpoints
(360/768/1280px) as part of the required E2E gate — replacing the pixel-comparison
`playwright.visual.config.ts` suite removed 2026-07-29 (see
`docs/architecture/adr/ADR-0008-remove-pixel-visual-regression.md`). Manual verification against
real devices and 200% browser zoom is tracked in `docs/testing/VISUAL_QA_MATRIX.md` and was
performed against the built preview during Part 1's quality gate (see
`docs/status/IMPLEMENTATION_STATUS.md`).
