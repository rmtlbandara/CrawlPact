import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchPageSample } from "./page-sample";
import { safeFetch } from "./safe-fetch";
import { safePost } from "./safe-post";
import type { DnsResolver } from "./dns-resolve";

const pub: DnsResolver = async () => ({ ok: true, addresses: ["93.184.216.34"] });
const priv: DnsResolver = async () => ({ ok: true, addresses: ["10.0.0.1"] });
const stub = (fn: (url: string, init: RequestInit) => Promise<Response>) => {
  const mock = vi.fn(fn);
  vi.stubGlobal("fetch", mock);
  return mock;
};
afterEach(() => vi.unstubAllGlobals());

describe("fetchPageSample", () => {
  it("bounds concurrency and keeps the requested order", async () => {
    let active = 0;
    let peak = 0;
    stub(async () => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return new Response("ok");
    });
    const urls = Array.from({ length: 9 }, (_, i) => `https://example.com/${i}`);
    const pages = await fetchPageSample(urls, { resolver: pub, concurrency: 3 });
    expect(peak).toBe(3);
    expect(pages.map((p) => p.url)).toEqual(urls);
    expect(pages.every((p) => p.result?.ok)).toBe(true);
  });
  it("reports pages after the budget as not checked", async () => {
    stub(async () => new Response("ok"));
    const pages = await fetchPageSample(["https://example.com/a"], {
      resolver: pub,
      totalTimeoutMs: 0,
    });
    expect(pages[0]!.result).toBeNull();
  });
  it("refuses a private address without a request", async () => {
    const mock = stub(async () => new Response("ok"));
    const [page] = await fetchPageSample(["https://example.com/a"], { resolver: priv });
    expect(page!.result).toMatchObject({ ok: false, errorCategory: "unsafe_target" });
    expect(mock).not.toHaveBeenCalled();
  });
});

describe("safeFetch body timeout", () => {
  it("stops reading a body that never ends", async () => {
    stub(async (_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new Uint8Array([65]));
          init.signal!.addEventListener("abort", () => c.error(new Error("aborted")));
        },
      });
      return new Response(body);
    });
    const r = await safeFetch("https://example.com/", { resolver: pub, timeoutMs: 30 });
    expect(r).toMatchObject({ ok: false, errorCategory: "timeout" });
  });
});

describe("safePost", () => {
  it("refuses http and private destinations before sending", async () => {
    const mock = stub(async () => new Response(""));
    expect(await safePost("http://example.com/", "{}", {}, { resolver: pub })).toMatchObject({
      reason: "not_https",
    });
    expect(await safePost("https://example.com/", "{}", {}, { resolver: priv })).toMatchObject({
      reason: "unsafe_target",
    });
    expect(mock).not.toHaveBeenCalled();
  });
  it("does not follow a redirect and reads Retry-After", async () => {
    const mock = stub(
      async () =>
        new Response("", {
          status: 307,
          headers: { location: "https://evil.test/", "retry-after": "9" },
        }),
    );
    expect(await safePost("https://example.com/", "{}", {}, { resolver: pub })).toEqual({
      outcome: "answered",
      status: 307,
      retryAfterSeconds: 9,
    });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0]![1].redirect).toBe("manual");
  });
  it("reports a lost connection as uncertain", async () => {
    stub(async () => {
      throw new Error("reset");
    });
    expect(await safePost("https://example.com/", "{}", {}, { resolver: pub })).toMatchObject({
      outcome: "uncertain",
    });
  });
});
