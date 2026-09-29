import {
  CLARITY_CONSENT_DENIED,
  CLARITY_CONSENT_GRANTED,
  CLARITY_FIRST_PARTY_COOKIES,
  CLARITY_SESSION_STORAGE_KEYS,
  CLARITY_TAG_URL,
} from "./clarity";

/**
 * Loading and revocation for the two consent-gated third-party analytics tags (Google Analytics,
 * Microsoft Clarity), used by components/AnalyticsConsent.tsx. Kept out of the component, with the
 * browser globals injected through `host`, so `analytics-loaders.test.ts` can prove the runtime
 * contract without a DOM library: exactly one loader, Consent V2 granted then denied, cookies
 * expired in both scopes, and Clarity's session storage cleared.
 */
export type AnalyticsHost = { window: Window & typeof globalThis; document: Document };

function browserHost(): AnalyticsHost {
  return { window, document };
}

/** Best-effort: GA's own `_ga`/`_ga_*` cookies are set by gtag.js on this
 * site's registrable domain, so an expiring write in that scope clears them
 * (see expireCookie). This cannot reach cookies on other domains, and cannot delete data Google has
 * already received — see docs/analytics/CONSENT_AND_ANALYTICS_PREFERENCE_MODEL.md
 * "Consent revocation" for what this can and cannot guarantee. */
export function clearGaCookies(host: AnalyticsHost = browserHost()) {
  const { document } = host;
  const names = document.cookie
    .split(";")
    .map((c) => c.split("=")[0]?.trim())
    .filter((name): name is string => typeof name === "string" && name.startsWith("_ga"));
  for (const name of names) expireCookie(name, host);
}

/**
 * Expires a cookie in both scopes it can live in: host-only (no Domain attribute) and the
 * registrable domain (".crawlpact.com"), which is where gtag.js and Clarity actually write
 * `_ga*`/`_clck`/`_clsk`. A Max-Age=0 write without a matching Domain attribute deletes only the
 * host-only cookie. Before 2026-09-29 this left the real `_ga` cookie in place after a decline
 * (observed live — docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md).
 */
export function expireCookie(name: string, host: AnalyticsHost = browserHost()) {
  const { document, window } = host;
  document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`;
  const hostname = window.location.hostname;
  if (hostname !== "localhost" && hostname.includes(".")) {
    const registrable = hostname.split(".").slice(-2).join(".");
    document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax; Domain=.${registrable}`;
  }
}

/**
 * Client-side equivalent of MicrosoftClarity.astro's owner-supplied snippet (same stub-queue +
 * async tag pattern, same project via `CLARITY_TAG_URL`). It's needed because a first-time visitor
 * who clicks "Accept" has no consent cookie on the current request, so the server-rendered
 * component never rendered. Without this, Clarity would start only on the next page load.
 *
 * Exactly one Clarity loader per page: this is skipped if `window.clarity` already exists
 * (MicrosoftClarity.astro sets it synchronously, before hydration) or a Clarity tag script is
 * already in the document. Clarity's own tag also refuses a second start. The Consent V2 grant
 * is queued right after the stub, before the tag loads, so Clarity's first processed state is
 * explicit.
 */
type ClarityQueue = { (...args: unknown[]): void; q?: unknown[] };

function clarityWindow(host: AnalyticsHost) {
  return host.window as unknown as { clarity?: ClarityQueue };
}

export function isClarityLoaded(host: AnalyticsHost = browserHost()): boolean {
  const { document } = host;
  return (
    typeof clarityWindow(host).clarity !== "undefined" ||
    document.querySelector('script[src^="https://www.clarity.ms/tag/"]') !== null
  );
}

export function loadMicrosoftClarity(host: AnalyticsHost = browserHost()) {
  if (isClarityLoaded(host)) return;
  const { document } = host;
  const w = clarityWindow(host);

  const queue: ClarityQueue = (...args: unknown[]) => {
    queue.q = queue.q || [];
    queue.q.push(args);
  };
  w.clarity = queue;
  queue("consentv2", CLARITY_CONSENT_GRANTED);

  const script = document.createElement("script");
  script.async = true;
  script.src = CLARITY_TAG_URL;
  const existingScript = document.getElementsByTagName("script")[0];
  if (existingScript?.parentNode) {
    existingScript.parentNode.insertBefore(script, existingScript);
  } else {
    document.head.appendChild(script);
  }
}

/** Tells an already-running Clarity instance that consent is now denied (Consent V2), which
 * Microsoft documents as deleting its cookies and ending the session. */
export function denyClarityIfLoaded(host: AnalyticsHost = browserHost()) {
  const clarity = clarityWindow(host).clarity;
  if (typeof clarity === "function") clarity("consentv2", CLARITY_CONSENT_DENIED);
}

/** Best-effort, belt-and-braces alongside the Consent V2 denial, mirroring clearGaCookies()
 * above. It can only reach first-party crawlpact.com cookies. Microsoft-domain cookies (e.g. on
 * clarity.ms / bing.com) are outside this site's control — see the privacy policy. */
export function clearClarityCookies(host: AnalyticsHost = browserHost()) {
  const { document, window } = host;
  const names = document.cookie
    .split(";")
    .map((c) => c.split("=")[0]?.trim())
    .filter((name): name is string => !!name && CLARITY_FIRST_PARTY_COOKIES.includes(name));
  for (const name of names) expireCookie(name, host);
  for (const key of CLARITY_SESSION_STORAGE_KEYS) {
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Storage can be unavailable (privacy mode); nothing to clear then.
    }
  }
}

export function isGaLoaded(host: AnalyticsHost = browserHost()): boolean {
  const { document } = host;
  const w = host.window as unknown as { gtag?: unknown };
  return typeof w.gtag === "function" || document.getElementById("ga-gtag-script") !== null;
}

export function loadGoogleAnalytics(host: AnalyticsHost = browserHost()) {
  const { document } = host;
  if (document.getElementById("ga-gtag-script")) return;
  const loader = document.createElement("script");
  loader.id = "ga-gtag-script";
  loader.async = true;
  loader.src = "https://www.googletagmanager.com/gtag/js?id=G-1W5HP7S561";
  document.head.appendChild(loader);

  const inline = document.createElement("script");
  inline.text = `
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag("consent", "default", {
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
    gtag("js", new Date());
    gtag("config", "G-1W5HP7S561", {
      page_location: window.location.origin + window.location.pathname,
    });
  `;
  document.head.appendChild(inline);
}

/** Fires if gtag is already loaded on this page (SSR-granted case) — a
 * client-side decline still needs to tell an already-running tag to stop. */
export function denyGaIfLoaded(host: AnalyticsHost = browserHost()) {
  const w = host.window as unknown as {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  };
  if (typeof w.gtag === "function") {
    w.gtag("consent", "update", { analytics_storage: "denied" });
  }
}
