-- Holds sync_suspend for the migrations after this one when the database started out before 045,
-- where the setup hook had no table to hold it in. DatabaseService.init deletes the row once the
-- run is done; see docs/decisions/2026-11-27-automatic-writes-dont-count.md.
INSERT INTO sync_suspend (reason) VALUES ('migration');
