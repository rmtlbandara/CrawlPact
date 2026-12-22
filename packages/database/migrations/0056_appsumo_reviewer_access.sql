-- AppSumo reviewer redemption (submission 231510 revision request, 2026-12-22).
--
-- While APPSUMO_STAGE=test every signed delivery is stored in the qa: namespace, and only an
-- internal test account could claim it. An AppSumo reviewer signs in with an ordinary account,
-- so their portal test order could never be linked. A qa: license claimed by an ordinary account
-- now grants its tier for a fixed review window. The window is recorded on the claimed key and
-- can only exist on a qa: key, so no commercial (live:) license can carry it. When it passes, the
-- account keeps its own billing source and the lifetime grant reads as inactive.
-- An internal test account keeps unrestricted qa: access, and live: keys stay invisible to it.
ALTER TABLE appsumo_licenses ADD COLUMN reviewer_until TEXT
 CHECK (reviewer_until IS NULL OR substr(key_hash,1,3)='qa:');

DROP VIEW appsumo_domain_policy;
DROP VIEW appsumo_account_policy;
DROP VIEW appsumo_account_licenses;
-- The earliest window among the account's own claimed keys in the chain applies, so a later
-- upgrade or re-activation cannot extend it. An ordinary account sees a qa: grant only with a window.
-- Expiry moves changed_at (the 30-day retention transition) only when it removed an otherwise
-- effective grant, so an earlier refund keeps its own transition date.
CREATE VIEW appsumo_account_licenses AS
 SELECT user_id,key_hash,tier,
 CASE WHEN reviewer_until<=strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN 'inactive'
 WHEN state='unmapped' AND tier IS NOT NULL THEN 'active' ELSE state END AS state,
 CASE WHEN reviewer_until<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 AND (state='active' OR (state='unmapped' AND tier IS NOT NULL)) THEN max(changed_at,reviewer_until)
 ELSE changed_at END AS changed_at,
 reviewer_until
 FROM (SELECT g.user_id,l.key_hash,l.tier,l.state,l.changed_at,u.is_internal_test AS internal,
 substr(l.key_hash,1,3)='qa:' AS qa,
 CASE WHEN u.is_internal_test=0 AND substr(l.key_hash,1,3)='qa:' THEN
 (SELECT min(c.reviewer_until) FROM appsumo_licenses c WHERE c.root_hash=l.root_hash
 AND c.claimed=1 AND c.owner_id=g.user_id) END AS reviewer_until
 FROM appsumo_grants g JOIN appsumo_licenses l USING(key_hash) JOIN users u ON u.id=g.user_id)
 WHERE internal=qa OR (qa AND reviewer_until IS NOT NULL);

-- Unchanged from 0053; recreated because they read appsumo_account_licenses.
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
CREATE VIEW appsumo_domain_policy AS
 SELECT d.id,d.owner_user_id,
 (SELECT frequency FROM appsumo_account_policy WHERE user_id=d.owner_user_id) AS frequency,
 (SELECT count(*) FROM domains older WHERE older.owner_user_id=d.owner_user_id AND older.deleted_at IS NULL
 AND (older.created_at,older.id)<(d.created_at,d.id)) <
 (SELECT domain_limit FROM appsumo_account_policy WHERE user_id=d.owner_user_id) AS included
 FROM domains d WHERE d.deleted_at IS NULL
 AND EXISTS (SELECT 1 FROM appsumo_account_licenses g WHERE g.user_id=d.owner_user_id);
