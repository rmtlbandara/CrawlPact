-- Phase 2 (Search Authority) follow-up: `rum_vitals` was found to contain
-- synthetic rows from Lighthouse lab runs (see
-- docs/baseline/2026-09-17-growth-control-plane-phase1/CRUX_AND_RUM_BASELINE.md's
-- 2026-09-19 addendum) — headless Chrome under Lighthouse executes the same
-- `web-vitals` beacon a real visitor's browser does, and the beacon was
-- gated only on environment, never on who was actually browsing.
--
-- `sample_source` lets the server classify each beacon at write time, driven
-- by a request header (`x-crawlpact-rum-sample-source`) that
-- `scripts/lighthouse-check.mjs` sets via Lighthouse's `extraHeaders` (which
-- Chrome applies to every network request in that tab, including the page's
-- own fetch() calls) — not a client-supplied body field, so an ordinary
-- visitor's browser can never claim anything but the default. Forging the
-- header the other way only self-excludes that beacon from the real-user
-- cohort; it grants no privilege and creates no trust problem, so no secret
-- is required (see PR description / CRAWLER_AUTHORITY_AUDIT.md-adjacent
-- evidence docs for the fuller reasoning).
ALTER TABLE rum_vitals ADD COLUMN sample_source TEXT NOT NULL DEFAULT 'real'
  CHECK (sample_source IN ('real', 'synthetic'));

-- Backfill of the two specific, evidence-identified contamination windows
-- (see the addendum referenced above for the exact evidence):
--
-- 2026-09-17: Phase 1's own Production Lighthouse baseline and deploy-smoke
-- runs dominate this day's volume (157 rows vs. this origin's real traffic
-- of roughly one organic session per day that week — a volume mismatch,
-- not row-level certainty, so the whole day is classified together rather
-- than claiming false per-row precision).
UPDATE rum_vitals SET sample_source = 'synthetic' WHERE recorded_at LIKE '2026-09-17%';

-- 2026-09-19: this phase's own Production Lighthouse baseline run — an
-- exact match by route, device, and a 61-second timestamp window, not a
-- volume inference.
UPDATE rum_vitals SET sample_source = 'synthetic'
  WHERE route = '/guides/' AND device_category = 'mobile'
    AND recorded_at BETWEEN '2026-09-19T10:29:00.000Z' AND '2026-09-19T10:31:00.000Z';
