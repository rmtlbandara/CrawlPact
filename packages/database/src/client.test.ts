import { eq } from "drizzle-orm";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { describe, expect, it } from "vitest";
import { createDb } from "./client";
import * as schema from "./schema";

// A bound parameter must never reach an error message. Before this was patched
// (patches/drizzle-orm@0.45.2.patch), Drizzle's "Failed query: … params: …" message
// printed the raw `sessions.id` bearer token into production Workers Logs during the
// 2026-12-10 D1 read-limit incident (RISK-066). The message is also what is persisted
// in error columns such as `webhook_events.error`.
const SECRET = "tok_SHOULD_NEVER_APPEAR_IN_A_MESSAGE";

/** A D1 binding whose every statement fails the way D1 does when a query is rejected. */
function failingD1(): D1Database {
  const fail = () => Promise.reject(new Error("D1_ERROR: simulated failure"));
  const statement = {
    bind: () => statement,
    all: fail,
    raw: fail,
    run: fail,
    first: fail,
  };
  return { prepare: () => statement, batch: fail, exec: fail } as unknown as D1Database;
}

describe("Drizzle query errors", () => {
  it("never include bound parameter values in the message or stack", async () => {
    const db = createDb(failingD1());
    const error = await db
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.id, SECRET))
      .then(
        () => undefined,
        (e: unknown) => e,
      );

    expect(error).toBeInstanceOf(DrizzleQueryError);
    const queryError = error as DrizzleQueryError;
    expect(queryError.message).toContain("Failed query:");
    expect(queryError.message).toMatch(/params: \[\d+ redacted\]/);
    expect(queryError.message).not.toContain(SECRET);
    expect(String(queryError.stack)).not.toContain(SECRET);
    expect(JSON.stringify(queryError)).not.toContain(SECRET);
    expect(Object.keys(queryError)).not.toContain("params");
    // The underlying driver error stays available for diagnosis.
    expect((queryError.cause as Error).message).toBe("D1_ERROR: simulated failure");
  });
});
