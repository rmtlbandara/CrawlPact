// Decides which robots.txt variant the e2e fixture (e2e-fixture.crawlpact.com) must serve right
// now, from the reviewed schedule in apps/e2e-fixture/robots-schedule.json. Pure functions, no
// network: scripts/e2e-fixture-reconcile.mjs does the fetching, and the hourly workflow
// .github/workflows/reconcile-e2e-fixture.yml does the deploying.
//
// Fail-safe rule: anything wrong with the schedule (unknown variant, bad dates, overlapping or
// over-long windows, missing hash) resolves to "standard", never to a test variant.

export const FAILSAFE_VARIANT = "standard";
export const MAX_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const SHA256_HEX = /^[0-9a-f]{64}$/;

/**
 * @param {unknown} schedule parsed robots-schedule.json
 * @returns {string[]} every problem found; empty when the schedule is valid
 */
export function validateSchedule(schedule) {
  const problems = [];
  if (!schedule || typeof schedule !== "object") return ["schedule is not an object"];
  const { default: fallback, variantSha256, windows } = /** @type {any} */ (schedule);
  if (fallback !== FAILSAFE_VARIANT) problems.push(`default must be "${FAILSAFE_VARIANT}"`);
  if (!variantSha256 || typeof variantSha256 !== "object") {
    problems.push("variantSha256 is missing");
    return problems;
  }
  for (const [variant, hash] of Object.entries(variantSha256)) {
    if (typeof hash !== "string" || !SHA256_HEX.test(hash))
      problems.push(`variantSha256.${variant} is not a SHA-256 hex digest`);
  }
  if (!Object.hasOwn(variantSha256, FAILSAFE_VARIANT))
    problems.push(`variantSha256 has no "${FAILSAFE_VARIANT}" entry`);
  if (!Array.isArray(windows)) {
    problems.push("windows is not an array");
    return problems;
  }
  const parsed = [];
  windows.forEach((w, i) => {
    const from = Date.parse(w?.from);
    const to = Date.parse(w?.to);
    if (!Number.isFinite(from) || !Number.isFinite(to)) {
      problems.push(`windows[${i}] has an invalid from/to date`);
      return;
    }
    if (to <= from) problems.push(`windows[${i}] ends before it starts`);
    if (to - from > MAX_WINDOW_MS) problems.push(`windows[${i}] is longer than 14 days`);
    if (typeof w.variant !== "string" || !Object.hasOwn(variantSha256, w.variant))
      problems.push(`windows[${i}] uses unknown variant "${w?.variant}"`);
    if (w.variant === FAILSAFE_VARIANT)
      problems.push(`windows[${i}] schedules "${FAILSAFE_VARIANT}", which is already the default`);
    if (typeof w.purpose !== "string" || w.purpose.trim().length < 10)
      problems.push(`windows[${i}] needs a purpose`);
    parsed.push({ i, from, to });
  });
  parsed.sort((a, b) => a.from - b.from);
  for (let k = 1; k < parsed.length; k++) {
    if (parsed[k].from < parsed[k - 1].to)
      problems.push(`windows[${parsed[k - 1].i}] and windows[${parsed[k].i}] overlap`);
  }
  return problems;
}

/**
 * @param {unknown} schedule parsed robots-schedule.json
 * @param {Date} now
 * @returns {{ variant: string, sha256: string | null, reason: string, problems: string[] }}
 */
export function desiredVariant(schedule, now) {
  const problems = validateSchedule(schedule);
  const hashes = /** @type {any} */ (schedule)?.variantSha256 ?? {};
  const standardHash =
    typeof hashes[FAILSAFE_VARIANT] === "string" && SHA256_HEX.test(hashes[FAILSAFE_VARIANT])
      ? hashes[FAILSAFE_VARIANT]
      : null;
  if (problems.length > 0) {
    return {
      variant: FAILSAFE_VARIANT,
      sha256: standardHash,
      reason: "invalid schedule: failing safe to standard",
      problems,
    };
  }
  const t = now.getTime();
  const active = /** @type {any} */ (schedule).windows.find(
    (w) => Date.parse(w.from) <= t && t < Date.parse(w.to),
  );
  if (!active)
    return {
      variant: FAILSAFE_VARIANT,
      sha256: standardHash,
      reason: "no active window",
      problems,
    };
  return {
    variant: active.variant,
    sha256: hashes[active.variant],
    reason: `window ${active.from} → ${active.to}: ${active.purpose}`,
    problems,
  };
}

/**
 * @param {{ variant: string, sha256: string | null }} desired
 * @param {{ header: string | null, sha256: string | null }} served
 * @returns {boolean} true when the fixture must be (re)deployed
 */
export function needsDeploy(desired, served) {
  return served.header !== desired.variant || !desired.sha256 || served.sha256 !== desired.sha256;
}
