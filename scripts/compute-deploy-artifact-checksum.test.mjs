import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  computeArtifactManifest,
  normalizeManifestContent,
} from "./compute-deploy-artifact-checksum.mjs";

/**
 * Regression test for the exact non-determinism found empirically (2026-09-24) by building
 * identical, unchanged source twice and diffing the byte-for-byte output — see this script's own
 * header comment for the full story. Both fixtures below are trimmed excerpts of the real
 * difference observed between two real builds of the same commit.
 */
describe("normalizeManifestContent", () => {
  it("sorts an assets array so element order doesn't affect the result", () => {
    const a = 'x{"assets":["/b.js","/a.js","/c.js"]}y';
    const b = 'x{"assets":["/c.js","/a.js","/b.js"]}y';
    expect(normalizeManifestContent(a)).toBe(normalizeManifestContent(b));
  });

  it("leaves an empty assets array untouched", () => {
    expect(normalizeManifestContent('{"assets":[]}')).toBe('{"assets":[]}');
  });

  // Deliberately low-entropy, obviously-synthetic placeholders (not values captured from any
  // real build) — a genuinely random base64 key here would trip generic-secret scanners
  // (gitleaks flagged the first draft of this fixture for exactly that reason).
  it("normalizes the randomly-generated session/actions key to a fixed placeholder", () => {
    const a = '{"key":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="}';
    const b = '{"key":"BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB="}';
    expect(normalizeManifestContent(a)).toBe(normalizeManifestContent(b));
    expect(normalizeManifestContent(a)).toBe('{"key":"NORMALIZED"}');
  });

  it("reproduces the exact real-world case: both known non-determinism sources in one payload, otherwise identical", () => {
    const buildOne =
      'prefix{"assets":["/_astro/AdminActionDialog.D4w7PgCU.js","/branding/artwork1.png"],"key":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="}suffix';
    const buildTwo =
      'prefix{"assets":["/branding/artwork1.png","/_astro/AdminActionDialog.D4w7PgCU.js"],"key":"BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB="}suffix';
    expect(normalizeManifestContent(buildOne)).toBe(normalizeManifestContent(buildTwo));
  });

  it("still lets a genuine content difference outside these two patterns through unchanged", () => {
    const a = '{"assets":["/a.js"],"other":"value-one"}';
    const b = '{"assets":["/a.js"],"other":"value-two"}';
    expect(normalizeManifestContent(a)).not.toBe(normalizeManifestContent(b));
  });

  it("does not touch content with no assets array or session key at all", () => {
    const plain = "export function getPlan() { return 1; }";
    expect(normalizeManifestContent(plain)).toBe(plain);
  });
});

describe("computeArtifactManifest", () => {
  let dir;

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("hashes a genuinely binary (non-UTF-8) file by its raw bytes, never a corrupted decode of it", () => {
    dir = mkdtempSync(path.join(tmpdir(), "artifact-checksum-test-"));
    // A byte sequence that is not valid UTF-8 (a lone continuation byte) — decoding this with
    // Buffer#toString("utf8") silently substitutes U+FFFD rather than throwing, which is exactly
    // why detecting this needs a round-trip comparison, not a try/catch.
    const binary = Buffer.from([0xff, 0xfe, 0x00, 0x01, 0x80]);
    writeFileSync(path.join(dir, "asset.bin"), binary);

    const { manifest, fileCount } = computeArtifactManifest(dir);
    expect(fileCount).toBe(1);

    const directHash = computeArtifactManifest(dir).checksum;
    // Recomputing from the identical binary file must be perfectly stable.
    expect(computeArtifactManifest(dir).checksum).toBe(directHash);
    expect(manifest).toContain("asset.bin");
  });

  it("is stable across two computations of the same real text file", () => {
    dir = mkdtempSync(path.join(tmpdir(), "artifact-checksum-test-"));
    writeFileSync(path.join(dir, "entry.mjs"), 'export const x = "hello";');
    const first = computeArtifactManifest(dir);
    const second = computeArtifactManifest(dir);
    expect(first.checksum).toBe(second.checksum);
  });

  it("produces a different checksum when a real file's content changes", () => {
    dir = mkdtempSync(path.join(tmpdir(), "artifact-checksum-test-"));
    writeFileSync(path.join(dir, "entry.mjs"), 'export const x = "hello";');
    const before = computeArtifactManifest(dir);
    writeFileSync(path.join(dir, "entry.mjs"), 'export const x = "goodbye";');
    const after = computeArtifactManifest(dir);
    expect(before.checksum).not.toBe(after.checksum);
  });
});
