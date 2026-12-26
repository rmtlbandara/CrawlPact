/**
 * Phase 20 (docs/baseline/2026-09-07-phase20/CANONICAL_URL_CONTRACT.md):
 * single source of truth for CrawlPact's static (non-content-collection)
 * indexable routes and their canonical trailing-slash form. Every one of
 * these routes' canonical identity is "path + trailing slash" (the site
 * root is the sole exception — see docs/seo/SITEMAP_AND_INDEXABILITY_POLICY.md
 * for why trailing-slash was chosen: it already matched how Cloudflare's
 * static-assets binding serves every prerendered page, and how every
 * content-collection route (`/crawlers/:slug/`, `/guides/:slug/`, etc.) was
 * already built).
 *
 * Three consumers read this list so they cannot silently drift apart:
 *  - `sitemap.xml.ts` appends the trailing slash and lists these as canonical.
 *  - `middleware.ts` 301-redirects a bare request for one of the
 *    `SSR_INDEXABLE_*` entries to its trailing-slash form (SSR responses
 *    reach Astro middleware; see that file's doc comment).
 *  - `route-registry.test.ts` asserts `public/_redirects` carries a matching
 *    301 rule for every `PRERENDERED_ROUTES` entry (prerendered pages are
 *    served directly off the Workers Assets binding and never reach
 *    middleware at all, so their redirect has to live in `_redirects`
 *    instead — same reason `_headers` duplicates middleware's security
 *    headers for those pages).
 */

/** Prerendered pages — canonical redirect enforced via `public/_redirects`. */
export const PRERENDERED_ROUTES = [
  "/about",
  "/contact",
  "/audit",
  "/sample-report",
  "/crawlers",
  "/tools",
  "/tools/ai-crawler-checker",
  "/tools/ai-search-readiness-checker",
  "/tools/ai-training-preference-checker",
  "/sample-dashboard",
  "/sample-prospect-report",
  "/demo",
  "/tools/robots-txt-ai-validator",
  "/tools/rsl-validator",
  "/tools/llms-txt-validator",
  "/tools/content-signals-checker",
  // Audience hub (2026-10-15) — lists the /for/<slug>/ landing pages, which are SSR.
  "/for",
  "/guides",
  "/platforms",
  "/insights",
  // CrawlPact /compare/ (2026-10-03) — docs/content/COMPARISON_CONTENT_STANDARD.md.
  "/compare",
  "/compare/methodology",
  "/methodology",
  "/scoring",
  "/observatory/methodology",
  "/security",
  "/privacy",
  "/terms",
  "/acceptable-use",
  "/limitations",
];

/** SSR pages (on-demand rendered) — canonical redirect enforced in `middleware.ts`. */
export const SSR_INDEXABLE_ROUTES = [
  "/pricing",
  // Monitoring landing page (2026-10-15) — SSR because plan limits are read live from the
  // plan catalogue, like /pricing/.
  "/monitoring",
  // AI Policy Scenario Lab (2026-12-08) — SSR: anonymous allowance and Free limits read live.
  "/tools/policy-scenario-lab",
  // Visual editor (2026-12-26) — SSR: the crawler list is the active registry.
  "/tools/robots-txt-editor",
  "/status",
  "/changelog",
  "/scanner",
  "/observatory",
  "/observatory/registry",
];

/**
 * SSR, dynamic content-collection-backed routes — canonical redirect
 * enforced in `middleware.ts` via prefix match. `/research/` is included for
 * canonical-hygiene. `sitemap.xml.ts` lists each published publication's own
 * `/research/<slug>/` (read from D1 at request time) but not the one-item
 * `/research/` index itself.
 */
export const SSR_INDEXABLE_PREFIXES = ["/for/", "/research/"];

/** Prerendered, content-collection-backed routes — same `_redirects` mechanism as PRERENDERED_ROUTES. */
export const PRERENDERED_COLLECTION_PREFIXES = [
  "/crawlers/",
  "/guides/",
  "/platforms/",
  // CrawlPact Insights (Phase 1, 2026-09-30) — docs/content/INSIGHTS_CONTENT_STANDARD.md.
  "/insights/",
  // CrawlPact /compare/ (2026-10-03) — head-to-head comparisons.
  "/compare/",
];

/** Every static indexable route, canonical form (trailing slash, "/" excepted). */
export const ALL_STATIC_INDEXABLE_ROUTES = ["/", ...PRERENDERED_ROUTES, ...SSR_INDEXABLE_ROUTES];

/**
 * A specific audit result page, `/audit/<auditId>` — never the public `/audit/` landing page,
 * which shares the `/audit/` prefix but is an indexable, sitemap-listed product page. A bare
 * `startsWith("/audit/")` matches the landing page too; that exact prefix collision is what put
 * `/audit/` behind robots.txt (Bing Site Scan, 2026-09-29 — see
 * docs/baseline/2026-09-29-bing-seo-clarity/BASELINE.md). Static-asset aliases of the landing
 * page (`/audit/index.html`) are not results either — `worker.ts` 301s them to `/audit/`.
 */
