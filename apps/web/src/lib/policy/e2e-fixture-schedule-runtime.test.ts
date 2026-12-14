import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import fixture, { ROBOTS_VARIANTS, selectRobotsVariant } from "../../../../e2e-fixture/src/worker";
import { MAX_OVERRIDE_MS } from "../../../../e2e-fixture/src/schedule.mjs";

// The e2e fixture applies its reviewed schedule at request time (apps/e2e-fixture/src/worker.ts),
// so the production acceptance tests' switch to `baseline-regression` and the restore to
// `standard` happen without any deploy, cron, laptop or manual step. Every time here is injected.

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const t = (iso: string) => Date.parse(iso);
const COMMITTED = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../../../e2e-fixture/robots-schedule.json", import.meta.url)),
    "utf8",
  ),
) as {
  variantSha256: Record<string, string>;
  windows: { from: string; to: string; variant: string }[];
};

const schedule = (windows: unknown[] = [WINDOW]) => ({
  default: "standard",
  variantSha256: COMMITTED.variantSha256,
  windows,
});
const WINDOW = {
  from: "2026-12-21T06:00:00.000Z",
  to: "2026-12-30T06:00:00.000Z",
  variant: "baseline-regression",
  purpose: "scheduled notification acceptance",
};
const at = (iso: string, env = {}, s: unknown = schedule()) => selectRobotsVariant(t(iso), env, s);

describe("e2e fixture request-time schedule", () => {
  it("serves standard before the window and the window's variant from its exact start", () => {
    expect(at("2026-12-21T05:59:59.999Z")).toEqual({ variant: "standard", source: "default" });
    expect(at("2026-12-21T06:00:00.000Z")).toEqual({
      variant: "baseline-regression",
      source: "schedule",
    });
    expect(at("2026-12-25T12:00:00.000Z").variant).toBe("baseline-regression");
    expect(at("2026-12-30T05:59:59.999Z").variant).toBe("baseline-regression");
  });

  it("restores standard at the exact end (half-open) and after it, with no change", () => {
    expect(at("2026-12-30T06:00:00.000Z")).toEqual({ variant: "standard", source: "default" });
    expect(at("2027-01-01T00:30:00.000Z")).toEqual({ variant: "standard", source: "default" });
  });

  it("fails safe to standard for invalid, overlapping or over-long schedules", () => {
    const broken: unknown[] = [
      null,
      "nonsense",
      { ...schedule(), default: "baseline-regression" },
      schedule([{ ...WINDOW, variant: "made-up" }]),
      schedule([{ ...WINDOW, variant: "constructor" }]),
      schedule([{ ...WINDOW, to: "2027-01-30T00:00:00Z" }]),
      schedule([{ ...WINDOW, from: "not a date" }]),
      schedule([WINDOW, { ...WINDOW, from: "2026-12-25T00:00:00Z" }]),
      { ...schedule(), variantSha256: { standard: "abc" } },
    ];
    for (const s of broken) {
      expect(at("2026-12-25T00:00:00Z", {}, s), JSON.stringify(s)).toEqual({
        variant: "standard",
        source: "failsafe",
      });
    }
  });

  it("fails safe for an invalid clock", () => {
    expect(selectRobotsVariant(Number.NaN, {}, schedule())).toEqual({
      variant: "standard",
      source: "failsafe",
    });
  });

  it("never serves a variant this build does not have, even if the schedule names one", () => {
    const s = {
      ...schedule([{ ...WINDOW, variant: "future-variant" }]),
      variantSha256: { ...COMMITTED.variantSha256, "future-variant": "f".repeat(64) },
    };
    expect(at("2026-12-25T00:00:00Z", {}, s)).toEqual({ variant: "standard", source: "failsafe" });
  });

  it("keeps the committed schedule's windows inside the reviewed acceptance plan", () => {
    const regression = COMMITTED.windows.find((w) => w.from === WINDOW.from);
    expect(regression).toMatchObject({ to: WINDOW.to, variant: "baseline-regression" });
    expect(selectRobotsVariant(t("2026-12-22T03:00:00Z")).variant).toBe("baseline-regression");
    expect(selectRobotsVariant(t("2026-12-29T03:00:00Z")).variant).toBe("baseline-regression");
    expect(selectRobotsVariant(t("2026-12-30T06:00:00Z")).variant).toBe("standard");
    expect(selectRobotsVariant(t("2027-01-01T00:30:00Z")).variant).toBe("standard");
    expect(selectRobotsVariant(t("2027-01-05T03:00:00Z")).variant).toBe("standard");
  });
});

