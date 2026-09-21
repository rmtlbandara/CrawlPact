-- Phase 2 closure follow-up to 0041: reclassify the Lighthouse beacons that
-- slipped past the header-only classification.
--
-- Found by post-deploy verification on 2026-09-21. A Production Lighthouse
-- run (`scripts/lighthouse-check.mjs`, six pages x three runs, mobile) wrote
-- 84 beacons classified `synthetic` but also 51 classified `real`: every CLS
-- and about half the LCP beacons. Reproduced locally: Lighthouse restores the
-- browser's original identity (dropping its extra headers and emulated user
-- agent) during teardown, before the page-hide beacons `web-vitals` only emits
-- then are flushed, so those arrive with no header and a plain
-- `HeadlessChrome` user agent. `POST /api/rum` now also treats an
-- automated-browser user agent as synthetic (lib/rum.ts,
-- `classifyRumSampleSource`) — this migration corrects the rows written
-- before that fix.
--
-- Exact-match window, not a volume inference (same standard as 0041's
-- 2026-09-19 backfill): the run's own first/last synthetic beacons are
-- 02:52:21Z and 03:07:53Z; every leaked row is `mobile`, on one of the six
-- routes Lighthouse audits, one to six per minute. Checked against Production
-- before writing this: the predicate below matches exactly 51 rows, that is
-- every `real` row recorded in the window, and Production holds no `real`
-- mobile row anywhere else, so no organic visitor row can be caught.
-- Rows are reclassified, never deleted.
UPDATE rum_vitals SET sample_source = 'synthetic'
  WHERE sample_source = 'real'
    AND surface = 'public'
    AND device_category = 'mobile'
    AND recorded_at BETWEEN '2026-09-21T02:52:00.000Z' AND '2026-09-21T03:09:00.000Z'
    AND route IN ('/', '/pricing/', '/sample-report/', '/crawlers/:slug/', '/for/:slug/', '/platforms/:slug/');
