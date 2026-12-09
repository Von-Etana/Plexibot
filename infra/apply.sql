\set ON_ERROR_STOP on
BEGIN;
SELECT pg_advisory_xact_lock(713286);
CREATE TABLE IF NOT EXISTS schema_migrations(version integer PRIMARY KEY, installed_at timestamptz DEFAULT now());
SELECT NOT EXISTS(SELECT FROM schema_migrations WHERE version=1) AS apply_first \gset
\if :apply_first
\ir migrations/001_foundations.sql
INSERT INTO schema_migrations(version) VALUES (1);
\endif
SELECT NOT EXISTS(SELECT FROM schema_migrations WHERE version=2) AS apply_second \gset
\if :apply_second
\ir migrations/002_paper_runtime.sql
INSERT INTO schema_migrations(version) VALUES (2);
\endif
SELECT NOT EXISTS(SELECT FROM schema_migrations WHERE version=3) AS apply_third \gset
\if :apply_third
\ir migrations/003_phase2_web_telegram.sql
INSERT INTO schema_migrations(version) VALUES (3);
\endif
SELECT NOT EXISTS(SELECT FROM schema_migrations WHERE version=4) AS apply_fourth \gset
\if :apply_fourth
\ir migrations/004_phase3_billing_admin.sql
INSERT INTO schema_migrations(version) VALUES (4);
\endif
\ir seed/demo.sql
COMMIT;
