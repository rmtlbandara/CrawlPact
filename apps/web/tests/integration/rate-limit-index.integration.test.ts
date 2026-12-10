import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { createD1TestHarness } from "./d1-harness";
import { isRateLimited } from "../../src/lib/auth/rate-limit";

/**
 * Regression guard for the 2026-12-10 production incident: the shared rate-limit check scanned
 * the whole `security_events` rate-limit history on every request and exhausted the account's
 * daily D1 read limit. Migration 0049 adds a composite index for this lookup, and the query now
 * stops at `max` rows. These tests assert the plan uses that index (not a scan via the
 * low-selectivity event_type index) and that the counting semantics are unchanged.
 */
describe("rate-limit lookup is index-backed (real D1)", () => {
  let raw: D1Database;
  let db: Database;
  let dispose: () => Promise<void>;

  beforeAll(async () => {
    const harness = await createD1TestHarness();
    raw = harness.db;
    db = createDb(raw);
    dispose = harness.dispose;
  });

  afterAll(async () => {
    await dispose();
  });

  it("plans the scoped and unscoped lookups on idx_security_events_rate_limit", async () => {
    const base = ["rate_limit", "ip_hash_x", "2026-12-10T00:00:00.000Z"];
    for (const [sql, params] of [
      [
        "EXPLAIN QUERY PLAN SELECT id FROM security_events WHERE event_type = ? AND ip_hash = ? AND created_at >= ? AND target = ? LIMIT 5",
        [...base, "scope_x"],
      ],
      [
        "EXPLAIN QUERY PLAN SELECT id FROM security_events WHERE event_type = ? AND ip_hash = ? AND created_at >= ? LIMIT 5",
        base,
      ],
    ] as const) {
      const plan = await raw
        .prepare(sql)
        .bind(...params)
        .all<{ detail: string }>();
      const details = plan.results.map((r) => r.detail).join(" | ");
      expect(details, details).toContain("idx_security_events_rate_limit");
      expect(details, details).not.toMatch(/SCAN security_events/);
    }
  });

  it("still counts only this caller, this scope and this window, and blocks at exactly max", async () => {
    const now = Date.now();
    const at = (msAgo: number) => new Date(now - msAgo).toISOString();
    const rows = [
      // Caller A, scope s1, inside the window: 3 events.
      ...[1_000, 2_000, 3_000].map((ms) => ({ ipHash: "A", target: "s1", createdAt: at(ms) })),
      // Caller A, scope s1, outside the window.
      { ipHash: "A", target: "s1", createdAt: at(2 * 60 * 60 * 1000) },
      // Caller A, another scope, and caller B: never counted for A/s1.
      { ipHash: "A", target: "s2", createdAt: at(1_000) },
      { ipHash: "B", target: "s1", createdAt: at(1_000) },
    ];
    await db
      .insert(schema.securityEvents)
      .values(rows.map((r) => ({ eventType: "rate_limit" as const, ...r })));

    const window = { windowMs: 60 * 60 * 1000, scope: "s1" };
    expect(await isRateLimited(db, "rate_limit", "A", { ...window, max: 3 })).toBe(true);
    expect(await isRateLimited(db, "rate_limit", "A", { ...window, max: 4 })).toBe(false);
    expect(await isRateLimited(db, "rate_limit", "B", { ...window, max: 2 })).toBe(false);
    // Unscoped counts every scope for the caller inside the window (3 + 1).
    expect(await isRateLimited(db, "rate_limit", "A", { windowMs: 60 * 60 * 1000, max: 4 })).toBe(
      true,
    );
    expect(
      await isRateLimited(db, "rate_limit", "A", {
        windowMs: 60 * 60 * 1000,
        max: 4,
        excludeScopes: ["s2"],
      }),
    ).toBe(false);
  });
});
