import { desc, gte, lt } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { paddleErrorCode } from "./paddle-api";
import type { AlertCandidate } from "../admin/operational-alerts";

/**
 * Daily self-check of the Worker's own Paddle server API key (RISK-060 follow-up: the live key
 * expired on 2026-10-24 and nothing noticed for six weeks). Two read-only calls with the key
 * itself — the API root (does Paddle accept it, which permissions does it carry) and the key's
 * own record (status, expiry, secret-scanning exposure; a key may always read itself). Never
 * logs, stores or returns the key: only Paddle's public `apikey_...` id and metadata.
 */

/** Every server-to-server call in paddle-api.ts. `.write` implies `.read` in Paddle. */
export const REQUIRED_PADDLE_PERMISSIONS = [
  "customer_portal_session.write",
  "subscription.write",
] as const;

export const PADDLE_KEY_EXPIRY_WARNING_DAYS = 14;
export const PADDLE_KEY_EXPIRY_CRITICAL_DAYS = 3;
/** A check older than this is ignored for alerting — the scheduler's own missed-job alert covers it. */
const CHECK_FRESHNESS_MS = 3 * 24 * 60 * 60 * 1000;
const CHECK_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export type PaddleKeyCheckResult = {
  ok: boolean;
  httpStatus: number | null;
  errorCode: string | null;
  accountId: string | null;
  apiKeyId: string | null;
  keyStatus: string | null;
  expiresAt: string | null;
  exposedAt: string | null;
  missingPermissions: string[];
};

type PaddleEnv = { PADDLE_API_KEY: string; PADDLE_ENVIRONMENT: "sandbox" | "production" };

function apiBaseUrl(environment: PaddleEnv["PADDLE_ENVIRONMENT"]): string {
  return environment === "sandbox" ? "https://sandbox-api.paddle.com" : "https://api.paddle.com";
}

/**
 * The public key id embedded in a current-format key (`pdl_live_apikey_<26>_<22>_<3>`). Legacy
 * keys (pre-2025-05-06) carry no id, so this returns null and the expiry lookup is skipped.
 */
export function apiKeyIdFromSecret(secret: string): string | null {
  const match = /^pdl_(?:live|sdbx)_apikey_([a-z\d]{26})_/.exec(secret);
  return match ? `apikey_${match[1]}` : null;
}

export function missingPermissions(granted: readonly string[]): string[] {
  const has = new Set(granted);
  return REQUIRED_PADDLE_PERMISSIONS.filter((required) => {
    if (has.has(required)) return false;
    const [entity, action] = required.split(".");
    return !(action === "read" && has.has(`${entity}.write`));
  });
}

