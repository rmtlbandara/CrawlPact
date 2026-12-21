// External, black-box smoke test against a deployed CrawlPact origin.
// Deliberately HTTP-only (no Cloudflare/D1 API calls) — it's meant to prove
// what a real visitor's browser would actually see, as the last check
// before a deployment is declared successful. Never asserts anything it
// hasn't directly observed in a response.
//
// Run with:
//   node --experimental-strip-types scripts/smoke-test.ts <preview|production> <baseUrl>
import { readFileSync } from "node:fs";
import { parse } from "jsonc-parser";

type Target = "preview" | "production";

type CheckResult = { name: string; ok: boolean; detail?: string };

const results: CheckResult[] = [];

function record(name: string, ok: boolean, detail?: string): void {
  results.push({ ok, name, detail });
  const icon = ok ? "OK  " : "FAIL";
  console.error(`[${icon}] ${name}${detail ? ` — ${detail}` : ""}`);
}

async function get(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, { redirect: "manual", ...init });
}

const SECRET_PATTERNS = [/sk_live_/, /pdl_live_/, /whsec_/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/];

function assertNoSecretsInBody(name: string, body: string): void {
  const hit = SECRET_PATTERNS.find((pattern) => pattern.test(body));
  record(`${name}: no secret material in response body`, !hit, hit ? `matched ${hit}` : undefined);
}

async function checkPage(
  label: string,
  url: string,
  expectStatus: number,
  bodyMustContain: string[] = [],
): Promise<string> {
  const response = await get(url);
  record(
    `${label}: HTTP ${expectStatus}`,
    response.status === expectStatus,
    `got ${response.status}`,
  );
  const body = await response.text();
  for (const needle of bodyMustContain) {
    record(`${label}: contains "${needle}"`, body.includes(needle));
  }
  assertNoSecretsInBody(label, body);
  return body;
}

async function checkRedirect(label: string, url: string, expectedLocation: string): Promise<void> {
  const response = await get(url);
  const isRedirect = response.status >= 300 && response.status < 400;
  record(`${label}: is a redirect`, isRedirect, `got ${response.status}`);
  const location = response.headers.get("location");
  record(
    `${label}: redirects to ${expectedLocation}`,
    location === expectedLocation,
    `got ${location}`,
  );
}

