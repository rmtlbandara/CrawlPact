import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Tailwind v4 only generates a utility when its theme variable lives in the right namespace. A
 * class whose token is missing or misnamed compiles to nothing, with no build error — which is how
 * `z-sticky` & co. (declared as `--z-*` instead of `--z-index-*`) silently left the sticky headers
 * without a stacking order until 2026-10-01, letting page content scroll over them. This test
 * fails if any named token utility in the codebase has no matching theme variable.
 */
const tokens = readFileSync(
  fileURLToPath(new URL("../../../../packages/ui/src/tokens/tokens.css", import.meta.url)),
  "utf-8",
);
const roots = ["..", "../../../../packages/ui/src"].map((r) =>
  fileURLToPath(new URL(r, import.meta.url)),
);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.(astro|tsx|ts)$/.test(name) && !name.endsWith(".test.ts") ? [full] : [];
  });
}
const code = roots
  .flatMap(sources)
  .map((file) => readFileSync(file, "utf-8"))
  .join("\n");

describe("design tokens back every named utility in use", () => {
  it("z-index utilities use the --z-index-* namespace", () => {
    const used = new Set([...code.matchAll(/\bz-([a-z]+)\b/g)].map((m) => m[1]!));
    for (const name of used) {
      if (["index", "auto"].includes(name)) continue;
      expect(tokens, `z-${name} needs --z-index-${name}`).toContain(`--z-index-${name}:`);
    }
  });

  it("custom text sizes are defined", () => {
    const used = new Set(
      [
        ...code.matchAll(
          /\btext-(display-lg|display|h1-lg|h1|h2-lg|h2|h3|h4|card-heading|body-lg|body|supporting|metadata|caption|code)\b/g,
        ),
      ].map((m) => m[1]!),
    );
    for (const name of used) expect(tokens, `text-${name}`).toContain(`--text-${name}:`);
  });

  it("brand shades in use are defined", () => {
    const used = new Set(
      [...code.matchAll(/\b(?:bg|text|border|ring|outline|from|to)-brand-(\d{2,3})\b/g)].map(
        (m) => m[1]!,
      ),
    );
    for (const shade of used) expect(tokens, `brand-${shade}`).toContain(`--color-brand-${shade}:`);
  });
});
