#!/usr/bin/env node
// Hourly reconciler for the e2e fixture's robots.txt variant (see
// .github/workflows/reconcile-e2e-fixture.yml). Reads the reviewed schedule, fetches what the
// fixture serves, and writes `variant`, `sha256` and `deploy` to $GITHUB_OUTPUT. It never
// deploys anything itself.
//
//   node scripts/e2e-fixture-reconcile.mjs            # decide for the current time
//   RECONCILE_NOW=2026-12-22T00:00:00Z node scripts/e2e-fixture-reconcile.mjs   # dry-run a time
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { desiredVariant, needsDeploy } from "./lib/e2e-fixture-schedule.mjs";

const SCHEDULE = new URL("../apps/e2e-fixture/robots-schedule.json", import.meta.url);
const ROBOTS_URL = "https://e2e-fixture.crawlpact.com/robots.txt";

async function served() {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(ROBOTS_URL, { headers: { "Cache-Control": "no-cache" } });
      const body = await res.text();
      return {
        status: res.status,
        header: res.headers.get("x-fixture-robots-variant"),
        source: res.headers.get("x-fixture-robots-source"),
        sha256: res.ok ? createHash("sha256").update(body).digest("hex") : null,
      };
    } catch (error) {
      console.log(`fetch attempt ${attempt} failed: ${error}`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
  return { status: 0, header: null, sha256: null };
}

let schedule;
try {
  schedule = JSON.parse(readFileSync(SCHEDULE, "utf8"));
} catch (error) {
  schedule = null;
  console.log(`::warning::cannot read the schedule (${error}); failing safe to standard`);
}
const now = process.env.RECONCILE_NOW ? new Date(process.env.RECONCILE_NOW) : new Date();
const desired = desiredVariant(schedule, now);
for (const problem of desired.problems) console.log(`::warning::schedule: ${problem}`);
const current = await served();
// The Worker now applies the schedule itself at request time (src/worker.ts), so a mismatch means
// stale fixture code; a bounded manual override is left to expire on its own.
const deploy = current.source !== "override" && needsDeploy(desired, current);

console.log(
  JSON.stringify(
    {
      now: now.toISOString(),
      desired: desired.variant,
      desiredSha256: desired.sha256?.slice(0, 16) ?? null,
      reason: desired.reason,
      served: current.header,
      servedSource: current.source ?? null,
      servedSha256: current.sha256?.slice(0, 16) ?? null,
      servedStatus: current.status,
      deploy,
    },
    null,
    2,
  ),
);

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `variant=${desired.variant}\nsha256=${desired.sha256 ?? ""}\ndeploy=${deploy}\n`,
  );
}
