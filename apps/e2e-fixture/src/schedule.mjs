// Decides which robots.txt variant the e2e fixture (e2e-fixture.crawlpact.com) serves at a given
// instant, from the reviewed schedule in apps/e2e-fixture/robots-schedule.json. Pure functions, no
// network, no Node or Worker APIs. The fixture Worker (src/worker.ts) bundles this module and the
// schedule and calls it on every robots.txt request with the request time, so switching and
// restoring need no deploy at all. scripts/ re-exports it for the deploy-time and monitoring checks.
//
// Fail-safe rule: anything wrong with the schedule (unknown variant, bad dates, overlapping or
// over-long windows, missing hash) or the clock resolves to "standard", never to a test variant.

export const FAILSAFE_VARIANT = "standard";
export const MAX_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
/** A manual override (deploy-e2e-fixture.yml) lasts at most this long, then expires by itself. */
export const MAX_OVERRIDE_MS = 4 * 60 * 60 * 1000;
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
  const t = now instanceof Date ? now.getTime() : Number.NaN;
  if (!Number.isFinite(t)) {
    return {
      variant: FAILSAFE_VARIANT,
      sha256: standardHash,
      reason: "invalid clock: failing safe to standard",
      problems: ["the current time is not a valid date"],
    };
  }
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

/**
 * A manual override set by the guarded deploy workflow: a variant plus the [from, until) interval
 * it was approved for, as deploy-time Worker vars. It applies only while that interval is current,
 * lasts at most MAX_OVERRIDE_MS, and never beats an active schedule window (the caller checks
 * that), so it cannot outlive its approval or defeat a scheduled test or its restoration.
 *
 * @param {{ variant?: string, from?: string, until?: string }} override
 * @param {number} nowMs
 * @param {readonly string[]} allowed variants that may be served
 * @returns {string | null} the override variant, or null when it does not apply
 */
export function activeOverride(override, nowMs, allowed) {
  const { variant, from, until } = override ?? {};
  if (!variant || variant === FAILSAFE_VARIANT || !allowed.includes(variant)) return null;
  const start = Date.parse(from ?? "");
  const end = Date.parse(until ?? "");
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(nowMs)) return null;
  if (end <= start || end - start > MAX_OVERRIDE_MS) return null;
  return start <= nowMs && nowMs < end ? variant : null;
}
