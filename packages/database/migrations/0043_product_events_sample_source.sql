-- Phase 3 (Activation, Engagement & Paid-Customer Acquisition): before
-- building any funnel baseline on `product_events`, an audit of the table
-- found the same class of contamination migration 0041 fixed for
-- `rum_vitals` — a Production Lighthouse run (run once, during Phase 2
-- closure, to measure post-deploy performance) also fired the client-side
-- page-view beacon (`AnalyticsBeacon`, POST /api/analytics/track) on every
-- page it visited, real headless Chrome executing real page JS.
--
-- Adds `sample_source`, sharing its definition and its classifier
-- (`classifyRumSampleSource`, lib/rum.ts — the synthetic header OR an
-- automated-browser user agent) with `rum_vitals`, so "synthetic traffic"
-- means the same thing in both tables.
ALTER TABLE product_events ADD COLUMN sample_source TEXT NOT NULL DEFAULT 'real'
  CHECK (sample_source IN ('real', 'synthetic'));

-- Backfill: 19 rows in the exact window of that one Lighthouse run
-- (2026-09-21T02:51-03:07 UTC), two distinct causes:
--
-- 17 rows (landing_viewed x3, pricing_viewed x5, crawler_reference_page_opened
-- x3, vertical_page_viewed x3, platform_guide_viewed x3) are the client-side
-- page-view beacon firing on real headless-Chrome page loads -- exactly the
-- six pages `scripts/lighthouse-check.mjs` audits, minus `/sample-report/`
-- (no AnalyticsBeacon there). These are what the code fix below now
-- prevents automatically.
--
-- 2 rows (audit_started, audit_completed) are from a single manual `curl`
-- POST to /api/audit run in the same session, as a live verification step
-- -- a real request with no Lighthouse/automated-browser signal at all, so
-- no header/UA-based classifier could have caught it; it is marked
-- synthetic here only because it is known, firsthand, not to be a genuine
-- visitor's audit. This is a one-off manual-verification artifact, not a
-- gap the code fix addresses -- see the Phase 3 evidence doc.
--
-- Matched by primary-key range and by the run's own timestamp window --
-- belt and suspenders, the same standard as 0042's backfill. Checked
-- read-only against Production before writing this migration: the
-- predicate matches exactly these 19 rows, and no other row in the table
-- falls in this id/timestamp window. Reclassified, never deleted.
UPDATE product_events SET sample_source = 'synthetic'
  WHERE id BETWEEN 2098 AND 2116
    AND created_at BETWEEN '2026-09-21T02:50:00.000Z' AND '2026-09-21T03:10:00.000Z';
