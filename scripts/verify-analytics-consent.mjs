#!/usr/bin/env node
// Real-browser verification of the analytics consent journey against a DEPLOYED origin
// (2026-09-29, Clarity Consent V2 hardening — docs/baseline/2026-09-29-bing-seo-clarity/).
//
// The consent island only mounts when PUBLIC_APP_ENV === "production", so the local e2e harness
// structurally cannot exercise accept/decline (see apps/web/tests/e2e/analytics-consent.spec.ts).
// This script drives the real UI on the real deployment instead:
//
//   node scripts/verify-analytics-consent.mjs https://crawlpact.com            # production journey
//   node scripts/verify-analytics-consent.mjs https://preview.crawlpact.com --expect-disabled
//
// Production journey: no analytics before consent → Accept → exactly one Clarity loader for
// project yf18yfb8m9, Consent V2 {ad: denied, analytics: granted}, clarity.js loads, collect
// succeeds, no CSP violations → SSR page with consent (one GA + one Clarity loader) → excluded
// routes load nothing → Decline → Consent V2 denied, page reloads, Clarity/GA cookies and
// Clarity session storage gone, nothing reloads on the next navigation.
//
// Every `window.clarity(...)` call is recorded through a transparent Proxy (it forwards every
// property read/write, so Clarity's own queue/flags behave exactly as without it).
// Note: the production run generates a few real (synthetic) sessions in the Clarity/GA projects.

import { chromium } from "@playwright/test";

const base = (process.argv[2] ?? "https://crawlpact.com").replace(/\/$/, "");
const expectDisabled = process.argv.includes("--expect-disabled");
const PROJECT = "yf18yfb8m9";
const CLARITY_TAG = `https://www.clarity.ms/tag/${PROJECT}`;
// Pre-existing, unrelated, dashboard-only item (docs/status/KNOWN_RISKS.md): Cloudflare's
// zone-level Web Analytics beacon is CSP-blocked by design.
const KNOWN_UNRELATED_CSP = /static\.cloudflareinsights\.com/;

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();

// Calls are appended synchronously to sessionStorage: an async Playwright binding can lose the
// last call when the revocation reload unloads the page.
const readClarityCalls = () =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem("__clarityCalls") || "[]")).catch(() => []);
await page.addInitScript(() => {
  let target;
  Object.defineProperty(window, "clarity", {
    configurable: true,
    get: () => target,
    set(value) {
      target =
        typeof value === "function"
          ? new Proxy(value, {
              apply(fn, thisArg, args) {
                try {
                  const log = JSON.parse(sessionStorage.getItem("__clarityCalls") || "[]");
                  log.push(
                    JSON.parse(
                      JSON.stringify(args.map((a) => (typeof a === "function" ? "[fn]" : a))),
                    ),
                  );
                  sessionStorage.setItem("__clarityCalls", JSON.stringify(log));
                } catch {
                  /* recording must never break the page */
                }
                return Reflect.apply(fn, thisArg, args);
              },
            })
          : value;
    },
  });
});

const network = [];
const cspViolations = [];
page.on("request", (request) => {
  if (/clarity\.ms|c\.bing\.com|googletagmanager\.com|google-analytics\.com/.test(request.url())) {
    network.push({ url: request.url(), method: request.method(), page: page.url() });
  }
});
const responses = [];
page.on("response", (response) => {
  if (/clarity\.ms/.test(response.url()))
    responses.push({ url: response.url(), status: response.status() });
});
page.on("console", (message) => {
  const text = message.text();
  if (/Content Security Policy|Refused to/.test(text) && !KNOWN_UNRELATED_CSP.test(text))
    cspViolations.push(text);
});

async function cookieNames() {
  return (await context.cookies(base)).map((c) => c.name);
}
const clarityTagCount = () => page.locator(`script[src^="https://www.clarity.ms/tag/"]`).count();
const gaTagCount = () => page.locator('script[src*="googletagmanager.com/gtag/js"]').count();
// A click on the server-rendered consent buttons before React hydrates the island is a no-op.
const hydrated = () =>
  page.waitForFunction(
    () => {
      const island = [...document.querySelectorAll("astro-island")].find((el) =>
        (el.getAttribute("component-url") ?? "").includes("AnalyticsConsent"),
      );
      return island !== undefined && !island.hasAttribute("ssr");
    },
    null,
    { timeout: 20000 },
  );
const settle = async (ms = 4000) => {
  await page.mouse.move(120, 320);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(ms);
};

// 1. First visit, no decision.
await page.goto(`${base}/`, { waitUntil: "load" });
await page.waitForTimeout(3000);
check(
  "before consent: no Clarity/GA script elements",
  (await clarityTagCount()) === 0 && (await gaTagCount()) === 0,
);
check(
  "before consent: no Clarity/GA/Bing network requests",
  network.length === 0,
  network.map((n) => n.url).join(", "),
);
const preCookies = await cookieNames();
check(
  "before consent: no analytics cookies",
  !preCookies.some((n) => /^_ga|^_cl/.test(n)),
  preCookies.join(","),
);

