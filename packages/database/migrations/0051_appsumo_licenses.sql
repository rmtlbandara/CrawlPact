-- Lifetime rights are additive to the existing account's billing source.
INSERT INTO plans (id,name,annual_price_usd_cents,saved_domain_limit,monitoring_frequency,
 history_retention_days,manual_rescans_per_domain_per_month,domain_groups_enabled,csv_export_enabled,
 print_ready_report_tier,private_atom_feed_enabled,batch_import_limit,agency_branding_enabled,
 scenario_evaluations_per_month,scenario_paths_per_run,saved_scenarios_limit,baseline_revisions_retained)
VALUES
 ('as231510_1','AppSumo Starter',0,1,'monthly',365,2,0,0,'full',1,0,0,30,5,3,2),
 ('as231510_2','AppSumo Portfolio',0,5,'monthly',365,5,0,0,'full',1,0,0,75,10,15,3),
 ('as231510_3','AppSumo Pro',0,10,'weekly',730,10,1,1,'full',1,10,0,150,15,50,5),
 ('as231510_4','AppSumo Agency',0,20,'weekly',1095,20,1,1,'full',1,20,1,300,25,100,10);

CREATE TABLE appsumo_licenses (
 key_hash TEXT PRIMARY KEY,
 predecessor TEXT UNIQUE REFERENCES appsumo_licenses(key_hash),
 tier INTEGER CHECK(tier BETWEEN 1 AND 4),
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','active','inactive','unmapped')),
 event_time INTEGER NOT NULL DEFAULT -1,
 event_rank INTEGER NOT NULL DEFAULT -1,
 changed_at TEXT NOT NULL,
 owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
 claimed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_appsumo_license_owner ON appsumo_licenses(owner_id);
CREATE TABLE appsumo_receipts (
 id TEXT PRIMARY KEY,
 key_hash TEXT NOT NULL,
 event TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 received_at TEXT NOT NULL,
 tier INTEGER
);
CREATE INDEX idx_appsumo_receipt_license ON appsumo_receipts(key_hash,created_at);
CREATE TABLE appsumo_claims (
 token_hash TEXT PRIMARY KEY,
 license_digest TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX idx_appsumo_claim_expiry ON appsumo_claims(expires_at);

-- A late predecessor edge can join two already-observed chain segments.
-- Two conflicting owners or a deleted owner's binding require support review.
CREATE VIEW appsumo_lineage AS
 WITH RECURSIVE chain(root,key_hash) AS (
 SELECT key_hash,key_hash FROM appsumo_licenses WHERE predecessor IS NULL
 UNION ALL
 SELECT c.root,l.key_hash FROM chain c JOIN appsumo_licenses l ON l.predecessor=c.key_hash
 )
 SELECT root,key_hash FROM chain;
CREATE VIEW appsumo_bound_licenses AS
 SELECT c.root,min(l.owner_id) AS user_id
 FROM appsumo_lineage c JOIN appsumo_licenses l USING(key_hash)
 WHERE l.claimed=1 GROUP BY c.root
 HAVING count(DISTINCT l.owner_id)=1 AND count(l.owner_id)=count(*);
CREATE VIEW appsumo_account_licenses AS
 SELECT b.user_id,l.key_hash,l.tier,l.state,l.changed_at
 FROM appsumo_bound_licenses b JOIN appsumo_lineage c ON c.root=b.root
 JOIN appsumo_licenses l ON l.key_hash=c.key_hash JOIN users u ON u.id=b.user_id
 WHERE NOT EXISTS (SELECT 1 FROM appsumo_licenses n WHERE n.predecessor=l.key_hash)
 AND u.is_internal_test=(substr(l.key_hash,1,3)='qa:');

-- Only accounts with linked AppSumo history enter these projections.
CREATE VIEW appsumo_account_policy AS
 SELECT a.user_id,max(p.saved_domain_limit,coalesce(max(g.saved_domain_limit),0)) AS domain_limit,
 max(p.history_retention_days,coalesce(max(g.history_retention_days),0)) AS retention_days,
 max(max(a.changed_at),u.updated_at) AS changed_at,
 CASE WHEN p.monitoring_frequency='weekly' OR max(g.monitoring_frequency)='weekly' THEN 'weekly'
 WHEN p.monitoring_frequency='monthly' OR max(g.monitoring_frequency)='monthly' THEN 'monthly'
 ELSE 'none' END AS frequency
 FROM appsumo_account_licenses a JOIN users u ON u.id=a.user_id JOIN plans p ON p.id=u.plan_id
 LEFT JOIN plans g ON g.id='as231510_'||a.tier AND a.state='active'
 GROUP BY a.user_id;
CREATE VIEW appsumo_domain_policy AS
 SELECT d.id,d.owner_user_id,a.frequency,
 row_number() OVER (PARTITION BY d.owner_user_id ORDER BY d.created_at,d.id)<=a.domain_limit AS included
 FROM appsumo_account_policy a JOIN domains d ON d.owner_user_id=a.user_id WHERE d.deleted_at IS NULL;
