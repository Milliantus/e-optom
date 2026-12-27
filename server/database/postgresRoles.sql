-- P12.3 PostgreSQL Role Separation Bootstrap
-- Provisions least-privilege non-superuser application runtime role `bos_app_runtime`
-- with NOSUPERUSER and NOBYPASSRLS so PostgreSQL FORCE ROW LEVEL SECURITY is always enforced.
--
-- Usage (Docker / CI / Cloud SQL):
--   1. Connect as migration/owner role (e.g. `postgres` or `bos_migrator`).
--   2. Execute this file (or set a production secret password via ALTER ROLE bos_app_runtime WITH PASSWORD '...').
--   3. Execute server/database/postgresSchema.sql as the migration/owner role.
--   4. Configure backend runtime env (SQL_USER=bos_app_runtime, SQL_PASSWORD=<secret>, ...).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bos_app_runtime') THEN
    CREATE ROLE bos_app_runtime
      LOGIN
      PASSWORD 'bos_runtime_test_password'
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      NOBYPASSRLS;
  ELSE
    ALTER ROLE bos_app_runtime
      WITH LOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      NOBYPASSRLS;
  END IF;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM bos_app_runtime;
GRANT USAGE ON SCHEMA public TO bos_app_runtime;
