import { defineMiddleware } from "astro:middleware";
import { getEnv } from "./lib/env";
import {
  CSP_HEADER_VALUE,
  embedCsp,
  HSTS_VALUE,
  PERMISSIONS_POLICY_VALUE,
  REFERRER_POLICY_VALUE,
  X_CONTENT_TYPE_OPTIONS_VALUE,
  X_FRAME_OPTIONS_VALUE,
} from "./lib/security-headers";
import { isNonIndexablePath, needsTrailingSlashRedirect } from "./lib/route-registry";

export { needsTrailingSlashRedirect };

/**
 * Security response headers applied to every SSR request (SRS §33, Part 2
 * Step 19). Prerendered marketing pages (home, pricing, guides, etc.) are
 * static HTML served directly off the Workers Assets binding and never run
 * this middleware at all — `apps/web/public/_headers` carries the same
 * headers for those, since a live production check found the site's own
 * homepage shipping with zero security headers otherwise. Both read the
 * same constants from `lib/security-headers.ts`; `_headers` can't import
 * that module directly (it's a static file Cloudflare reads, not code), so
 * `lib/security-headers.test.ts` asserts the two stay in sync instead.
 *
 * The CSP here allows `'unsafe-inline'` for scripts/styles because Astro's
 * island-hydration bootstrap and Tailwind's runtime both emit inline
 * `<script>`/`style` content with no nonce support wired up yet — a
 * disclosed, real limitation (see docs/security/THREAT_MODEL.md), not a
 * silently-accepted gap. It still blocks loading script/style/frame
 * content from any origin other than this site, Paddle's checkout, and
 * Google Analytics (an explicit, authorised deviation from SRS §6.2's
 * "no external analytics vendors" — see docs/status/KNOWN_RISKS.md).
 */
export const onRequest = defineMiddleware(async (context, next) => {
  if (
    (context.request.method === "GET" || context.request.method === "HEAD") &&
    needsTrailingSlashRedirect(context.url.pathname)
  ) {
    const target = new URL(`${context.url.pathname}/`, context.url.origin);
    target.search = context.url.search;
    return Response.redirect(target.toString(), 301);
  }

  const response = await next();

  const isLocal = getEnv().PUBLIC_APP_ENV === "local";

  // Only the widget route may be framed, and only by the origins its owner listed.
  const framedBy = context.url.pathname.startsWith("/embed/")
    ? context.locals.frameAncestors
    : undefined;
  response.headers.set("Content-Security-Policy", framedBy ? embedCsp(framedBy) : CSP_HEADER_VALUE);
  response.headers.set("X-Content-Type-Options", X_CONTENT_TYPE_OPTIONS_VALUE);
  // X-Frame-Options cannot list origins. A browser that has frame-ancestors ignores it.
  if (!framedBy) response.headers.set("X-Frame-Options", X_FRAME_OPTIONS_VALUE);
  // A route may only tighten the referrer policy, never loosen it: token-bearing pages
  // (shared scenarios, private Atom feeds) set `no-referrer` themselves so the capability
  // token in their URL path can never leave the site in a Referer header.
  if (response.headers.get("Referrer-Policy") !== "no-referrer") {
    response.headers.set("Referrer-Policy", REFERRER_POLICY_VALUE);
  }
  response.headers.set("Permissions-Policy", PERMISSIONS_POLICY_VALUE);
  if (!isLocal) {
    response.headers.set("Strict-Transport-Security", HSTS_VALUE);
  }

  // SRS §30.3: private, admin, authenticated-app, and arbitrary-report
  // routes must never be indexable. Several per-page `<meta name="robots">`
  // tags already cover this for HTML (AdminLayout.astro, AppLayout.astro,
  // and individual pages' `noindex` prop), but that only works for HTML
  // responses — every route under /api/ returns JSON with no <head> to
  // carry a meta tag at all, so this header is the only mechanism that
  // covers them. It's also a second, content-type-independent guarantee
  // for the HTML routes that already set the meta tag (defence in depth).
  // `isNonIndexablePath` deliberately excludes the public `/audit/` landing
  // page, which shares the `/audit/` prefix with private result pages.
  if (isNonIndexablePath(context.url.pathname)) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  }

  // Phase 11 (docs/performance/PUBLIC_CACHE_POLICY.md): deny-by-default
  // caching. Every SSR response that doesn't already carry its own
  // Cache-Control gets `private, no-store` here — this is what makes
  // "only explicitly-reviewed pages opt into public caching" actually safe
  // rather than aspirational. Cloudflare Workers Cache's own documented
  // behavior is the reason this matters even though caching isn't enabled
  // for this Worker yet: a response with *no* Cache-Control header at all
  // is not "not cached" — RFC 9111 heuristic freshness applies, caching a
  // bare 200 for up to 2 hours by default the moment Workers Cache is ever
  // turned on. Without this default, every admin/app/api response would be
  // one config flag away from being briefly cacheable across users. Pages
  // that are genuinely public and identical for every visitor set their own
  // `Cache-Control: public, max-age=N` before this line runs (see
  // changelog.astro, scanner.astro, for/[slug].astro, status.astro) and
  // this default never overrides them.
  if (!response.headers.has("Cache-Control")) {
    response.headers.set("Cache-Control", "private, no-store");
  }

  return response;
});
