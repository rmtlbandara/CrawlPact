#!/usr/bin/env node
// Lighthouse lab-measurement gate, run against the real deployed preview
// Worker after every deploy (see .github/workflows/deploy-preview.yml).
// Lab measurements only — not a substitute for field Core Web Vitals
// (see docs/design/EVIDENCE_OBSERVATORY_REDESIGN_SPEC.md §12/§15).
//
// Usage: node scripts/lighthouse-check.mjs <base-url>
//
// Phase 11 (Stage 11G) hardening: runs each page RUNS_PER_PAGE times and
// gates on the *median*, not a single run. This is a direct response to a
// real finding from this phase's own manual measurement session
// (docs/performance/PHASE_11_PAGE_PERFORMANCE_RESULTS.md): a single
// Lighthouse run can look dramatically better or worse than reality purely
// from test-machine/network variance (one run scored a page 99, an
// adjacent run on the same unchanged page scored it 71) — gating CI on one
// run risks both false failures (blocking a good deploy on noise) and
// false passes (a real regression landing on a lucky run). The median
// across 3 runs is far more resistant to either failure mode. Every run's
// full report is written to LIGHTHOUSE_ARTIFACT_DIR (or a temp dir) as a
// JSON artifact the CI workflow uploads, so a failure — or a suspicious
// pass — can be inspected after the fact instead of only ever seeing the
// console.table summary.
//
// RISK-033 (2026-08-17): switched to `--throttling-method=devtools` (real
// network replay) instead of Lighthouse's default `simulate` mode (the
// Lantern model, which estimates timing from a simplified network/CPU
// simulation rather than actually replaying it). Root-caused a real,
// recurring false-positive: the homepage consistently scored 71-75/100
// with ~5.6-6.3s LCP under simulate mode, in both preview and production,
// while three independent real-network measurements (an out-of-band
// Playwright/CDP trace, and Lighthouse itself under devtools throttling,
// run 3x) all showed 99-100/100 and 700ms-1.6s LCP — genuinely fast.
// Simulate mode's Lantern model was badly misjudging this specific page's
// resource graph (11 script requests, driven by the hydrated homepage
// AuditForm island); real HTTP/2 multiplexing handles them fine. Switching
// to devtools throttling is slower (it waits out real delays instead of
// estimating them) but trades that for actually matching reality — and it
// surfaced a second, genuinely real issue simulate mode had been masking in
// the opposite direction: see AnalyticsConsent.tsx's `initialConsentState`
// fix, closed in the same pass.

import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const baseUrl = process.argv[2];
if (!baseUrl) {
  console.error("Usage: node scripts/lighthouse-check.mjs <base-url>");
  process.exit(2);
}

// Phase 21 (2026-09-08): found live — this is the only caller of this script
// (deploy-preview.yml), and Preview intentionally sends
// `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` on every response
// (Phase 20's preview search-isolation fix, docs/baseline/2026-09-07-phase20/
// PREVIEW_SEARCH_ISOLATION.md). Lighthouse's SEO category includes an
// "is-crawlable" audit that scores 0 whenever noindex is present — by
// design, since a real production page usually *wants* to be indexed. That
// single audit alone was capping every page's composite SEO score at 66
// (out of a required 90), on every page, every time — not a real quality
// regression, just Lighthouse correctly reporting that a deliberately
// non-indexable environment is non-indexable. This had never actually run to
// a real conclusion before: deploy-preview.yml's dispatch chain was broken
// (see that workflow's own comment) until Phase 20 fixed it, so this was the
// first time this step ever executed against a real noindex-tagged preview
// deploy. Detected at runtime (not hardcoded to "always skip on preview") so
// this script still fully gates SEO if ever pointed at a real indexable
// target in future.
const noindexResponse = await fetch(new URL("/", baseUrl));
const isIntentionallyNoindexed = /noindex/i.test(noindexResponse.headers.get("x-robots-tag") ?? "");
if (isIntentionallyNoindexed) {
  console.log(
    `${baseUrl} sends X-Robots-Tag: noindex — skipping the SEO score threshold (Lighthouse's ` +
      "is-crawlable audit always fails here by design; not a real regression).",
  );
}

