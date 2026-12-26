#!/usr/bin/env node
// Projects D1 storage per AppSumo licence after migrations 0054 (shared snapshot blobs) and 0055
// (shared evaluation blobs). Applies every real migration to a scratch SQLite file, writes
// synthetic scans whose row shapes match production averages measured on 2026-12-22 (a private
// copy of crawlpact-db, 130 scans), applies the tier's history retention and the orphan sweeps,
// and reports on-disk bytes (tables and indexes) from SQLite's dbstat. It then runs the documented
// rollback rehydration for 0055 and 0054 and measures the space that rollback needs.
//
// Migrations 0057 and 0058 (2026-12-26): also writes the growth-release records an account keeps
// (assessments, prospects, comparisons, reports, imports, usage), then applies the history
// archive's rules to a copy and reports what stays in D1 and what goes to object storage.
//
// Synthetic data: every figure is a planning projection, not a customer measurement.
// Usage: node scripts/measure-scan-storage.mjs [--months 6,12,24,36] [--json]
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const MIGRATIONS = new URL("../packages/database/migrations/", import.meta.url);
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
};
const MONTHS = (arg("--months") ?? "6,12,24,36").split(",").map(Number);
const MONTH_DAYS = 365.25 / 12;

// Plan rows as231510_1..4 (packages/database/migrations, plans table): saved origins, manual
// rescans per origin per month, scheduled scans per origin per month, history retention.
// Prospect audits and comparisons are the monthly allowances from migration 0057.
const TIERS = {
  starter: { domains: 1, manual: 2, scheduled: 1, retentionDays: 365, prospects: 5, peers: 3 },
  portfolio: { domains: 5, manual: 5, scheduled: 1, retentionDays: 365, prospects: 20, peers: 10 },
  pro: {
    domains: 10,
    manual: 10,
    scheduled: 52 / 12,
    retentionDays: 730,
    prospects: 50,
    peers: 30,
  },
  agency: {
    domains: 20,
    manual: 20,
    scheduled: 52 / 12,
    retentionDays: 1095,
    prospects: 150,
    peers: 75,
  },
};
// "full" is the purchased obligation (every origin, every manual rescan, a baseline on each
// origin). "typical" is the commercial model's base case: half the origins, a fifth of the
// manual allowance, baselines on half the origins.
const USAGE = {
  full: { domainShare: 1, manualShare: 1, baselineShare: 1 },
  typical: { domainShare: 0.5, manualShare: 0.2, baselineShare: 0.5 },
};
// How often a site's published files change. Every change writes a new snapshot blob, a new
// evaluation, a change event, a scan diff and a notification. Independently, a ruleset or
// registry release invalidates every evaluation: production had four in 147 days, modelled as
// one every 30 days.
const PROFILES = {
  unchanged: { fileChange: () => false },
  typical: { fileChange: (t, prev) => Math.floor(t / MONTH_DAYS) > Math.floor(prev / MONTH_DAYS) },
  frequent: { fileChange: () => true },
};
const RELEASE_DAYS = 30;

// Production averages, 2026-12-22.
const SNAPSHOT_BYTES = {
  robots_txt: 892,
  llms_txt: 7445,
  llms_full_txt: 19937,
  rsl: 20300,
  sitemap: 853,
  html_meta: 3324,
};
const CRAWLERS = 24;
const FINDINGS = 5;
const FINDING_TEXT = 520; // title, summary, evidence, impact, action text per finding
const SCORE_BREAKDOWN = 162;
const CHANGE_EVENT_DETAILS = 2400;
const DIFF_DETAILS = 700;
const VERIFICATION_DETAILS = 1300;
const NOTIFICATION_BODY = 300;
const READ_NOTIFICATION_RETENTION_DAYS = 90;
// Growth release, measured on the local test database on 2026-12-26 and rounded up.
const READINESS_BYTES = 12_000;
// Both are stored as gzip in base64 (lib/packed.ts). Measured: 10,122 to 2,837 and 52,255 to 13,156.
const READINESS_STORED = 3_400;
const IMPORT_STORED = 15_200;
const REPORT_BYTES = 2_500;
// Retention (data-retention.ts): prospects and comparisons, reports, imports, usage rows.
const GROWTH_DAYS = { results: 180, reports: 120, imports: 490, usage: 400 };
// History archive rules (history-archive.ts).
const HOT_DAYS = 120;
const HOT_SCANS = 30;
const HOT_VERIFICATIONS = 201;

