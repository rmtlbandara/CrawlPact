import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { FullConfig } from "@playwright/test";

/**
 * Routes not listed in /sitemap.xml (noindex: sign-in, the authenticated
 * app shell, the Paddle payment-link host, admin) but which still pull in
 * heavy client-only dependencies (@simplewebauthn/browser, @paddle/paddle-js)
 * the SSR dev server has never resolved before.
 */
const EXTRA_ROUTES = ["/sign-in", "/pay", "/app", "/app/billing", "/app/account", "/admin"];

/**
 * API routes with their own separate server-side import graph that a page
 * fetch never touches — `@simplewebauthn/server` is imported only inside
 * `lib/auth/webauthn.ts`, which no page component ever loads (that module is
 * reached exclusively through these API route handlers). A real ubuntu-latest
 * CI run confirmed `register/begin` returning a real 500 here — the exact
 * same SSR dependency-optimizer race as `/pay`'s `@paddle/paddle-js`
 * (see the class comment below), just in a spot the page-route warmup above
 * never reaches. One warm hit is enough: all of these share the same
 * underlying module, so `@simplewebauthn/server`'s dependency discovery only
 * has to happen once for all of them to be safe.
 */
const API_WARMUP_REQUESTS: { path: string; body: unknown }[] = [
  { path: "/api/auth/register/begin", body: { displayName: "warmup" } },
  { path: "/api/auth/login/begin", body: {} },
  { path: "/api/auth/recovery-codes/redeem", body: { code: "WARMUP-WARMUP-WARMUP" } },
];

const PAGES_DIR = fileURLToPath(new URL("../../src/pages/", import.meta.url));
const ROUTE_FILE = /\.(astro|ts)$/;
/** Any value matches a dynamic segment; the handler then 401s/404s after its module loaded. */
const PARAM_PLACEHOLDER = "warmup0000";
const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Every route module under src/pages as a GET-able URL path: `index` collapses to its
 * directory, every `[param]` / `[...rest]` (also inside a segment, e.g. `[token].xml`) becomes a placeholder. Test files and `_`-prefixed
 * helpers are not routes. Exported for the unit test that keeps this mapping honest.
 */
export function routeModulePaths(pagesDir: string = PAGES_DIR): string[] {
  const paths = new Set<string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (!name.startsWith("_")) walk(full);
        continue;
      }
      if (!ROUTE_FILE.test(name) || name.startsWith("_") || /\.(test|spec)\.ts$/.test(name)) {
        continue;
      }
      // A .ts file under pages/ is a route only if it exports a handler.
      if (
        name.endsWith(".ts") &&
        !/export (const|async function|function) [A-Z]+\b/.test(readFileSync(full, "utf8"))
      ) {
        continue;
      }
      const segments = relative(pagesDir, full)
        .replace(ROUTE_FILE, "")
        .split(sep)
        .map((segment) => segment.replace(/\[[^\]]+\]/g, PARAM_PLACEHOLDER));
      if (segments.at(-1) === "index") segments.pop();
      paths.add(`/${segments.join("/")}`);
    }
  };
  walk(pagesDir);
  return [...paths].sort();
}

/**
 * Loads every route module once, serially, before any test runs — locally and in CI.
 *
 * Why it must run in CI too (2026-12-15, main CI run 49466468107): Astro's dev server
 * evaluates each SSR route module lazily, through the Vite module runner inside workerd,
 * on its first request. If two requests make that first load at the same moment, workerd
 * cancels the continuation that belongs to the other request ("A promise was resolved or
 * rejected from a different request context…"), the module's load promise never settles,
 * and every later request for that module is killed at once as hung ("The Workers runtime
 * canceled this request because it detected that your Worker's code had hung", HTTP 500).
 * A single Playwright worker does not prevent this: one page's hydration fires several
 * requests at once. In that run, the group page's first render was immediately followed by
 * the first concurrent loads of `/api/groups/[groupId]/summary` and `…/client-shares`. The
 * warnings start exactly there, and the next requests to both modules returned that 500,
 * failing the Agency client-link test. Production is unaffected: the deployed Worker is one
 * bundle with no lazy module loading.
 *
 * It also still covers the earlier race (RISK-038): Vite discovering and pre-bundling a new
 * SSR dependency on first use and invalidating its dep cache under in-flight requests.
 *
 * GET only, unauthenticated, one request at a time. A POST-only route still has its module
 * loaded (and answers 405) without running a handler; authenticated routes answer 401 or
 * redirect. No GET handler under src/pages is rate-limited, and every test-only endpoint is
 * POST-only, so the warmup changes no state that tests depend on.
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL =
    process.env.PLAYWRIGHT_BASE_URL ?? config.projects[0]?.use?.baseURL ?? "http://localhost:4321";

  let sitemapRoutes: string[] = [];
  try {
    const response = await fetch(new URL("/sitemap.xml", baseURL));
    if (response.ok) {
      const xml = await response.text();
      sitemapRoutes = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
        (match) => new URL(match[1]!).pathname,
      );
    }
  } catch {
    // The real readiness check (webServer/wait-on) already guarantees the
    // server is up before this runs; a missing sitemap here just means
    // fewer content routes get pre-warmed, not a hard failure of the test run.
  }

  const routes = [...new Set([...routeModulePaths(), ...EXTRA_ROUTES, ...sitemapRoutes])];
  for (const route of routes) {
    try {
      await fetch(new URL(route, baseURL), {
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      // Best-effort warmup — see comment above.
    }
  }

  for (const { path, body } of API_WARMUP_REQUESTS) {
    try {
      await fetch(new URL(path, baseURL), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      // Best-effort warmup — see comment above. A 4xx/5xx response here is
      // fine and expected (the body is deliberately not a real ceremony);
      // what matters is that the route's module graph gets loaded once,
      // serially, before any test starts.
    }
  }
}