// One representative page per distinct template archetype — matches the set this project's a11y
// suite already treats as representative. /for/agencies and /platforms/cloudflare added Phase 7
// (Vertical Landing Pages and Platform SEO Architecture) — the first SSR content-collection
// template and the first platform-guide template. /sample-report added Phase 11 (Stage 11G) — the
// one prerendered template archetype (the free-tool report preview) that had no representative
// page in this list before, despite being a primary conversion surface (SRS §30, Phase 4).
// /insights/ and one Insight added Insights Phase 1 (2026-09-30) — the hub (card grid with lazy
// thumbnails) and the article template (lead figure, tables, sources) are two new archetypes.
const PAGES = [
  "/",
  "/pricing/",
  "/sample-report/",
  "/crawlers/amazonbot/",
  "/for/agencies/",
  "/platforms/cloudflare/",
  "/insights/",
  "/insights/robots-txt-noindex-bing-site-scan-case-study/",
  // /compare/ (2026-10-03): the hub (wide capability matrix) and the comparison template.
  "/compare/",
  "/compare/cloudflare-ai-crawl-control/",
  // December 2026 policy-workflows release: the tools hub, the public Scenario Lab tool (the
  // heaviest new public page: a hydrated evaluator island), the monitoring landing page and the
  // changelog (long, frequently updated list template).
  "/tools/",
  "/tools/policy-scenario-lab/",
  "/monitoring/",
  "/changelog/",
  // December 2026 growth release: the video page, the readiness tool and the sample dashboard.
  "/demo/",
  "/tools/ai-search-readiness-checker/",
  "/sample-dashboard/",
];

const RUNS_PER_PAGE = 3;
// Mobile is the gate. Desktop is for comparison: LIGHTHOUSE_FORM_FACTOR=desktop.
const DESKTOP = process.env.LIGHTHOUSE_FORM_FACTOR === "desktop";
// A run that fails to *execute* (Chrome/DevTools crashed or disconnected — an infrastructure
// failure, not a measurement) is retried up to this many extra times. A run that executes and
// scores badly is never retried: real performance failures are preserved.
const INFRA_RETRIES = 2;