if (expectDisabled) {
  const banner = await page.getByRole("region", { name: "Analytics preferences" }).count();
  check("non-production: consent banner is not rendered at all", banner === 0);
  await page.goto(`${base}/pricing/`, { waitUntil: "load" });
  await page.waitForTimeout(2000);
  check("non-production: no analytics request on an SSR page either", network.length === 0);
} else {
  // 2. Accept on a prerendered page (client-side loader path).
  await hydrated();
  await page.getByRole("button", { name: "Accept analytics" }).click();
  await settle(8000);
  check("after accept: exactly one Clarity tag script", (await clarityTagCount()) === 1);
  check(
    "after accept: the tag is project yf18yfb8m9",
    (await page.locator(`script[src="${CLARITY_TAG}"]`).count()) === 1,
  );
  const grants = (await readClarityCalls()).filter((c) => c[0] === "consentv2");
  check(
    "after accept: Consent V2 grant sent, ad storage denied",
    grants.length > 0 &&
      grants[0][1]?.analytics_Storage === "granted" &&
      grants[0][1]?.ad_Storage === "denied",
    JSON.stringify(grants),
  );
  check(
    "Clarity recorder script loaded (not CSP-blocked)",
    responses.some((r) => /scripts\.clarity\.ms\/.+\/clarity\.js/.test(r.url) && r.status === 200),
  );
  check(
    "Clarity collect requests succeed",
    responses.some((r) => /clarity\.ms\/collect/.test(r.url) && r.status >= 200 && r.status < 300),
    responses
      .filter((r) => /collect/.test(r.url))
      .map((r) => r.status)
      .join(","),
  );
  check(
    "no CSP violations for approved analytics",
    cspViolations.length === 0,
    cspViolations.join(" | "),
  );
  check("GA loaded exactly once", (await gaTagCount()) === 1);
  check(
    "no Clarity identify/custom-tag calls from CrawlPact",
    !(await readClarityCalls()).some((c) => c[0] === "identify"),
  );

  // 3. SSR page with the consent cookie now present (server-rendered snippet path).
  const grantsBeforeSsr = (await readClarityCalls()).filter((c) => c[0] === "consentv2").length;
  await page.goto(`${base}/pricing/`, { waitUntil: "load" });
  await settle();
  check("SSR page with consent: exactly one Clarity tag script", (await clarityTagCount()) === 1);
  check("SSR page with consent: exactly one gtag.js script", (await gaTagCount()) === 1);
  check(
    "SSR page with consent: Consent V2 grant sent by the server-rendered installation",
    (await readClarityCalls()).filter((c) => c[0] === "consentv2").length > grantsBeforeSsr,
  );

  // 4. Excluded routes never load Clarity, even with consent.
  for (const path of ["/privacy/", "/audit/00000000-0000-4000-8000-000000000000", "/pay"]) {
    await page.goto(`${base}${path}`, { waitUntil: "load" });
    await page.waitForTimeout(2500);
    check(
      `excluded route ${path}: no Clarity or GA script`,
      (await clarityTagCount()) === 0 && (await gaTagCount()) === 0,
    );
  }

  // 5. Revoke on a page where Clarity is running. It must be an eligible page: hub pages such as
  // /guides/ itself are not on the analytics allowlist, so nothing runs there to revoke.
  await page.goto(`${base}/guides/should-you-block-ccbot/`, { waitUntil: "load" });
  await hydrated();
  await settle();
  check("revoke page: Clarity is running before revoke", (await clarityTagCount()) === 1);
  await page.evaluate(() => {
    window.__beforeRevoke = true;
  });
  const sessionKeyBefore = await page.evaluate(() => sessionStorage.getItem("_cltk") !== null);
  const cookiesBefore = await cookieNames();
  check(
    "before revoke: Clarity cookies present",
    cookiesBefore.includes("_clck"),
    cookiesBefore.join(","),
  );
  await page.getByRole("button", { name: "Analytics preferences" }).click();
  await page.getByRole("button", { name: "Decline analytics" }).click();
  await page.waitForTimeout(4000);
  await page.waitForLoadState("load");
  const reloaded = await page.evaluate(() => window.__beforeRevoke !== true);
  const denials = (await readClarityCalls()).filter(
    (c) => c[0] === "consentv2" && c[1]?.analytics_Storage === "denied",
  );
  check(
    "revoke: Consent V2 denied sent (ad storage denied)",
    denials.length > 0 && denials[0][1].ad_Storage === "denied",
  );
  check("revoke: page reloaded so the in-page instance is gone", reloaded);
  const after = await cookieNames();
  check(
    "revoke: _clck/_clsk removed",
    !after.includes("_clck") && !after.includes("_clsk"),
    after.join(","),
  );
  check("revoke: _ga cookies removed", !after.some((n) => n.startsWith("_ga")), after.join(","));
  check(
    "revoke: Clarity session storage cleared",
    !(await page.evaluate(() => sessionStorage.getItem("_cltk") !== null)),
    `present before revoke: ${sessionKeyBefore}`,
  );
  check(
    "revoke: reloaded page has no Clarity/GA script",
    (await clarityTagCount()) === 0 && (await gaTagCount()) === 0,
  );
  const consentCookie = (await context.cookies(base)).find(
    (c) => c.name === "crawlpact_analytics_consent",
  );
  check(
    "revoke: preference stored as denied",
    /^denied\.v\d+$/.test(decodeURIComponent(consentCookie?.value ?? "")),
  );

  // 6. Next navigation after denial.
  const requestsBefore = network.length;
  await page.goto(`${base}/pricing/`, { waitUntil: "load" });
  await settle();
  check(
    "after revoke: next SSR page does not restart Clarity or GA",
    (await clarityTagCount()) === 0 &&
      (await gaTagCount()) === 0 &&
      network.length === requestsBefore,
    network
      .slice(requestsBefore)
      .map((n) => n.url)
      .join(", "),
  );
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed against ${base}`);
process.exit(failed.length > 0 ? 1 : 0);
