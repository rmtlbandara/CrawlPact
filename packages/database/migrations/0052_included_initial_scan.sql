-- The first saved-domain baseline included with a lifetime grant does not use a manual rescan.
ALTER TABLE scans ADD COLUMN included_initial_scan INTEGER NOT NULL DEFAULT 0 CHECK (included_initial_scan IN (0,1));
