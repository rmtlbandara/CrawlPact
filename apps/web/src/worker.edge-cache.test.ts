import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.fn(
  async (request: Request) =>
    new Response(`rendered:${new URL(request.url).pathname}`, {
      headers: { "Content-Type": "text/html", "Cache-Control": "public, max-age=300" },
    }),
);
vi.mock("@astrojs/cloudflare/handler", () => ({ handle: handleMock }));
vi.mock("./lib/env", () => ({
  getEnv: () => ({
    PUBLIC_SITE_URL: "https://crawlpact.com",
    PUBLIC_APP_URL: "https://app.crawlpact.com",
  }),
}));

const { fetchWithPreviewSearchIsolation } = await import("./worker");

/**
 * RISK-008: the Worker serves a repeat anonymous read of an opted-in public
 * page from `caches.default` (lib/edge-cache.ts) instead of rendering it
 * again. These tests prove the wiring in `worker.ts`; the eligibility rules
 * themselves are covered in lib/edge-cache.test.ts.
 */
describe("fetchWithPreviewSearchIsolation edge cache", () => {
  const store = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => void pending.push(p),
  } as unknown as ExecutionContext;

  beforeEach(() => {
    store.clear();
    handleMock.mockClear();
    vi.stubGlobal("caches", {
      default: {
        match: async (key: Request) => store.get(key.url)?.clone(),
        put: async (key: Request, response: Response) => void store.set(key.url, response),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders a public page once and serves the second anonymous read from the cache", async () => {
    const env = { PUBLIC_APP_ENV: "production" } as never;
    const first = await fetchWithPreviewSearchIsolation(
      new Request("https://crawlpact.com/pricing/"),
      env,
      ctx,
    );
    await Promise.all(pending);
    const second = await fetchWithPreviewSearchIsolation(
      new Request("https://crawlpact.com/pricing/"),
      env,
      ctx,
    );

    expect(first.headers.get("X-CrawlPact-Edge-Cache")).toBe("MISS");
    expect(second.headers.get("X-CrawlPact-Edge-Cache")).toBe("HIT");
    expect(await second.text()).toBe("rendered:/pricing/");
    expect(handleMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the preview noindex header on a cached response", async () => {
    const env = { PUBLIC_APP_ENV: "preview" } as never;
    await fetchWithPreviewSearchIsolation(new Request("https://crawlpact.com/status/"), env, ctx);
    await Promise.all(pending);
    const hit = await fetchWithPreviewSearchIsolation(
      new Request("https://crawlpact.com/status/"),
      env,
      ctx,
    );
    expect(hit.headers.get("X-CrawlPact-Edge-Cache")).toBe("HIT");
    expect(hit.headers.get("X-Robots-Tag")).toContain("noindex");
  });

  it("never uses the cache on the app host", async () => {
    const env = { PUBLIC_APP_ENV: "production" } as never;
    await fetchWithPreviewSearchIsolation(
      new Request("https://app.crawlpact.com/app-shell"),
      env,
      ctx,
    );
    await Promise.all(pending);
    await fetchWithPreviewSearchIsolation(
      new Request("https://app.crawlpact.com/app-shell"),
      env,
      ctx,
    );
    expect(handleMock).toHaveBeenCalledTimes(2);
    expect(store.size).toBe(0);
  });
});
