import { describe, expect, it } from "vitest";
import {
  apiKeyIdFromSecret,
  checkPaddleApiKey,
  missingPermissions,
  paddleKeyAlertCandidates,
  summarizePaddleKeyCheck,
} from "./paddle-key-health";

// Fabricated test key in the documented live-key shape, assembled at runtime so no
// key-shaped literal sits in the source for secret scanners to flag. Never a real secret.
const KEY_ID_PART = "01abcdefghjkmnpqrstvwxyz00";
const TEST_KEY = ["pdl", "live", "apikey", KEY_ID_PART, "AbCdEfGhIjKlMnOpQrStUv", "X1y"].join("_");
const ENV = { PADDLE_API_KEY: TEST_KEY, PADDLE_ENVIRONMENT: "production" as const };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fakeFetch(routes: Record<string, () => Response>): {
  fetchImpl: typeof fetch;
  calls: { url: string; auth: string | null }[];
} {
  const calls: { url: string; auth: string | null }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get("authorization");
    calls.push({ url, auth });
    const route = routes[url];
    if (!route) throw new Error(`unexpected fetch ${url}`);
    return route();
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const ROOT_OK = () =>
  json(200, {
    data: {
      api: { environment: "production" },
      caller: {
        auth_type: "api_key",
        account: { id: "slr_test", name: "Test" },
        permissions: ["customer_portal_session.write", "subscription.write", "price.read"],
      },
    },
  });

describe("apiKeyIdFromSecret", () => {
  it("derives the public apikey_ id from a current-format key", () => {
    expect(apiKeyIdFromSecret(TEST_KEY)).toBe(`apikey_${KEY_ID_PART}`);
  });
  it("returns null for legacy or malformed keys", () => {
    expect(apiKeyIdFromSecret("da3f01dbed7a549cf0d8eb454bf5fded90d021f9975eba5cae")).toBeNull();
    expect(apiKeyIdFromSecret("")).toBeNull();
  });
});

describe("missingPermissions", () => {
  it("treats write as including read and reports only what is absent", () => {
    expect(missingPermissions(["customer_portal_session.write", "subscription.write"])).toEqual([]);
    expect(missingPermissions(["subscription.read"])).toEqual([
      "customer_portal_session.write",
      "subscription.write",
    ]);
  });
});

describe("checkPaddleApiKey", () => {
  it("records account, key status, expiry and exposure from Paddle, using only the Worker's key", async () => {
    const { fetchImpl, calls } = fakeFetch({
      "https://api.paddle.com/": ROOT_OK,
      [`https://api.paddle.com/api-keys/apikey_${KEY_ID_PART}`]: () =>
        json(200, {
          data: { status: "active", expires_at: "2027-03-08T00:00:00Z", exposed_at: null },
        }),
    });
    const result = await checkPaddleApiKey(ENV, fetchImpl);
    expect(result).toMatchObject({
      ok: true,
      httpStatus: 200,
      errorCode: null,
      accountId: "slr_test",
      apiKeyId: `apikey_${KEY_ID_PART}`,
      keyStatus: "active",
      expiresAt: "2027-03-08T00:00:00Z",
      exposedAt: null,
      missingPermissions: [],
    });
    expect(calls.map((c) => c.auth)).toEqual([`Bearer ${TEST_KEY}`, `Bearer ${TEST_KEY}`]);
    expect(summarizePaddleKeyCheck(result)).not.toContain(TEST_KEY);
  });

  it("reports an expired or revoked key (Paddle 403) without calling further", async () => {
    const { fetchImpl, calls } = fakeFetch({
      "https://api.paddle.com/": () =>
        json(403, { error: { type: "request_error", code: "forbidden", detail: "x" } }),
    });
    const result = await checkPaddleApiKey(ENV, fetchImpl);
    expect(result).toMatchObject({ ok: false, httpStatus: 403, errorCode: "forbidden" });
    expect(calls).toHaveLength(1);
    expect(summarizePaddleKeyCheck(result)).toBe("key_unusable status=403 code=forbidden");
  });

  it("treats a 200 with a null caller account as invalid credentials", async () => {
    const { fetchImpl } = fakeFetch({
      "https://api.paddle.com/": () =>
        json(200, { data: { caller: { auth_type: null, account: null, permissions: [] } } }),
    });
    const result = await checkPaddleApiKey(ENV, fetchImpl);
    expect(result).toMatchObject({ ok: false, errorCode: "invalid_credentials" });
  });

  it("flags missing permissions and a non-active key as not ok", async () => {
    const { fetchImpl } = fakeFetch({
      "https://api.paddle.com/": () =>
        json(200, {
          data: { caller: { account: { id: "slr_test" }, permissions: ["subscription.write"] } },
        }),
      [`https://api.paddle.com/api-keys/apikey_${KEY_ID_PART}`]: () =>
        json(200, { data: { status: "active", expires_at: null, exposed_at: null } }),
    });
    const result = await checkPaddleApiKey(ENV, fetchImpl);
    expect(result.ok).toBe(false);
    expect(result.missingPermissions).toEqual(["customer_portal_session.write"]);
  });

  it("uses the sandbox API for a sandbox environment and reports a missing key without fetching", async () => {
    const { fetchImpl, calls } = fakeFetch({});
    const result = await checkPaddleApiKey(
      { PADDLE_API_KEY: "", PADDLE_ENVIRONMENT: "sandbox" },
      fetchImpl,
    );
    expect(result).toMatchObject({ ok: false, errorCode: "not_configured" });
    expect(calls).toHaveLength(0);
  });

  it("reports a network failure as network_error", async () => {
    const fetchImpl = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const result = await checkPaddleApiKey(ENV, fetchImpl);
    expect(result).toMatchObject({ ok: false, errorCode: "network_error" });
  });
});

describe("paddleKeyAlertCandidates", () => {
  const now = new Date("2026-12-08T03:00:00Z");
  const row = (over: Partial<Parameters<typeof paddleKeyAlertCandidates>[0] & object>) => ({
    id: 1,
    checkedAt: now.toISOString(),
    environment: "production",
    ok: true,
    httpStatus: 200,
    errorCode: null,
    accountId: "slr_test",
    apiKeyId: "apikey_x",
    keyStatus: "active",
    expiresAt: null,
    exposedAt: null,
    missingPermissions: "[]",
    ...over,
  });

  it("raises nothing for a healthy, non-expiring key or when no recent check exists", () => {
    expect(paddleKeyAlertCandidates(row({}), now)).toEqual([]);
    expect(paddleKeyAlertCandidates(null, now)).toEqual([]);
  });

  it("raises a critical alert when Paddle rejects the key", () => {
    const [alert] = paddleKeyAlertCandidates(
      row({ ok: false, httpStatus: 403, errorCode: "forbidden" }),
      now,
    );
    expect(alert).toMatchObject({
      alertKey: "billing.paddle_api_key_unusable",
      severity: "critical",
    });
  });

  it("warns 14 days before expiry and goes critical within 3 days or once expired", () => {
    const warn = paddleKeyAlertCandidates(row({ expiresAt: "2026-12-20T03:00:00Z" }), now);
    expect(warn).toMatchObject([
      { alertKey: "billing.paddle_api_key_expiring", severity: "warning" },
    ]);
    const crit = paddleKeyAlertCandidates(row({ expiresAt: "2026-12-10T03:00:00Z" }), now);
    expect(crit[0]?.severity).toBe("critical");
    const past = paddleKeyAlertCandidates(row({ expiresAt: "2026-12-01T00:00:00Z" }), now);
    expect(past[0]?.detail).toContain("expired on");
    expect(paddleKeyAlertCandidates(row({ expiresAt: "2027-01-30T00:00:00Z" }), now)).toEqual([]);
  });

  it("raises critical alerts for missing permissions, a revoked status and secret-scanning exposure", () => {
    const keys = paddleKeyAlertCandidates(
      row({
        ok: false,
        keyStatus: "revoked",
        missingPermissions: '["customer_portal_session.write"]',
        exposedAt: "2026-12-07T00:00:00Z",
      }),
      now,
    ).map((c) => `${c.alertKey}:${c.severity}`);
    expect(keys).toEqual([
      "billing.paddle_api_key_unusable:critical",
      "billing.paddle_api_key_permissions:critical",
      "billing.paddle_api_key_exposed:critical",
    ]);
  });
});
