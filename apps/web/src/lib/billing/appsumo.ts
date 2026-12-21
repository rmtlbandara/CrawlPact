import { appSumoPlanNames } from "@crawlpact/config";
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
function mappedTier(
  event: Pick<LicenseEvent, "tier" | "unit_quantity" | "test" | "partner_plan_name">,
  bindings?: string,
) {
  if (event.tier < 1 || event.tier > 4 || (event.unit_quantity ?? 1) !== 1) return null;
  if (event.test) return event.tier;
  return event.partner_plan_name &&
    appSumoPlanNames(bindings)?.[event.tier - 1]?.includes(event.partner_plan_name)
    ? event.tier
    : null;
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

// Keep one indexed leaf per consistently owned chain. Rebuild just the two
// connected segments in the same transaction as the edge or claim.
function refreshGrant(db: D1Database, key: string) {
  const root = "(SELECT root_hash FROM appsumo_licenses WHERE key_hash=?1)";
  return [
    db.prepare(`DELETE FROM appsumo_grants WHERE root=?1 OR root=${root}`).bind(key),
    db
      .prepare(
        `INSERT INTO appsumo_grants(root,key_hash,user_id)
      SELECT b.root,l.key_hash,b.user_id FROM appsumo_bound_licenses b
      JOIN appsumo_licenses l ON l.root_hash=b.root
      WHERE b.root=${root} AND NOT EXISTS(SELECT 1 FROM appsumo_licenses n WHERE n.predecessor=l.key_hash)`,
      )
      .bind(key),
  ];
}

function reconcileLicenseOwner(db: D1Database, hash: string) {
  return reconcileDomains(
    db,
    "SELECT user_id FROM appsumo_grants WHERE root=(SELECT root_hash FROM appsumo_licenses WHERE key_hash=?)",
    hash,
  );
}

export async function applyDelivery(db: D1Database, e: LicenseEvent, bindings?: string) {
  const prefix = e.test ? "qa:" : "live:";
  const hash = prefix + (await digest(e.license_key.toLowerCase()));
  const prev = e.prev_license_key
    ? prefix + (await digest(e.prev_license_key.toLowerCase()))
    : null;
  const tier = mappedTier(e, bindings);
  const rank = e.event === "deactivate" ? 2 : e.event === "purchase" ? 0 : 1;
  const state =
    rank === 2 ? "inactive" : tier === null ? "unmapped" : rank === 0 ? "pending" : "active";
  const id = [hash, e.event, e.created_at].join("/");
  const delivery = crypto.randomUUID();
  const now = new Date().toISOString();
  const statements = (prev ? [prev, hash] : [hash]).map((key) =>
    db
      .prepare(
        "INSERT INTO appsumo_licenses(key_hash,root_hash,changed_at) VALUES (?1,?1,?2) ON CONFLICT(key_hash) DO NOTHING",
      )
      .bind(key, now),
  );
  // Record a fork, conflicting parent or cycle without attaching the proposed edge.
  // Later activation of a detached conflict key must also stay in quarantine.
  statements.push(
    db
      .prepare(
        `INSERT INTO appsumo_receipts
    (id,key_hash,event,created_at,received_at,tier,raw_tier,plan_name,quantity,previous_hash,delivery_id,hold_reason)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11, CASE
    WHEN (?10 IS NOT NULL AND
       (EXISTS(SELECT 1 FROM appsumo_licenses WHERE predecessor=?10 AND key_hash<>?2)
       OR EXISTS(SELECT 1 FROM appsumo_licenses WHERE key_hash=?2 AND predecessor<>?10)
       OR EXISTS(SELECT 1 FROM appsumo_licenses WHERE key_hash=?10 AND root_hash=?2)))
       OR EXISTS(SELECT 1 FROM appsumo_receipts r JOIN appsumo_licenses l USING(key_hash)
       WHERE r.key_hash IN (?2,?10) AND r.hold_reason='replacement_conflict'
       AND l.predecessor IS NULL AND (?3<>'deactivate' OR ?10 IS NOT NULL))
    THEN 'replacement_conflict'
    WHEN ?6 IS NULL AND ?3<>'deactivate' THEN 'unmapped' END
    WHERE true ON CONFLICT(id) DO NOTHING`,
      )
      .bind(
        id,
        hash,
        e.event,
        e.created_at,
        now,
        tier,
        e.tier,
        e.partner_plan_name ?? null,
        e.unit_quantity ?? 1,
        prev,
        delivery,
      ),
  );
  statements.push(
    db
      .prepare(
        `UPDATE appsumo_receipts SET raw_tier=?,plan_name=?,quantity=?,previous_hash=?,hold_reason='unmapped'
    WHERE id=? AND hold_reason='legacy_unmapped' AND raw_tier IS NULL`,
      )
      .bind(e.tier, e.partner_plan_name ?? null, e.unit_quantity ?? 1, prev, id),
  );
  const accepted =
    "EXISTS(SELECT 1 FROM appsumo_receipts WHERE id=?1 AND delivery_id=?2 AND hold_reason IS NOT 'replacement_conflict')";
  if (prev) {
    statements.push(
      db
        .prepare(
          `UPDATE appsumo_licenses SET predecessor=?3 WHERE key_hash=?4 AND predecessor IS NULL AND ${accepted}`,
        )
        .bind(id, delivery, prev, hash),
      db
        .prepare(
          `UPDATE appsumo_licenses SET root_hash=(SELECT root_hash FROM appsumo_licenses WHERE key_hash=?3)
     WHERE root_hash=?4 AND ${accepted}`,
        )
        .bind(id, delivery, prev, hash),
    );
  }
  statements.push(
    db
      .prepare(
        `UPDATE appsumo_licenses AS l SET tier=CASE
    WHEN ?3='unmapped' AND ?8<>0 THEN coalesce(CASE WHEN state IN ('active','unmapped') THEN tier END,
       (SELECT coalesce(last_active_tier,CASE WHEN state='unmapped' THEN tier END) FROM appsumo_licenses WHERE key_hash=l.predecessor AND (l.event_time=-1 OR l.event_rank=0))) ELSE ?4 END,
    last_active_tier=CASE WHEN ?3='active' THEN ?4 ELSE last_active_tier END,last_receipt_id=?1,state=?3,event_time=?5,event_rank=?8,changed_at=?6
    WHERE key_hash=?7 AND (event_time<?5 OR (event_time=?5 AND event_rank<=?8)) AND ${accepted}`,
      )
      .bind(id, delivery, state, tier, e.created_at, now, hash, rank),
    ...(prev ? refreshGrant(db, hash) : []),
    reconcileLicenseOwner(db, hash),
  );
  await db.batch(statements);
  return hash;
}

export type HeldReceipt = {
  id: string;
  key_hash: string;
  event: LicenseEvent["event"];
  created_at: number;
  raw_tier: number | null;
  plan_name: string | null;
  quantity: number | null;
  hold_reason: string;
};

export async function resolveReceipt(
  db: D1Database,
  receipt: HeldReceipt,
  bindings: string | undefined,
  action: "remap" | "dismiss",
  requestId: string,
  verifiedTier?: number,
) {
  const now = new Date().toISOString();
  if (action === "dismiss") {
    // A dismissed fork remains a historical refusal. A newer valid event can
    // supersede an unmapped receipt, but a current unknown grant cannot be dismissed.
    const result = await db
      .prepare(
        `UPDATE appsumo_receipts AS r SET resolved_at=?, resolution_ref=? WHERE id=? AND resolved_at IS NULL
      AND (hold_reason='replacement_conflict' OR NOT EXISTS (SELECT 1 FROM appsumo_licenses l WHERE l.key_hash=r.key_hash
      AND l.last_receipt_id=r.id AND l.state='unmapped' AND NOT EXISTS(SELECT 1 FROM appsumo_licenses n WHERE n.predecessor=l.key_hash)))`,
      )
      .bind(now, requestId, receipt.id)
      .run();
    return result.meta.changes === 1;
  }
  if (receipt.hold_reason !== "unmapped" || !receipt.raw_tier || receipt.quantity !== 1)
    return false;
  const mapped = mappedTier(
    { tier: receipt.raw_tier, partner_plan_name: receipt.plan_name ?? undefined },
    bindings,
  );
  // An unnamed historical sale needs item-specific confirmation from the issuer.
  const tier =
    mapped ??
    (receipt.plan_name === null && appSumoPlanNames(bindings) && verifiedTier === receipt.raw_tier
      ? verifiedTier
      : null);
  if (!tier || tier < 1 || tier > 4) return false;
  const state = receipt.event === "purchase" ? "pending" : "active";
  const results = await db.batch([
    db
      .prepare(
        `UPDATE appsumo_licenses SET state=?1,tier=?2,last_active_tier=CASE WHEN ?1='active' THEN ?2 ELSE last_active_tier END,changed_at=? WHERE key_hash=? AND state='unmapped' AND event_time=?
      AND event_rank=? AND last_receipt_id=? AND EXISTS(SELECT 1 FROM appsumo_receipts WHERE id=? AND resolved_at IS NULL)
      AND NOT EXISTS(SELECT 1 FROM appsumo_licenses child WHERE child.predecessor=appsumo_licenses.key_hash)`,
      )
      .bind(
        state,
        tier,
        now,
        receipt.key_hash,
        receipt.created_at,
        state === "pending" ? 0 : 1,
        receipt.id,
        receipt.id,
      ),
    db
      .prepare(
        "UPDATE appsumo_receipts SET resolved_at=?,resolution_ref=?,tier=? WHERE id=? AND changes()=1",
      )
      .bind(now, requestId, tier, receipt.id),
    reconcileLicenseOwner(db, receipt.key_hash),
  ]);
  return results[0]!.meta.changes === 1;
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
    redirect: "manual",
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
  const response = await send(url, { redirect: "manual", signal: AbortSignal.timeout(8000) });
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
  const candidate = await db
    .prepare(
      `SELECT (CASE WHEN u.is_internal_test THEN 'qa:' ELSE 'live:' END)||p.license_digest AS key
    FROM users u,appsumo_claims p WHERE u.id=? AND p.token_hash=? AND p.expires_at>?`,
    )
    .bind(userId, proof, now)
    .first<{ key: string }>();
  if (!candidate) return false;
  const result = await db.batch([
    db
      .prepare(
        `UPDATE appsumo_licenses AS l SET claimed=1,owner_id=?1
 WHERE key_hash=(SELECT (CASE WHEN u.is_internal_test THEN 'qa:' ELSE 'live:' END)||p.license_digest
 FROM users u,appsumo_claims p WHERE u.id=?1 AND u.status='active' AND u.deleted_at IS NULL
 AND p.token_hash=?2 AND p.expires_at>?3
 AND NOT EXISTS(SELECT 1 FROM appsumo_licenses other WHERE other.key_hash=(CASE WHEN u.is_internal_test THEN 'live:' ELSE 'qa:' END)||p.license_digest))
 AND state='active' AND tier IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM appsumo_receipts r WHERE l.predecessor IS NULL AND r.key_hash=l.key_hash AND r.hold_reason='replacement_conflict')
 AND NOT EXISTS(SELECT 1 FROM appsumo_licenses n WHERE n.predecessor=l.key_hash)
 AND EXISTS(SELECT 1 FROM appsumo_lineage c WHERE c.key_hash=l.key_hash AND NOT EXISTS(
 SELECT 1 FROM appsumo_lineage siblings JOIN appsumo_licenses s USING(key_hash)
 WHERE siblings.root=c.root AND s.claimed=1 AND s.owner_id IS NOT ?1))`,
      )
      .bind(userId, proof, now),
    db.prepare("DELETE FROM appsumo_claims WHERE token_hash=? AND changes()>0").bind(proof),
    ...refreshGrant(db, candidate.key),
    reconcileDomains(db, "SELECT ?", userId),
  ]);
  return result[0]!.meta.changes > 0;
}
