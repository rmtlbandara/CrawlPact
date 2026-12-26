import { describe, expect, it } from "vitest";
import {
  LogAnalyzer,
  analyzeStream,
  ipInRange,
  pagesAtRisk,
  parseCsv,
  previewImport,
  redactPath,
  sumMetrics,
} from "./index";

const origin = "https://example.com";
const bots = [
  { token: "GPTBot", name: "GPTBot", operator: "OpenAI", purpose: "training" },
  { token: "OAI-SearchBot", name: "OAI-SearchBot", operator: "OpenAI", purpose: "search" },
];

describe("performance import", () => {
  it("computes CTR from summed clicks and impressions", () => {
    const t = sumMetrics([
      { clicks: 1, impressions: 10 },
      { clicks: 1, impressions: 90 },
    ]);
    expect(t).toMatchObject({ clicks: 2, impressions: 100, ctr: 0.02 });
    expect(sumMetrics([{ clicks: 0, impressions: 0 }]).ctr).toBeNull();
    expect(sumMetrics([{ citations: 3 }])).toMatchObject({ clicks: null, citations: 3 });
  });
  it("previews rows, problems and duplicates with their line numbers", () => {
    const p = previewImport({
      source: "gsc_ai",
      origin,
      text:
        'Top pages,Clicks,Impressions,CTR\nhttps://www.example.com/a,"1,200",3000,40%\n' +
        "https://other.test/,1,2,50%\nhttps://example.com/b,x,2,0%\nhttps://example.com/c,5,2,0%\n" +
        "https://example.com/a,1,2,50%\n",
    });
    expect(p.rows).toMatchObject([{ page: "https://example.com/a", clicks: 1200 }]);
    expect(p.problems.map((x) => x.line)).toEqual([3, 4, 5]);
    expect(p.duplicateRows).toBe(1);
  });
  it("asks for a column it cannot find and accepts a manual mapping", () => {
    const text = "Seite,Zitate\n/a,4\n";
    expect(previewImport({ text, source: "bing_ai", origin }).error).toMatch(/page, citations/);
    const p = previewImport({
      text,
      source: "bing_ai",
      origin,
      mapping: { page: 0, citations: 1 },
    });
    expect(p.rows[0]).toMatchObject({ page: "https://example.com/a", citations: 4 });
  });
  it("keeps an unreported value apart from zero, and rejects oversized files", () => {
    const p = previewImport({ text: "page,sessions\n/a,\n/b,0\n", source: "ga4_ai", origin });
    expect(p.rows.map((r) => r.sessions)).toEqual([null, 0]);
    const big = "page,sessions\n" + "/a,1\n".repeat(5_001);
    expect(previewImport({ text: big, source: "ga4_ai", origin }).error).toMatch(/5,000 rows/);
  });
  it("parses quoted commas, quotes and newlines", () => {
    expect(parseCsv('a,"b, ""c""\nd"\r\n1,2')).toEqual([
      ["a", 'b, "c"\nd'],
      ["1", "2"],
    ]);
  });
  it("lists a page with impressions that a new rule blocks for that operator only", () => {
    const row = {
      page: `${origin}/pricing`,
      date: null,
      country: null,
      device: null,
      clicks: 2,
      impressions: 100,
      citations: null,
      sessions: null,
    };
    const risk = (now: string, before: string | null) =>
      pagesAtRisk({
        robotsNow: now,
        robotsBefore: before,
        crawlers: [
          { token: "Googlebot", name: "Googlebot", operator: "Google", purpose: "search" },
          { token: "Bingbot", name: "Bingbot", operator: "Microsoft", purpose: "search" },
        ],
        data: [{ source: "gsc_ai", periodStart: null, periodEnd: null, rows: [row] }],
      });
    expect(risk("User-agent: *\nDisallow: /pricing", "User-agent: *\nAllow: /")).toMatchObject([
      { state: "new", severity: "high", causes: [{ crawler: "Googlebot", line: 2 }] },
    ]);
    expect(risk("User-agent: Bingbot\nDisallow: /", null)).toEqual([]);
    expect(risk("User-agent: *\nDisallow: /", null)[0]!.state).toBe("existing");
  });
});

