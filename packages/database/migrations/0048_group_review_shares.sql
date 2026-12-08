-- Policy workflows closure (2026-12-08): Agency client-scoped group review shares.
-- See docs/product/CRAWLPACT_FINAL_SRS.md §41.6 and ADR-0011.
--
-- An Agency owner can create a scoped, expiring, revocable read-only link to the baseline
-- review of selected domains in one of their own domain groups. Optionally it carries
-- the owner's Agency branding. The link stores only a SHA-256 token hash. The selected
-- domain ids are re-checked against the owner and group every time the link is viewed.
--
-- Forward-only and additive. Owned by a user (ON DELETE CASCADE from users), so account
-- deletion leaves no orphans. Groups are soft-deleted, so a view of a deleted group's link
-- resolves to 404 in code; the hard FK cascade is a safety net. Old code ignores this table,
-- so a Worker rollback to the previous version stays compatible with this schema.
CREATE TABLE group_review_shares (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES domain_groups (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  domain_ids_json TEXT NOT NULL,
  agency_branding TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_group_review_shares_owner ON group_review_shares (owner_user_id, created_at);
CREATE INDEX idx_group_review_shares_group ON group_review_shares (group_id);
CREATE INDEX idx_group_review_shares_expires ON group_review_shares (expires_at);

