import { defineConfig } from "vitest/config";

// Two logical projects, selectable via `vitest run --project <name>`:
// - "unit": fast, no I/O, no network — packages/* and apps/web pure logic.
// - "integration": exercises Cloudflare bindings (D1 via Miniflare), no
//   production credentials required (see docs/testing/TEST_STRATEGY.md).
export default defineConfig({
  test: {
    reporters: process.env.CI ? ["dot", "github-actions"] : ["default"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      exclude: ["**/*.config.*", "**/dist/**", "**/*.d.ts", "**/tests/**"],
    },
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          include: [
            "packages/*/src/**/*.test.ts",
            "apps/web/src/**/*.test.ts",
            "scripts/**/*.test.mjs",
          ],
          exclude: ["**/*.integration.test.ts", "**/node_modules/**"],
        },
      },
      {
        test: {
          name: "integration",
          environment: "node",
          // `createD1TestHarness()` (Miniflare + every migration) runs in each file's beforeAll. It
          // takes ~2 s on an idle developer machine, but the default 10 s hook limit was exceeded
          // on CI runners under contention (2026-09-22: 40-46 of 58 files failed with "Hook timed
          // out" and no assertion ever ran, on code that had passed the same job twice). This bounds
          // *setup and teardown only* — it asserts nothing about behavior and does not touch
          // `testTimeout`, retries or any assertion, so it cannot hide a product regression; a
          // genuinely hung harness still fails, after 60 s. See
          // docs/baseline/2026-09-17-search-authority-phase2/CI_RELIABILITY_INVESTIGATION.md.
          hookTimeout: 60_000,
          // Every integration file starts its own Miniflare (workerd) instance, which is itself
          // multi-threaded, so one worker per core oversubscribes the CPU. Measured on
          // 2026-12-08 on an 8-core machine with two concurrent builds as background load:
          // - default workers: 48 tests failed "Test timed out in 5000ms" across 21 files,
          //   in 414 s;
          // - 50% workers: 515/515 passed in 177 s.
          // At default workers with no extra load the run passes, but test bodies are 3× slower.
          // The cause was the reported notifications-flow 5 s timeout, a test that takes 400 ms
          // on its own. This bounds concurrency deterministically. It does not change testTimeout,
          // retries, or which tests run. See docs/testing/TEST_STRATEGY.md and
          // docs/baseline/2026-12-08-policy-workflows/CLOSURE_EXECUTION_LEDGER.md (R2).
          maxWorkers: "50%",
          include: [
            "packages/*/src/**/*.integration.test.ts",
            "apps/web/tests/integration/**/*.test.ts",
          ],
          exclude: ["**/node_modules/**"],
        },
      },
      {
        // Phase 12: `pnpm test:security` — an explicit, curated allowlist
        // (not a glob by naming convention) so this project stays a
        // deliberate, reviewed set of security-relevant regression tests
        // rather than silently growing/shrinking with unrelated file
        // renames. Overlaps with "unit"/"integration" by design (same test
        // files, different, faster-to-run selection) — see
        // docs/security/SECURITY_TEST_SUITE.md for what's covered and why
        // each file is included.
        test: {
          name: "security",
          environment: "node",
          // Same D1 harness and the same oversubscription limit as the integration project; see the
          // notes there.
          hookTimeout: 60_000,
          maxWorkers: "50%",
          include: [
            "apps/web/src/lib/security-headers.test.ts",
            "apps/web/src/pages/.well-known/security.txt.test.ts",
            "packages/scanner/src/safe-fetch.test.ts",
            "apps/web/tests/integration/csrf.integration.test.ts",
            "apps/web/tests/integration/audit-abuse-prevention.integration.test.ts",
            "apps/web/tests/integration/target-abuse-monitoring.integration.test.ts",
            "apps/web/tests/integration/admin-security.integration.test.ts",
            "apps/web/tests/integration/atom-feed-hardening.integration.test.ts",
          ],
          exclude: ["**/node_modules/**"],
        },
      },
    ],
  },
});
