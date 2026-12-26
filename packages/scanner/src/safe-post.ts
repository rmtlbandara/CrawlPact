import { SCANNER_USER_AGENT } from "./safe-fetch";
import { validateTarget } from "./target-validation";
import type { TargetValidationOptions } from "./target-validation";

export type SafePostResult =
  /** The receiver answered. `status` decides whether to retry. */
  | { outcome: "answered"; status: number; retryAfterSeconds: number | null }
  /** Nothing was sent, so a retry cannot duplicate anything. */
  | { outcome: "not_sent"; reason: "unsafe_target" | "not_https" }
  /** The request may have arrived. Receivers deduplicate on the event id. */
  | { outcome: "uncertain"; reason: "timeout" | "connection_failed" };

/**
 * Sends one JSON body to a customer-chosen HTTPS destination through the same address validation as
 * every scan (ADR-0005). It never follows a redirect, so a validated host cannot forward the signed
 * body elsewhere, and it never returns the response body.
 */
export async function safePost(
  url: string,
  body: string,
  headers: Record<string, string>,
  options: TargetValidationOptions & { timeoutMs?: number } = {},
): Promise<SafePostResult> {
  if (new URL(url).protocol !== "https:") return { outcome: "not_sent", reason: "not_https" };
  const target = await validateTarget(url, options);
  if (!target.safe) return { outcome: "not_sent", reason: "unsafe_target" };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "manual",
      headers: { ...headers, "Content-Type": "application/json", "User-Agent": SCANNER_USER_AGENT },
      body,
      signal: controller.signal,
    });
    void response.body?.cancel().catch(() => undefined);
    const retry = Number(response.headers.get("retry-after"));
    return {
      outcome: "answered",
      status: response.status,
      retryAfterSeconds: Number.isFinite(retry) && retry > 0 ? Math.min(retry, 86_400) : null,
    };
  } catch {
    return {
      outcome: "uncertain",
      reason: controller.signal.aborted ? "timeout" : "connection_failed",
    };
  } finally {
    clearTimeout(timeout);
  }
}
