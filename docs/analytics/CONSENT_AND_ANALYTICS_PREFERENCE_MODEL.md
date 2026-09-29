# Consent and Analytics Preference Model

**Level 2 document.** Phase 13 (RISK-021). Closes the gap where Google Analytics set tracking
cookies on public marketing pages with zero consent gating.

## Model: global opt-in, not geography-based

A single global choice — accept or decline — applies everywhere, with no visitor-country
inference, no new geolocation architecture, and no regional variation. This is simpler, easier to
explain and test, and avoids accidental regional misclassification. **This does not by itself
guarantee compliance with any specific jurisdiction's consent law** — it is a deliberate,
disclosed simplification, not a legal conclusion.

## Cookie

`crawlpact_analytics_consent` — first-party, non-`HttpOnly` (must be readable by the client-side
consent script), `SameSite=Lax`, `Secure` in production, `Path=/`, `Max-Age` ≈ 182 days (~6
months — a privacy-minimising duration; no current approved policy specifies a different one).

Value format: `"<granted|denied>.v<version>"`, e.g. `"granted.v2"`. Never stores a user ID, email,
domain, IP, GA client ID, or advertising ID — only the choice and the policy version it applies to.

## Consent versioning

`ANALYTICS_CONSENT_VERSION` (`apps/web/src/lib/consent.ts`) = `1` at launch, **`2` since
2026-09-29**. The bump is material: Microsoft Clarity was disclosed under v1 but never actually
recorded a session, because its recorder script was CSP-blocked
(`docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md`), and consents given before Phase 22
never mentioned Clarity at all. Once the fix ships, session replay by a second third party is
live, so every visitor is asked again under the corrected disclosure. A cookie whose
version doesn't match the current constant is treated as "no decision made" and the visitor is
re-prompted — this only happens when the constant is deliberately bumped for a material change to
what analytics does or which third party is involved, never for a copy-only edit to the consent
banner text.

## Behaviour

- **Before any choice**: Google Analytics is not loaded, no Google request is made, no `_ga`
  cookie exists. This is a real technical block — `GoogleAnalytics.astro` is conditionally
  rendered server-side on `consentState === "granted"`, and the client-side script that would
  otherwise be injected on accept is never invoked until the visitor actually clicks Accept. GA's
  own `<script>` tags do not exist in the DOM at all pre-consent, not merely "a cookie says no
  while gtag.js still loads."
- **Accept**: cookie set to `granted`; if the current route is GA-eligible
  (`docs/analytics/GOOGLE_ANALYTICS_SCOPE_POLICY.md`), GA and Microsoft Clarity load immediately
  client-side, without a page reload. Clarity's first queued call is the Consent V2 grant
  `clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" })`
  (`apps/web/src/lib/clarity.ts`). Microsoft requires a consent signal for EEA/UK/CH traffic
  from 2025-10-31. `ad_Storage` is always `denied`: CrawlPact has no advertising purpose. On
  later SSR pages the server-rendered `MicrosoftClarity.astro` sends the same grant straight
  after the owner-supplied snippet.
- **Exactly one loader per page**: the client loaders (`apps/web/src/lib/analytics-loaders.ts`)
  skip injection when the server-rendered tag already exists: `window.clarity` or a
  `www.clarity.ms/tag/` script for Clarity, `#ga-gtag-script` for GA. Before 2026-09-29 the SSR GA
  tag carried no `id`, so SSR pages loaded gtag.js twice (confirmed live).
- **Decline**: cookie set to `denied`; nothing is loaded. If GA or Clarity was already running on
  this page (a returning visitor who accepted, then declines via the preferences panel), CrawlPact
  does the following, in order:
  1. sends `clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "denied" })` and
     `gtag("consent", "update", { analytics_storage: "denied" })`;
  2. expires `_ga*`, `_clck` and `_clsk` in **both** cookie scopes (host-only and
     `Domain=.crawlpact.com`) and removes Clarity's `_cltk` session-storage key;
  3. **reloads the page**.

  The reload is required. Microsoft documents, and it was verified live, that a denied Consent V2
  signal deletes Clarity's cookies but then restarts Clarity in cookieless "no-consent mode": five
  more `collect` POSTs were observed after the deny. gtag likewise keeps sending cookieless pings.
  Only a reload with the `denied` cookie already written stops both. The cookie-scope fix matters
  too: gtag.js writes `_ga` on `.crawlpact.com`, and the pre-2026-09-29 host-only `Max-Age=0` write
  never removed it (confirmed live).

- **Declining has no effect on using CrawlPact** — no consent wall, no feature gating tied to this
  cookie.
- **Reload**: the SSR path re-reads the cookie on every request, so the choice is respected
  immediately, without needing client-side state to survive a navigation.
- **Revoke**: the same UI used for the first-visit choice is reachable at any time via a
  persistent "Analytics preferences" control (bottom-left of every public marketing page),
  requires no account, and lets the visitor flip between accept/decline freely.