describe("e2e fixture bounded manual override", () => {
  const override = (variant: string, from: string, until: string) => ({
    ROBOTS_OVERRIDE_VARIANT: variant,
    ROBOTS_OVERRIDE_FROM: from,
    ROBOTS_OVERRIDE_UNTIL: until,
  });
  const ok = override("ruleset-fallback", "2026-12-15T10:00:00Z", "2026-12-15T10:30:00Z");

  it("applies only inside its approved interval, then expires by itself", () => {
    expect(at("2026-12-15T09:59:59Z", ok).source).toBe("default");
    expect(at("2026-12-15T10:00:00Z", ok)).toEqual({
      variant: "ruleset-fallback",
      source: "override",
    });
    expect(at("2026-12-15T10:30:00Z", ok)).toEqual({ variant: "standard", source: "default" });
  });

  it("never beats an active schedule window, so it cannot defeat a scheduled test", () => {
    const during = override("ruleset-fallback", "2026-12-22T02:00:00Z", "2026-12-22T04:00:00Z");
    expect(at("2026-12-22T03:00:00Z", during)).toEqual({
      variant: "baseline-regression",
      source: "schedule",
    });
    // An override that straddles the window's end cannot hold back the restoration either:
    // after the end it is standard again as soon as the override itself expires.
    const straddle = override("ruleset-fallback", "2026-12-30T05:00:00Z", "2026-12-30T07:00:00Z");
    expect(at("2026-12-30T05:30:00Z", straddle).variant).toBe("baseline-regression");
    expect(at("2026-12-30T07:00:00Z", straddle)).toEqual({
      variant: "standard",
      source: "default",
    });
  });

  it("ignores over-long, malformed, unknown or legacy overrides", () => {
    const tooLong = new Date(t("2026-12-15T10:00:00Z") + MAX_OVERRIDE_MS + 1).toISOString();
    for (const env of [
      override("ruleset-fallback", "2026-12-15T10:00:00Z", tooLong),
      override("ruleset-fallback", "2026-12-15T10:30:00Z", "2026-12-15T10:00:00Z"),
      override("ruleset-fallback", "garbage", "2026-12-15T10:30:00Z"),
      override("constructor", "2026-12-15T10:00:00Z", "2026-12-15T10:30:00Z"),
      override("standard", "2026-12-15T10:00:00Z", "2026-12-15T10:30:00Z"),
      { ROBOTS_VARIANT: "baseline-regression" },
    ]) {
      expect(at("2026-12-15T10:10:00Z", env), JSON.stringify(env)).toEqual({
        variant: "standard",
        source: "default",
      });
    }
  });
});

describe("e2e fixture robots.txt over HTTP", () => {
  afterEach(() => vi.useRealTimers());
  const get = (url: string, init?: RequestInit, env = {}) =>
    fixture.fetch(new Request(url, init), env);

  it("switches and restores with the request time alone, on the same deployment", async () => {
    vi.useFakeTimers();
    const expectations: [string, keyof typeof ROBOTS_VARIANTS][] = [
      ["2026-12-21T05:59:59Z", "standard"],
      ["2026-12-21T06:00:00Z", "baseline-regression"],
      ["2026-12-29T03:00:00Z", "baseline-regression"],
      ["2026-12-30T06:00:00Z", "standard"],
    ];
    for (const [now, variant] of expectations) {
      vi.setSystemTime(new Date(now));
      const res = await get("https://e2e-fixture.crawlpact.com/robots.txt");
      expect(res.headers.get("X-Fixture-Robots-Variant"), now).toBe(variant);
      expect(sha256(await res.text()), now).toBe(COMMITTED.variantSha256[variant]);
    }
  });

  it("is never cacheable, and HEAD carries the same headers with no body", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T03:00:00Z"));
    const res = await get("https://e2e-fixture.crawlpact.com/robots.txt");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Fixture-Robots-Source")).toBe("schedule");
    const head = await get("https://e2e-fixture.crawlpact.com/robots.txt", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("X-Fixture-Robots-Variant")).toBe("baseline-regression");
    expect(head.headers.get("Cache-Control")).toBe("no-store");
    expect(await head.text()).toBe("");
  });

  it("cannot be steered by query, header, cookie or method", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T00:00:00Z"));
    const attempts: [string, RequestInit][] = [
      ["https://e2e-fixture.crawlpact.com/robots.txt?variant=baseline-regression", {}],
      [
        "https://e2e-fixture.crawlpact.com/robots.txt",
        {
          headers: {
            "X-Fixture-Robots-Variant": "baseline-regression",
            Cookie: "variant=baseline-regression",
            Date: "Tue, 22 Dec 2026 03:00:00 GMT",
          },
        },
      ],
      [
        "https://e2e-fixture.crawlpact.com/robots.txt",
        { method: "POST", body: "baseline-regression" },
      ],
    ];
    for (const [url, init] of attempts) {
      const res = await get(url, init);
      expect(res.headers.get("X-Fixture-Robots-Variant")).toBe("standard");
      expect(sha256(await res.text())).toBe(COMMITTED.variantSha256.standard);
    }
  });

  it("leaves the other fixture resources unchanged", async () => {
    const home = await get("https://e2e-fixture.crawlpact.com/");
    expect(home.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(await home.text()).toContain("<h1>CrawlPact e2e fixture</h1>");
    const llms = await get("https://e2e-fixture.crawlpact.com/llms.txt");
    expect(await llms.text()).toMatch(/^# CrawlPact E2E Fixture/);
    expect((await get("https://e2e-fixture.crawlpact.com/config")).status).toBe(404);
    expect((await get("https://e2e-fixture.crawlpact.com/robots-schedule.json")).status).toBe(404);
  });
});