const text = (n) =>
  randomBytes(Math.ceil(n * 0.75))
    .toString("base64")
    .slice(0, n);
const sha = (s) => createHash("sha256").update(s).digest("hex");
const iso = (days) => new Date(Date.UTC(2027, 0, 1) + days * 864e5).toISOString();

function openDb() {
  const dir = mkdtempSync(join(tmpdir(), "crawlpact-storage-"));
  const db = new DatabaseSync(join(dir, "d1.sqlite"));
  db.exec("PRAGMA foreign_keys = OFF;");
  for (const file of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
  }
  db.exec("VACUUM");
  return { db, dir };
}

const fileBytes = (db) =>
  Number(
    db
      .prepare("SELECT page_count * page_size AS b FROM pragma_page_count(), pragma_page_size()")
      .get().b,
  );

const indexCount = (db, table) =>
  Number(
    db
      .prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'index' AND tbl_name = ?")
      .get(table).n,
  );

function evaluationBlob(domain, version) {
  const crawlerResults = JSON.stringify(
    Array.from({ length: CRAWLERS }, (_, c) => [`crawler-${c}`, "allowed", "Allow: /", 3]),
  );
  const findings = JSON.stringify(
    Array.from({ length: FINDINGS }, (_, f) => ({
      code: "CODE",
      severity: "medium",
      category: "policy",
      title: text(60),
      summary: text(200),
      evidence: text(130),
      affectedCrawlerId: null,
      businessImpact: text(65),
      recommendedAction: text(FINDING_TEXT - 455),
      confidence: "high",
      sourceUrl: null,
      rulesetVersionId: "rs",
      fingerprint: sha(`${domain}-${version}-${f}`),
    })),
  );
  return {
    hash: sha(`${domain}:${version}`),
    crawlerResults,
    findings,
    byteLength: crawlerResults.length + findings.length,
  };
}

