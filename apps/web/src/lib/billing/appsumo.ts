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
function reconcileDomains(db: D1Database, ownerQuery: string, ...values: string[]) {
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
    .bind(...values);
}
/** A reviewer window ends without a delivery. Re-derive those owners' monitored domains, keeping
 * user pauses, so a surviving paid plan keeps its own cadence and excess origins pause. Idempotent:
 * only active domains whose stored cadence or inclusion disagrees with the policy change. */
export async function reconcileExpiredReviewerDomains(db: D1Database, nowIso: string) {
  await reconcileDomains(
    db,
    "SELECT user_id FROM appsumo_account_licenses WHERE reviewer_until<=?",
    nowIso,
  ).run();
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

// Ownership is recorded on the claimed keys, including tombstones left by user deletion.
// Compare both complete segments before attaching a new edge, in the delivery transaction.
const conflictingOwners = `EXISTS(
  SELECT count(*) FROM appsumo_licenses owned LEFT JOIN users u ON u.id=owned.owner_id
  WHERE owned.claimed=1 AND owned.root_hash IN
    (SELECT root_hash FROM appsumo_licenses WHERE key_hash IN (?2,?10))
  HAVING count(*)>count(u.id) OR count(DISTINCT owned.owner_id)>1
    OR max(u.deleted_at IS NOT NULL)=1)`;

// A refused edge targeting an already accepted child does not quarantine its valid parent.
// New claims and remaps must also check the root when the independently observed key has children.
const quarantinedRoot = `SELECT r.key_hash FROM appsumo_receipts r
  JOIN appsumo_licenses root ON root.key_hash=r.key_hash
  WHERE r.key_hash=l.root_hash AND root.predecessor IS NULL AND r.hold_reason='replacement_conflict'
  AND NOT EXISTS(SELECT 1 FROM appsumo_licenses parent
    WHERE parent.key_hash=r.previous_hash AND parent.root_hash=root.key_hash)`;

const acceptedDelivery =
  "EXISTS(SELECT 1 FROM appsumo_receipts WHERE id=?1 AND delivery_id=?2 AND hold_reason IS NOT 'replacement_conflict')";

const grantForRoot = (
  keyParameter: string,
) => `SELECT b.root,l.key_hash,b.user_id FROM appsumo_bound_licenses b
  JOIN appsumo_licenses l ON l.root_hash=b.root
  WHERE b.root=(SELECT root_hash FROM appsumo_licenses WHERE key_hash=${keyParameter})
  AND NOT EXISTS(SELECT 1 FROM appsumo_licenses n WHERE n.predecessor=l.key_hash)`;

// A replacement can arrive after its own successor or after the predecessor's
// deactivation. Resolve an unknown leaf against accepted facts along this chain
// only. A refund on the leaf takes precedence over any inherited tier.
function reconcileHeldTier(
  db: D1Database,
  id: string,
  delivery: string,
  hash: string,
  now: string,
) {
  const retainedTier = `WITH RECURSIVE ancestors(key_hash, predecessor, depth, through_time) AS (
    SELECT l.key_hash,l.predecessor,0,l.event_time
    UNION ALL SELECT p.key_hash,p.predecessor,a.depth+1,
      min(a.through_time,coalesce((SELECT min(r.created_at) FROM appsumo_receipts r
        WHERE r.key_hash=a.key_hash AND r.previous_hash=p.key_hash AND r.hold_reason IS NOT 'replacement_conflict'),a.through_time))
    FROM ancestors a JOIN appsumo_licenses p ON p.key_hash=a.predecessor)
    SELECT CASE WHEN r.event<>'deactivate' THEN r.tier END
    FROM ancestors a JOIN appsumo_receipts r ON r.key_hash=a.key_hash
    WHERE r.created_at<=a.through_time AND r.hold_reason IS NOT 'replacement_conflict'
    AND ((r.event='deactivate' AND (a.depth=0 OR EXISTS(
      SELECT 1 FROM appsumo_receipts reactivated WHERE reactivated.key_hash=r.key_hash
      AND reactivated.event='activate' AND reactivated.hold_reason IS NOT 'replacement_conflict'
      AND reactivated.created_at>r.created_at AND reactivated.created_at<=a.through_time))) OR
      (r.event IN ('activate','upgrade','downgrade') AND r.tier IS NOT NULL))
    ORDER BY a.depth,r.created_at DESC,(r.event='deactivate') DESC,r.id DESC LIMIT 1`;
  return db
    .prepare(
      `UPDATE appsumo_licenses AS l SET tier=(${retainedTier}),changed_at=?4
    WHERE root_hash=(SELECT root_hash FROM appsumo_licenses WHERE key_hash=?3)
    AND state='unmapped' AND event_rank=1 AND ${acceptedDelivery}
    AND NOT EXISTS(SELECT 1 FROM appsumo_licenses n WHERE n.predecessor=l.key_hash)
    AND tier IS NOT (${retainedTier})`,
    )
    .bind(id, delivery, hash, now);
}

const ownerOfLicense = (keyParameter: string) =>
  `SELECT user_id FROM appsumo_grants WHERE root=(SELECT root_hash FROM appsumo_licenses WHERE key_hash=${keyParameter})`;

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
       OR EXISTS(SELECT 1 FROM appsumo_licenses WHERE key_hash=?10 AND root_hash=?2)
       OR (EXISTS(SELECT 1 FROM appsumo_licenses WHERE key_hash=?2 AND predecessor IS NULL)
         AND ${conflictingOwners})))
       OR (?3<>'deactivate' AND EXISTS(SELECT 1 FROM appsumo_licenses l
          WHERE l.key_hash IN (?2,?10) AND EXISTS(${quarantinedRoot})
          AND (l.key_hash=?2 OR NOT EXISTS(SELECT 1 FROM appsumo_grants g WHERE g.root=l.root_hash))))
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
  if (prev) {
    statements.push(
      db
        .prepare(
          `UPDATE appsumo_licenses SET predecessor=?3 WHERE key_hash=?4 AND predecessor IS NULL AND ${acceptedDelivery}`,
        )
        .bind(id, delivery, prev, hash),
      db
        .prepare(
          `UPDATE appsumo_licenses SET changed_at=?5,root_hash=(SELECT root_hash FROM appsumo_licenses WHERE key_hash=?3)
     WHERE root_hash=?4 AND ${acceptedDelivery}`,
        )
        .bind(id, delivery, prev, hash, now),
    );
  }
  statements.push(
    db
      .prepare(
        `UPDATE appsumo_licenses AS l SET tier=?4,
    last_active_tier=CASE WHEN ?3='active' THEN ?4 ELSE last_active_tier END,last_receipt_id=?1,state=?3,event_time=?5,event_rank=?8,changed_at=?6
    WHERE key_hash=?7 AND (event_time<?5 OR (event_time=?5 AND event_rank<=?8)) AND ${acceptedDelivery}`,
      )
      .bind(id, delivery, state, tier, e.created_at, now, hash, rank),
    reconcileHeldTier(db, id, delivery, hash, now),
    ...(prev
      ? [
          db
            .prepare(
              `DELETE FROM appsumo_grants WHERE root=?3 AND root<>(
        SELECT root_hash FROM appsumo_licenses WHERE key_hash=?3) AND ${acceptedDelivery}`,
            )
            .bind(id, delivery, hash),
          db
            .prepare(
              `INSERT INTO appsumo_grants(root,key_hash,user_id) ${grantForRoot("?3")}
        AND ${acceptedDelivery} ON CONFLICT(root) DO UPDATE SET key_hash=excluded.key_hash,user_id=excluded.user_id`,
            )
            .bind(id, delivery, hash),
        ]
      : []),
    reconcileDomains(db, ownerOfLicense("?3") + " AND " + acceptedDelivery, id, delivery, hash),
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
        `UPDATE appsumo_licenses AS l SET state=?1,tier=?2,last_active_tier=CASE WHEN ?1='active' THEN ?2 ELSE last_active_tier END,changed_at=? WHERE key_hash=? AND state='unmapped' AND event_time=?
      AND event_rank=? AND last_receipt_id=? AND EXISTS(SELECT 1 FROM appsumo_receipts WHERE id=? AND resolved_at IS NULL)
      AND NOT EXISTS(${quarantinedRoot})
      AND NOT EXISTS(SELECT 1 FROM appsumo_licenses child WHERE child.predecessor=l.key_hash)`,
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
    reconcileDomains(db, ownerOfLicense("?"), receipt.key_hash),
  ]);
  return results[0]!.meta.changes === 1;
}

