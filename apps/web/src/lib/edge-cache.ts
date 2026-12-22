/**
 * Edge cache for anonymous reads of public SSR pages (RISK-008, 2026-12-22).
 *
 * Why: on Workers Free every request gets 10 ms of CPU. Cloudflare's
 * invocation logs for 2026-12-15..22 show the public SSR pages rendering
 * well over that on every request (median CPU: `/pricing/` 41 ms,
 * `/for/<slug>/` 37–50 ms, `/status/` 36 ms, `/changelog/` 31 ms), and a
 * warm-isolate probe on preview still measured 11–18 ms for `/pricing/`.
 * When Cloudflare started enforcing the limit strictly on 2026-12-21
 * (12:53–14:49 UTC), those pages are what visitors saw fail with 503.
 * Serving a repeat anonymous read from `caches.default` costs ~1–3 ms
 * instead of a full render plus D1 reads.
 *
 * This is the "bounded Cache API layer" that
 * docs/performance/PUBLIC_CACHE_POLICY.md recorded as the next thing to
 * build if CPU or D1 cost ever mattered. It only ever stores what a page
 * has already declared safe to share between visitors, and only for
 * requests that cannot carry per-visitor state:
 *
 * - public host only, GET only, no query string;
 * - no `Cookie` and no `Authorization` request header (the marketing
 *   layout reads the analytics-consent cookie, so a request with any
 *   cookie always renders fresh);
 * - never under a path that carries per-user, per-token or per-audit
 *   content (`/api/`, `/app`, `/admin`, `/audit/`, `/shared/`, `/feed/`,
 *   `/pay`, `/sign-in`), whatever the response says;
 * - only a 200 response whose own `Cache-Control` says `public` with a
 *   positive `max-age`, and which sets no cookie and does not vary.
 *
 * The page's own `max-age` is the edge TTL, so freshness is exactly what
 * PUBLIC_CACHE_POLICY.md already promised to browsers.
 */

export const EDGE_CACHE_STATUS_HEADER = "X-CrawlPact-Edge-Cache";

const NEVER_EDGE_CACHED_PREFIXES = [
  "/api/",
  "/app",
  "/admin",
  "/audit/",
  "/shared/",
  "/feed/",
  "/pay",
  "/sign-in",
];

/** The cache key for `request`, or `null` when it must always render fresh. */
export function edgeCacheKey(request: Request, surface: string): Request | null {
  if (surface !== "public" || request.method !== "GET") {
    return null;
  }
  if (request.headers.has("Cookie") || request.headers.has("Authorization")) {
    return null;
  }
  const url = new URL(request.url);
  if (url.search !== "" || url.hash !== "") {
    return null;
  }
  if (NEVER_EDGE_CACHED_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    return null;
  }
  return new Request(`${url.origin}${url.pathname}`, { method: "GET" });
}

/** True only when the response itself opted into shared caching. */
export function isEdgeCacheableResponse(response: Response): boolean {
  if (response.status !== 200) {
    return false;
  }
  if (response.headers.has("Set-Cookie") || response.headers.has("Vary")) {
    return false;
  }
  const directives = (response.headers.get("Cache-Control") ?? "")
    .toLowerCase()
    .split(",")
    .map((directive) => directive.trim());
  if (!directives.includes("public")) {
    return false;
  }
  if (directives.some((d) => d === "private" || d === "no-store" || d === "no-cache")) {
    return false;
  }
  const seconds = maxAgeSeconds(response.headers.get("Cache-Control"));
  return seconds !== null && seconds > 0;
}

function maxAgeSeconds(cacheControl: string | null): number | null {
  const directive = (cacheControl ?? "")
    .toLowerCase()
    .split(",")
    .map((d) => d.trim())
    .find((d) => d.startsWith("max-age="));
  const seconds = directive ? Number(directive.slice("max-age=".length)) : Number.NaN;
  return Number.isInteger(seconds) ? seconds : null;
}

// Stored only on the cached copy, never sent to a visitor. Cloudflare rewrites
// `Cache-Control` on responses it serves from cache to the zone's Browser Cache
// TTL (seen on preview on 2026-12-22: `max-age=300` came back as
// `max-age=14400`), so the page's own value is kept here and restored on a hit,
// together with the time it was stored so a copy older than the page's own
// `max-age` is never served, whatever TTL the edge applied.
const ORIGINAL_CACHE_CONTROL_HEADER = "X-CrawlPact-Original-Cache-Control";
const STORED_AT_HEADER = "X-CrawlPact-Stored-At";

function withStatus(response: Response, status: "HIT" | "MISS"): Response {
  const labelled = new Response(response.body, response);
  labelled.headers.set(EDGE_CACHE_STATUS_HEADER, status);
  return labelled;
}

/** The cached copy as the page sent it, or `null` when it is older than the page allowed. */
function restoreCached(cached: Response, now: number): Response | null {
  const original = cached.headers.get(ORIGINAL_CACHE_CONTROL_HEADER);
  const storedAt = Number(cached.headers.get(STORED_AT_HEADER));
  const maxAge = maxAgeSeconds(original);
  if (
    !original ||
    !Number.isFinite(storedAt) ||
    maxAge === null ||
    now - storedAt >= maxAge * 1000
  ) {
    return null;
  }
  const restored = withStatus(cached, "HIT");
  restored.headers.set("Cache-Control", original);
  restored.headers.delete(ORIGINAL_CACHE_CONTROL_HEADER);
  restored.headers.delete(STORED_AT_HEADER);
  return restored;
}

type EdgeCache = Pick<Cache, "match" | "put">;

/**
 * Serves `request` from `cache` when it is eligible and present; otherwise
 * renders it and, if the rendered response opted in, stores a copy without
 * delaying the reply. A cache failure never fails the request.
 */
export async function serveWithEdgeCache(
  request: Request,
  surface: string,
  ctx: Pick<ExecutionContext, "waitUntil">,
  cache: EdgeCache | undefined,
  render: () => Promise<Response>,
  now: () => number = Date.now,
): Promise<Response> {
  const key = cache ? edgeCacheKey(request, surface) : null;
  if (!cache || !key) {
    return render();
  }

  try {
    const cached = await cache.match(key);
    const restored = cached ? restoreCached(cached, now()) : null;
    if (restored) {
      return restored;
    }
  } catch (error) {
    console.error("edge cache match failed:", error);
  }

  const response = await render();
  if (!isEdgeCacheableResponse(response)) {
    return response;
  }
  const copy = response.clone();
  const stored = new Response(copy.body, copy);
  stored.headers.set(ORIGINAL_CACHE_CONTROL_HEADER, response.headers.get("Cache-Control") ?? "");
  stored.headers.set(STORED_AT_HEADER, String(now()));
  ctx.waitUntil(
    cache.put(key, stored).catch((error: unknown) => {
      console.error("edge cache put failed:", error);
    }),
  );
  return withStatus(response, "MISS");
}

/** `caches.default` where the runtime provides it (workerd), else undefined. */
export function defaultEdgeCache(): EdgeCache | undefined {
  const storage = (globalThis as { caches?: CacheStorage & { default?: Cache } }).caches;
  return storage?.default;
}
