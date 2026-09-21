-- Phase 3 (Activation, Engagement & Paid-Customer Acquisition): before
-- reporting any "active paid accounts" / "external paid customers" number,
-- the current commercial baseline needed a real answer to a question no
-- existing signal (is_admin alone) could resolve: Production currently
-- shows 4 active subscriptions across 2 non-free accounts. One is the
-- flagged Super Admin account (3 subscriptions from repeated checkout-flow
-- testing over July-September 2026, already excluded from "external" by
-- is_admin). The second, non-admin account (an agency-plan subscription
-- created 2026-09-15) was not distinguishable from a genuine external
-- customer by any technical signal -- that gap is what this column closes.
--
-- Confirmed directly by the product owner (2026-09-21, in the same session
-- that added this column) that this second account is also their own,
-- used to test the customer-facing product/checkout experience, not an
-- external customer. See docs/pilot/PHASE_17_COMMERCIAL_VALIDATION_DECISION.md
-- for the standing, unchanged answer this reaffirms: 0 verified external
-- paying customers as of this phase.
ALTER TABLE users ADD COLUMN is_internal_test INTEGER NOT NULL DEFAULT 0
  CHECK (is_internal_test IN (0, 1));

UPDATE users SET is_internal_test = 1 WHERE id = 'db76cc4e-2a36-4c31-864b-52b60ea6e883';