export async function checkPaddleApiKey(
  env: PaddleEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<PaddleKeyCheckResult> {
  const result: PaddleKeyCheckResult = {
    ok: false,
    httpStatus: null,
    errorCode: null,
    accountId: null,
    apiKeyId: null,
    keyStatus: null,
    expiresAt: null,
    exposedAt: null,
    missingPermissions: [],
  };
  if (!env.PADDLE_API_KEY) {
    result.errorCode = "not_configured";
    return result;
  }

  const headers = { Authorization: `Bearer ${env.PADDLE_API_KEY}` };
  const base = apiBaseUrl(env.PADDLE_ENVIRONMENT);

  let root: Response;
  try {
    root = await fetchImpl(`${base}/`, { headers });
  } catch {
    result.errorCode = "network_error";
    return result;
  }
  result.httpStatus = root.status;
  if (!root.ok) {
    result.errorCode = paddleErrorCode(await root.text().catch(() => "")) ?? "http_error";
    return result;
  }

  const body = (await root.json().catch(() => null)) as {
    data?: { caller?: { account?: { id?: string } | null; permissions?: unknown } };
  } | null;
  const caller = body?.data?.caller;
  if (!caller?.account?.id) {
    // Paddle answers the API root without credentials too; a null account means the key was not
    // accepted (docs: "To check that an API key works, make sure caller.account isn't null").
    result.errorCode = "invalid_credentials";
    return result;
  }
  result.accountId = caller.account.id;
  const granted = Array.isArray(caller.permissions)
    ? caller.permissions.filter((p): p is string => typeof p === "string")
    : [];
  result.missingPermissions = missingPermissions(granted);

  result.apiKeyId = apiKeyIdFromSecret(env.PADDLE_API_KEY);
  if (result.apiKeyId) {
    try {
      const self = await fetchImpl(`${base}/api-keys/${result.apiKeyId}`, { headers });
      if (self.ok) {
        const keyBody = (await self.json()) as {
          data?: { status?: string; expires_at?: string | null; exposed_at?: string | null };
        };
        result.keyStatus = keyBody.data?.status ?? null;
        result.expiresAt = keyBody.data?.expires_at ?? null;
        result.exposedAt = keyBody.data?.exposed_at ?? null;
      }
    } catch {
      // The key works (API root succeeded); only the expiry lookup failed. Leave it unknown.
    }
  }

  result.ok =
    result.missingPermissions.length === 0 &&
    (result.keyStatus === null || result.keyStatus === "active");
  return result;
}

export async function recordPaddleKeyCheck(
  db: Database,
  environment: string,
  result: PaddleKeyCheckResult,
  now: Date = new Date(),
): Promise<void> {
  await db.insert(schema.paddleApiKeyChecks).values({
    checkedAt: now.toISOString(),
    environment,
    ok: result.ok,
    httpStatus: result.httpStatus,
    errorCode: result.errorCode,
    accountId: result.accountId,
    apiKeyId: result.apiKeyId,
    keyStatus: result.keyStatus,
    expiresAt: result.expiresAt,
    exposedAt: result.exposedAt,
    missingPermissions: JSON.stringify(result.missingPermissions),
  });
  await db
    .delete(schema.paddleApiKeyChecks)
    .where(
      lt(
        schema.paddleApiKeyChecks.checkedAt,
        new Date(now.getTime() - CHECK_RETENTION_MS).toISOString(),
      ),
    );
}

/** One line for scheduled_job_runs.error_summary — metadata only, never the key. */
export function summarizePaddleKeyCheck(result: PaddleKeyCheckResult): string {
  if (!result.ok && result.errorCode) {
    return `key_unusable status=${result.httpStatus ?? "none"} code=${result.errorCode}`;
  }
  const parts = [
    `ok=${result.ok}`,
    `key=${result.apiKeyId ?? "legacy_or_unknown"}`,
    `status=${result.keyStatus ?? "unknown"}`,
    `expires=${result.expiresAt ?? "never"}`,
  ];
  if (result.missingPermissions.length > 0)
    parts.push(`missing=${result.missingPermissions.join(",")}`);
  if (result.exposedAt) parts.push(`exposed=${result.exposedAt}`);
  return parts.join(" ");
}

type CheckRow = typeof schema.paddleApiKeyChecks.$inferSelect;

export async function latestPaddleKeyCheck(
  db: Database,
  now: Date = new Date(),
): Promise<CheckRow | null> {
  const [row] = await db
    .select()
    .from(schema.paddleApiKeyChecks)
    .where(
      gte(
        schema.paddleApiKeyChecks.checkedAt,
        new Date(now.getTime() - CHECK_FRESHNESS_MS).toISOString(),
      ),
    )
    .orderBy(desc(schema.paddleApiKeyChecks.checkedAt), desc(schema.paddleApiKeyChecks.id))
    .limit(1);
  return row ?? null;
}

/** Pure: the alert conditions implied by the most recent check (null → none). */
export function paddleKeyAlertCandidates(
  latest: CheckRow | null,
  now: Date = new Date(),
): AlertCandidate[] {
  if (!latest) return [];
  const source = `paddle_api_key_checks (${latest.environment})`;
  const candidates: AlertCandidate[] = [];
  const missing = JSON.parse(latest.missingPermissions || "[]") as string[];

  if (latest.errorCode) {
    candidates.push({
      alertKey: "billing.paddle_api_key_unusable",
      severity: "critical",
      source,
      detail:
        `Paddle rejected the Worker's API key (HTTP ${latest.httpStatus ?? "none"}, ` +
        `${latest.errorCode}). The billing portal, plan changes, scheduled downgrades and admin ` +
        `resync all fail until a new key is set as PADDLE_API_KEY. See RISK-060.`,
    });
  } else if (latest.keyStatus && latest.keyStatus !== "active") {
    candidates.push({
      alertKey: "billing.paddle_api_key_unusable",
      severity: "critical",
      source,
      detail: `Paddle reports the Worker's API key ${latest.apiKeyId ?? ""} as ${latest.keyStatus}.`,
    });
  }

  if (missing.length > 0) {
    candidates.push({
      alertKey: "billing.paddle_api_key_permissions",
      severity: "critical",
      source,
      detail: `The Worker's Paddle API key lacks ${missing.join(", ")}; the matching billing calls return 403.`,
    });
  }

  if (latest.expiresAt) {
    const daysLeft = (Date.parse(latest.expiresAt) - now.getTime()) / 86_400_000;
    if (daysLeft <= PADDLE_KEY_EXPIRY_WARNING_DAYS) {
      candidates.push({
        alertKey: "billing.paddle_api_key_expiring",
        severity: daysLeft <= PADDLE_KEY_EXPIRY_CRITICAL_DAYS ? "critical" : "warning",
        source,
        detail:
          daysLeft <= 0
            ? `The Worker's Paddle API key ${latest.apiKeyId ?? ""} expired on ${latest.expiresAt}.`
            : `The Worker's Paddle API key ${latest.apiKeyId ?? ""} expires on ${latest.expiresAt} ` +
              `(${Math.ceil(daysLeft)} day(s)). Create a replacement and update PADDLE_API_KEY first.`,
      });
    }
  }

  if (latest.exposedAt) {
    candidates.push({
      alertKey: "billing.paddle_api_key_exposed",
      severity: "critical",
      source,
      detail:
        `Paddle secret scanning reports the Worker's API key ${latest.apiKeyId ?? ""} as exposed ` +
        `since ${latest.exposedAt}. Revoke it in Paddle and set a new PADDLE_API_KEY.`,
    });
  }

  return candidates;
}