export function isAuditResultPath(pathname: string): boolean {
  return (
    pathname.startsWith("/audit/") &&
    pathname.length > "/audit/".length &&
    resolveStaticAssetAlias(pathname) === null
  );
}

/**
 * SRS §30.3: path families that must never be indexed — private, admin, authenticated-app,
 * developer-only, and arbitrary-report routes. `middleware.ts` stamps
 * `X-Robots-Tag: noindex, nofollow, noarchive` on every SSR response this matches (the only
 * noindex mechanism that reaches JSON API responses). `route-registry.test.ts` asserts no
 * sitemap route is ever classified here, so the sitemap and the header cannot contradict each
 * other.
 */
export function isNonIndexablePath(pathname: string): boolean {
  return (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/app") || // also covers the public /app-shell landing page
    isAuditResultPath(pathname) ||
    pathname.startsWith("/shared/") ||
    pathname.startsWith("/check/") ||
    pathname.startsWith("/embed/") ||
    pathname.startsWith("/dev/") ||
    pathname === "/sign-in"
  );
}

export function canonicalStaticPath(path: string): string {
  return path === "/" ? "/" : `${path}/`;
}

/**
 * SSR-only trailing-slash check (`middleware.ts`'s redirect). Prerendered
 * pages are excluded here on purpose — on production they're served
 * directly off the Workers Assets binding under default routing and never
 * reach Astro middleware at all (see `middleware.ts`'s doc comment), so
 * their redirect lives in `public/_redirects` instead.
 */
export function needsTrailingSlashRedirect(pathname: string): boolean {
  if (pathname === "/" || pathname.endsWith("/")) return false;
  if ((SSR_INDEXABLE_ROUTES as readonly string[]).includes(pathname)) return true;
  // The bare hub path of an SSR prefix (`/research`) gets the same one-hop 301 as its children
  // (CP-14: `/research` previously answered 200 next to its `/research/` canonical).
  return SSR_INDEXABLE_PREFIXES.some(
    (prefix) => pathname.startsWith(prefix) || pathname === prefix.slice(0, -1),
  );
}

/**
 * Broader than `needsTrailingSlashRedirect`: also covers every prerendered
 * route. `wrangler.jsonc` sets `run_worker_first` for both preview
 * (`true`) and, since Phase 2 of the app-subdomain migration (ADR-0010),
 * production too (a selective array) — either setting has the same
 * confirmed side effect: it bypasses Cloudflare's edge-level
 * `_redirects`/`html_handling` processing for asset-matched paths entirely
 * (verified locally, 2026-09-07 — with `run_worker_first` enabled, a bare
 * `/about` request returned 200 directly instead of the 301 `_redirects`
 * declares, because the Worker's own internal asset lookup doesn't re-run
 * the edge dispatcher's redirect rules). `worker.ts` therefore needs its
 * own Worker-level trailing-slash redirect covering prerendered paths too,
 * in every environment that sets `run_worker_first`, or it would silently
 * regress the exact canonical-URL defect Phase 20 fixed. (Despite the
 * name — kept for now to avoid an unrelated rename — this covers
 * production as much as preview.)
 */
