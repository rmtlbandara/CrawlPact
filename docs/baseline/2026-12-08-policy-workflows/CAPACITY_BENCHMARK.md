# Policy workflows — capacity benchmark (2026-12-08)

Measured locally (Node 22, Apple Silicon, single run, `vitest` unit project) on the engine code
in this release. Workers CPU time is of the same order (same V8); these are upper-bound
inputs, not typical ones (a typical robots.txt has < 100 rules).

| Workload (worst case the input bounds allow)                                    | Time   |
| ------------------------------------------------------------------------------- | ------ |
| Scenario: 2,000-rule `*` group × 50 tokens × 50 paths (both policies)           | 95 ms  |
| Scenario: 50 distinct groups × 40 rules × 50 tokens × 50 paths                  | 62 ms  |
| Scenario: 2,000 vs 2,000 changed lines (bounded LCS diff)                       | 127 ms |
| Fix Pack: 2,000-rule `*` group, registry crawlers, rule-boundary coverage paths | 236 ms |
| Fix Pack: 50 distinct groups, 50 paths, `block_known_ai_crawlers`               | 267 ms |
| Baseline expectations: 50 tokens × 50 paths                                     | 25 ms  |

Before memoising cell evaluation per (policy, applicable group set, path), the first row took
2,326 ms; every token that falls through to the same group now shares one evaluation per path.

Bounds enforced before any work: policy ≤ 512,000 UTF-8 bytes, header ≤ 8,192 bytes, ≤ 50
paths (plan limit), ≤ 50 named input tokens, ≤ 160 coverage paths, diff ≤ 4,000,000 cells (else
a plain removed/added listing). D1 writes per request: ≤ 4 (usage reserve, finalize, optional
save, analytics). No fetches.

Regression guard: `scenario.test.ts` "stays within a CPU budget for 50 paths × 24+ tokens on a
large policy" (asserts < 5 s so it stays reliable under parallel CI load; measured 92 ms).
