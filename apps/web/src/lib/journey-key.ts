import { bytesToBase64Url } from "./base64url";
import { getEnv } from "./env";

/**
 * An opaque, single-journey key that lets the funnel be joined across the sign-up boundary
 * without ever storing a visitor identifier (Phase 3, activation continuity).
 *
 * The problem: `product_events.anonymous_id` exists but no call site ever populated it, so the
 * anonymous half of the audit → account funnel (a CTA click, a continuation issued) could never
 * be connected to the authenticated half (the domain save, the baseline), and no conversion rate
 * across that boundary could be computed.
 *
 * Why this key is privacy-appropriate:
 * - It is derived from the *continuation id* — a random, single-use, 60-minute capability that
 *   already exists for the security flow — not from an IP, user agent, cookie or any persistent
 *   visitor identifier. It cannot follow a person from one journey to the next, and it expires
 *   in meaning with the journey (the continuation and its unadopted anonymous scan are purged
 *   after the retention window; the key then points at nothing).
 * - It is a keyed HMAC, so the stored value cannot be reversed to the continuation id and the
 *   raw id (a bearer capability) is never written to `product_events`.
 * - It is applied only to server-side events in the conversion path, and never sent as an event
 *   property (which the registry forbids for anything token-like).
 *
 * Same keyed-digest approach and secret as `hashIp` (ip-hash.ts); domain-separated by the
 * "audit-journey" prefix so the two can never collide.
 */
export async function journeyKey(continuationId: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(getEnv().SESSION_SIGNING_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`audit-journey:v1:${continuationId}`),
  );
  return bytesToBase64Url(new Uint8Array(signature)).slice(0, 22);
}
