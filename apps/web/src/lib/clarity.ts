/**
 * Microsoft Clarity — single source of truth for the project ID and the Consent V2 signals CrawlPact
 * sends. Shared by the server-rendered installation (components/MicrosoftClarity.astro, which
 * carries Microsoft's owner-supplied snippet verbatim) and the client-side first-consent loader
 * (components/AnalyticsConsent.tsx); `clarity.test.ts` asserts the verbatim snippet's project ID
 * matches `CLARITY_PROJECT_ID`, so the two cannot drift.
 *
 * Consent V2 (learn.microsoft.com/clarity/setup-and-installation/clarity-consent-api-v2, required
 * for EEA/UK/CH traffic since 2025-10-31): Clarity only ever loads after the visitor has accepted
 * analytics (docs/analytics/CONSENT_AND_ANALYTICS_PREFERENCE_MODEL.md), so the first call after
 * loading is always the granted signal below. `ad_Storage` is always "denied": CrawlPact has no
 * advertising purpose and no advertising consent to ask for, and Clarity is used for UX/content
 * insight only.
 */

export const CLARITY_PROJECT_ID = "yf18yfb8m9";

export const CLARITY_TAG_URL = `https://www.clarity.ms/tag/${CLARITY_PROJECT_ID}`;

export type ClarityConsentV2 = {
  ad_Storage: "granted" | "denied";
  analytics_Storage: "granted" | "denied";
};

/** Sent immediately after Clarity loads (it only loads once analytics consent is granted). */
export const CLARITY_CONSENT_GRANTED: ClarityConsentV2 = {
  ad_Storage: "denied",
  analytics_Storage: "granted",
};

/**
 * Sent when a visitor declines/revokes on a page where Clarity is already running. Microsoft
 * documents that this deletes Clarity's cookies and ends the session — but Clarity then *restarts
 * in cookieless no-consent mode* rather than stopping, so `AnalyticsConsent.tsx` also reloads the
 * page (after which Clarity is never loaded at all).
 */
export const CLARITY_CONSENT_DENIED: ClarityConsentV2 = {
  ad_Storage: "denied",
  analytics_Storage: "denied",
};

/** Clarity's first-party cookies on crawlpact.com (Microsoft "Clarity cookies" reference). */
export const CLARITY_FIRST_PARTY_COOKIES = ["_clck", "_clsk"];

/** Clarity's per-tab sessionStorage key (observed live 2026-09-29), cleared on revocation. */
export const CLARITY_SESSION_STORAGE_KEYS = ["_cltk"];
