#!/usr/bin/env node
/**
 * Deployment-artifact-integrity evidence for `deploy-production.yml`.
 *
 * Corrected 2026-09-24: the previous version of this evidence hashed only
 * `dist/server/wrangler.json` — a small static bindings manifest (D1/R2/env
 * bindings), not a single byte of the actual executable Worker code. Two
 * real deploys with materially different application code (PR #224 and
 * #225) produced an *identical* checksum, because neither PR happened to
 * change a binding — the exact failure mode this evidence exists to catch
 * was invisible to it. Found while independently verifying what was
 * actually live after PR #225 deployed (had to fall back to pulling the
 * live Worker's source and grepping for known strings instead — see
 * docs/baseline/2026-09-21-activation-paid-growth-phase3/
 * CHECKOUT_FUNNEL_INTEGRITY.md §9).
 *
 * This hashes a deterministic manifest of every file under `dist/server` —
 * the complete set of executable inputs `wrangler deploy` bundles from —
 * sorted by path so the manifest itself is order-independent, with each
 * line `<sha256 of that file's content>  <relative path>`. Real code
 * changes alter the manifest; identical code produces identical evidence;
 * no timestamp of any kind enters the hash.
 *
 * Two specific, empirically-found sources of build non-determinism are
 * normalized before hashing, both confirmed by building the same
 * unchanged source twice and diffing the output byte-for-byte:
 *
 * 1. Astro's SSR route manifest embeds a per-route `"assets":[...]` array
 *    (the static asset paths that route depends on) whose *element order*
 *    is not stable across rebuilds of identical source — same files, same
 *    content, different sequence. Sorted before hashing.
 * 2. `@astrojs/cloudflare` unconditionally wires its own internal
 *    session/actions plumbing (`sessionConfig` pointing at the `SESSION`
 *    KV binding — see astro.config.mjs's own comment on why the adapter
 *    claims that config internally) and embeds a fresh, randomly-generated
 *    base64 encryption key into the manifest on every single build. Not a
 *    security concern for CrawlPact today: no application code anywhere
 *    calls `astro:actions` or `Astro.session` — this key is genuinely
 *    unused dead weight the adapter always generates defensively — but it
 *    must be normalized to a fixed placeholder before hashing, or every
 *    build would produce different evidence regardless of real code
 *    changes. Documented here rather than silently worked around: if this
 *    project ever adopts Astro Actions/Sessions for real, the fact that
 *    this key rotates on every deploy (not just when explicitly rotated)
 *    would then matter and this comment is the pointer to why.
 *
 * Verified empirically (not just asserted) before this replaced the old
 * one-line checksum: building unchanged source twice produced identical
 * normalized manifests; a real one-line functional code change (not a
 * comment — comments are already stripped by minification and correctly
 * produce no difference) produced a different one.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const ASSETS_ARRAY_PATTERN = /"assets":\[[^\]]*\]/g;
const SESSION_KEY_PATTERN = /"key":"[A-Za-z0-9+/=]+"/g;

/** Exported for the test file — the pure part of this script, no filesystem access. */
export function normalizeManifestContent(content) {
  return content
    .replace(ASSETS_ARRAY_PATTERN, (match) => {
      const inner = match.slice('"assets":['.length, -1);
      if (!inner) return match;
      return `"assets":[${inner.split(",").sort().join(",")}]`;
    })
    .replace(SESSION_KEY_PATTERN, '"key":"NORMALIZED"');
}

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function listFilesRecursive(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...listFilesRecursive(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

/** `serverDir` is `apps/web/dist/server` (or an equivalent build-output directory). Every text
 * file is normalized before hashing; a file that isn't valid UTF-8 (none are expected under
 * `dist/server` today, but this must never crash the release pipeline if one appears, or silently
 * mis-hash a binary file) is hashed as raw bytes instead. `Buffer#toString("utf8")` never throws
 * on invalid UTF-8 in Node — it substitutes U+FFFD for bad byte sequences — so detecting "was this
 * actually valid UTF-8" requires re-encoding the decoded string and comparing it back against the
 * original bytes, not a try/catch. */
export function computeArtifactManifest(serverDir) {
  const files = listFilesRecursive(serverDir).sort();
  const lines = [];
  for (const file of files) {
    const raw = readFileSync(file);
    const decoded = raw.toString("utf8");
    const isValidUtf8 = Buffer.from(decoded, "utf8").equals(raw);
    const toHash = isValidUtf8 ? Buffer.from(normalizeManifestContent(decoded), "utf8") : raw;
    const rel = path.relative(serverDir, file);
    lines.push(`${sha256Hex(toHash)}  ${rel}`);
  }
  lines.sort();
  const manifest = lines.join("\n") + "\n";
  return { checksum: sha256Hex(Buffer.from(manifest, "utf8")), manifest, fileCount: lines.length };
}

// Run as a CLI when invoked directly (not when imported by the test file).
if (import.meta.url === `file://${process.argv[1]}`) {
  const serverDir = process.argv[2];
  if (!serverDir) {
    console.error("Usage: node compute-deploy-artifact-checksum.mjs <dist/server dir>");
    process.exit(1);
  }
  const { checksum, manifest, fileCount } = computeArtifactManifest(serverDir);
  const manifestPath = process.env.ARTIFACT_MANIFEST_PATH ?? "/tmp/artifact-manifest.txt";
  const { writeFileSync } = await import("node:fs");
  writeFileSync(manifestPath, manifest);
  console.log(
    `Build artifact checksum (${fileCount} executable Worker files under ${serverDir}): ${checksum}`,
  );
  console.log(`artifact_checksum=${checksum}`);
  console.log(`artifact_file_count=${fileCount}`);
}
