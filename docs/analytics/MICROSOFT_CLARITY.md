# Microsoft Clarity integration

**Level 2 document. This is the current state as of 2026-09-29.** It supersedes the Phase 22
integration record (`docs/baseline/2026-09-08-phase22/MICROSOFT_CLARITY_INTEGRATION.md`, kept as
history). Consent mechanics shared with GA are in `CONSENT_AND_ANALYTICS_PREFERENCE_MODEL.md`.

## What it is for

Behavioural UX evidence for content, tool and website improvement: behavioural metrics, heatmaps
and session replay. It is not an advertising tool, not a search-ranking mechanism, and not a
replacement for GA4 or the first-party `product_events` funnel.

## Installation (one installation, one project)

| Item                   | Value                                                                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Project ID             | `yf18yfb8m9`, single source `apps/web/src/lib/clarity.ts` (`CLARITY_PROJECT_ID`)                                                   |
| Canonical installation | `apps/web/src/components/MicrosoftClarity.astro`: the owner-supplied Microsoft snippet, **verbatim**                               |
| First-consent loader   | `apps/web/src/lib/analytics-loaders.ts` `loadMicrosoftClarity()`: the same stub-queue and async-tag pattern, via `CLARITY_TAG_URL` |
| Duplicate protection   | client loader skips if `window.clarity` or a `www.clarity.ms/tag/` script exists; Clarity's tag also refuses a second start        |
| Not used               | Google Tag Manager, `clarity("identify")`, custom tags, `data-clarity-unmask`                                                      |

`MicrosoftClarity.astro` is in `.prettierignore`, and `lib/clarity.test.ts` asserts the snippet
text byte for byte. The compiled server bundle was checked and emits it unchanged.

## Consent V2

Microsoft requires a valid consent signal for EEA/UK/CH traffic from 2025-10-31
(learn.microsoft.com/clarity/setup-and-installation/clarity-consent-api-v2). Clarity loads **only
after** the visitor accepts analytics, so:

- on load (SSR component, or client loader on Accept), CrawlPact sends
  `clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" })`;
- on decline or revoke, if Clarity is running, CrawlPact sends
  `clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "denied" })`, expires
  `_clck`/`_clsk` (host and `.crawlpact.com` scopes), removes the `_cltk` session-storage key, and
  **reloads the page**.

The reload is needed because a denied signal deletes the cookies but restarts Clarity in cookieless
"no-consent mode" rather than stopping it. Microsoft documents this, and it was reproduced live:
5 `collect` POSTs after the deny. `ad_Storage` is always `denied` because CrawlPact has no
advertising purpose. Consent version 2 re-prompts every visitor under the corrected disclosure.

## Route scope

Clarity uses the GA allowlist (`isGaEligibleRoute`, `lib/consent.ts`; `MarketingLayout.astro`
sets `shouldRenderClarity = shouldRenderGa`) and only runs in production.

- **Eligible**: `/`, `/audit/` (landing), `/pricing/`, `/about/`, `/methodology/`, `/limitations/`,
  `/scoring/`, `/changelog/`, `/scanner/`, `/sample-report/`, `/for/*`, `/platforms/*`,
  `/crawlers/*`, `/guides/*`, `/tools/*`, `/insights/*` (since 2026-09-30), `/compare/*` (since
  2026-10-03, including `/compare/methodology/`). These are the detail
  pages under each prefix: the hub pages themselves (`/guides/`, `/crawlers/`, `/tools/`,
  `/platforms/`, `/insights/`, `/compare/`) are not on the allowlist
  (`isGaEligibleRoute`, which is pre-existing policy), so nothing loads there, even with consent.
- **Never**:
  - app, admin, `/sign-in` and every auth route;
  - `/pay` (billing recovery), `/shared/*` (private reports), `/audit/<id>` (results);
  - `/api/*`, `/dev/*`;
  - legal/infra pages (privacy, terms, security, contact, status, AUP) and the 404 page;
  - Preview and local environments.

Clarity is also absent from `AppLayout`/`AdminLayout`/`AuthLayout`/`BaseLayout`
(`layouts/ga-boundary.test.ts`).

## Masking and data minimisation

Microsoft always masks input boxes and dropdowns, in every mode, and this can't be customised. The
project default is "Balanced", which also masks numbers and email addresses. CrawlPact adds
`data-clarity-mask="true"` to the audit form, the only place on an eligible page where a visitor's
own domain can appear as page text (server messages can echo it). No code unmasks anything:
`clarity.test.ts` fails on any `data-clarity-unmask`. Query strings reach Clarity only as part of
the page URL on eligible public pages, none of which carry tokens (tokenised routes are all
excluded above).

## CSP

`script-src` allows `https://www.clarity.ms` (tag) and `https://scripts.clarity.ms` (recorder), and
nothing broader. `connect-src` keeps Microsoft's documented `https://*.clarity.ms` (collection
rotates across lettered hosts, observed as `i.clarity.ms`) and `https://c.bing.com`. `img-src
https:` already covers the `c.gif` sync beacons. Until 2026-09-29, `scripts.clarity.ms` was
missing, so **Clarity never recorded a session in production**: the recorder script was
CSP-blocked. The two hosts were proven sufficient on live pages by swapping the new policy in
(0 violations, `collect` returned 204) before deploy. Source of truth: `lib/security-headers.ts`,
mirrored in `public/_headers` (parity asserted by `security-headers.test.ts`).

## Storage and third-party cookies (observed live)

- **On crawlpact.com, after consent**: cookies `_clck` and `_clsk`, and session-storage key
  `_cltk`.
- **On Microsoft domains**: the tag's `c.gif` sync sets `MUID`/`MR`/`SM`/`ANONCHK` on
  `clarity.ms`/`bing.com`, and `CLID` on `www.clarity.ms`. CrawlPact cannot clear these, and
  the privacy policy says so.

## Verification

- `apps/web/src/lib/clarity.test.ts` checks: verbatim snippet, single project ID, Consent V2
  wiring, no identify/set, one installation, route scope, masking, CSP narrowness.
- `apps/web/src/lib/analytics-loaders.test.ts` checks the runtime contract (one loader, grant
  first, deny, cookie scopes, session storage).
- `scripts/verify-analytics-consent.mjs <origin>` runs the real-browser journey on a deployed
  origin (27 checks), or `--expect-disabled` for Preview. Results are in
  `docs/baseline/2026-09-29-bing-seo-clarity/`.

## Dashboard settings (owner-verified 2026-09-30)

These are set in the Clarity dashboard; this repository has no API access to them.

| Setting                      | Verified value             | Policy                                                                                                                                                                                                                  |
| ---------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Masking mode                 | Balanced                   | Keep Balanced or Strict; never Relaxed                                                                                                                                                                                  |
| Custom unmask rules          | none                       | Add none: the code equivalent is forbidden by `clarity.test.ts`                                                                                                                                                         |
| Microsoft Ads / Google Ads   | not connected              | Keep off: CrawlPact signals `ad_Storage: denied` and has no advertising use                                                                                                                                             |
| Google Analytics integration | connected (owner decision) | Acceptable: an account-level OAuth link that shows GA4 reporting in the Clarity dashboard. Microsoft states Clarity doesn't send playback URLs to GA4, and a live check found no Clarity parameters in page GA traffic. |
| Cookie consent mode          | either setting works       | CrawlPact only loads Clarity after consent and always sends Consent V2                                                                                                                                                  |

Live recordings have been arriving and rendering correctly since the 2026-09-29 release.
