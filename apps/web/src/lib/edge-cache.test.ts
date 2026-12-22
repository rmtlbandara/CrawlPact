import { describe, expect, it, vi } from "vitest";
import {
  EDGE_CACHE_STATUS_HEADER,
  edgeCacheKey,
  isEdgeCacheableResponse,
  serveWithEdgeCache,
} from "./edge-cache";

const SITE = "https://crawlpact.com";

function page(cacheControl: string | null, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (cacheControl) {
    headers.set("Cache-Control", cacheControl);
  }
  return new Response("<html>rendered</html>", { status: init.status ?? 200, headers });
}

class FakeCache {
  readonly store = new Map<string, Response>();
  match = vi.fn(async (key: Request) => this.store.get(key.url)?.clone());
  put = vi.fn(async (key: Request, response: Response) => {
    this.store.set(key.url, response);
  });
}

function fakeCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    ctx: { waitUntil: (promise: Promise<unknown>) => void pending.push(promise) },
    settle: () => Promise.all(pending),
  };
}

describe("edgeCacheKey", () => {
  it("keys an anonymous public GET by origin and path", () => {
    const key = edgeCacheKey(new Request(`${SITE}/pricing/`), "public");
    expect(key?.url).toBe(`${SITE}/pricing/`);
  });

  it.each([
    ["app host", new Request(`${SITE}/pricing/`), "app"],
    ["unknown host", new Request(`${SITE}/pricing/`), "unknown"],
    ["HEAD", new Request(`${SITE}/pricing/`, { method: "HEAD" }), "public"],
    ["POST", new Request(`${SITE}/pricing/`, { method: "POST" }), "public"],
    [
      "a cookie",
      new Request(`${SITE}/pricing/`, { headers: { Cookie: "consent=granted" } }),
      "public",
    ],
    [
      "credentials",
      new Request(`${SITE}/pricing/`, { headers: { Authorization: "Bearer x" } }),
      "public",
    ],
    ["a query string", new Request(`${SITE}/pricing/?utm_source=x`), "public"],
  ])("never caches a request with %s", (_label, request, surface) => {
    expect(edgeCacheKey(request, surface)).toBeNull();
  });

  it.each([
    "/api/agency-branding/logo/abc",
    "/app/",
    "/admin/",
    "/audit/abc",
    "/shared/token",
    "/shared/group/token",
    "/feed/token.xml",
    "/pay",
    "/sign-in",
  ])("never caches %s, whatever the page declares", (path) => {
    expect(edgeCacheKey(new Request(`${SITE}${path}`), "public")).toBeNull();
  });
});

describe("isEdgeCacheableResponse", () => {
  it("accepts a 200 that declares public with a max-age", () => {
    expect(isEdgeCacheableResponse(page("public, max-age=300"))).toBe(true);
  });

  it.each([
    ["the private default", page("private, no-store")],
    ["no Cache-Control", page(null)],
    ["public without max-age", page("public")],
    ["max-age=0", page("public, max-age=0")],
    ["public plus no-cache", page("public, no-cache, max-age=60")],
    ["a 404", page("public, max-age=300", { status: 404 })],
    ["a redirect", page("public, max-age=300", { status: 301 })],
    ["Set-Cookie", page("public, max-age=300", { headers: { "Set-Cookie": "a=b" } })],
    ["Vary", page("public, max-age=300", { headers: { Vary: "Cookie" } })],
  ])("rejects %s", (_label, response) => {
    expect(isEdgeCacheableResponse(response)).toBe(false);
  });
});

