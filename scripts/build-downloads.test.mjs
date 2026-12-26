import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { build, DOWNLOADS, sha256 } from "./build-downloads.mjs";

const guide = readFileSync("apps/web/src/content/guides/website-change-guard.md", "utf8");

describe("downloads", () => {
  for (const [name, data] of build())
    it(`${name} is current and the guide shows its checksum`, () => {
      expect(sha256(readFileSync(join(DOWNLOADS, name)))).toBe(sha256(data));
      expect(guide).toContain(`/downloads/${name}`);
      expect(guide).toContain(sha256(data));
    });
  it("asks Chrome for one permission only", () => {
    const manifest = JSON.parse(readFileSync("apps/extension/manifest.json", "utf8"));
    expect(manifest.permissions).toEqual(["activeTab"]);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
  });
});
