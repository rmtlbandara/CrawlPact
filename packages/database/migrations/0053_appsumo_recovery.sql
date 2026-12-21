-- Store only authenticated event facts needed for partner reconciliation.
ALTER TABLE appsumo_receipts ADD COLUMN delivery_id TEXT;
ALTER TABLE appsumo_receipts ADD COLUMN raw_tier INTEGER;
ALTER TABLE appsumo_receipts ADD COLUMN plan_name TEXT;
ALTER TABLE appsumo_receipts ADD COLUMN quantity INTEGER;
ALTER TABLE appsumo_receipts ADD COLUMN previous_hash TEXT;
ALTER TABLE appsumo_receipts ADD COLUMN hold_reason TEXT;
ALTER TABLE appsumo_receipts ADD COLUMN resolved_at TEXT;
ALTER TABLE appsumo_receipts ADD COLUMN resolution_ref TEXT;
CREATE INDEX idx_appsumo_open_holds ON appsumo_receipts(key_hash,hold_reason)
 WHERE hold_reason IS NOT NULL AND resolved_at IS NULL;
UPDATE appsumo_receipts SET hold_reason='legacy_unmapped'
 WHERE tier IS NULL AND event <> 'deactivate';

-- Backfill from the original recursive view before switching to indexed roots.
ALTER TABLE appsumo_licenses ADD COLUMN last_active_tier INTEGER;
UPDATE appsumo_licenses AS l SET last_active_tier=(SELECT tier FROM appsumo_receipts r WHERE
 r.key_hash=l.key_hash AND r.event IN ('activate','upgrade','downgrade') AND r.tier IS NOT NULL ORDER BY r.created_at DESC LIMIT 1);
ALTER TABLE appsumo_licenses ADD COLUMN last_receipt_id TEXT;
UPDATE appsumo_licenses AS l SET last_receipt_id=(SELECT min(id) FROM appsumo_receipts r
 WHERE r.key_hash=l.key_hash AND r.created_at=l.event_time AND
 (CASE r.event WHEN 'deactivate' THEN 2 WHEN 'purchase' THEN 0 ELSE 1 END)=l.event_rank HAVING count(*)=1);
ALTER TABLE appsumo_licenses ADD COLUMN root_hash TEXT;
WITH roots AS MATERIALIZED (SELECT * FROM appsumo_lineage)
UPDATE appsumo_licenses AS l SET root_hash=(SELECT root FROM roots WHERE key_hash=l.key_hash);
-- Preserve recoverable rights on pre-existing unknown upgrades. An intervening
-- deactivation on the same key prevents restoring that key's earlier tier.
UPDATE appsumo_licenses AS l SET tier=coalesce(
 (SELECT CASE WHEN r.event IN ('activate','upgrade','downgrade') THEN r.tier END
 FROM appsumo_receipts r WHERE r.key_hash=l.key_hash AND r.created_at<l.event_time
 AND (r.tier IS NOT NULL OR r.event='deactivate') ORDER BY r.created_at DESC,
 CASE r.event WHEN 'deactivate' THEN 2 WHEN 'purchase' THEN 0 ELSE 1 END DESC LIMIT 1),
 (SELECT prev.last_active_tier FROM appsumo_licenses prev WHERE prev.key_hash=l.predecessor
 AND NOT EXISTS(SELECT 1 FROM appsumo_receipts r WHERE r.key_hash=l.key_hash AND r.event='deactivate' AND r.created_at<=l.event_time)))
 WHERE state='unmapped' AND event_rank=1;
CREATE INDEX idx_appsumo_root ON appsumo_licenses(root_hash);
CREATE TABLE appsumo_grants (
 root TEXT PRIMARY KEY,
 key_hash TEXT NOT NULL UNIQUE REFERENCES appsumo_licenses(key_hash),
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX idx_appsumo_grant_user ON appsumo_grants(user_id);
INSERT INTO appsumo_grants(root,key_hash,user_id)
 SELECT c.root,a.key_hash,a.user_id FROM appsumo_account_licenses a JOIN appsumo_lineage c USING(key_hash);

DROP VIEW appsumo_domain_policy;
DROP VIEW appsumo_account_policy;
DROP VIEW appsumo_account_licenses;
DROP VIEW appsumo_lineage;
CREATE VIEW appsumo_lineage AS SELECT root_hash AS root,key_hash FROM appsumo_licenses WHERE root_hash IS NOT NULL;
CREATE VIEW appsumo_account_licenses AS
 SELECT g.user_id,l.key_hash,l.tier,
 CASE WHEN l.state='unmapped' AND l.tier IS NOT NULL THEN 'active' ELSE l.state END AS state,l.changed_at
 FROM appsumo_grants g JOIN appsumo_licenses l USING(key_hash) JOIN users u ON u.id=g.user_id
 WHERE u.is_internal_test=(substr(l.key_hash,1,3)='qa:');

CREATE VIEW appsumo_account_policy AS
 SELECT u.id AS user_id,max(p.saved_domain_limit,coalesce(g.saved_domain_limit,0)) AS domain_limit,
 max(p.history_retention_days,coalesce(g.history_retention_days,0)) AS retention_days,
 max(u.updated_at,(SELECT max(a.changed_at) FROM appsumo_account_licenses a WHERE a.user_id=u.id)) AS changed_at,
 CASE WHEN p.monitoring_frequency='weekly' OR g.monitoring_frequency='weekly' THEN 'weekly'
 WHEN p.monitoring_frequency='monthly' OR g.monitoring_frequency='monthly' THEN 'monthly' ELSE 'none' END AS frequency
 FROM users u JOIN plans p ON p.id=u.plan_id
 LEFT JOIN plans g ON g.id='as231510_'||(SELECT max(a.tier) FROM appsumo_account_licenses a
 WHERE a.user_id=u.id AND a.state='active')
 WHERE EXISTS(SELECT 1 FROM appsumo_account_licenses a WHERE a.user_id=u.id);
CREATE INDEX idx_domains_appsumo_order ON domains(owner_user_id,created_at,id) WHERE deleted_at IS NULL;
CREATE VIEW appsumo_domain_policy AS
 SELECT d.id,d.owner_user_id,
 (SELECT frequency FROM appsumo_account_policy WHERE user_id=d.owner_user_id) AS frequency,
 (SELECT count(*) FROM domains older WHERE older.owner_user_id=d.owner_user_id AND older.deleted_at IS NULL
 AND (older.created_at,older.id)<(d.created_at,d.id)) <
 (SELECT domain_limit FROM appsumo_account_policy WHERE user_id=d.owner_user_id) AS included
 FROM domains d WHERE d.deleted_at IS NULL
 AND EXISTS (SELECT 1 FROM appsumo_account_licenses g WHERE g.user_id=d.owner_user_id);