/** The same account after the history archive caught up: bytes left in D1, bytes stored in R2. */
function archived(source, path, days, empty) {
  source.exec(`VACUUM INTO '${path}'`);
  const db = new DatabaseSync(path);
  const month = iso(days - HOT_DAYS).slice(0, 7);
  const due = (table, column, partition, hot) =>
    db
      .prepare(
        `SELECT domain_id AS d, substr(${column}, 1, 7) AS m FROM (SELECT domain_id, ${column},
           ROW_NUMBER() OVER (PARTITION BY ${partition} ORDER BY ${column} DESC) AS newer FROM ${table})
         GROUP BY 1, 2 HAVING min(newer) > ${hot} AND m < ?`,
      )
      .all(month);
  let r2 = 0;
  let objects = 0;
  const store = (value) => {
    r2 += gzipSync(JSON.stringify(value)).length;
    objects++;
  };
  db.exec("BEGIN");
  const inMonth = "SELECT id FROM scans WHERE domain_id = ? AND substr(started_at, 1, 7) = ?";
  const rows = db.prepare(`SELECT * FROM scan_resources WHERE scan_id IN (${inMonth})`);
  const blobs = db.prepare(
    `SELECT hash, text FROM snapshot_blobs WHERE hash IN (SELECT snapshot_hash FROM scan_resources WHERE scan_id IN (${inMonth}))`,
  );
  const drop = db.prepare(`DELETE FROM scan_resources WHERE scan_id IN (${inMonth})`);
  const mark = db.prepare(`UPDATE scans SET archive_id = ? WHERE id IN (${inMonth})`);
  const manifest = db.prepare(
    `INSERT INTO history_archives (id, domain_id, kind, period, object_key, sha256, byte_length, row_count, last_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
  );
  const record = (d, kind, m) => {
    const id = randomBytes(18).toString("hex");
    const key = `history/${id}/${m}-${kind}-${id}.json.gz`;
    manifest.run(id, d, kind, m, key, sha(id), iso(0), iso(0));
    return id;
  };
  for (const { d, m } of due("scans", "started_at", "domain_id", HOT_SCANS)) {
    store({ resources: rows.all(d, m), snapshots: blobs.all(d, m) });
    mark.run(record(d, "resources", m), d, m);
    drop.run(d, m);
  }
  const where = "domain_id = ? AND substr(created_at, 1, 7) = ?";
  for (const { d, m } of due(
    "baseline_verifications",
    "created_at",
    "baseline_id",
    HOT_VERIFICATIONS,
  )) {
    store(db.prepare(`SELECT * FROM baseline_verifications WHERE ${where}`).all(d, m));
    record(d, "verifications", m);
    db.prepare(`DELETE FROM baseline_verifications WHERE ${where}`).run(d, m);
  }
  db.exec(
    "DELETE FROM snapshot_blobs WHERE NOT EXISTS (SELECT 1 FROM scan_resources r WHERE r.snapshot_hash = snapshot_blobs.hash)",
  );
  db.exec("COMMIT");
  db.exec("VACUUM");
  const bytes = fileBytes(db) - empty;
  const tables = db
    .prepare(
      `SELECT m.tbl_name AS name, sum(s.pgsize) AS b FROM dbstat s JOIN sqlite_master m ON m.name = s.name
       GROUP BY 1 HAVING b > 50000 ORDER BY 2 DESC`,
    )
    .all();
  db.close();
  return {
    archivedByTableKb: Object.fromEntries(tables.map((t) => [t.name, Math.round(t.b / 1e3)])),
    archivedMb: +(bytes / 1e6).toFixed(2),
    r2Mb: +(r2 / 1e6).toFixed(2),
    r2Objects: objects,
  };
}

function simulate({ tier, usage, profile, months }) {
  const plan = TIERS[tier];
  const use = USAGE[usage];
  const { db, dir } = openDb();
  const empty = fileBytes(db);
  const tables = [
    "scans",
    "scan_resources",
    "snapshot_blobs",
    "evaluation_blobs",
    "domain_change_events",
    "scan_diffs",
    "notifications",
    "baseline_verifications",
    "domains",
    "readiness_blobs",
    "readiness_assessments",
    "prospects",
    "peer_comparisons",
    "report_deliveries",
    "performance_imports",
    "feature_usage",
  ];
  const indexes = Object.fromEntries(tables.map((t) => [t, indexCount(db, t)]));
  const inserts = Object.fromEntries(tables.map((t) => [t, 0]));
  const run = (stmt, table, ...values) => {
    const r = stmt.run(...values);
    inserts[table] += Number(r.changes);
  };

  const insScan = db.prepare(
    `INSERT INTO scans (id, domain_id, triggered_by, target_input, canonical_origin, status, score, score_state,
      score_breakdown, external_request_count, started_at, completed_at, evaluation_hash, evaluated_at)
     VALUES (?, ?, ?, ?, ?, 'completed', 80, 'scored', ?, 6, ?, ?, ?, ?)`,
  );
  const insRes = db.prepare(
    `INSERT INTO scan_resources (id, scan_id, resource_type, requested_url, final_url, status_code, content_type,
      content_size_bytes, redirect_count, duration_ms, resource_hash, truncated, snapshot_text, snapshot_hash, fetched_at)
     VALUES (?, ?, ?, ?, ?, 200, 'text/plain', ?, 0, 120, ?, 0, ?, ?, ?)`,
  );
  const insSnap = db.prepare(
    "INSERT OR IGNORE INTO snapshot_blobs (hash, text, byte_length, created_at) VALUES (?, ?, ?, ?)",
  );
  const insEval = db.prepare(
    `INSERT OR IGNORE INTO evaluation_blobs (hash, robots_source, crawler_results, findings, byte_length, created_at)
     VALUES (?, 1, ?, ?, ?, ?)`,
  );
  const insEvent = db.prepare(
    `INSERT INTO domain_change_events (id, domain_id, event_type, change_origin, attention_level, observed_at,
      previous_scan_id, current_scan_id, affected_purposes_json, finding_counts_json, summary, details_json,
      completeness, fingerprint, model_version, created_at)
     VALUES (?, ?, ?, ?, 'review_recommended', ?, ?, ?, '["ai_training","search"]',
      '{"critical":0,"high":1,"medium":3,"low":1}', ?, ?, 'complete', ?, 'timeline-v1', ?)`,
  );
  const insDiff = db.prepare(
    `INSERT INTO scan_diffs (id, domain_id, previous_scan_id, current_scan_id, diff_type, summary, details, created_at)
     VALUES (?, ?, ?, ?, 'website_drift', ?, ?, ?)`,
  );
  const insNote = db.prepare(
    `INSERT INTO notifications (id, user_id, domain_id, type, title, body, read_at, created_at, category, priority,
      source_type, source_id, dedupe_key, action_path, model_version)
     VALUES (?, 'user', ?, 'high_severity_policy_change', ?, ?, ?, ?, 'monitoring', 'normal', 'change_event', ?, ?, ?, 'n1')`,
  );
  const insVerify = db.prepare(
    `INSERT INTO baseline_verifications (id, baseline_id, domain_id, scan_id, trigger, outcome, observed_robots_hash,
      registry_version_id, ruleset_version_id, details_json, created_at)
     VALUES (?, ?, ?, ?, 'scheduled', 'match', ?, 'reg', 'rs', ?, ?)`,
  );
  const updDomain = db.prepare(
    "UPDATE domains SET last_scan_at = ?, last_scan_id = ? WHERE id = ?",
  );

  const insReadiness = db.prepare(
    "INSERT OR IGNORE INTO readiness_blobs (hash, json, byte_length, created_at) VALUES (?, ?, ?, ?)",
  );
  const readiness = (key, at) => {
    const hash = sha(key);
    run(
      insReadiness,
      "readiness_blobs",
      hash,
      JSON.stringify(text(READINESS_STORED)),
      READINESS_BYTES,
      at,
    );
    return hash;
  };
  const insAssessment = db.prepare(
    `INSERT INTO readiness_assessments (scan_id, blob_hash, model_version, score, coverage_percent, observed_at)
     VALUES (?, ?, 'readiness/2026.12.1', 80, 95, ?)`,
  );

  const days = months * MONTH_DAYS;
  const domains = Math.max(1, Math.round(plan.domains * use.domainShare));
  const baselines = Math.round(domains * use.baselineShare);
  const perMonth = plan.scheduled + plan.manual * use.manualShare;
  const types = Object.keys(SNAPSHOT_BYTES);
  let scans = 0;
  db.exec("BEGIN");
  for (let d = 0; d < domains; d++) {
    const domainId = `domain-${d}`;
    const origin = `https://client-${d}.example`;
    db.prepare(
      `INSERT INTO domains (id, owner_user_id, original_input, canonical_origin, display_name, monitoring_frequency, created_at, updated_at)
       VALUES (?, 'user', ?, ?, ?, 'weekly', ?, ?)`,
    ).run(domainId, origin, origin, origin, iso(0), iso(0));
    const current = Object.fromEntries(types.map((t) => [t, text(SNAPSHOT_BYTES[t])]));
    let rotate = 0;
    let evalVersion = 0;
    let previousScanId = null;
    let prev = -1;
    const total = Math.floor(perMonth * months);
    for (let i = 0; i < total; i++) {
      const t = (i * MONTH_DAYS) / perMonth;
      const fileChanged = i > 0 && PROFILES[profile].fileChange(t, prev);
      const release = i > 0 && Math.floor(t / RELEASE_DAYS) > Math.floor(prev / RELEASE_DAYS);
      if (fileChanged) {
        const type = types[rotate++ % types.length];
        current[type] = text(SNAPSHOT_BYTES[type]);
      }
      if (i > 0 && (fileChanged || release)) evalVersion++;
      const at = iso(t);
      const scanId = randomBytes(16).toString("hex");
      const blob = evaluationBlob(domainId, evalVersion);
      run(
        insEval,
        "evaluation_blobs",
        blob.hash,
        blob.crawlerResults,
        blob.findings,
        blob.byteLength,
        at,
      );
      const scheduled = i % Math.round(perMonth) < plan.scheduled;
      run(
        insScan,
        "scans",
        scanId,
        domainId,
        scheduled ? "scheduled" : "manual",
        origin,
        origin,
        text(SCORE_BREAKDOWN),
        at,
        at,
        blob.hash,
        at,
      );
      run(
        insAssessment,
        "readiness_assessments",
        scanId,
        readiness(`${domainId}:${evalVersion}`, at),
        at,
      );
      for (const type of types) {
        const body = current[type];
        const hash = sha(body);
        run(insSnap, "snapshot_blobs", hash, body, body.length, at);
        run(
          insRes,
          "scan_resources",
          `${scanId}_${type}`,
          scanId,
          type,
          `${origin}/${type}`,
          `${origin}/${type}`,
          body.length,
          hash,
          null,
          hash,
          at,
        );
      }
      run(
        insRes,
        "scan_resources",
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
      run(
        insRes,
        "scan_resources",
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
      updDomain.run(at, scanId, domainId);
      inserts.domains++;
      if (fileChanged || release) {
        const eventId = randomBytes(16).toString("hex");
        run(
          insEvent,
          "domain_change_events",
          eventId,
          domainId,
          fileChanged ? "website_policy_change" : "registry_driven_change",
          fileChanged ? "website_policy" : "registry_driven",
          at,
          previousScanId,
          scanId,
          text(200),
          text(CHANGE_EVENT_DETAILS),
          sha(eventId),
          at,
        );
        if (fileChanged) {
          run(
            insDiff,
            "scan_diffs",
            randomBytes(16).toString("hex"),
            domainId,
            previousScanId,
            scanId,
            text(120),
            text(DIFF_DETAILS),
            at,
          );
          run(
            insNote,
            "notifications",
            randomBytes(16).toString("hex"),
            domainId,
            text(80),
            text(NOTIFICATION_BODY),
            at,
            at,
            eventId,
            sha(`n${eventId}`),
            `/domains/${domainId}`,
          );
        }
      }
      if (d < baselines) {
        run(
          insVerify,
          "baseline_verifications",
          randomBytes(16).toString("hex"),
          `baseline-${d}`,
          domainId,
          scanId,
          sha(current.robots_txt),
          text(VERIFICATION_DETAILS),
          at,
        );
      }
      previousScanId = scanId;
      prev = t;
      scans++;
    }
  }
  // Only what retention keeps is written, because these records do not depend on each other.
  const id = () => randomBytes(18).toString("hex");
  const share = usage === "full" ? 1 : 0.2;
  const kept = (perMonth, keepDays) =>
    Math.round(perMonth * share * (Math.min(days, keepDays) / MONTH_DAYS));
  const at = iso(days);
  const insProspect = db.prepare(
    `INSERT INTO prospects (id, user_id, origin, label, notes, blob_hash, observed_at, expires_at, created_at, updated_at)
     VALUES (?, 'user', ?, 'Prospect', ?, ?, ?, ?, ?, ?)`,
  );
  for (let i = 0; i < kept(plan.prospects, GROWTH_DAYS.results); i++)
    run(
      insProspect,
      "prospects",
      id(),
      `https://prospect-${i}.example`,
      text(120),
      readiness(`p${i}`, at),
      at,
      at,
      at,
      at,
    );
  const insPeer = db.prepare(
    `INSERT INTO peer_comparisons (id, user_id, domain_id, peer_origin, target_hash, peer_hash, created_at)
     VALUES (?, 'user', 'domain-0', ?, ?, ?, ?)`,
  );
  for (let i = 0; i < kept(plan.peers, GROWTH_DAYS.results); i++)
    run(
      insPeer,
      "peer_comparisons",
      id(),
      `https://peer-${i}.example`,
      readiness(`t${i}`, at),
      readiness(`c${i}`, at),
      at,
    );
  const insUsage = db.prepare(
    `INSERT INTO feature_usage (id, user_id, kind, period, idempotency_key, payload_hash, status, result_id, created_at, finalized_at)
     VALUES (?, 'user', 'prospect_audit', '2027-01', ?, ?, 'finalized', ?, ?, ?)`,
  );
  for (let i = 0; i < kept(plan.prospects + plan.peers, GROWTH_DAYS.usage); i++)
    run(insUsage, "feature_usage", id(), id(), sha(`u${i}`), id(), at, at);
  const insReport = db.prepare(
    `INSERT INTO report_deliveries (id, user_id, domain_id, period_key, snapshot, token_hash, expires_at, created_at)
     VALUES (?, 'user', 'domain-0', ?, ?, ?, ?, ?)`,
  );
  for (let i = 0; i < Math.round(domains * (Math.min(days, GROWTH_DAYS.reports) / MONTH_DAYS)); i++)
    run(
      insReport,
      "report_deliveries",
      id(),
      `r${i}`,
      JSON.stringify(text(REPORT_BYTES)),
      sha(`r${i}`),
      at,
      at,
    );
  // Full use imports a Google and a Bing export for every site every month.
  const insImport = db.prepare(
    `INSERT INTO performance_imports (id, user_id, domain_id, source, period_start, period_end, content_hash, row_count, rows_json, created_at)
     VALUES (?, 'user', 'domain-0', 'gsc_ai', '2027-01-01', '2027-01-31', ?, 750, ?, ?)`,
  );
  for (let i = 0; i < kept(domains * 2, GROWTH_DAYS.imports); i++)
    run(
      insImport,
      "performance_imports",
      id(),
      sha(`i${i}`),
      JSON.stringify(text(IMPORT_STORED)), // about 750 rows of one monthly export
      at,
    );
  db.exec("COMMIT");

  // History retention (data-retention.ts): scans past the window except each domain's latest,
  // their resources, verifications past the window, read notifications past 90 days, then the
  // orphan sweeps. Change events and diffs survive scan retention (migrations 0022 and 0026).
  const cutoff = iso(days - plan.retentionDays);
  db.exec("BEGIN");
  db.prepare(
    `DELETE FROM scans WHERE completed_at < ? AND id NOT IN (
       SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY domain_id ORDER BY completed_at DESC) AS r FROM scans) WHERE r = 1)`,
  ).run(cutoff);
  db.exec("DELETE FROM scan_resources WHERE scan_id NOT IN (SELECT id FROM scans)");
  db.exec(
    "UPDATE domain_change_events SET previous_scan_id = NULL WHERE previous_scan_id NOT IN (SELECT id FROM scans)",
  );
  db.exec(
    "UPDATE domain_change_events SET current_scan_id = NULL WHERE current_scan_id NOT IN (SELECT id FROM scans)",
  );
  db.prepare("DELETE FROM baseline_verifications WHERE created_at < ?").run(cutoff);
  db.prepare("DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at < ?").run(
    iso(days - READ_NOTIFICATION_RETENTION_DAYS),
  );
  db.exec(
    "DELETE FROM snapshot_blobs WHERE NOT EXISTS (SELECT 1 FROM scan_resources r WHERE r.snapshot_hash = snapshot_blobs.hash)",
  );
  db.exec(
    "DELETE FROM evaluation_blobs WHERE NOT EXISTS (SELECT 1 FROM scans s WHERE s.evaluation_hash = evaluation_blobs.hash)",
  );
  db.exec("DELETE FROM readiness_assessments WHERE scan_id NOT IN (SELECT id FROM scans)");
  db.exec(`DELETE FROM readiness_blobs WHERE hash NOT IN (SELECT blob_hash FROM readiness_assessments)
    AND hash NOT IN (SELECT blob_hash FROM prospects) AND hash NOT IN (SELECT target_hash FROM peer_comparisons)
    AND hash NOT IN (SELECT peer_hash FROM peer_comparisons)`);
  db.exec("COMMIT");
  db.exec("VACUUM");
  const archive = archived(db, join(dir, "archived.sqlite"), days, empty);

  const owner = new Map(
    db
      .prepare("SELECT name, tbl_name FROM sqlite_master WHERE type IN ('table', 'index')")
      .all()
      .map((r) => [r.name, r.tbl_name]),
  );
  const byTable = {};
  for (const r of db.prepare("SELECT name, sum(pgsize) AS b FROM dbstat GROUP BY name").all()) {
    const table = owner.get(r.name) ?? r.name;
    if (!tables.includes(table) && table !== "scan_crawler_results" && table !== "findings")
      continue;
    const kind = r.name === table ? "data" : "index";
    byTable[table] ??= { data: 0, index: 0 };
    byTable[table][kind] += Number(r.b);
  }
  const bytes = fileBytes(db) - empty;
  const retainedScans = Number(db.prepare("SELECT count(*) AS n FROM scans").get().n);
  const evaluations = Number(db.prepare("SELECT count(*) AS n FROM evaluation_blobs").get().n);

  // Rollback drill: the documented rehydration for 0055, then 0054, on the same data.
  // The views' output is kept in temp tables (outside the measured file) and compared column
  // for column with the rehydrated tables afterwards.
  db.exec("CREATE TEMP TABLE before_crawlers AS SELECT * FROM scan_crawler_results_all");
  db.exec("CREATE TEMP TABLE before_findings AS SELECT * FROM findings_all");
  db.exec("BEGIN");
  db.exec(`INSERT OR IGNORE INTO scan_crawler_results (id, scan_id, crawler_id, result, matched_rule, matched_line_number, evaluation_explanation, source_resource_id)
           SELECT id, scan_id, crawler_id, result, matched_rule, matched_line_number, evaluation_explanation, source_resource_id FROM scan_crawler_results_all`);
  db.exec(`INSERT OR IGNORE INTO findings (id, scan_id, finding_code, severity, category, title, summary, evidence, affected_crawler_id, business_impact, recommended_action, confidence, source_url, ruleset_version_id, created_at, fingerprint)
           SELECT id, scan_id, finding_code, severity, category, title, summary, evidence, affected_crawler_id, business_impact, recommended_action, confidence, source_url, ruleset_version_id, created_at, fingerprint FROM findings_all`);
  db.exec(`UPDATE scans SET evaluation_hash = NULL
           WHERE evaluation_hash IS NOT NULL
             AND (SELECT count(*) FROM scan_crawler_results r WHERE r.scan_id = scans.id)
               = (SELECT json_array_length(b.crawler_results) FROM evaluation_blobs b WHERE b.hash = scans.evaluation_hash)
             AND (SELECT count(*) FROM findings f WHERE f.scan_id = scans.id)
               = (SELECT json_array_length(b.findings) FROM evaluation_blobs b WHERE b.hash = scans.evaluation_hash)`);
  db.exec("COMMIT");
  const rollback0055Bytes = fileBytes(db) - empty;
  db.exec("BEGIN");
  db.exec(`UPDATE scan_resources SET snapshot_text = (SELECT b.text FROM snapshot_blobs b WHERE b.hash = scan_resources.snapshot_hash)
           WHERE snapshot_text IS NULL AND snapshot_hash IS NOT NULL`);
  db.exec("COMMIT");
  const differing = (sql) => Number(db.prepare(`SELECT count(*) AS n FROM (${sql})`).get().n);
  const rollbackMismatches =
    differing("SELECT * FROM before_crawlers EXCEPT SELECT * FROM scan_crawler_results") +
    differing("SELECT * FROM scan_crawler_results EXCEPT SELECT * FROM before_crawlers") +
    differing("SELECT * FROM before_findings EXCEPT SELECT * FROM findings") +
    differing("SELECT * FROM findings EXCEPT SELECT * FROM before_findings") +
    differing("SELECT 1 FROM scans WHERE evaluation_hash IS NOT NULL");
  const rehydratedBytes = fileBytes(db) - empty; // before VACUUM: the space each rollback needs
  db.close();
  rmSync(dir, { recursive: true, force: true });

  const rowsWritten = Object.entries(inserts).reduce(
    (sum, [table, n]) => sum + n * (1 + (table === "domains" ? 1 : indexes[table])),
    0,
  );
  return {
    tier,
    usage,
    profile,
    months,
    domains,
    scansWritten: scans,
    scansRetained: retainedScans,
    evaluations,
    mb: +(bytes / 1e6).toFixed(2),
    ...archive,
    rollback0055Mb: +(rollback0055Bytes / 1e6).toFixed(2),
    rollback0054Mb: +(rehydratedBytes / 1e6).toFixed(2),
    rollbackRowsMatch: rollbackMismatches === 0,
    rowsWrittenPerScan: +(rowsWritten / scans).toFixed(1),
    byTableKb: Object.fromEntries(
      Object.entries(byTable)
        .filter(([, v]) => v.data + v.index > 0)
        .map(([k, v]) => [k, { data: Math.round(v.data / 1e3), index: Math.round(v.index / 1e3) }]),
    ),
  };
}

const results = [];
for (const months of MONTHS) {
  for (const tier of Object.keys(TIERS)) {
    for (const usage of Object.keys(USAGE)) {
      for (const profile of Object.keys(PROFILES)) {
        results.push(simulate({ tier, usage, profile, months }));
      }
    }
  }
}

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ months: MONTHS, tiers: TIERS, usage: USAGE, results }, null, 2));
} else {
  console.log(
    "months tier       usage   profile    scans  kept  evals      MB  archMB    r2MB  past0055MB past0054MB rows/scan",
  );
  for (const r of results) {
    console.log(
      `${String(r.months).padStart(6)} ${r.tier.padEnd(11)} ${r.usage.padEnd(7)} ${r.profile.padEnd(9)} ${String(r.scansWritten).padStart(6)} ${String(r.scansRetained).padStart(5)} ${String(r.evaluations).padStart(6)} ${r.mb.toFixed(2).padStart(7)} ${r.archivedMb.toFixed(2).padStart(7)} ${r.r2Mb.toFixed(2).padStart(7)} ${r.rollback0055Mb.toFixed(2).padStart(10)} ${r.rollback0054Mb.toFixed(2).padStart(10)} ${String(r.rowsWrittenPerScan).padStart(9)}${r.rollbackRowsMatch ? "" : "  ROLLBACK MISMATCH"}`,
    );
  }
}