async function run(): Promise<void> {
  const target = process.argv[2] as Target | undefined;
  const baseUrl = process.argv[3];
  // Phase 4 Stage A (2026-09-14, controlled production cutover): optional —
  // present once a target's apex has genuinely cut over to redirecting
  // /sign-in (and the other APP_ONLY pages) to a real, distinct app host.
  // `smoke:preview` has passed this since Preview's own two-host topology
  // went live. `smoke:production` (package.json) now passes it too, updated
  // ahead of the actual Production Stage A deployment this prepares for —
  // otherwise `deploy-production.yml`'s final smoke step would fail the
  // instant Production's apex starts genuinely redirecting (it would expect
  // the old direct-200 /sign-in response and get a 307 instead). This
  // script has no way to know either target's *actual* live routing state
  // at the moment it runs — the caller (package.json) is solely responsible
  // for passing `appBaseUrl` only once that target's cutover is real; do
  // not add speculative auto-detection here.
  const appBaseUrl = process.argv[4];
  if (!target || !baseUrl || !(["preview", "production"] as Target[]).includes(target)) {
    console.error("Usage: smoke:<preview|production> <baseUrl> [appBaseUrl]");
    process.exit(1);
  }
  const base = baseUrl.replace(/\/$/, "");
  const appBase = appBaseUrl?.replace(/\/$/, "");

  const initialHomeBody = await checkPage("Home page", `${base}/`, 200);
  // Phase 13 (RISK-020/RISK-021): a fresh, cookie-less request must never
  // receive a GA script tag on either target — on preview because
  // isProduction is false, on production because no consent cookie exists
  // yet. This is the one place in this suite that observes GA's real
  // pre-consent state against a genuinely deployed origin, which the local
  // e2e harness (apps/web/tests/e2e/analytics-consent.spec.ts) structurally
  // cannot (see docs/analytics/CONSENT_AND_ANALYTICS_PREFERENCE_MODEL.md
  // "Verification").
  record(
    "Home page: no googletagmanager.com script tag on a cookie-less first visit",
    !initialHomeBody.includes("googletagmanager.com"),
  );
  // Phase 22: Microsoft Clarity shares GA's exact gate (shouldRenderClarity ===
  // shouldRenderGa in MarketingLayout.astro) — same pre-consent absence proof.
  record(
    "Home page: no clarity.ms script tag on a cookie-less first visit",
    !initialHomeBody.includes("clarity.ms"),
  );
  if (target === "production") {
    // AnalyticsConsent defaults its `hasDecided` state to true on first
    // paint (avoids an SSR/hydration flash of the full panel for a
    // returning, already-decided visitor) and only shows the full
    // Accept/Decline panel after a client-side effect confirms no consent
    // cookie exists — so a raw HTTP fetch (no JS execution) only ever sees
    // the persistent "Analytics preferences" reopen control, never the
    // Accept/Decline buttons themselves. This check confirms the island
    // mounted at all, not the post-hydration panel state.
    record(
      "Home page: AnalyticsConsent island markup is present (production only)",
      initialHomeBody.includes("Analytics preferences"),
    );
  }
  // /pricing is SSR (Phase 6: it reads the live plan_prices catalog per-request, so it can't be
  // prerendered — see docs/billing/CHECKOUT_CONTINUITY_ARCHITECTURE.md). Astro's route pattern
  // for it (`^\/pricing\/?$`, trailingSlash: "ignore") matches with or without the trailing
  // slash, so this also implicitly confirms the page didn't regress back to a prerendered static
  // file (which would 404 on a bare, non-index path check like this one only if misconfigured).
  await checkPage("Pricing page", `${base}/pricing/`, 200);
  // Phase 20 (docs/baseline/2026-09-07-phase20/PREVIEW_SEARCH_ISOLATION.md):
  // preview's robots.txt deliberately disallows everything and omits the
  // Sitemap: line — nothing on preview should ever be discoverable via a
  // sitemap submission. Production keeps the real declaration.
  await checkPage(
    "robots.txt",
    `${base}/robots.txt`,
    200,
    target === "preview" ? ["Disallow: /"] : ["Sitemap:"],
  );
  await checkPage("sitemap.xml", `${base}/sitemap.xml`, 200);
  // Phase 4 Stage A: once a real, distinct app host exists, the apex no
  // longer serves /sign-in directly — it 307-redirects there (Stage A;
  // becomes 308 at Stage B, not checked here since both are "a redirect,
  // to the right place," not a specific status code). The real content
  // check moves to the app host itself.
  if (appBase) {
    await checkRedirect(
      "Sign-in / registration entry point (apex -> app host)",
      `${base}/sign-in`,
      `${appBase}/sign-in`,
    );
    await checkPage("Sign-in / registration entry point (app host)", `${appBase}/sign-in`, 200, [
      "Sign in with passkey",
      "Create account",
    ]);
  } else {
    await checkPage("Sign-in / registration entry point", `${base}/sign-in`, 200, [
      "Sign in with passkey",
      "Create account",
    ]);
  }
  await checkPage("/pay (no _ptxn, safe state)", `${base}/pay`, 200, ["Complete your payment"]);
  await checkPage("Known 404", `${base}/this-page-does-not-exist`, 404);

  const statusBody = await checkPage("Status page", `${base}/status/`, 200, [
    "Free audit (real scan)",
  ]);
  // Preview always ships AUDIT_ENGINE_ENABLED=false; production enabled it
  // 2026-07-28 (see CHANGELOG.md) — the honest label differs by target.
  record(
    target === "preview"
      ? "Status page: audit-engine label is honest (disabled)"
      : "Status page: audit-engine label is honest (available)",
    target === "preview"
      ? statusBody.includes("Disabled in this environment")
      : statusBody.includes("Available"),
  );
  if (target === "preview") {
    record(
      // Phase 12: this never actually ran before — the deploy-time
      // binding-drift check always failed first (RISK-014), so this
      // string-mismatch bug (checked "Not configured..." capitalized, but
      // status.astro's `billing_checkout` detail text is a mid-sentence
      // continuation — "Paddle billing not configured in this
      // environment." — correctly lowercase) was never exposed. Fixed to
      // match the real, correctly-grammared rendered text.
      "Status page: billing correctly reports not configured in preview",
      statusBody.includes("not configured in this environment"),
    );
    const homeBody = await checkPage("Home page (env banner)", `${base}/`, 200);
    record(
      "Home page: shows the Preview environment banner",
      homeBody.includes("Preview environment"),
    );
  } else {
    const homeBody = await checkPage("Home page (env banner)", `${base}/`, 200);
    record(
      "Home page: production shows no non-production environment banner",
      !homeBody.includes("environment</div>") &&
        !homeBody.includes("Local Development environment"),
    );
  }

  const home = await get(`${base}/`);
  record(
    "Security headers: X-Content-Type-Options present",
    home.headers.get("x-content-type-options") !== null,
  );
  record(
    "Security headers: Content-Security-Policy present",
    home.headers.get("content-security-policy") !== null,
  );

  if (appBase) {
    // Phase 4 Stage A: /app and /admin are the other two APP_ONLY page
    // families that now redirect from the apex — same reasoning as
    // /sign-in above. GET/HEAD-only, non-mutating, no account required.
    await checkRedirect("/app (apex -> app host)", `${base}/app`, `${appBase}/app`);
    await checkRedirect("/admin (apex -> app host)", `${base}/admin`, `${appBase}/admin`);
    // Wrong-host API rejection (Phase 4, worker.ts's 1b): a PUBLIC_ONLY API
    // must 404 on the app host, and an APP_ONLY API must 404 on the apex —
    // both checked with a safe, non-mutating method/path that never
    // reaches real business logic if correctly rejected at the host
    // boundary (a malformed/empty body 400 from the handler itself would
    // still prove the wrong-host check did NOT fire, so this is a
    // meaningful negative-space check, not a tautology).
    const appOnlyApiOnApex = await get(`${base}/api/domains`);
    record(
      "APP_ONLY API rejected on the apex (wrong host)",
      appOnlyApiOnApex.status === 404,
      `got ${appOnlyApiOnApex.status}`,
    );
    const publicOnlyApiOnAppHost = await get(`${appBase}/api/audit`, { method: "POST" });
    record(
      "PUBLIC_ONLY API rejected on the app host (wrong host)",
      publicOnlyApiOnAppHost.status === 404,
      `got ${publicOnlyApiOnAppHost.status}`,
    );
  }

  if (appBase) {
    const config = parse(
      readFileSync(new URL("../apps/web/wrangler.jsonc", import.meta.url), "utf8"),
    );
    const stage = (target === "preview" ? config.env.preview : config).vars.APPSUMO_STAGE;
    const probe = await get(appBase + "/api/appsumo/callback");
    const body = (await probe.json().catch(() => null)) as {
      data?: { stage?: string; ready?: boolean };
    } | null;
    record(
      "AppSumo callback and configured readiness",
      probe.status === 200 &&
        body?.data?.stage === stage &&
        body?.data?.ready === (stage !== "setup"),
    );
    const post = { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } };
    record(
      "AppSumo unsigned webhook",
      (await get(appBase + "/api/appsumo/webhook", post)).status === 401,
    );
    record(
      "AppSumo callback on public host",
      (await get(base + "/api/appsumo/callback")).status === 404,
    );
    record(
      "AppSumo webhook on public host",
      (await get(base + "/api/appsumo/webhook", post)).status === 404,
    );
  }

  const webhookResponse = await get(`${base}/api/billing/webhook`, {
    method: "POST",
    body: JSON.stringify({}),
    headers: { "Content-Type": "application/json" },
  });
  record(
    "Paddle webhook: rejects a request with no valid signature",
    webhookResponse.status === 400 || webhookResponse.status === 401,
    `got ${webhookResponse.status}`,
  );

  if (target === "production") {
    await checkRedirect(
      "http apex -> https apex",
      "http://crawlpact.com/",
      "https://crawlpact.com/",
    );
    await checkRedirect(
      "https www -> https apex",
      "https://www.crawlpact.com/",
      "https://crawlpact.com/",
    );
  }

  const failed = results.filter((r) => !r.ok);
  console.error(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) {
    console.error(`\nFAILED (${failed.length}):`);
    for (const f of failed) console.error(`  - ${f.name}${f.detail ? ` (${f.detail})` : ""}`);
    process.exit(1);
  }
}

run();