// Thresholds intentionally below this session's actual measured scores
// (94-99 performance, 100 accessibility, ~1.6-2.9s LCP against real
// production — see PHASE_11_PAGE_PERFORMANCE_RESULTS.md) to leave headroom
// for real network variance against the live preview Worker, while still
// catching a genuine regression.
const THRESHOLDS = {
  performance: 85,
  accessibility: 95,
  "best-practices": 85,
  seo: 90,
  lcpMs: 3000,
  cls: 0.1,
};

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function runLighthouseOnce(url) {
  const outDir = mkdtempSync(join(tmpdir(), "lighthouse-"));
  const outFile = join(outDir, "report.json");
  execFileSync(
    "npx",
    [
      "lighthouse",
      url,
      "--output=json",
      `--output-path=${outFile}`,
      "--chrome-flags=--headless=new --no-sandbox",
      "--only-categories=performance,accessibility,best-practices,seo",
      "--throttling-method=devtools",
      ...(DESKTOP ? ["--preset=desktop"] : []),
      "--quiet",
      // Marks this run's own RUM beacons as lab traffic, not real-visitor
      // data — Chrome applies extra headers to every network request in the
      // tab while Lighthouse is driving it (see lib/rum.ts's
      // RUM_SYNTHETIC_HEADER and migration 0041 for why this needs no
      // secret). This is NOT sufficient on its own: Lighthouse drops the
      // header (and its emulated user agent) at teardown, before the
      // page-hide beacons (every CLS, the final LCP) are flushed, so those
      // arrive header-less — `POST /api/rum` therefore also classifies an
      // automated-browser (`HeadlessChrome`) user agent as synthetic, and
      // migration 0042 corrected the 51 rows a Production run leaked before
      // that. Found necessary after this script's own runs against
      // Production contaminated rum_vitals — see
      // docs/baseline/2026-09-17-growth-control-plane-phase1/CRUX_AND_RUM_BASELINE.md
      // and docs/baseline/2026-09-17-search-authority-phase2/RUM_CLASSIFICATION_AND_RESULT_CAVEATS.md.
      `--extra-headers=${JSON.stringify({ "x-crawlpact-rum-sample-source": "synthetic" })}`,
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  const report = JSON.parse(readFileSync(outFile, "utf-8"));
  rmSync(outDir, { recursive: true, force: true });

  const consoleErrors = report.audits["errors-in-console"]?.details?.items?.length ?? 0;
  const finalUrl = report.finalDisplayedUrl ?? report.finalUrl ?? url;
  return {
    finalUrl,
    redirected: finalUrl !== url,
    consoleErrors,
    performance: Math.round(report.categories.performance.score * 100),
    accessibility: Math.round(report.categories.accessibility.score * 100),
    "best-practices": Math.round(report.categories["best-practices"].score * 100),
    seo: Math.round(report.categories.seo.score * 100),
    lcpMs: report.audits["largest-contentful-paint"]?.numericValue ?? null,
    cls: report.audits["cumulative-layout-shift"]?.numericValue ?? null,
  };
}

const artifactDir =
  process.env.LIGHTHOUSE_ARTIFACT_DIR ?? mkdtempSync(join(tmpdir(), "lh-artifact-"));
mkdirSync(artifactDir, { recursive: true });

let failed = false;
const rows = [];
const artifact = {
  baseUrl,
  formFactor: DESKTOP ? "desktop" : "mobile",
  runsPerPage: RUNS_PER_PAGE,
  thresholds: THRESHOLDS,
  pages: [],
};

for (const path of PAGES) {
  const url = new URL(path, baseUrl).toString();
  const runs = [];
  for (let i = 0; i < RUNS_PER_PAGE; i++) {
    let lastError = null;
    for (let attempt = 0; attempt <= INFRA_RETRIES; attempt++) {
      try {
        runs.push(runLighthouseOnce(url));
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        console.error(
          `Lighthouse failed to run against ${url} (run ${i + 1}, attempt ${attempt + 1}): ${err.message}`,
        );
      }
    }
    if (lastError) failed = true;
  }

  if (runs.length === 0) {
    artifact.pages.push({ path, runs: [], median: null });
    continue;
  }

  const medianResult = {
    performance: median(runs.map((r) => r.performance)),
    accessibility: median(runs.map((r) => r.accessibility)),
    "best-practices": median(runs.map((r) => r["best-practices"])),
    seo: median(runs.map((r) => r.seo)),
    lcpMs: median(runs.map((r) => r.lcpMs).filter((v) => v !== null)),
    cls: median(runs.map((r) => r.cls).filter((v) => v !== null)),
  };
  artifact.pages.push({ path, runs, median: medianResult });
  rows.push({
    path,
    runs: runs.length,
    ...medianResult,
    consoleErrors: Math.max(...runs.map((r) => r.consoleErrors)),
    redirected: runs.some((r) => r.redirected),
  });
  // Reported, not gated: an unexpected redirect or console error is surfaced in the table and
  // artifact for review (best-practices already scores console errors).
  if (runs.some((r) => r.redirected)) {
    console.warn(`NOTE ${path}: redirected to ${runs.find((r) => r.redirected).finalUrl}`);
  }

  for (const [key, threshold] of Object.entries({
    performance: THRESHOLDS.performance,
    accessibility: THRESHOLDS.accessibility,
    "best-practices": THRESHOLDS["best-practices"],
    ...(isIntentionallyNoindexed ? {} : { seo: THRESHOLDS.seo }),
  })) {
    if (medianResult[key] < threshold) {
      console.error(
        `FAIL ${path}: median ${key} score ${medianResult[key]} (of ${runs.length} runs) is below threshold ${threshold}`,
      );
      failed = true;
    }
  }
  if (medianResult.lcpMs !== null && medianResult.lcpMs > THRESHOLDS.lcpMs) {
    console.error(
      `FAIL ${path}: median LCP ${Math.round(medianResult.lcpMs)}ms (of ${runs.length} runs) exceeds threshold ${THRESHOLDS.lcpMs}ms`,
    );
    failed = true;
  }
  if (medianResult.cls !== null && medianResult.cls > THRESHOLDS.cls) {
    console.error(
      `FAIL ${path}: median CLS ${medianResult.cls} (of ${runs.length} runs) exceeds threshold ${THRESHOLDS.cls}`,
    );
    failed = true;
  }
}

console.table(rows);

const artifactPath = join(artifactDir, "lighthouse-results.json");
writeFileSync(artifactPath, JSON.stringify(artifact, null, 2));
console.log(`Full results (all runs, not just medians) written to ${artifactPath}`);

if (failed) {
  console.error("Lighthouse check failed — see FAIL lines above.");
  process.exit(1);
}
console.log("Lighthouse check passed for all pages (median of " + RUNS_PER_PAGE + " runs each).");
