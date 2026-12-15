#!/usr/bin/env node
// Read-only check that e2e-fixture.crawlpact.com serves the robots.txt the reviewed schedule
// (apps/e2e-fixture/robots-schedule.json) requires right now. It never deploys anything.
//
//   node scripts/e2e-fixture-check.mjs                     # check now; exit 1 on a mismatch
//   EXPECT_OVERRIDE=ruleset-fallback node scripts/e2e-fixture-check.mjs   # right after a
//                                                          # bounded manual override deploy
//   CHECK_NOW=2026-12-22T00:00:00Z node scripts/e2e-fixture-check.mjs     # what the schedule
//                                                          # says at another time (no fetch)
//   ALLOW_ACTIVE_OVERRIDE=1 node scripts/e2e-fixture-check.mjs   # also accept any allowlisted
//                                                          # override the Worker reports active
//
// Used by deploy-e2e-fixture.yml (after every deploy), the read-only monitor
// check-e2e-fixture.yml, and the dated evidence tasks. Within BOUNDARY_TOLERANCE_MS of a
// window edge either side is accepted, because the check and the request are not the same instant.
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { desiredVariant } from "./lib/e2e-fixture-schedule.mjs";

const SCHEDULE = new URL("../apps/e2e-fixture/robots-schedule.json", import.meta.url);
const ROBOTS_URL = process.env.FIXTURE_ROBOTS_URL ?? "https://e2e-fixture.crawlpact.com/robots.txt";
const BOUNDARY_TOLERANCE_MS = 2 * 60 * 1000;
const ATTEMPTS = Number(process.env.CHECK_ATTEMPTS ?? 6);

const schedule = JSON.parse(readFileSync(SCHEDULE, "utf8"));
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

function expectedAt(now) {
  const override = process.env.EXPECT_OVERRIDE;
  const scheduled = desiredVariant(schedule, now);
  // An override never beats an active window (src/worker.ts selectRobotsVariant).
  if (override && override !== "none" && scheduled.variant === "standard") {
    return [
      { variant: override, sha256: schedule.variantSha256[override] ?? null, source: "override" },
    ];
  }
  const options = [
    { ...scheduled, source: scheduled.variant === "standard" ? "default" : "schedule" },
  ];
  // The Worker itself bounds an override to MAX_OVERRIDE_MS and ignores it inside a window.
  if (process.env.ALLOW_ACTIVE_OVERRIDE === "1" && scheduled.variant === "standard") {
    for (const [variant, hash] of Object.entries(schedule.variantSha256)) {
      if (variant !== "standard") options.push({ variant, sha256: hash, source: "override" });
    }
  }
  for (const shift of [-BOUNDARY_TOLERANCE_MS, BOUNDARY_TOLERANCE_MS]) {
    const near = desiredVariant(schedule, new Date(now.getTime() + shift));
    if (near.variant !== scheduled.variant)
      options.push({ ...near, source: near.variant === "standard" ? "default" : "schedule" });
  }
  return options;
}

async function served() {
  const res = await fetch(ROBOTS_URL, { headers: { "Cache-Control": "no-cache" } });
  const body = await res.text();
  const head = await fetch(ROBOTS_URL, { method: "HEAD" });
  return {
    status: res.status,
    variant: res.headers.get("x-fixture-robots-variant"),
    source: res.headers.get("x-fixture-robots-source"),
    cacheControl: res.headers.get("cache-control"),
    sha256: res.ok ? sha256(body) : null,
    head: {
      status: head.status,
      variant: head.headers.get("x-fixture-robots-variant"),
      bodyBytes: (await head.arrayBuffer()).byteLength,
    },
  };
}

if (process.env.CHECK_NOW) {
  const now = new Date(process.env.CHECK_NOW);
  console.log(JSON.stringify({ at: now.toISOString(), expected: expectedAt(now) }, null, 2));
  process.exit(0);
}

let result = null;
for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
  const now = new Date();
  const expected = expectedAt(now);
  let current;
  try {
    current = await served();
  } catch (error) {
    current = { status: 0, error: String(error) };
  }
  const ok = expected.some(
    (e) =>
      current.status === 200 &&
      current.variant === e.variant &&
      current.sha256 === e.sha256 &&
      current.source === e.source &&
      current.cacheControl === "no-store" &&
      current.head?.status === 200 &&
      current.head.variant === current.variant,
  );
  result = { now: now.toISOString(), attempt, ok, expected, served: current };
  if (ok) break;
  console.log(`attempt ${attempt}: mismatch ${JSON.stringify(result)}`);
  if (attempt < ATTEMPTS) await new Promise((r) => setTimeout(r, 10_000));
}

const summary = {
  ...result,
  served: { ...result.served, sha256: result.served.sha256?.slice(0, 16) ?? null },
  expected: result.expected.map((e) => ({ ...e, sha256: e.sha256?.slice(0, 16) ?? null })),
};
console.log(JSON.stringify(summary, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### e2e fixture robots.txt\n\n\`\`\`json\n${JSON.stringify(summary, null, 2)}\n\`\`\`\n`,
  );
}
if (!result.ok) {
  console.log("::error::The e2e fixture does not serve the scheduled robots.txt.");
  process.exit(1);
}