describe("serveWithEdgeCache", () => {
  it("renders once, then serves the stored copy", async () => {
    const cache = new FakeCache();
    const render = vi.fn(async () => page("public, max-age=300"));

    const first = fakeCtx();
    const miss = await serveWithEdgeCache(
      new Request(`${SITE}/pricing/`),
      "public",
      first.ctx,
      cache,
      render,
    );
    await first.settle();
    expect(miss.headers.get(EDGE_CACHE_STATUS_HEADER)).toBe("MISS");
    expect(await miss.text()).toBe("<html>rendered</html>");

    const second = fakeCtx();
    const hit = await serveWithEdgeCache(
      new Request(`${SITE}/pricing/`),
      "public",
      second.ctx,
      cache,
      render,
    );
    expect(hit.headers.get(EDGE_CACHE_STATUS_HEADER)).toBe("HIT");
    expect(await hit.text()).toBe("<html>rendered</html>");
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("restores the page's own Cache-Control on a hit, even if the edge rewrote it", async () => {
    const cache = new FakeCache();
    const render = vi.fn(async () => page("public, max-age=30"));
    const { ctx, settle } = fakeCtx();
    await serveWithEdgeCache(
      new Request(`${SITE}/status/`),
      "public",
      ctx,
      cache,
      render,
      () => 1_000,
    );
    await settle();
    // Simulate Cloudflare applying the zone's Browser Cache TTL to the stored copy.
    const stored = cache.store.get(`${SITE}/status/`)!;
    const rewritten = new Response(stored.body, stored);
    rewritten.headers.set("Cache-Control", "public, max-age=14400");
    cache.store.set(`${SITE}/status/`, rewritten);

    const hit = await serveWithEdgeCache(
      new Request(`${SITE}/status/`),
      "public",
      ctx,
      cache,
      render,
      () => 20_000,
    );
    expect(hit.headers.get(EDGE_CACHE_STATUS_HEADER)).toBe("HIT");
    expect(hit.headers.get("Cache-Control")).toBe("public, max-age=30");
    expect(hit.headers.has("X-CrawlPact-Original-Cache-Control")).toBe(false);
    expect(hit.headers.has("X-CrawlPact-Stored-At")).toBe(false);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("re-renders once the stored copy is older than the page's own max-age", async () => {
    const cache = new FakeCache();
    const render = vi.fn(async () => page("public, max-age=30"));
    const first = fakeCtx();
    await serveWithEdgeCache(
      new Request(`${SITE}/status/`),
      "public",
      first.ctx,
      cache,
      render,
      () => 1_000,
    );
    await first.settle();
    const later = fakeCtx();
    const response = await serveWithEdgeCache(
      new Request(`${SITE}/status/`),
      "public",
      later.ctx,
      cache,
      render,
      () => 31_000,
    );
    expect(response.headers.get(EDGE_CACHE_STATUS_HEADER)).toBe("MISS");
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("does not store a page that kept the private default", async () => {
    const cache = new FakeCache();
    const { ctx } = fakeCtx();
    const response = await serveWithEdgeCache(
      new Request(`${SITE}/pricing/`),
      "public",
      ctx,
      cache,
      async () => page("private, no-store"),
    );
    expect(response.headers.has(EDGE_CACHE_STATUS_HEADER)).toBe(false);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("never consults the cache for a visitor with a cookie", async () => {
    const cache = new FakeCache();
    cache.store.set(`${SITE}/pricing/`, page("public, max-age=300"));
    const { ctx } = fakeCtx();
    const render = vi.fn(async () => page("public, max-age=300"));
    await serveWithEdgeCache(
      new Request(`${SITE}/pricing/`, { headers: { Cookie: "consent=granted" } }),
      "public",
      ctx,
      cache,
      render,
    );
    expect(cache.match).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("falls back to rendering when the cache throws", async () => {
    const cache = new FakeCache();
    cache.match.mockRejectedValueOnce(new Error("cache down"));
    cache.put.mockRejectedValueOnce(new Error("cache down"));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { ctx, settle } = fakeCtx();
    const response = await serveWithEdgeCache(
      new Request(`${SITE}/status/`),
      "public",
      ctx,
      cache,
      async () => page("public, max-age=30"),
    );
    await settle();
    expect(response.status).toBe(200);
    expect(error).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it("renders normally where the runtime has no cache", async () => {
    const { ctx } = fakeCtx();
    const response = await serveWithEdgeCache(
      new Request(`${SITE}/pricing/`),
      "public",
      ctx,
      undefined,
      async () => page("public, max-age=300"),
    );
    expect(response.headers.has(EDGE_CACHE_STATUS_HEADER)).toBe(false);
  });
});
