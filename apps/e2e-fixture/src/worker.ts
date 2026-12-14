/**
 * A deliberately tiny, static scan target — see wrangler.jsonc's comment
 * for why this exists. Fixed content only, no bindings, nothing CrawlPact's
 * own product code ever references.
 *
 * The robots.txt served is one of a fixed set of version-controlled
 * variants, chosen by the `ROBOTS_VARIANT` var at deploy time (the guarded
 * `deploy-e2e-fixture.yml` workflow). There is no runtime switch: changing
 * the variant is a new deploy, so nothing on the public internet can change
 * this file. `standard` is the long-standing content; the other variants exist
 * only for a time-boxed production acceptance test of Policy Baseline &
 * Verify (website-regression outcome) and are always restored to `standard`.
 */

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

export const ROBOTS_VARIANTS = {
  standard: ROBOTS_TXT,
  "baseline-regression": ROBOTS_TXT_BASELINE_REGRESSION,
} as const;

export type RobotsVariant = keyof typeof ROBOTS_VARIANTS;

/** Unknown or missing values fail safe to the long-standing content. */
export function resolveRobotsVariant(value: string | undefined): RobotsVariant {
  return value !== undefined && Object.hasOwn(ROBOTS_VARIANTS, value)
    ? (value as RobotsVariant)
    : "standard";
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

type Env = { ROBOTS_VARIANT?: string };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === "/robots.txt") {
      const variant = resolveRobotsVariant(env.ROBOTS_VARIANT);
      return new Response(ROBOTS_VARIANTS[variant], {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Fixture-Robots-Variant": variant,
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
