\set ON_ERROR_STOP on
BEGIN;
SELECT pg_advisory_xact_lock(713286);
CREATE TABLE IF NOT EXISTS schema_migrations(version integer PRIMARY KEY, installed_at timestamptz DEFAULT now());
SELECT NOT EXISTS(SELECT FROM schema_migrations WHERE version=1) AS apply_first \gset
\if :apply_first
\ir migrations/001_foundations.sql
INSERT INTO schema_migrations(version) VALUES (1);
\endif
\ir seed/demo.sql
COMMIT;