export function needsTrailingSlashRedirectPreview(pathname: string): boolean {
  if (pathname === "/" || pathname.endsWith("/")) return false;
  if (PRERENDERED_ROUTES.includes(pathname)) return true;
  if (PRERENDERED_COLLECTION_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  return needsTrailingSlashRedirect(pathname);
}

/**
 * A request path that Cloudflare's Static Assets binding will resolve to
 * `route`'s real underlying file (`<route>/index.html`) via a synonym
 * other than the canonical trailing-slash form — verified live against
 * production, 2026-09-09, before this function existed: `/about/index.html`,
 * `/about/index`, and `/about.html` all returned the real page directly
 * (200, no redirect), because `run_worker_first` routes them to this
 * Worker like any other path, and — unlike the plain bare form `/about`,
 * which `needsTrailingSlashRedirectPreview` already recognized — nothing
 * recognized these as needing a redirect at all, so they fell through to
 * `handle()`'s Astro-routing-miss fallback, which serves the literal static
 * file (Cloudflare's default `html_handling: auto-trailing-slash` resolves
 * all three forms to the same asset key). Every generated prerendered page
 * is confirmed to be named exactly `index.html` (never `<name>.html`) —
 * see `apps/web/dist/client/**\/*.html` — so this covers the complete
 * literal-alias surface for every prerendered route this registry owns.
 */
const INDEX_ALIAS_SUFFIXES = ["/index.html", "/index", ".html"];

/**
 * If `pathname` is a Static Assets alias (see `INDEX_ALIAS_SUFFIXES`'s doc
 * comment) of a page this registry actually owns — an exact
 * `PRERENDERED_ROUTES`/`SSR_INDEXABLE_ROUTES` entry, the site root, or a
 * `PRERENDERED_COLLECTION_PREFIXES`-owned detail/collection page — returns
 * that page's real canonical path (always trailing-slash-terminated, `/`
 * for the root). Returns `null` for everything else, including a path that
 * merely *looks* alias-shaped but isn't a route this registry owns
 * (`/app/index.html`, `/api/foo.html`, `/sign-in/index`): this function
 * only recognizes a known synonym for an *already-registered* route, it
 * never invents ownership — callers that gate a security/classification
 * decision on this (`route-ownership.ts`'s `isPublicOnlyPath`) stay exactly
 * as precise as before for every path this returns `null` for.
 *
 * SSR routes/prefixes are deliberately excluded from the alias check even
 * though they're in scope for `needsTrailingSlashRedirect`: they're
 * rendered on demand and have no literal file in the Assets store at all
 * (confirmed live: `/pricing/index.html` 404s, it was never a bypass
 * vector), so there is no alias surface to recognize for them.
 */
export function resolveStaticAssetAlias(pathname: string): string | null {
  if (pathname === "/index.html" || pathname === "/index") return "/";

  for (const suffix of INDEX_ALIAS_SUFFIXES) {
    if (!pathname.endsWith(suffix)) continue;
    const base = pathname.slice(0, -suffix.length);
    if (!base) continue; // "/index.html" / "/index" already handled above.
    if (PRERENDERED_ROUTES.includes(base)) return `${base}/`;
    if (PRERENDERED_COLLECTION_PREFIXES.some((prefix) => base.startsWith(prefix)))
      return `${base}/`;
  }
  return null;
}

/**
 * The single canonical-redirect resolver for any request path that would
 * otherwise bypass Astro's SSR routing — a prerendered page served
 * straight off the Workers Assets binding, in either its bare form
 * (`/about`) or any literal Static Assets alias of it
 * (`/about/index.html`, `/about.html`, `/crawlers/gptbot/index`, ...) —
 * plus the SSR bare-path case `needsTrailingSlashRedirectPreview` already
 * covered. Returns the exact trailing-slash destination to redirect to, or
 * `null` if `pathname` needs no redirect at all. Resolves in one hop:
 * `/crawlers/gptbot/index.html` canonicalizes directly to
 * `/crawlers/gptbot/`, never through an intermediate
 * `/crawlers/gptbot/index.html/`-shaped URL (the exact bug this function
 * replaces — the old bare-append logic didn't distinguish a real
 * `PRERENDERED_COLLECTION_PREFIXES` slug from an alias suffix landing under
 * the same prefix, and appended a trailing slash to the alias verbatim).
 * `worker.ts`'s two call sites (the apex/shared trailing-slash enforcement,
 * and the app-host public-ownership redirect-target construction) both go
 * through this one function so they can never independently drift.
 *
 * `SSR_INDEXABLE_PREFIXES` (`/for/`, `/research/`) had the identical bug in
 * a different shape, found during Phase 1–3 closure review (2026-09-10):
 * `resolveStaticAssetAlias` deliberately never recognizes these prefixes
 * (they have no literal Assets file — see its doc comment), but
 * `needsTrailingSlashRedirect`'s prefix match only checks the *prefix*, not
 * whether the rest of the path is itself alias-shaped — so
 * `/for/agencies/index.html` matched the prefix and got a raw `/` appended,
 * producing the same malformed `.../index.html/` shape this function exists
 * to prevent. Stripping a known alias suffix before appending the slash
 * fixes both prefixes in one hop; Astro's own SSR routing then 404s
 * normally if the resulting slug isn't real, exactly as it already would
 * for a direct request to that clean URL.
 */
export function resolveCanonicalRedirectTarget(pathname: string): string | null {
  if (pathname === "/" || pathname.endsWith("/")) return null;
  const alias = resolveStaticAssetAlias(pathname);
  if (alias) return alias;
  if (needsTrailingSlashRedirectPreview(pathname)) {
    const isSsrPrefixMatch = SSR_INDEXABLE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
    return `${isSsrPrefixMatch ? stripKnownAliasSuffix(pathname) : pathname}/`;
  }
  return null;
}

/**
 * Strips one `INDEX_ALIAS_SUFFIXES` suffix from `pathname` if present
 * (longest/most specific first, matching `resolveStaticAssetAlias`'s own
 * check order), returning `pathname` unchanged otherwise. Only meaningful
 * for a path that has no literal Assets file to alias-check against —
 * `resolveCanonicalRedirectTarget`'s `SSR_INDEXABLE_PREFIXES` branch is the
 * sole caller.
 */
function stripKnownAliasSuffix(pathname: string): string {
  for (const suffix of INDEX_ALIAS_SUFFIXES) {
    if (pathname.endsWith(suffix)) {
      const base = pathname.slice(0, -suffix.length);
      if (base) return base;
    }
  }
  return pathname;
}