/** Carries a fixed, loggable reason. Never include a code, token, key or provider body. */
export class ActivationError extends Error {}
type OAuthConfig = { APPSUMO_CLIENT_ID?: string; APPSUMO_CLIENT_SECRET?: string };
export async function exchangeLicense(
  code: string,
  redirectUri: string,
  config: OAuthConfig,
  send: typeof fetch = fetch,
) {
  if (!config.APPSUMO_CLIENT_ID || !config.APPSUMO_CLIENT_SECRET)
    throw new ActivationError("configuration_unavailable");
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
  if (!token.ok) throw new ActivationError("exchange_http_" + token.status);
  const data = (await token.json()) as { access_token?: unknown; error?: unknown };
  if (data.error || typeof data.access_token !== "string" || !data.access_token)
    throw new ActivationError("exchange_refused");
  const url = new URL("https://appsumo.com/openid/license_key/");
  url.searchParams.set("access_token", data.access_token);
  const response = await send(url, { redirect: "manual", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new ActivationError("lookup_http_" + response.status);
  const license = (await response.json()) as { license_key?: unknown; status?: unknown };
  // The issuer documents lowercase values but its license endpoint answers "Active", so letter case
  // is ignored. "inactive" is documented as valid but not yet activated. This proof grants nothing:
  // redeem() still requires the signed activation to have reached the ledger.
  const status =
    typeof license.status === "string" && /^[a-z_]{1,24}$/i.test(license.status)
      ? license.status.toLowerCase()
      : "status_unrecognized";
  if (status !== "active" && status !== "inactive") throw new ActivationError("license_" + status);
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
/** `APPSUMO_REVIEWER_ACCESS_DAYS`: whole days, 1-30. Anything else keeps reviewer access off. */
export function reviewerAccessDays(value: string | undefined): number | null {
  if (!value || !/^[1-9]\d?$/.test(value)) return null;
  const days = Number(value);
  return days <= 30 ? days : null;
}

// Internal test accounts claim only qa: keys. An ordinary account claims its live: key, or, while
// reviewer access is on and no live: key exists, a qa: key for a bounded review window.
const namespace = `CASE WHEN u.is_internal_test THEN 'qa:'
 WHEN ?4 IS NOT NULL AND NOT EXISTS(SELECT 1 FROM appsumo_licenses x WHERE x.key_hash='live:'||p.license_digest)
 THEN 'qa:' ELSE 'live:' END`;

// A single conditional write checks current license, browser proof, active account, namespace,
// the other namespace and every owner in the lineage. Consume the proof only after a successful link.
// A reviewer window is written only on a qa: key claimed by an ordinary account; the schema refuses
// one on any live: key. Re-linking the same key keeps the first window.
export async function redeem(
  db: D1Database,
  userId: string,
  token: string,
  reviewerDays: number | null = null,
) {
  const proof = await digest(token);
  const now = Date.now();
  const until = reviewerDays ? new Date(now + reviewerDays * 86400000).toISOString() : null;
  const candidate = await db
    .prepare(
      `SELECT ${namespace}||p.license_digest AS key
    FROM users u,appsumo_claims p WHERE u.id=?1 AND p.token_hash=?2 AND p.expires_at>?3`,
    )
    .bind(userId, proof, now, until)
    .first<{ key: string }>();
  if (!candidate) return false;
  const result = await db.batch([
    db
      .prepare(
        `UPDATE appsumo_licenses AS l SET claimed=1,owner_id=?1,
 reviewer_until=CASE WHEN substr(l.key_hash,1,3)='qa:'
 AND (SELECT is_internal_test FROM users WHERE id=?1)=0 THEN coalesce(l.reviewer_until,?4) ELSE l.reviewer_until END
 WHERE key_hash=?5 AND key_hash=(SELECT ${namespace}||p.license_digest
 FROM users u,appsumo_claims p WHERE u.id=?1 AND u.status='active' AND u.deleted_at IS NULL
 AND p.token_hash=?2 AND p.expires_at>?3
 AND NOT EXISTS(SELECT 1 FROM appsumo_licenses other WHERE other.key_hash=(CASE WHEN substr(?5,1,3)='qa:' THEN 'live:' ELSE 'qa:' END)||p.license_digest))
 AND state='active' AND tier IS NOT NULL
 AND NOT EXISTS(${quarantinedRoot})
 AND NOT EXISTS(SELECT 1 FROM appsumo_licenses n WHERE n.predecessor=l.key_hash)
 AND NOT EXISTS(SELECT 1 FROM appsumo_licenses w WHERE w.root_hash=l.root_hash AND w.reviewer_until<=?6)
 AND EXISTS(SELECT 1 FROM appsumo_lineage c WHERE c.key_hash=l.key_hash AND NOT EXISTS(
 SELECT 1 FROM appsumo_lineage siblings JOIN appsumo_licenses s USING(key_hash)
 WHERE siblings.root=c.root AND s.claimed=1 AND s.owner_id IS NOT ?1))`,
      )
      .bind(userId, proof, now, until, candidate.key, new Date(now).toISOString()),
    db.prepare("DELETE FROM appsumo_claims WHERE token_hash=? AND changes()>0").bind(proof),
    db
      .prepare(
        `INSERT INTO appsumo_grants(root,key_hash,user_id) ${grantForRoot("?1")}
        AND changes()>0 ON CONFLICT(root) DO UPDATE SET key_hash=excluded.key_hash,user_id=excluded.user_id`,
      )
      .bind(candidate.key),
    reconcileDomains(db, "SELECT ?", userId),
  ]);
  return result[0]!.meta.changes > 0;
}

export type RedeemFailure =
  | "expired"
  | "account"
  | "pending"
  | "inactive"
  | "owned"
  | "reviewer_unavailable"
  | "review_ended"
  | "held";

/** Read-only reason for a failed link, for the customer-facing recovery message. Never a key or owner. */
export async function explainRedeemFailure(
  db: D1Database,
  userId: string,
  token: string,
  reviewerDays: number | null = null,
): Promise<RedeemFailure> {
  const row = await db
    .prepare(
      `SELECT u.is_internal_test AS internal,u.status='active' AND u.deleted_at IS NULL AS usable,
 q.key_hash IS NOT NULL AS has_qa,v.key_hash IS NOT NULL AS has_live,
 t.state,t.tier,t.claimed,
 EXISTS(SELECT 1 FROM appsumo_licenses n WHERE n.predecessor=t.key_hash) AS replaced,
 EXISTS(SELECT 1 FROM appsumo_licenses s WHERE s.root_hash=t.root_hash AND s.claimed=1 AND s.owner_id IS NOT u.id) AS foreign_owner,
 EXISTS(SELECT 1 FROM appsumo_receipts r WHERE r.key_hash IN (t.key_hash,t.root_hash)
 AND r.hold_reason='replacement_conflict' AND r.resolved_at IS NULL) AS quarantined,
 EXISTS(SELECT 1 FROM appsumo_licenses w WHERE w.root_hash=t.root_hash AND w.reviewer_until<=?5) AS review_ended
 FROM appsumo_claims p JOIN users u ON u.id=?1
 LEFT JOIN appsumo_licenses q ON q.key_hash='qa:'||p.license_digest
 LEFT JOIN appsumo_licenses v ON v.key_hash='live:'||p.license_digest
 LEFT JOIN appsumo_licenses t ON t.key_hash=CASE WHEN u.is_internal_test OR (?3 IS NOT NULL AND v.key_hash IS NULL)
 THEN q.key_hash ELSE v.key_hash END
 WHERE p.token_hash=?2 AND p.expires_at>?4`,
    )
    .bind(userId, await digest(token), reviewerDays, Date.now(), new Date().toISOString())
    .first<{
      internal: number;
      usable: number;
      has_qa: number;
      has_live: number;
      state: string | null;
      tier: number | null;
      claimed: number | null;
      replaced: number;
      foreign_owner: number;
      quarantined: number;
      review_ended: number;
    }>();
  if (!row) return "expired";
  if (!row.usable) return "account";
  if (row.has_qa && row.has_live) return "held";
  if (!row.internal && !row.has_live && row.has_qa && reviewerDays === null)
    return "reviewer_unavailable";
  if (row.foreign_owner) return "owned";
  if (row.quarantined) return "held";
  if (row.review_ended) return "review_ended";
  if (row.state === null || row.state === "pending") return "pending";
  if (row.state === "inactive") return "inactive";
  if (row.replaced) return "expired";
  return "held";
}
