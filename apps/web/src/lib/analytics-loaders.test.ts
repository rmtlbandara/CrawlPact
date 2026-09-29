import { describe, expect, it } from "vitest";
import {
  clearClarityCookies,
  clearGaCookies,
  denyClarityIfLoaded,
  isClarityLoaded,
  isGaLoaded,
  loadGoogleAnalytics,
  loadMicrosoftClarity,
  type AnalyticsHost,
} from "./analytics-loaders";
import { CLARITY_CONSENT_DENIED, CLARITY_CONSENT_GRANTED, CLARITY_TAG_URL } from "./clarity";

/**
 * Minimal fake browser: a cookie jar that models the two scopes a cookie can live in (host-only vs.
 * `Domain=.crawlpact.com`), which is exactly what the pre-2026-09-29 revocation bug got wrong, plus
 * the few DOM calls the loaders make. Real-browser behaviour against production is verified
 * separately by scripts/verify-analytics-consent.mjs (docs/baseline/2026-09-29-bing-seo-clarity/).
 */
type FakeScript = { tagName: "SCRIPT"; src: string; id: string; async: boolean; text: string };

function fakeHost(options: { cookies?: Record<string, string> } = {}) {
  const jar = new Map<string, string>(); // key: `${scope}|${name}`
  for (const [name, scope] of Object.entries(options.cookies ?? {}))
    jar.set(`${scope}|${name}`, "1");
  const scripts: FakeScript[] = [];
  const session = new Map<string, string>([["_cltk", "token"]]);

  const insert = (node: FakeScript) => {
    scripts.push(node);
  };
  const document = {
    get cookie() {
      return [...jar.keys()].map((key) => `${key.split("|")[1]}=1`).join("; ");
    },
    set cookie(value: string) {
      const [pair, ...attributes] = value.split(";").map((part) => part.trim());
      const name = pair!.split("=")[0]!;
      const domain = attributes.find((a) => a.startsWith("Domain="))?.slice("Domain=".length);
      const key = `${domain ?? "host"}|${name}`;
      if (attributes.includes("Max-Age=0")) jar.delete(key);
      else jar.set(key, "1");
    },
    createElement: (): FakeScript => ({
      tagName: "SCRIPT",
      src: "",
      id: "",
      async: false,
      text: "",
    }),
    getElementsByTagName: () =>
      scripts.map((script) => ({ ...script, parentNode: { insertBefore: insert } })),
    querySelector: (selector: string) => {
      const prefix = /\[src\^="([^"]+)"\]/.exec(selector)?.[1] ?? "\0";
      return scripts.find((script) => script.src.startsWith(prefix)) ?? null;
    },
    getElementById: (id: string) => scripts.find((script) => script.id === id) ?? null,
    head: { appendChild: insert },
  };
  const window: Record<string, unknown> = {
    location: { hostname: "crawlpact.com" },
    sessionStorage: { removeItem: (key: string) => session.delete(key) },
  };
  return {
    host: { window, document } as unknown as AnalyticsHost,
    jar,
    scripts,
    session,
    window: window as { clarity?: { q?: unknown[][] }; gtag?: unknown },
  };
}

describe("Clarity loading — one loader, explicit Consent V2", () => {
  it("nothing is loaded until a loader is explicitly called (no pre-consent loading)", () => {
    const fake = fakeHost();
    expect(isClarityLoaded(fake.host)).toBe(false);
    expect(isGaLoaded(fake.host)).toBe(false);
    expect(fake.scripts).toEqual([]);
  });

  it("creates exactly one tag script for the project and queues the granted Consent V2 signal first", () => {
    const fake = fakeHost();
    loadMicrosoftClarity(fake.host);
    loadMicrosoftClarity(fake.host);
    loadMicrosoftClarity(fake.host);
    expect(fake.scripts.filter((s) => s.src === CLARITY_TAG_URL)).toHaveLength(1);
    expect(CLARITY_TAG_URL).toBe("https://www.clarity.ms/tag/yf18yfb8m9");
    expect(fake.window.clarity?.q?.[0]).toEqual(["consentv2", CLARITY_CONSENT_GRANTED]);
    expect(CLARITY_CONSENT_GRANTED).toEqual({ ad_Storage: "denied", analytics_Storage: "granted" });
  });

  it("never injects a second loader when the server-rendered snippet already ran", () => {
    const fake = fakeHost();
    fake.window.clarity = { q: [] }; // MicrosoftClarity.astro's stub, set before hydration
    loadMicrosoftClarity(fake.host);
    expect(fake.scripts).toEqual([]);
  });

  it("never injects a second loader when a Clarity tag script is already in the document", () => {
    const fake = fakeHost();
    fake.scripts.push({ tagName: "SCRIPT", src: CLARITY_TAG_URL, id: "", async: true, text: "" });
    loadMicrosoftClarity(fake.host);
    expect(fake.scripts).toHaveLength(1);
  });
});

describe("Clarity revocation", () => {
  it("sends the denied Consent V2 signal to a running instance, with ad storage still denied", () => {
    const fake = fakeHost();
    loadMicrosoftClarity(fake.host);
    denyClarityIfLoaded(fake.host);
    expect(fake.window.clarity?.q?.at(-1)).toEqual(["consentv2", CLARITY_CONSENT_DENIED]);
    expect(CLARITY_CONSENT_DENIED).toEqual({ ad_Storage: "denied", analytics_Storage: "denied" });
  });

  it("is a no-op when Clarity never loaded", () => {
    const fake = fakeHost();
    expect(() => denyClarityIfLoaded(fake.host)).not.toThrow();
    expect(fake.window.clarity).toBeUndefined();
  });

  it("expires _clck/_clsk in the registrable-domain scope Clarity writes them in, clears _cltk, and leaves the consent cookie alone", () => {
    const fake = fakeHost({
      cookies: {
        _clck: ".crawlpact.com",
        _clsk: ".crawlpact.com",
        crawlpact_analytics_consent: "host",
      },
    });
    clearClarityCookies(fake.host);
    expect([...fake.jar.keys()]).toEqual(["host|crawlpact_analytics_consent"]);
    expect(fake.session.has("_cltk")).toBe(false);
  });
});

describe("Google Analytics", () => {
  it("clears domain-scoped _ga cookies (regression: a host-only Max-Age=0 write never removed them)", () => {
    const fake = fakeHost({
      cookies: { _ga: ".crawlpact.com", _ga_1W5HP7S561: ".crawlpact.com" },
    });
    clearGaCookies(fake.host);
    expect([...fake.jar.keys()]).toEqual([]);
  });

  it("does not load gtag.js a second time when the server-rendered tag is present", () => {
    const fake = fakeHost();
    fake.scripts.push({
      tagName: "SCRIPT",
      src: "https://www.googletagmanager.com/gtag/js?id=G-1W5HP7S561",
      id: "ga-gtag-script",
      async: true,
      text: "",
    });
    loadGoogleAnalytics(fake.host);
    expect(fake.scripts).toHaveLength(1);
    expect(isGaLoaded(fake.host)).toBe(true);
  });

  it("loads gtag.js exactly once from the client", () => {
    const fake = fakeHost();
    loadGoogleAnalytics(fake.host);
    loadGoogleAnalytics(fake.host);
    expect(fake.scripts.filter((s) => s.id === "ga-gtag-script")).toHaveLength(1);
  });
});
