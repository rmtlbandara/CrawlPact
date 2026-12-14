// The e2e fixture schedule (apps/e2e-fixture/robots-schedule.json) drives an hourly production
// deploy of the fixture Worker, so its decision logic must fail safe to "standard".
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FAILSAFE_VARIANT,
  desiredVariant,
  needsDeploy,
  validateSchedule,
} from "./lib/e2e-fixture-schedule.mjs";

const H = (c) => c.repeat(64);
const base = () => ({
  default: "standard",
  variantSha256: { standard: H("a"), "baseline-regression": H("b") },
  windows: [
    {
      from: "2026-12-21T06:00:00.000Z",
      to: "2026-12-30T06:00:00.000Z",
      variant: "baseline-regression",
      purpose: "scheduled notification acceptance",
    },
  ],
});
const at = (iso) => new Date(iso);

describe("e2e fixture schedule", () => {
  it("serves the window's variant inside the window and standard outside it", () => {
    expect(desiredVariant(base(), at("2026-12-21T05:59:59Z")).variant).toBe("standard");
    expect(desiredVariant(base(), at("2026-12-21T06:00:00Z"))).toMatchObject({
      variant: "baseline-regression",
      sha256: H("b"),
    });
    expect(desiredVariant(base(), at("2026-12-29T23:00:00Z")).variant).toBe("baseline-regression");
    expect(desiredVariant(base(), at("2026-12-30T06:00:00Z"))).toMatchObject({
      variant: "standard",
      sha256: H("a"),
    });
  });

  it("fails safe to standard for every kind of invalid schedule", () => {
    const broken = [
      null,
      "nonsense",
      { ...base(), default: "baseline-regression" },
      { ...base(), windows: [{ ...base().windows[0], variant: "constructor" }] },
      { ...base(), windows: [{ ...base().windows[0], variant: "made-up" }] },
      { ...base(), windows: [{ ...base().windows[0], to: "2027-01-30T00:00:00Z" }] },
      { ...base(), windows: [{ ...base().windows[0], to: "2026-12-01T00:00:00Z" }] },
      { ...base(), windows: [{ ...base().windows[0], from: "not a date" }] },
      { ...base(), windows: [{ ...base().windows[0], purpose: "" }] },
      {
        ...base(),
        windows: [base().windows[0], { ...base().windows[0], from: "2026-12-25T00:00:00Z" }],
      },
      { ...base(), variantSha256: { ...base().variantSha256, "baseline-regression": "abc" } },
    ];
    for (const schedule of broken) {
      const d = desiredVariant(schedule, at("2026-12-22T00:00:00Z"));
      expect(d.variant, JSON.stringify(schedule)).toBe(FAILSAFE_VARIANT);
      expect(d.problems.length, JSON.stringify(schedule)).toBeGreaterThan(0);
    }
  });

  it("deploys only when the served header or content differs", () => {
    const want = { variant: "standard", sha256: H("a") };
    expect(needsDeploy(want, { header: "standard", sha256: H("a") })).toBe(false);
    expect(needsDeploy(want, { header: "baseline-regression", sha256: H("b") })).toBe(true);
    expect(needsDeploy(want, { header: "standard", sha256: H("c") })).toBe(true);
    expect(needsDeploy(want, { header: null, sha256: null })).toBe(true);
    expect(
      needsDeploy({ variant: "standard", sha256: null }, { header: "standard", sha256: H("a") }),
    ).toBe(true);
  });

  it("keeps the committed schedule valid", () => {
    const schedule = JSON.parse(
      readFileSync(new URL("../apps/e2e-fixture/robots-schedule.json", import.meta.url), "utf8"),
    );
    expect(validateSchedule(schedule)).toEqual([]);
  });
});
