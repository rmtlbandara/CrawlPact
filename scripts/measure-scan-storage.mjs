#!/usr/bin/env node
// Measures D1 storage for one fully used AppSumo Agency licence, before and after migration 0054
// (shared snapshot blobs). Applies every real migration to a scratch SQLite file, then writes
// synthetic scans whose row shapes match production averages measured on 2026-12-22, and reports
// on-disk bytes per table from SQLite's dbstat. Synthetic data: the result is a projection for
// planning, not a customer measurement. Usage: node scripts/measure-scan-storage.mjs [--months 36]
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MIGRATIONS = new URL("../packages/database/migrations/", import.meta.url);
const months = Number(process.argv[process.argv.indexOf("--months") + 1]) || 36;

// Agency: 20 saved origins, 20 manual rescans per origin per month, weekly scheduled scans.
const DOMAINS = 20;
const SCANS_PER_DOMAIN_PER_MONTH = 20 + 52 / 12;

// Production averages, 2026-12-22 (126 scans): stored snapshot bytes per resource type,
// crawler-result rows per scan and their text, findings per scan and their text.
const SNAPSHOT_BYTES = {
  robots_txt: 853,
  llms_txt: 6647,
  llms_full_txt: 17871,
  rsl: 17877,
  sitemap: 814,
  html_meta: 2931,
};
const CRAWLER_RESULTS_PER_SCAN = 24;
const CRAWLER_RESULT_TEXT = 168;
const FINDINGS = { realistic: 5, heavy: 25 };
const FINDING_TEXT = 442;

const text = (n) =>
  randomBytes(Math.ceil(n * 0.75))
    .toString("base64")
    .slice(0, n);
const sha = (s) => createHash("sha256").update(s).digest("hex");

function openDb() {
  const dir = mkdtempSync(join(tmpdir(), "crawlpact-storage-"));
  const db = new DatabaseSync(join(dir, "d1.sqlite"));
  db.exec("PRAGMA foreign_keys = OFF;");
  for (const file of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
  }
  return { db, dir };
}

/**
 * mode: "inline" (before 0054: every scan stores its own snapshot text) or "shared" (after).
 * change: how often a domain's published files change. "monthly" = one file per domain per
 * month; "every_scan" = one file changes on every scan; "always" = every file differs every scan.
 */
