#!/usr/bin/env node
// Manual IndexNow submission for CrawlPact (2026-10-03, /compare/ launch). Notifies participating
// engines (Bing and others — never Google, which does not use IndexNow) that specific canonical
// URLs were added or substantively changed. See docs/seo/SITEMAP_AND_INDEXABILITY_POLICY.md.
//
// Deliberately manual and explicit: you pass the exact URLs that changed, after the production
// deploy is verified. There is no automatic or scheduled resubmission — IndexNow asks for changed
// URLs only, and Cloudflare Crawler Hints keeps its own passive path. Submission never guarantees
// crawling or indexing.
//
// The key is public by design (IndexNow verifies ownership by fetching it from the host), lives at
// apps/web/public/<key>.txt and is served at https://crawlpact.com/<key>.txt.
//
// Usage:
//   node scripts/indexnow-submit.mjs https://crawlpact.com/compare/ https://crawlpact.com/compare/x/
//   node scripts/indexnow-submit.mjs --submit <urls...>      # actually send (default is a dry run)

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PUBLIC_DIR = path.join(REPO_ROOT, "apps/web/public");
const HOST = "crawlpact.com";
const ENDPOINT = "https://api.indexnow.org/indexnow";
const KEY_PATTERN = /^[a-zA-Z0-9-]{8,128}$/;

// Documented response codes — https://www.indexnow.org/documentation
const RESPONSE_MEANING = {
  200: "OK — URLs received",
  202: "Accepted — received, key validation pending",
  400: "Bad request — invalid format",
  403: "Forbidden — key not valid (file missing or content mismatch)",
  422: "Unprocessable — URLs do not belong to the host or do not match the key location",
  429: "Too many requests — potential spam; back off",
};

function findKey() {
  const candidates = readdirSync(PUBLIC_DIR).filter((file) => {
    if (!file.endsWith(".txt")) return false;
    const stem = file.slice(0, -4);
    return (
      KEY_PATTERN.test(stem) && readFileSync(path.join(PUBLIC_DIR, file), "utf8").trim() === stem
    );
  });
  if (candidates.length !== 1) {
    throw new Error(
      `Expected exactly one IndexNow key file in apps/web/public, found ${candidates.length}`,
    );
  }
  return candidates[0].slice(0, -4);
}

function validateUrls(urls) {
  if (urls.length === 0) throw new Error("Pass the canonical URLs that were added or changed.");
  if (urls.length > 10_000) throw new Error("IndexNow accepts at most 10,000 URLs per request.");
  for (const raw of urls) {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.hostname !== HOST) {
      throw new Error(`${raw}: only https://${HOST}/ URLs can be submitted with this key`);
    }
    if (url.search || url.hash)
      throw new Error(`${raw}: submit canonical URLs without query or fragment`);
    if (!url.pathname.endsWith("/"))
      throw new Error(`${raw}: canonical URLs end with a trailing slash`);
  }
  if (new Set(urls).size !== urls.length) throw new Error("Duplicate URLs in the list.");
}

async function main() {
  const args = process.argv.slice(2);
  const submit = args.includes("--submit");
  const urls = args.filter((arg) => !arg.startsWith("--"));
  validateUrls(urls);

  const key = findKey();
  const keyLocation = `https://${HOST}/${key}.txt`;

  // Pre-flight: every URL must be live and canonical, and the key file must be served verbatim.
  const keyResponse = await fetch(keyLocation, { redirect: "manual" });
  const servedKey = (await keyResponse.text()).trim();
  if (keyResponse.status !== 200 || servedKey !== key) {
    throw new Error(
      `${keyLocation} returned ${keyResponse.status} / "${servedKey.slice(0, 40)}" — deploy the key first`,
    );
  }
  for (const url of urls) {
    const response = await fetch(url, { redirect: "manual" });
    const html = await response.text();
    const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
    if (response.status !== 200 || canonical !== url) {
      throw new Error(
        `${url}: status ${response.status}, canonical ${canonical ?? "missing"} — not submitting`,
      );
    }
  }

  const payload = { host: HOST, key, keyLocation, urlList: urls };
  console.log(
    `IndexNow ${submit ? "submission" : "dry run"} — ${urls.length} URL(s), key file verified at ${keyLocation}`,
  );
  for (const url of urls) console.log(`  ${url}`);
  if (!submit) {
    console.log("Dry run only. Re-run with --submit to send.");
    return;
  }

  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
  });
  const meaning = RESPONSE_MEANING[response.status] ?? "Unexpected status";
  console.log(
    `${new Date().toISOString()} POST ${ENDPOINT} → HTTP ${response.status} (${meaning})`,
  );
  if (response.status !== 200 && response.status !== 202) process.exit(1);
}

main().catch((error) => {
  console.error(`indexnow-submit: ${error.message}`);
  process.exit(1);
});