describe("local log analysis", () => {
  const line = (path: string, ua: string, ip = "192.0.2.5", status = 200) =>
    `${ip} - - [26/Dec/2026:01:30:00 +0530] "GET ${path} HTTP/1.1" ${status} 12 "-" "${ua}"`;
  const run = (lines: string[], ranges: ConstructorParameters<typeof LogAnalyzer>[1] = null) => {
    const a = new LogAnalyzer(bots, ranges);
    lines.forEach((l) => a.push(l));
    return a.result();
  };
  it("counts crawlers, converts time zones, and ignores malformed and duplicate lines", () => {
    const r = run([
      line("/a?email=x@y.example", "Mozilla/5.0 (compatible; GPTBot/1.2)"),
      line("/a?email=x@y.example", "Mozilla/5.0 (compatible; GPTBot/1.2)"),
      "garbage",
      line("/b", "Mozilla/5.0 Safari"),
      line("/b", "NewThingBot/1.0"),
      line("/c", "OAI-SearchBot/1.0", "192.0.2.6", 503),
    ]);
    expect(r).toMatchObject({ duplicates: 1, malformed: 1, malformedLines: [3], otherRequests: 1 });
    expect(r.unknownBots).toBe(1);
    expect(r.days[0]!.day).toBe("2026-12-25");
    expect(r.groups).toHaveLength(2);
    expect(JSON.stringify(r)).not.toMatch(/192\.0\.2|email|y\.example/);
  });
  it("separates verified, claimed and inconclusive identity", () => {
    const ranges = { snapshotDate: "2026-12-20", byToken: { GPTBot: ["192.0.2.0/28"] } };
    const id = (ip: string, r = ranges) =>
      run([line("/", "GPTBot/1.0", ip)], r).groups[0]!.identity;
    expect(id("192.0.2.5")).toBe("verified");
    expect(id("198.51.100.1")).toBe("claimed");
    expect(id("-")).toBe("inconclusive");
    expect(id("198.51.100.1", { ...ranges, snapshotDate: "2026-01-01" })).toBe("inconclusive");
  });
  it("reads Cloudflare JSON lines and normalized CSV", () => {
    const cf = run([
      JSON.stringify({
        EdgeStartTimestamp: "2026-12-26T00:00:00Z",
        ClientIP: "192.0.2.5",
        ClientRequestURI: "/x?k=1",
        EdgeResponseStatus: 200,
        ClientRequestUserAgent: "GPTBot/1.0",
      }),
    ]);
    expect(cf).toMatchObject({ format: "cloudflare_json", paths: [{ path: "/x", requests: 1 }] });
    const csv = run([
      "timestamp,path,status,user_agent",
      '2026-12-26 00:00:00,/x,200,"GPTBot/1.0"',
    ]);
    expect(csv).toMatchObject({ format: "csv", malformed: 0, groups: [{ requests: 1 }] });
  });
  it("matches ranges for both address families and rejects malformed ones", () => {
    expect(ipInRange("2001:db8::1", "2001:db8::/32")).toBe(true);
    expect(ipInRange("2001:db9::1", "2001:db8::/32")).toBe(false);
    expect(ipInRange("192.0.2.16", "192.0.2.0/28")).toBe(false);
    expect(ipInRange("999.0.2.1", "0.0.0.0/0")).toBe(false);
  });
  it("redacts identifiers in paths", () => {
    expect(redactPath("/u/jane%40example.com/orders/12345678?t=1")).toBe(
      "/u/[redacted]/orders/[redacted]",
    );
    expect(redactPath("/reset/9f8a7b6c5d4e3f2a1b0c9d8e7f")).toBe("/reset/[redacted]");
    expect(redactPath("/blog/a-long-article-title-for-2026-readers")).toBe(
      "/blog/a-long-article-title-for-2026-readers",
    );
  });
  it("reads lines split across chunks and can be cancelled", async () => {
    const bytes = new TextEncoder().encode(
      line("/a", "GPTBot/1.0") + "\n" + line("/b", "GPTBot/1.0"),
    );
    const stream = () =>
      new ReadableStream<Uint8Array>({
        start(c) {
          for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
          c.close();
        },
      });
    expect((await analyzeStream(stream(), new LogAnalyzer(bots, null))).groups[0]!.requests).toBe(
      2,
    );
    const controller = new AbortController();
    controller.abort();
    await expect(
      analyzeStream(stream(), new LogAnalyzer(bots, null), { signal: controller.signal }),
    ).rejects.toThrow();
  });
});