function simulate({ mode, change, findings }) {
  const { db, dir } = openDb();
  const insScan = db.prepare(
    `INSERT INTO scans (id, domain_id, triggered_by, target_input, canonical_origin, status, score, score_state,
      score_breakdown, external_request_count, started_at, completed_at)
     VALUES (?, ?, 'manual', ?, ?, 'completed', 80, 'scored', ?, 6, ?, ?)`,
  );
  const insRes = db.prepare(
    `INSERT INTO scan_resources (id, scan_id, resource_type, requested_url, final_url, status_code, content_type,
      content_size_bytes, redirect_count, duration_ms, resource_hash, truncated, snapshot_text, snapshot_hash, fetched_at)
     VALUES (?, ?, ?, ?, ?, 200, 'text/plain', ?, 0, 120, ?, 0, ?, ?, ?)`,
  );
  const insBlob = db.prepare(
    "INSERT OR IGNORE INTO snapshot_blobs (hash, text, byte_length, created_at) VALUES (?, ?, ?, ?)",
  );
  const insCr = db.prepare(
    `INSERT INTO scan_crawler_results (id, scan_id, crawler_id, result, matched_rule, matched_line_number,
      evaluation_explanation, source_resource_id) VALUES (?, ?, ?, 'allowed', 'Allow: /', 3, ?, ?)`,
  );
  const insF = db.prepare(
    `INSERT INTO findings (id, scan_id, finding_code, severity, category, title, summary, evidence, business_impact,
      recommended_action, confidence, ruleset_version_id, created_at, fingerprint)
     VALUES (?, ?, 'CODE', 'medium', 'policy', 'Title', ?, ?, 'impact', 'action', 'high', 'rs', ?, ?)`,
  );

  let scans = 0;
  db.exec("BEGIN");
  for (let d = 0; d < DOMAINS; d++) {
    const origin = `https://client-${d}.example`;
    const current = Object.fromEntries(
      Object.entries(SNAPSHOT_BYTES).map(([t, n]) => [t, text(n)]),
    );
    const types = Object.keys(SNAPSHOT_BYTES);
    const total = Math.round(SCANS_PER_DOMAIN_PER_MONTH * months);
    for (let i = 0; i < total; i++) {
      if (change === "monthly" && i % Math.round(SCANS_PER_DOMAIN_PER_MONTH) === 0 && i > 0) {
        const t = types[((i / Math.round(SCANS_PER_DOMAIN_PER_MONTH)) % types.length) | 0];
        current[t] = text(SNAPSHOT_BYTES[t]);
      } else if (change === "every_scan" && i > 0) {
        current.llms_full_txt = text(SNAPSHOT_BYTES.llms_full_txt);
      } else if (change === "always" && i > 0) {
        for (const t of types) current[t] = text(SNAPSHOT_BYTES[t]);
      }
      const scanId = randomBytes(16).toString("hex");
      const at = new Date(Date.UTC(2027, 0, 1) + i * 36e5).toISOString();
      insScan.run(scanId, `domain-${d}`, origin, origin, text(160), at, at);
      for (const t of types) {
        const body = current[t];
        const hash = sha(body);
        if (mode === "shared") insBlob.run(hash, body, body.length, at);
        insRes.run(
          `${scanId}_${t}`,
          scanId,
          t,
          `${origin}/${t}`,
          `${origin}/${t}`,
          body.length,
          hash,
          mode === "inline" ? body : null,
          mode === "shared" ? hash : null,
          at,
        );
      }
      insRes.run(
        `${scanId}_content_signals`,
        scanId,
        "content_signals",
        origin,
        origin,
        0,
        null,
        "",
        null,
        at,
      );
      insRes.run(
        `${scanId}_http_headers`,
        scanId,
        "http_headers",
        origin,
        origin,
        2,
        null,
        "[]",
        null,
        at,
      );
      for (let c = 0; c < CRAWLER_RESULTS_PER_SCAN; c++) {
        insCr.run(
          `${scanId}_crawler-${c}`,
          scanId,
          `crawler-${c}`,
          text(CRAWLER_RESULT_TEXT),
          `${scanId}_robots_txt`,
        );
      }
      for (let f = 0; f < findings; f++) {
        insF.run(
          `${scanId}_f${f}`,
          scanId,
          text(120),
          text(FINDING_TEXT - 120),
          at,
          sha(`${d}-${f}`),
        );
      }
      scans++;
    }
  }
  db.exec("COMMIT");
  db.exec("VACUUM");
  const rows = db
    .prepare(
      `SELECT name, sum(pgsize) AS bytes FROM dbstat
       WHERE name IN ('scans','scan_resources','snapshot_blobs','scan_crawler_results','findings')
          OR name LIKE 'idx_scan%' OR name LIKE 'idx_findings%' OR name LIKE 'sqlite_autoindex_scan%'
          OR name LIKE 'sqlite_autoindex_snapshot%' OR name LIKE 'sqlite_autoindex_findings%'
       GROUP BY name`,
    )
    .all();
  const total = db
    .prepare("SELECT page_count * page_size AS b FROM pragma_page_count(), pragma_page_size()")
    .get().b;
  db.close();
  rmSync(dir, { recursive: true, force: true });
  const scanBytes = rows.reduce((sum, r) => sum + Number(r.bytes), 0);
  return {
    mode,
    change,
    findings,
    scans,
    scanTablesMB: +(scanBytes / 1e6).toFixed(1),
    fileMB: +(total / 1e6).toFixed(1),
  };
}

const scenarios = [
  { mode: "inline", change: "monthly", findings: FINDINGS.realistic },
  { mode: "shared", change: "monthly", findings: FINDINGS.realistic },
  { mode: "shared", change: "every_scan", findings: FINDINGS.realistic },
  { mode: "shared", change: "monthly", findings: FINDINGS.heavy },
  { mode: "shared", change: "always", findings: FINDINGS.realistic },
];
const results = scenarios.map(simulate);
console.log(
  JSON.stringify(
    {
      months,
      domains: DOMAINS,
      scansPerDomainPerMonth: +SCANS_PER_DOMAIN_PER_MONTH.toFixed(2),
      results,
    },
    null,
    2,
  ),
);
