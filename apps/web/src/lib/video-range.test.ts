import { describe, expect, it } from "vitest";
import { withVideoRange } from "./video-range";

const ask = (headers: Record<string, string>, init: ResponseInit = {}, method = "GET") =>
  withVideoRange(
    new Request("https://crawlpact.com/demo/a.mp4", { method, headers }),
    new Response(method === "HEAD" ? null : "0123456789", {
      headers: { "Content-Type": "video/mp4", ETag: '"a"' },
      ...init,
    }),
  );

describe("withVideoRange", () => {
  it.each([
    ["bytes=0-1", 206, "01", "bytes 0-1/10"],
    ["Bytes=0-1", 206, "01", "bytes 0-1/10"],
    ["bytes=4-", 206, "456789", "bytes 4-9/10"],
    ["bytes=8-50", 206, "89", "bytes 8-9/10"],
    ["bytes=-3", 206, "789", "bytes 7-9/10"],
    ["bytes=-50", 206, "0123456789", "bytes 0-9/10"],
    ["bytes=10-", 416, "", "bytes */10"],
    ["bytes=-0", 416, "", "bytes */10"],
    ["bytes=5-2", 200, "0123456789", null],
    ["bytes=0-1,4-5", 200, "0123456789", null],
    ["bytes=-", 200, "0123456789", null],
    ["items=0-1", 200, "0123456789", null],
  ])("%s", async (range, status, body, contentRange) => {
    const res = await ask({ Range: range });
    expect(res.status).toBe(status);
    expect(await res.text()).toBe(body);
    expect(res.headers.get("Content-Range")).toBe(contentRange);
    expect(res.headers.get("Accept-Ranges")).toBe("bytes");
  });

  it("sends the whole file when it changed since the browser's first part", async () => {
    expect((await ask({ Range: "bytes=0-1", "If-Range": '"b"' })).status).toBe(200);
    expect((await ask({ Range: "bytes=0-1", "If-Range": '"a"' })).status).toBe(206);
    const weak = { headers: { "Content-Type": "video/mp4", ETag: 'W/"a"' } };
    expect((await ask({ Range: "bytes=0-1", "If-Range": 'W/"a"' }, weak)).status).toBe(200);
  });

  it("leaves a HEAD request, other files and other statuses alone", async () => {
    expect((await ask({ Range: "bytes=0-1" }, {}, "HEAD")).status).toBe(200);
    const page = await ask({ Range: "bytes=0-1" }, { headers: { "Content-Type": "text/html" } });
    expect([page.status, page.headers.get("Accept-Ranges")]).toEqual([200, null]);
    const missing = await ask(
      { Range: "bytes=0-1" },
      { status: 404, headers: { "Content-Type": "video/mp4" } },
    );
    expect(missing.status).toBe(404);
  });
});
