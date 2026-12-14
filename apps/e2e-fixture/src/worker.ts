/**
 * A deliberately tiny, static scan target — see wrangler.jsonc's comment
 * for why this exists. Fixed content only, no bindings, nothing CrawlPact's
 * own product code ever references.
 *
 * The robots.txt served is one of a fixed set of version-controlled
 * variants. Which one is decided on every request from the request's UTC time
 * and the reviewed schedule bundled into this Worker
 * (../robots-schedule.json, logic in ./schedule.mjs): inside a scheduled
 * window its variant, otherwise `standard`. Switching and restoring therefore
 * need no deploy, cron, laptop or manual step; the schedule itself changes
 * only through a reviewed PR, which the guarded deploy-e2e-fixture.yml
 * workflow ships. Nothing in a request (query, header, cookie, method) can
 * change the choice, and no endpoint reads or writes configuration.
 *
 * A manual override (deploy-time vars from that workflow) is bounded: at most
 * MAX_OVERRIDE_MS long, ignored outside its approved interval, and ignored
 * while a schedule window is active, so it can neither outlive its approval
 * nor defeat a scheduled test or its restoration.
 *
 * `standard` is the long-standing content; the other variants exist only for
 * time-boxed production acceptance tests of Policy Baseline & Verify
 * (website-regression, ruleset-only and mixed outcomes).
 *
 * Workers freeze `Date.now()` during execution and advance it on I/O; at the
 * start of `fetch` it is the request's arrival time, which is what the
 * schedule is evaluated against.
 */
import ROBOTS_SCHEDULE from "../robots-schedule.json";
import { FAILSAFE_VARIANT, activeOverride, desiredVariant } from "./schedule.mjs";

const ROBOTS_TXT = `User-agent: *
Allow: /

User-agent: GPTBot
Disallow: /

User-agent: CCBot
Disallow: /

User-agent: Google-Extended
Allow: /
`;

/**
 * The `standard` policy with the GPTBot group removed: GPTBot falls back to
 * `User-agent: *` and becomes allowed. A baseline approved against
 * `standard` therefore sees a website regression on every GPTBot check.
 */
const ROBOTS_TXT_BASELINE_REGRESSION = `User-agent: *
Allow: /

User-agent: CCBot
Disallow: /

User-agent: Google-Extended
Allow: /
`;

/**
 * `standard` plus a Googlebot group and no Applebot group. Apple documents
 * that Applebot follows Googlebot instructions when robots.txt does not
 * mention Applebot (https://support.apple.com/en-us/119829). A ruleset that
 * models that fallback evaluates Applebot as blocked here; one that does not
 * falls back to `User-agent: *` (allowed). Nothing in the website changes
 * between those two readings, so a baseline approved under the older ruleset
 * sees a ruleset-only change once the newer ruleset is active.
 */
const ROBOTS_TXT_RULESET_FALLBACK = `${ROBOTS_TXT}
User-agent: Googlebot
Disallow: /
`;

/**
 * `ruleset-fallback` with the GPTBot group removed: a website change (GPTBot
 * becomes allowed) on top of the ruleset-only Applebot difference, i.e. a
 * mixed change for a baseline approved against `ruleset-fallback`.
 */
const ROBOTS_TXT_RULESET_FALLBACK_REGRESSION = `${ROBOTS_TXT_BASELINE_REGRESSION}
User-agent: Googlebot
Disallow: /
`;

export const ROBOTS_VARIANTS = {
  standard: ROBOTS_TXT,
  "baseline-regression": ROBOTS_TXT_BASELINE_REGRESSION,
  "ruleset-fallback": ROBOTS_TXT_RULESET_FALLBACK,
  "ruleset-fallback-regression": ROBOTS_TXT_RULESET_FALLBACK_REGRESSION,
} as const;

export type RobotsVariant = keyof typeof ROBOTS_VARIANTS;

/** Unknown or missing values fail safe to the long-standing content. */
export function resolveRobotsVariant(value: string | undefined): RobotsVariant {
  return value !== undefined && Object.hasOwn(ROBOTS_VARIANTS, value)
    ? (value as RobotsVariant)
    : "standard";
}

/** Why a variant is served, sent as `X-Fixture-Robots-Source`. */
export type RobotsSource = "schedule" | "default" | "override" | "failsafe";

type Env = {
  ROBOTS_OVERRIDE_VARIANT?: string;
  ROBOTS_OVERRIDE_FROM?: string;
  ROBOTS_OVERRIDE_UNTIL?: string;
};

/**
 * The variant to serve at `nowMs`. Pure and deterministic, so tests inject
 * the time; the Worker passes the request time.
 */
export function selectRobotsVariant(
  nowMs: number,
  env: Env = {},
  schedule: unknown = ROBOTS_SCHEDULE,
): { variant: RobotsVariant; source: RobotsSource } {
  const desired = desiredVariant(schedule, new Date(nowMs));
  if (desired.problems.length > 0) return { variant: "standard", source: "failsafe" };
  if (desired.variant !== FAILSAFE_VARIANT) {
    const variant = resolveRobotsVariant(desired.variant);
    // A scheduled variant this build does not serve fails safe too.
    return variant === desired.variant
      ? { variant, source: "schedule" }
      : { variant: "standard", source: "failsafe" };
  }
  const override = activeOverride(
    {
      variant: env.ROBOTS_OVERRIDE_VARIANT,
      from: env.ROBOTS_OVERRIDE_FROM,
      until: env.ROBOTS_OVERRIDE_UNTIL,
    },
    nowMs,
    Object.keys(ROBOTS_VARIANTS),
  );
  return override
    ? { variant: resolveRobotsVariant(override), source: "override" }
    : { variant: "standard", source: "default" };
}

const LLMS_TXT = `# CrawlPact E2E Fixture

> A minimal, version-controlled test fixture site used by CrawlPact's own
> end-to-end test suite. Not a real product, service, or customer.

This origin exists solely so CrawlPact's automated tests have a stable,
real HTTP target to scan — content is intentionally minimal and only
changes alongside the test suite that depends on it.
`;

const HOMEPAGE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>CrawlPact e2e fixture</title>
    <meta name="robots" content="noindex, nofollow" />
  </head>
  <body>
    <h1>CrawlPact e2e fixture</h1>
    <p>
      This is a minimal, version-controlled test fixture used by CrawlPact's own automated test
      suite. It is not a real product, service, or customer site.
    </p>
  </body>
</html>
`;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === "/robots.txt") {
      const { variant, source } = selectRobotsVariant(Date.now(), env);
      // no-store: a scheduled variant must never be served from a cache after
      // its window ends.
      return new Response(request.method === "HEAD" ? null : ROBOTS_VARIANTS[variant], {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Fixture-Robots-Variant": variant,
          "X-Fixture-Robots-Source": source,
        },
      });
    }
    if (pathname === "/llms.txt") {
      return new Response(LLMS_TXT, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    if (pathname === "/") {
      return new Response(HOMEPAGE_HTML, {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
