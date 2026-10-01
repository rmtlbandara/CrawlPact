import { describe, expect, it } from "vitest";
import { formatDateTimeUtc, formatDateUtc } from "./format-date";

describe("format-date", () => {
  it("formats instants in UTC with an explicit label", () => {
    expect(formatDateTimeUtc("2026-08-01T09:00:00.000Z")).toBe("1 Aug 2026, 09:00 UTC");
    expect(formatDateTimeUtc(Date.UTC(2026, 9, 1, 23, 59))).toBe("1 Oct 2026, 23:59 UTC");
  });

  it("never shifts a calendar date by timezone", () => {
    expect(formatDateUtc("2026-09-30")).toBe("30 Sept 2026");
  });

  it("renders a dash for missing or invalid values instead of 'Invalid Date'", () => {
    expect(formatDateTimeUtc(null)).toBe("—");
    expect(formatDateUtc("not a date")).toBe("—");
  });
});
