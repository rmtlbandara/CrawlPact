#!/usr/bin/env node
// Release-order preflight for the production application deploy (deploy-production.yml).
//
// Fails closed unless the candidate source tree is consistent with the crawler registry that is
// ACTIVE in production right now. It exists because PR #286 (post-activation crawler pages + seed
// rows for crawlers the active registry did not yet evaluate) was merged to main before the
// registry release that adds them, and the production workflow seeds reference data before it
// deploys the Worker (docs/registry/REGISTRY_RELEASE_CANDIDATE_2026_12.md; RISK-063).
//
// Rules (candidate vs. active registry snapshot, by crawler name):
//   R1  every public crawler page (apps/web/src/content/crawlers/*.md `name:`) is in the active
//       registry — otherwise a page would describe a crawler production does not evaluate;
//   R2  every crawler row in the reference-data seed is in the active registry — otherwise the
//       deploy would insert master rows outside the registry publication sequence;
//   R3  no name in CAVEATS_PENDING_REGISTRY_ACTIVATION is already active — otherwise this is a
//       stale pre-activation artifact and the post-activation candidate must be deployed instead;
//   R4  every pending name has a caveat entry, and every caveat entry names an active or pending
//       crawler.
// Plus: exactly one active registry release must exist, and it must have entries. An unreadable
// or ambiguous registry state fails.
//
// Read-only: one SELECT against production D1 through wrangler, using the token the workflow
// already holds for migrations. It writes nothing.
//
// Usage: node scripts/release-order-preflight.mjs            (queries production D1)
//        node scripts/release-order-preflight.mjs --active-json <file>   (offline, for tests)

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const CRAWLER_PAGES_DIR = "apps/web/src/content/crawlers";
const SEED_FILE = "packages/database/seed/reference-data.sql";
const CAVEATS_FILE = "packages/registry/src/robots-compliance-caveats.ts";

const ACTIVE_REGISTRY_SQL =
  "SELECT v.id AS version_id, v.version_label AS version_label, " +
  "json_extract(e.snapshot, '$.name') AS name " +
  "FROM registry_versions v LEFT JOIN registry_version_entries e ON e.registry_version_id = v.id " +
  "WHERE v.is_active = 1";

/** `name:` from each crawler page's YAML front matter. */
export function readCrawlerPageNames(repoRoot = REPO_ROOT) {
  const dir = path.join(repoRoot, CRAWLER_PAGES_DIR);
  return readdirSync(dir)
    .filter((file) => file.endsWith(".md"))
    .map((file) => {
      const text = readFileSync(path.join(dir, file), "utf8");
      const match = /^---\n[\s\S]*?^name:\s*"?([^"\n]+)"?\s*$/m.exec(text);
      if (!match) throw new Error(`${CRAWLER_PAGES_DIR}/${file}: no front-matter name`);
      return match[1].trim();
    });
}

/** Index just past the `;` ending the statement that starts at `from`, honouring '…' strings. */
function statementEnd(sql, from) {
  let inString = false;
  for (let i = from; i < sql.length; i++) {
    const ch = sql[i];
    if (inString) {
      if (ch === "'" && sql[i + 1] === "'") i++;
      else if (ch === "'") inString = false;
    } else if (ch === "'") inString = true;
    else if (ch === "-" && sql[i + 1] === "-")
      i = sql.indexOf("\n", i) === -1 ? sql.length : sql.indexOf("\n", i);
    else if (ch === ";") return i + 1;
  }
  return sql.length;
}

/** Crawler names (third column) of every `INSERT ... INTO crawlers` statement in the seed. */
export function parseSeedCrawlerNames(sql) {
  const names = [];
  const insert = /INSERT\s+(?:OR\s+\w+\s+)?INTO\s+crawlers\s*\(/gi;
  let match;
  while ((match = insert.exec(sql)) !== null) {
    const body = sql.slice(match.index, statementEnd(sql, match.index));
    for (const row of body.matchAll(/\(\s*'crw_[^']*'\s*,\s*'[^']*'\s*,\s*'((?:[^']|'')*)'/g)) {
      names.push(row[1].replaceAll("''", "'"));
    }
    insert.lastIndex = match.index + body.length;
  }
  if (names.length === 0) throw new Error(`${SEED_FILE}: no crawler rows found`);
  return names;
}

