import { describe, expect, it } from "vitest";
import { packJson, unpackJson } from "./packed";

describe("packed JSON", () => {
  it("comes back the same, stays valid JSON and is much smaller", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({ page: `/guide/${i}/é`, clicks: i % 90 }));
    const json = JSON.stringify(rows);
    const stored = await packJson(json);
    expect(await unpackJson(stored)).toEqual(rows);
    expect(typeof JSON.parse(stored)).toBe("string");
    expect(stored.length).toBeLessThan(json.length / 3);
  });
  it("still reads a value stored as plain JSON", async () => {
    expect(await unpackJson('{"a":1}')).toEqual({ a: 1 });
  });
});
