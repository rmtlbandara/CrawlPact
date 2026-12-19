import { appsumoEventSchema, appsumoKeySchema } from "@crawlpact/core";
import type { z } from "zod";

export type LicenseEvent = z.infer<typeof appsumoEventSchema>;
export async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
export async function verifyDelivery(
  request: Request,
  raw: ArrayBuffer,
  secret: string | undefined,
  now = Date.now(),
) {
  const time = request.headers.get("X-Appsumo-Timestamp") ?? "";
  const signature = request.headers.get("X-Appsumo-Signature") ?? "";
  if (
    !secret ||
    !/^\d{13}$/.test(time) ||
    Math.abs(now - Number(time)) > 300000 ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    return false;
  const prefix = new TextEncoder().encode(time);
  const bytes = new Uint8Array(prefix.length + raw.byteLength);
  bytes.set(prefix);
  bytes.set(new Uint8Array(raw), prefix.length);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    Uint8Array.from(signature.match(/../g)!, (p) => parseInt(p, 16)),
    bytes,
  );
}
function mappedTier(event: LicenseEvent, bindings?: string) {
  if (event.tier > 4 || (event.unit_quantity ?? 1) !== 1) return null;
  if (event.test) return event.tier;
  if (!bindings || !event.partner_plan_name) return null;
  // An entry can retain historical names when the partner changes a branded plan.
  const configured: unknown = JSON.parse(bindings);
  if (!Array.isArray(configured) || configured.length !== 4) return null;
  const names = configured.map((entry: unknown): unknown[] =>
    Array.isArray(entry) ? entry : [entry],
  );
  const all = names.flat();
  if (
    names.some((list) => !list.length) ||
    new Set(all).size !== all.length ||
    all.some((n) => typeof n !== "string" || !n.trim() || n.trim().toLowerCase() === "not stated")
  )
    return null;
  return names[event.tier - 1]?.includes(event.partner_plan_name) ? event.tier : null;
}

// Run inside the same D1 batch as the entitlement mutation. Existing user pauses
// survive tier changes. Retained excess domains are read-only until a slot opens.
function reconcileDomains(db: D1Database, ownerQuery: string, value: string) {
  return db
    .prepare(
      `UPDATE domains AS d SET
 monitoring_state=CASE WHEN p.included=0 OR p.frequency='none' THEN 'paused' ELSE d.monitoring_state END,
 monitoring_frequency=p.frequency,
 next_scan_at=CASE WHEN p.included=0 OR p.frequency='none' THEN NULL
 WHEN d.monitoring_frequency=p.frequency THEN d.next_scan_at
 ELSE strftime('%Y-%m-%dT%H:%M:%fZ',d.last_scan_at,CASE WHEN p.frequency='weekly' THEN '+7 days' ELSE '+30 days' END) END
 FROM appsumo_domain_policy p WHERE d.id=p.id AND d.owner_user_id IN (${ownerQuery})
 AND d.monitoring_state='active' AND (p.included=0 OR p.frequency<>d.monitoring_frequency OR p.frequency='none')`,
    )
    .bind(value);
}
/** Keep scheduled domains within the combined rights when another source changes. */
export async function updateBaseEntitlement(
  db: D1Database,
  userId: string,
  planId: string,
  now: string,
) {
  await db.batch([
    db.prepare("UPDATE users SET plan_id=?,updated_at=? WHERE id=?").bind(planId, now, userId),
    reconcileDomains(db, "SELECT ?", userId),
  ]);
}

export async function applyDelivery(db: D1Database, e: LicenseEvent, bindings?: string) {
  const prefix = e.test ? "qa:" : "live:";
  const hash = prefix + (await digest(e.license_key.toLowerCase()));
  const prev = e.prev_license_key
    ? prefix + (await digest(e.prev_license_key.toLowerCase()))
    : null;
  const tier = mappedTier(e, bindings);
  const state =
    e.event === "deactivate"
      ? "inactive"
      : tier === null
        ? "unmapped"
        : e.event === "purchase"
          ? "pending"
          : "active";
  const rank = e.event === "deactivate" ? 2 : e.event === "purchase" ? 0 : 1;
  const id = [hash, e.event, e.created_at].join("/");
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  if (prev) {
    statements.push(
      db
        .prepare(
          "INSERT INTO appsumo_licenses(key_hash,changed_at) VALUES (?,?) ON CONFLICT(key_hash) DO NOTHING",
        )
        .bind(prev, now),
    );
  }
  statements.push(
    db
      .prepare(
        "INSERT INTO appsumo_licenses(key_hash,changed_at) VALUES (?,?) ON CONFLICT(key_hash) DO NOTHING",
      )
      .bind(hash, now),
  );
  // Edge facts survive even when a later deactivation arrived ahead of the replacement event.
  if (prev)
    statements.push(
      db
        .prepare(
          "UPDATE appsumo_licenses SET predecessor=? WHERE key_hash=? AND predecessor IS NULL",
        )
        .bind(prev, hash),
    );
  statements.push(
    db
      .prepare(
        `UPDATE appsumo_licenses SET tier=?,state=?,event_time=?,event_rank=?,changed_at=?
 WHERE key_hash=? AND (event_time<? OR (event_time=? AND event_rank<=?))
 AND NOT EXISTS (SELECT 1 FROM appsumo_receipts WHERE id=?)`,
      )
      .bind(tier, state, e.created_at, rank, now, hash, e.created_at, e.created_at, rank, id),
  );
  statements.push(
    db
      .prepare(
        "INSERT INTO appsumo_receipts(id,key_hash,event,created_at,received_at,tier) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
      )
      .bind(id, hash, e.event, e.created_at, now, tier),
  );
  statements.push(
    reconcileDomains(
      db,
      "SELECT b.user_id FROM appsumo_bound_licenses b JOIN appsumo_lineage c USING(root) WHERE c.key_hash=?",
      hash,
    ),
  );
  await db.batch(statements);
  return hash;
}

