import { useEffect, useState } from "react";
import { Button } from "@crawlpact/ui";
import {
  ANALYTICS_CONSENT_COOKIE,
  encodeConsentCookieValue,
  parseConsentCookieValue,
  type AnalyticsConsentState,
} from "../lib/consent";
import {
  clearClarityCookies,
  clearGaCookies,
  denyClarityIfLoaded,
  denyGaIfLoaded,
  isClarityLoaded,
  isGaLoaded,
  loadGoogleAnalytics,
  loadMicrosoftClarity,
} from "../lib/analytics-loaders";

type Props = {
  /** Computed server-side (apps/web/src/lib/consent.ts's isGaEligibleRoute)
   * for the exact page this island is mounted on. */
  gaEligible: boolean;
  /** The real consent cookie, read server-side from this same request
   * (MarketingLayout.astro's `Astro.cookies`). Without this, the component
   * has no way to know the visitor's decision until its own `useEffect` runs
   * post-hydration — client:load still SSRs with a hardcoded default, so a
   * fresh visitor's first paint always showed no banner, then the banner
   * flashed in ~2-3s later once JS loaded/hydrated/ran the effect. That
   * delayed reveal was large enough, on pages with sparse above-the-fold
   * content (e.g. /sample-report), to make the banner text itself the
   * LCP element — a real, measurable regression once Lighthouse's
   * `--throttling-method=devtools` (real network replay) replaced its
   * default Lantern-simulated timing, which had been masking it. Passing
   * the true state through means the very first server-rendered paint
   * (and the client's initial hydration, since Astro islands hydrate from
   * their serialized server props, not a fresh client computation) already
   * reflects reality — no flash, no delayed reveal. */
  initialConsentState: AnalyticsConsentState | null;
};

function readConsentCookie(): AnalyticsConsentState | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${ANALYTICS_CONSENT_COOKIE}=([^;]*)`));
  return parseConsentCookieValue(match?.[1] ? decodeURIComponent(match[1]) : null);
}

function writeConsentCookie(state: AnalyticsConsentState) {
  const isLocal = window.location.hostname === "localhost";
  const maxAgeSeconds = 60 * 60 * 24 * 182; // ~6 months, see CONSENT_AND_ANALYTICS_PREFERENCE_MODEL.md
  const parts = [
    `${ANALYTICS_CONSENT_COOKIE}=${encodeURIComponent(encodeConsentCookieValue(state))}`,
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (!isLocal) parts.push("Secure");
  document.cookie = parts.join("; ");
}

/**
 * Phase 13 (RISK-021): global, first-party, non-geographic analytics
 * opt-in. Rendered once per MarketingLayout page — see
 * docs/analytics/CONSENT_AND_ANALYTICS_PREFERENCE_MODEL.md for the full
 * design. Deliberately not a modal dialog (no focus trap, never blocks
 * access to the rest of the page — "no consent wall" is a hard requirement):
 * a persistent, dismissible `role="region"` panel instead.
 */
export function AnalyticsConsent({ gaEligible, initialConsentState }: Props) {
  const [consent, setConsent] = useState<AnalyticsConsentState | null>(initialConsentState);
  const [panelOpen, setPanelOpen] = useState(false);
  const [hasDecided, setHasDecided] = useState(initialConsentState !== null);

  useEffect(() => {
    // Re-read on the client too: a cookie written in another tab, or any
    // future divergence between what the server saw and what the browser
    // now has, still self-corrects. Cheap and idempotent when they already
    // agree, which is the common case now that the initial state is real.
    const existing = readConsentCookie();
    setConsent(existing);
    setHasDecided(existing !== null);
    if (existing === "granted" && gaEligible) {
      loadGoogleAnalytics();
      loadMicrosoftClarity();
    }
  }, [gaEligible]);

  function record(
    eventName:
      "analytics_consent_granted" | "analytics_consent_declined" | "analytics_consent_changed",
  ) {
    // Best-effort, fire-and-forget aggregate counter — never blocks the
    // consent decision itself on network success. No visitor identifier is
    // sent (see PRODUCT_EVENT_REGISTRY.md).
    // `keepalive` so a decline that reloads the page (below) doesn't cancel this request.
    void fetch("/api/analytics/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventName }),
      keepalive: true,
    }).catch(() => {});
  }

  function accept() {
    const wasDecided = hasDecided;
    writeConsentCookie("granted");
    setConsent("granted");
    setHasDecided(true);
    setPanelOpen(false);
    if (gaEligible) {
      loadGoogleAnalytics();
      loadMicrosoftClarity();
    }
    record(wasDecided ? "analytics_consent_changed" : "analytics_consent_granted");
  }

  function decline() {
    const wasDecided = hasDecided;
    // Checked before anything is torn down: was analytics actually running on this page?
    const analyticsWasRunning = isClarityLoaded() || isGaLoaded();
    writeConsentCookie("denied");
    setConsent("denied");
    setHasDecided(true);
    setPanelOpen(false);
    denyClarityIfLoaded();
    denyGaIfLoaded();
    clearGaCookies();
    clearClarityCookies();
    record(wasDecided ? "analytics_consent_changed" : "analytics_consent_declined");
    // Neither vendor can be fully stopped in-page. Clarity restarts in cookieless "no-consent
    // mode" after a denied signal (Microsoft Consent V2 docs), and gtag keeps sending cookieless
    // pings after `analytics_storage: denied`. A reload is the only honest way to stop both: the
    // denied cookie is already written, so neither the server-rendered tags nor this island load
    // anything on the reloaded page.
    if (analyticsWasRunning) window.location.reload();
  }

  const showPanel = !hasDecided || panelOpen;

  return (
    <>
      {!showPanel && (
        <button
          type="button"
          onClick={() => setPanelOpen(true)}
          className="fixed bottom-3 left-3 z-40 rounded-control bg-white px-3 py-1.5 text-metadata text-neutral-600 shadow-md hover:text-brand-700"
        >
          Analytics preferences
        </button>
      )}
      {showPanel && (
        <div
          role="region"
          aria-label="Analytics preferences"
          className="fixed inset-x-0 bottom-0 z-50 border-t border-neutral-200 bg-white px-4 py-4 shadow-lg sm:px-6"
        >
          <div className="mx-auto flex max-w-[1240px] flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-body font-semibold text-neutral-950">Analytics preferences</p>
              <p className="mt-1 max-w-2xl text-supporting text-neutral-600">
                CrawlPact uses optional Google Analytics and Microsoft Clarity on public pages to
                learn which content is useful. Clarity records clicks and scrolling (session
                replay), with anything you type masked. Neither runs in the app or admin areas, and
                CrawlPact works the same whether you accept or decline. See the{" "}
                <a href="/privacy/" className="text-brand-700 underline underline-offset-2">
                  privacy policy
                </a>
                .
              </p>
              {hasDecided && (
                <p className="mt-1 text-metadata text-neutral-500">
                  Current preference: {consent === "granted" ? "Accepted" : "Declined"}.
                </p>
              )}
            </div>
            <div className="flex shrink-0 gap-3">
              <Button variant="secondary" onClick={decline}>
                Decline analytics
              </Button>
              <Button variant="primary" onClick={accept}>
                Accept analytics
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
