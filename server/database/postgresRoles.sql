-- P12.3.1 Production-Safe PostgreSQL Role Separation Bootstrap
-- Provisions least-privilege non-superuser application runtime role `bos_app_runtime`
-- with NOSUPERUSER and NOBYPASSRLS so PostgreSQL FORCE ROW LEVEL SECURITY is always enforced.
--
-- SECURITY:
--   * Contains ZERO passwords. Never stores or resets credentials to any test/default value.
--   * Creates the role as NOLOGIN when absent; an operator MUST explicitly provision a strong
--     secret password using server/database/bootstrapRuntimeRole.ts (or Cloud SQL IAM / Secret Manager).
--   * Re-running this script on an existing role enforces least-privilege flags WITHOUT altering its password.
--
-- Disposable CI / local test usage:
--   * Run 01: server/database/postgresRoles.sql
--   * Run 02: server/database/postgresRoles.test.sql (guarded: refuses non-*_test databases!)
--   * Run 03: server/database/postgresSchema.sql

DO $$
DECLARE
  v_priv_role TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bos_app_runtime') THEN
    CREATE ROLE bos_app_runtime
      NOLOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      NOBYPASSRLS;
  ELSE
    ALTER ROLE bos_app_runtime
      WITH NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      NOBYPASSRLS;
  END IF;

  -- Ensure bos_app_runtime is NOT a member of any superuser/bypassrls/migration role
  FOR v_priv_role IN
    SELECT r.rolname
    FROM pg_roles r
    JOIN pg_auth_members m ON m.roleid = r.oid
    JOIN pg_roles mr ON mr.oid = m.member
    WHERE mr.rolname = 'bos_app_runtime'
      AND (r.rolsuper OR r.rolbypassrls OR r.rolname IN ('postgres', 'bos_migrator', 'cloudsqlsuperuser'))
  LOOP
    EXECUTE format('REVOKE %I FROM bos_app_runtime', v_priv_role);
  END LOOP;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM bos_app_runtime;
GRANT USAGE ON SCHEMA public TO bos_app_runtime;