type OAuthConfig = { APPSUMO_CLIENT_ID?: string; APPSUMO_CLIENT_SECRET?: string };
export async function exchangeLicense(
  code: string,
  redirectUri: string,
  config: OAuthConfig,
  send: typeof fetch = fetch,
) {
  if (!config.APPSUMO_CLIENT_ID || !config.APPSUMO_CLIENT_SECRET)
    throw new Error("OAuth configuration unavailable");
  const token = await send("https://appsumo.com/openid/token/", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      code,
      client_id: config.APPSUMO_CLIENT_ID,
      client_secret: config.APPSUMO_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!token.ok) throw new Error("Exchange failed");
  const data = (await token.json()) as { access_token?: unknown; error?: unknown };
  if (data.error || typeof data.access_token !== "string" || !data.access_token)
    throw new Error("Exchange failed");
  const url = new URL("https://appsumo.com/openid/license_key/");
  url.searchParams.set("access_token", data.access_token);
  const response = await send(url, { redirect: "error", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("License lookup failed");
  const license = (await response.json()) as { license_key?: unknown; status?: unknown };
  if (license.status !== "active") throw new Error("License unavailable");
  return appsumoKeySchema.parse(license.license_key).toLowerCase();
}
export const CLAIM_COOKIE = "crawlpact_appsumo_claim";
export async function issueClaim(db: D1Database, license: string) {
  const token = crypto.randomUUID() + crypto.randomUUID();
  await db.batch([
    db.prepare("DELETE FROM appsumo_claims WHERE expires_at<=?").bind(Date.now()),
    db
      .prepare("INSERT INTO appsumo_claims(token_hash,license_digest,expires_at) VALUES (?,?,?)")
      .bind(await digest(token), await digest(license), Date.now() + 15 * 60000),
  ]);
  return token;
}
// A single conditional write checks current license, browser proof, active account, test
// namespace and every owner in the lineage. Consume the proof only after a successful link.
export async function redeem(db: D1Database, userId: string, token: string) {
  const proof = await digest(token);
  const now = Date.now();
  const result = await db.batch([
    db
      .prepare(
        `UPDATE appsumo_licenses AS l SET claimed=1,owner_id=?1
 WHERE key_hash=(SELECT (CASE WHEN u.is_internal_test THEN 'qa:' ELSE 'live:' END)||p.license_digest
 FROM users u,appsumo_claims p WHERE u.id=?1 AND u.status='active' AND u.deleted_at IS NULL
 AND p.token_hash=?2 AND p.expires_at>?3
 AND NOT EXISTS(SELECT 1 FROM appsumo_licenses other WHERE other.key_hash=(CASE WHEN u.is_internal_test THEN 'live:' ELSE 'qa:' END)||p.license_digest))
 AND state='active' AND tier IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM appsumo_licenses n WHERE n.predecessor=l.key_hash)
 AND EXISTS(SELECT 1 FROM appsumo_lineage c WHERE c.key_hash=l.key_hash AND NOT EXISTS(
 SELECT 1 FROM appsumo_lineage siblings JOIN appsumo_licenses s USING(key_hash)
 WHERE siblings.root=c.root AND s.claimed=1 AND s.owner_id IS NOT ?1))`,
      )
      .bind(userId, proof, now),
    db.prepare("DELETE FROM appsumo_claims WHERE token_hash=? AND changes()>0").bind(proof),
    reconcileDomains(db, "SELECT ?", userId),
  ]);
  return result[0]!.meta.changes > 0;
}
