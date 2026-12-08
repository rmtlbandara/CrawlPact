import { describe, expect, it } from "vitest";
import { paddleErrorCode } from "./paddle-api";

describe("paddleErrorCode", () => {
  it("extracts the documented error code from Paddle's error envelope", () => {
    const body = JSON.stringify({
      error: {
        type: "request_error",
        code: "forbidden",
        detail: "You aren't permitted to perform this request.",
      },
      meta: { request_id: "00000000-0000-0000-0000-000000000000" },
    });
    expect(paddleErrorCode(body)).toBe("forbidden");
  });

  it("returns null for a non-JSON body, a missing code, or an unexpected code shape", () => {
    expect(paddleErrorCode("")).toBeNull();
    expect(paddleErrorCode("<html>Bad gateway</html>")).toBeNull();
    expect(paddleErrorCode(JSON.stringify({ error: {} }))).toBeNull();
    expect(paddleErrorCode(JSON.stringify({ error: { code: "Has Spaces & <tags>" } }))).toBeNull();
    expect(paddleErrorCode(JSON.stringify({ error: { code: 403 } }))).toBeNull();
  });
});
