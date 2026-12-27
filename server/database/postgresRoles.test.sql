-- DISPOSABLE CI / LOCAL TEST ONLY — DO NOT RUN IN PRODUCTION
-- Sets ephemeral test LOGIN credentials for `bos_app_runtime` ONLY inside an isolated
-- test database whose name strictly ends with `_test`.
--
-- Prerequisites:
--   1. Execute server/database/postgresRoles.sql first.
--   2. Connect strictly to a disposable test DB (e.g. business_os_test).

DO $$
BEGIN
  IF current_database() !~ '_test$' THEN
    RAISE EXCEPTION
      'REFUSED: postgresRoles.test.sql may only execute against disposable *_test databases (current_database=%).',
      current_database();
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bos_app_runtime') THEN
    RAISE EXCEPTION 'Missing role bos_app_runtime. Run server/database/postgresRoles.sql first.';
  END IF;

  ALTER ROLE bos_app_runtime
    WITH LOGIN
    PASSWORD 'bos_runtime_test_password'
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOINHERIT
    NOREPLICATION
    NOBYPASSRLS;
END
$$;