/** Keys of ROBOTS_COMPLIANCE_CAVEATS and the CAVEATS_PENDING_REGISTRY_ACTIVATION list. */
export function parseCaveats(source) {
  const mapMatch = /ROBOTS_COMPLIANCE_CAVEATS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(source);
  const pendingMatch = /CAVEATS_PENDING_REGISTRY_ACTIVATION[^=]*=\s*\[([\s\S]*?)\]/.exec(source);
  if (!mapMatch || !pendingMatch) throw new Error(`${CAVEATS_FILE}: caveat declarations not found`);
  const body = mapMatch[1].replace(/\/\/.*$/gm, "");
  const caveatKeys = [...body.matchAll(/^\s*"([^"]+)"\s*:/gm)].map((m) => m[1]);
  const pending = [...pendingMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  return { caveatKeys, pending };
}

/**
 * Pure decision. `activeRows` are rows of ACTIVE_REGISTRY_SQL.
 * Returns { ok, errors, summary }.
 */
export function evaluateReleaseOrder({
  pageNames,
  seedCrawlerNames,
  caveatKeys,
  pending,
  activeRows,
}) {
  const errors = [];
  const versions = new Set((activeRows ?? []).map((row) => row.version_id));
  if (versions.size !== 1) {
    errors.push(
      `expected exactly one active registry release, found ${versions.size} — registry state unknown; refusing to deploy`,
    );
    return { ok: false, errors, summary: null };
  }
  const active = new Set(activeRows.map((row) => row.name).filter(Boolean));
  if (active.size === 0) {
    errors.push("the active registry release has no readable entries; refusing to deploy");
    return { ok: false, errors, summary: null };
  }
  for (const name of pageNames) {
    if (!active.has(name)) {
      errors.push(
        `R1: public crawler page "${name}" is not in the active registry (post-activation content)`,
      );
    }
  }
  for (const name of seedCrawlerNames) {
    if (!active.has(name)) {
      errors.push(
        `R2: seed crawler row "${name}" is not in the active registry (post-activation seed)`,
      );
    }
  }
  for (const name of pending) {
    if (active.has(name)) {
      errors.push(
        `R3: "${name}" is still pending activation in the candidate but already active in production — stale pre-activation artifact; deploy the post-activation candidate`,
      );
    }
    if (!caveatKeys.includes(name)) {
      errors.push(`R4: pending crawler "${name}" has no robots-compliance caveat`);
    }
  }
  for (const name of caveatKeys) {
    if (!active.has(name) && !pending.includes(name)) {
      errors.push(`R4: caveat for "${name}" names a crawler that is neither active nor pending`);
    }
  }
  const summary = {
    activeVersion: activeRows[0].version_label,
    activeCrawlers: active.size,
    pages: pageNames.length,
    seedCrawlers: seedCrawlerNames.length,
    pending,
  };
  return { ok: errors.length === 0, errors, summary };
}

function queryActiveRegistry() {
  const out = execFileSync(
    "pnpm",
    [
      "exec",
      "wrangler",
      "d1",
      "execute",
      "crawlpact-db",
      "--remote",
      "--json",
      "--config",
      "apps/web/wrangler.jsonc",
      "--command",
      ACTIVE_REGISTRY_SQL,
    ],
    { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  const parsed = JSON.parse(out.slice(out.indexOf("[")));
  return parsed[0]?.results ?? [];
}

function main() {
  const args = process.argv.slice(2);
  const fileIndex = args.indexOf("--active-json");
  let activeRows;
  try {
    activeRows =
      fileIndex >= 0
        ? JSON.parse(readFileSync(args[fileIndex + 1], "utf8"))
        : queryActiveRegistry();
  } catch (error) {
    console.error(`release-order preflight: could not read the active registry: ${error.message}`);
    process.exit(1);
  }
  const { caveatKeys, pending } = parseCaveats(
    readFileSync(path.join(REPO_ROOT, CAVEATS_FILE), "utf8"),
  );
  const result = evaluateReleaseOrder({
    pageNames: readCrawlerPageNames(),
    seedCrawlerNames: parseSeedCrawlerNames(readFileSync(path.join(REPO_ROOT, SEED_FILE), "utf8")),
    caveatKeys,
    pending,
    activeRows,
  });
  if (!result.ok) {
    for (const error of result.errors)
      console.error(`::error title=Release-order preflight::${error}`);
    process.exit(1);
  }
  const s = result.summary;
  console.log(
    `release-order preflight: OK — active registry ${s.activeVersion} (${s.activeCrawlers} crawlers); ` +
      `${s.pages} pages and ${s.seedCrawlers} seed crawlers all active; pending [${s.pending.join(", ")}]`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