- **First paint, before hydration**: the SSR-rendered markup for a first-time visitor shows only
  the small "Analytics preferences" reopen control, not yet the full Accept/Decline panel — the
  panel appears once React hydrates and a `useEffect` confirms no consent cookie exists
  (`AnalyticsConsent.tsx`'s `hasDecided` state defaults to `true` specifically to avoid an
  SSR/hydration flash of the panel for a _returning_, already-decided visitor). In practice this
  effect runs within the same frame as hydration, but it means a raw HTTP fetch of the page
  (no JS execution) never observes the Accept/Decline buttons in the response body — only the
  reopen control's "Analytics preferences" text. `scripts/smoke-test.ts` checks for that text,
  not the buttons, for exactly this reason.

## What revocation can and cannot guarantee

The decline sequence above stops **future** collection on this domain. It cannot delete data already transmitted to Google in a prior session, and it cannot
reach cookies scoped to a different domain. Clarity's tag also syncs Microsoft-domain cookies
(`MUID` and similar on `clarity.ms`/`bing.com`) once it loads, and CrawlPact cannot clear those.
This is stated plainly rather than implied to be a
full erasure — see the privacy policy's own wording.

## Consent UI

A persistent, non-modal `role="region"` panel (`apps/web/src/components/AnalyticsConsent.tsx`),
not a `role="dialog"` — deliberately, so it never traps focus and never blocks access to the rest
of the page ("no consent wall" is a hard requirement). Two buttons of equal visual prominence
("Accept analytics" / "Decline analytics"); no "Accept all" as a dominant action, no hidden
decline link, no countdown, no repeated popups, no dark patterns. See
`docs/security/PHASE_13_ANALYTICS_PRIVACY_THREAT_REVIEW.md` for the accessibility/security review
of this component.

## Consent choice tracking (aggregate only)

`analytics_consent_granted` / `analytics_consent_declined` / `analytics_consent_changed` are
recorded as ordinary first-party `product_events` rows (see
`docs/analytics/PRODUCT_EVENT_REGISTRY.md`) — no visitor identifier, no cookie value, no IP is
ever included as a property. This is purely an aggregate count (surfaced in the Super Admin
"Measurement health" section), never a per-visitor consent history.

## No third-party consent platform

The consent system is entirely first-party (`apps/web/src/lib/consent.ts` +
`AnalyticsConsent.tsx`) — no Cookiebot, OneTrust, CookieYes, TrustArc, or other third-party
consent script was added. CrawlPact's existing first-party infrastructure was judged sufficient
for a single yes/no choice with no cross-site consent-signal requirement.

## Verification

- **Route/cookie/version logic**: `apps/web/src/lib/consent.test.ts` (9 unit tests) — the
  `isGaEligibleRoute` allowlist and the cookie encode/parse/version-staleness behaviour.
- **Structural GA boundary**: `apps/web/src/layouts/ga-boundary.test.ts` (7 tests, source
  inspection) — `AppLayout`/`AdminLayout`/`BaseLayout` never reference `GoogleAnalytics`/`gtag`,
  and `MarketingLayout`'s `shouldRenderGa` is derived from `isProduction && gaEligible &&
consentState === "granted"`, not consent alone.
- **Property-write validation**: `apps/web/tests/integration/analytics-event-validation.integration.test.ts`
  (14 tests, real D1) — PII-shaped property keys rejected before any row is written.
- **Real-browser, non-production environment**: `apps/web/tests/e2e/analytics-consent.spec.ts` (7
  Chromium tests) — proves no `googletagmanager.com` script tag and no consent banner render on
  the homepage, an authenticated `/app` page, `/admin/analytics`, or the excluded `/sign-in` route,
  in the environment `browser-smoke`'s CI job actually runs (`PUBLIC_APP_ENV=local`).
- **Clarity/GA runtime contract (2026-09-29)**: `apps/web/src/lib/analytics-loaders.test.ts`
  (fake DOM with a two-scope cookie jar). It proves nothing loads until a loader is called,
  exactly one Clarity/GA loader per page (including when the SSR tag already ran), the Consent V2
  grant is queued first with ad storage denied, deny sends Consent V2 denied, and cookies are
  expired in the domain scope (the `_ga` regression). `apps/web/src/lib/clarity.test.ts` pins the
  owner-supplied snippet verbatim, the single project ID, route scope, masking, and CSP
  narrowness.
- **Interactive accept/decline/revoke journeys, real browser, deployed origin**:
  `scripts/verify-analytics-consent.mjs <origin>` drives the real banner on a production deploy.
  The banner only mounts when `PUBLIC_APP_ENV === "production"`, so the local e2e harness
  (`PUBLIC_APP_ENV=local`) structurally cannot. It records every `window.clarity(...)` call
  through a transparent Proxy and checks 26 things:
  - no analytics before consent;
  - Accept loads exactly one Clarity loader for `yf18yfb8m9`, the Consent V2 grant is sent, the
    recorder loads, `collect` returns 2xx, and there are no CSP violations;
  - SSR pages with consent load one GA and one Clarity tag;
  - excluded routes load nothing;
  - Decline sends Consent V2 denied, reloads, removes the cookies and session storage, and the
    next page loads nothing.

  Run with `--expect-disabled` against Preview to prove it loads nothing there. Before and after
  results are recorded in `docs/baseline/2026-09-29-bing-seo-clarity/`.
