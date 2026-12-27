-- Production PostgreSQL Schema for Company AI OS ("Карта компании — Business OS")
-- Compatible with Cloud SQL for PostgreSQL 15+
-- P12.3: Strict Fail-Closed Row Level Security (RLS), Least-Privilege Runtime Role Grants,
--        Optimistic Concurrency, Queue Leasing, Immutable Audit Triggers, and Narrow SECURITY DEFINER Lookups.
--
-- IMPORTANT ROLE SEPARATION:
--   * Execute this schema / migrations using the migration/owner role (e.g. `postgres`, `cloudsqlsuperuser`, or `bos_migrator`).
--   * Run the application backend strictly using the non-superuser runtime role `bos_app_runtime`
--     created with: NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE (see server/database/postgresRoles.sql).

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Основная компания',
  version INTEGER NOT NULL DEFAULT 1,
  state_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS backups (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  reason TEXT NOT NULL,
  state_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_backups_ws_created ON backups(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS company_memory (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('knowledge', 'operational', 'conversation')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  verification TEXT NOT NULL CHECK (verification IN ('confirmed', 'inferred', 'recommendation')),
  source TEXT NOT NULL,
  module_id TEXT,
  entity_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_memory_ws_kind ON company_memory(workspace_id, kind, updated_at DESC);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('critical', 'warning', 'info')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  module_id TEXT NOT NULL,
  entity_id TEXT,
  responsible_employee_id TEXT,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_owner TEXT,
  lease_expires_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_events_queue ON events(status, next_run_at, lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_events_ws ON events(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS workflow_runs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  rule_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed', 'awaiting_approval', 'failed', 'skipped')),
  steps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_wf_runs_ws ON workflow_runs(workspace_id, started_at DESC);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  trigger_text TEXT NOT NULL,
  action_type TEXT NOT NULL,
  permission_level TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  reasoning TEXT NOT NULL,
  module_id TEXT NOT NULL,
  target_entity_id TEXT,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'approved', 'executing', 'completed', 'failed', 'rejected', 'expired', 'requires_manual_recovery'
  )),
  result_message TEXT,
  executed_once BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  decided_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_approvals_ws_status ON approvals(workspace_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS immutable_audit (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'agent', 'worker')),
  actor_id TEXT NOT NULL,
  initiating_event TEXT NOT NULL,
  target_module TEXT NOT NULL,
  target_entity_id TEXT,
  operation TEXT NOT NULL,
  permission_level TEXT NOT NULL,
  permission_decision TEXT NOT NULL,
  approval_id TEXT,
  payload_hash TEXT,
  status TEXT NOT NULL CHECK (status IN ('ok', 'pending', 'denied', 'failed')),
  result_summary TEXT NOT NULL,
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_ws_ts ON immutable_audit(workspace_id, timestamp DESC);

CREATE OR REPLACE FUNCTION prevent_immutable_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'immutable_audit rows are append-only and cannot be modified or deleted';
END;
$$;
REVOKE ALL ON FUNCTION prevent_immutable_audit_mutation() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_immutable_audit_no_update ON immutable_audit;
CREATE TRIGGER trg_immutable_audit_no_update
  BEFORE UPDATE ON immutable_audit
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_audit_mutation();

DROP TRIGGER IF EXISTS trg_immutable_audit_no_delete ON immutable_audit;
CREATE TRIGGER trg_immutable_audit_no_delete
  BEFORE DELETE ON immutable_audit
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_audit_mutation();

DROP TRIGGER IF EXISTS trg_immutable_audit_no_truncate ON immutable_audit;
CREATE TRIGGER trg_immutable_audit_no_truncate
  BEFORE TRUNCATE ON immutable_audit
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_immutable_audit_mutation();

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  result_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS provider_webhooks (
  workspace_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  external_message_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_id, channel, external_message_id)
);

CREATE TABLE IF NOT EXISTS webhook_quarantine (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  external_message_id TEXT NOT NULL,
  sender_external_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_quarantine_channel ON webhook_quarantine(channel, received_at DESC);

CREATE TABLE IF NOT EXISTS channel_bindings (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  external_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, channel, external_id)
);
CREATE INDEX IF NOT EXISTS idx_bindings_lookup ON channel_bindings(channel, external_id);

CREATE TABLE IF NOT EXISTS message_deliveries (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  conversation_id TEXT,
  recipient TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'delivered', 'read', 'failed', 'local_only')),
  external_message_id TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_deliveries_ws ON message_deliveries(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_deliveries_ext_id ON message_deliveries(external_message_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_tenant_ext ON message_deliveries(workspace_id, channel, external_message_id);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'manager', 'employee')),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_ws ON users(workspace_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_owner ON users(role) WHERE role = 'owner';

CREATE TABLE IF NOT EXISTS invitations (
  token_hash TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'employee')),
  created_by TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- ============================================================================
-- P12.3 STRICT FAIL-CLOSED PostgreSQL Row Level Security (RLS)
--
-- ZERO fail-open bypasses: when app.current_workspace_id is unset, empty, or
-- invalid, NULLIF(current_setting('app.current_workspace_id', true), '')
-- evaluates to NULL and `col = NULL` evaluates to UNKNOWN (deny all).
--   * SELECT returns 0 rows
--   * INSERT / UPDATE fails with RLS violation
--   * DELETE affects 0 rows
-- ============================================================================

-- 1. Workspaces (Tenant-Scoped)
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_workspaces_tenant_isolation ON workspaces;
CREATE POLICY p_workspaces_tenant_isolation ON workspaces
  FOR ALL
  USING (id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 2. Backups (Tenant-Scoped)
ALTER TABLE backups ENABLE ROW LEVEL SECURITY;
ALTER TABLE backups FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_backups_tenant_isolation ON backups;
CREATE POLICY p_backups_tenant_isolation ON backups
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 3. Company memory (Tenant-Scoped)
ALTER TABLE company_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_memory FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_company_memory_tenant_isolation ON company_memory;
CREATE POLICY p_company_memory_tenant_isolation ON company_memory
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 4. Events (Tenant-Scoped)
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_events_tenant_isolation ON events;
CREATE POLICY p_events_tenant_isolation ON events
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 5. Workflow runs (Tenant-Scoped)
ALTER TABLE workflow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_runs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_workflow_runs_tenant_isolation ON workflow_runs;
CREATE POLICY p_workflow_runs_tenant_isolation ON workflow_runs
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 6. Approvals (Tenant-Scoped)
ALTER TABLE approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE approvals FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_approvals_tenant_isolation ON approvals;
CREATE POLICY p_approvals_tenant_isolation ON approvals
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 7. Immutable audit (Tenant-Scoped, append-only)
ALTER TABLE immutable_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE immutable_audit FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_immutable_audit_tenant_isolation ON immutable_audit;
CREATE POLICY p_immutable_audit_tenant_isolation ON immutable_audit
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 8. Idempotency keys (Tenant-Scoped)
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_idempotency_keys_tenant_isolation ON idempotency_keys;
CREATE POLICY p_idempotency_keys_tenant_isolation ON idempotency_keys
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 9. Provider webhooks (Tenant-Scoped)
ALTER TABLE provider_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_webhooks FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_provider_webhooks_tenant_isolation ON provider_webhooks;
CREATE POLICY p_provider_webhooks_tenant_isolation ON provider_webhooks
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 10. Channel bindings (Tenant-Scoped)
ALTER TABLE channel_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_bindings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_channel_bindings_tenant_isolation ON channel_bindings;
CREATE POLICY p_channel_bindings_tenant_isolation ON channel_bindings
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 11. Message deliveries (Tenant-Scoped)
ALTER TABLE message_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_deliveries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_message_deliveries_tenant_isolation ON message_deliveries;
CREATE POLICY p_message_deliveries_tenant_isolation ON message_deliveries
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 12. Users (Tenant-Scoped)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_users_tenant_isolation ON users;
CREATE POLICY p_users_tenant_isolation ON users
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 13. Invitations (Tenant-Scoped)
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_invitations_tenant_isolation ON invitations;
CREATE POLICY p_invitations_tenant_isolation ON invitations
  FOR ALL
  USING (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.current_workspace_id', true), ''));

-- 14. Sessions (Tenant-Scoped via owning user's workspace)
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_sessions_tenant_isolation ON sessions;
CREATE POLICY p_sessions_tenant_isolation ON sessions
  FOR ALL
  USING (
    user_id IN (
      SELECT id FROM users
      WHERE workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')
    )
  )
  WITH CHECK (
    user_id IN (
      SELECT id FROM users
      WHERE workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')
    )
  );

-- 15. Webhook quarantine (Global System Table — explicitly gated by app.system_scope)
ALTER TABLE webhook_quarantine ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_quarantine FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_webhook_quarantine_system_scope ON webhook_quarantine;
CREATE POLICY p_webhook_quarantine_system_scope ON webhook_quarantine
  FOR ALL
  USING (current_setting('app.system_scope', true) = 'webhook_quarantine')
  WITH CHECK (current_setting('app.system_scope', true) = 'webhook_quarantine');

-- 16. Schema migrations (Global System Table — strictly gated by app.system_scope, read-only)
ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE schema_migrations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_schema_migrations_read_only ON schema_migrations;
DROP POLICY IF EXISTS p_schema_migrations_system_scope ON schema_migrations;
CREATE POLICY p_schema_migrations_system_scope ON schema_migrations
  FOR SELECT
  USING (current_setting('app.system_scope', true) = 'schema_migrations');

-- ============================================================================
-- P12.3 NARROW SECURITY DEFINER SYSTEM LOOKUP FUNCTIONS
-- Used ONLY for legitimate pre-tenant / cross-tenant system resolution
-- (authentication, session token verification, invitation workspace lookup,
-- webhook routing/ambiguity detection, and worker queue workspace discovery).
-- All functions pin search_path = public, pg_temp and expose minimal columns.
-- ============================================================================

CREATE OR REPLACE FUNCTION sys_count_users()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COUNT(*)::INTEGER FROM public.users;
$$;

CREATE OR REPLACE FUNCTION sys_list_workspace_ids()
RETURNS TABLE(id TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT w.id FROM public.workspaces w ORDER BY w.id ASC;
$$;

CREATE OR REPLACE FUNCTION sys_workspace_exists(p_workspace_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN NULLIF(TRIM(p_workspace_id), '') IS NULL THEN FALSE
    ELSE EXISTS(SELECT 1 FROM public.workspaces w WHERE w.id = TRIM(p_workspace_id))
  END;
$$;

CREATE OR REPLACE FUNCTION sys_authenticate_user_lookup(p_email TEXT)
RETURNS TABLE(
  id TEXT,
  email TEXT,
  name TEXT,
  role TEXT,
  workspace_id TEXT,
  password_hash TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.email, u.name, u.role, u.workspace_id, u.password_hash, u.created_at
  FROM public.users u
  WHERE NULLIF(TRIM(p_email), '') IS NOT NULL
    AND u.email = LOWER(TRIM(p_email))
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION sys_validate_session_lookup(p_token_hash TEXT)
RETURNS TABLE(
  id TEXT,
  email TEXT,
  name TEXT,
  role TEXT,
  workspace_id TEXT,
  created_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.email, u.name, u.role, u.workspace_id, u.created_at, s.expires_at, s.revoked_at
  FROM public.sessions s
  JOIN public.users u ON u.id = s.user_id
  WHERE NULLIF(TRIM(p_token_hash), '') IS NOT NULL
    AND s.token_hash = TRIM(p_token_hash)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION sys_resolve_invitation_workspace(p_token_hash TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT i.workspace_id
  FROM public.invitations i
  WHERE NULLIF(TRIM(p_token_hash), '') IS NOT NULL
    AND i.token_hash = TRIM(p_token_hash)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION sys_resolve_user_workspace(p_user_id TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.workspace_id
  FROM public.users u
  WHERE NULLIF(TRIM(p_user_id), '') IS NOT NULL
    AND u.id = TRIM(p_user_id)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION sys_resolve_session_workspace(p_token_hash TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.workspace_id
  FROM public.sessions s
  JOIN public.users u ON u.id = s.user_id
  WHERE NULLIF(TRIM(p_token_hash), '') IS NOT NULL
    AND s.token_hash = TRIM(p_token_hash)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION sys_resolve_channel_binding(p_channel TEXT, p_external_id TEXT)
RETURNS TABLE(workspace_id TEXT, client_id TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT cb.workspace_id, cb.client_id
  FROM public.channel_bindings cb
  WHERE NULLIF(TRIM(p_channel), '') IS NOT NULL
    AND NULLIF(TRIM(p_external_id), '') IS NOT NULL
    AND cb.channel = TRIM(p_channel)
    AND cb.external_id = TRIM(p_external_id);
$$;

CREATE OR REPLACE FUNCTION sys_resolve_delivery_workspaces(p_channel TEXT, p_external_message_id TEXT)
RETURNS TABLE(workspace_id TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT md.workspace_id
  FROM public.message_deliveries md
  WHERE NULLIF(TRIM(p_channel), '') IS NOT NULL
    AND NULLIF(TRIM(p_external_message_id), '') IS NOT NULL
    AND md.channel = TRIM(p_channel)
    AND md.external_message_id = TRIM(p_external_message_id);
$$;

CREATE OR REPLACE FUNCTION sys_peek_next_due_event_workspace(p_now TIMESTAMPTZ)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT e.workspace_id
  FROM public.events e
  WHERE p_now IS NOT NULL
    AND (
      (e.status = 'pending' AND e.next_run_at <= p_now)
      OR (e.status = 'processing' AND COALESCE(e.lease_expires_at, '-infinity'::timestamptz) <= p_now)
    )
  ORDER BY e.created_at ASC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION sys_resolve_event_workspace(p_event_id TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT e.workspace_id
  FROM public.events e
  WHERE NULLIF(TRIM(p_event_id), '') IS NOT NULL
    AND e.id = TRIM(p_event_id)
  LIMIT 1;
$$;

-- Revoke public execute on all SECURITY DEFINER functions
REVOKE ALL ON FUNCTION sys_count_users() FROM PUBLIC;
REVOKE ALL ON FUNCTION sys_list_workspace_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION sys_workspace_exists(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION sys_authenticate_user_lookup(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION sys_validate_session_lookup(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION sys_resolve_invitation_workspace(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION sys_resolve_user_workspace(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION sys_resolve_session_workspace(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION sys_resolve_channel_binding(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION sys_resolve_delivery_workspaces(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION sys_peek_next_due_event_workspace(TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION sys_resolve_event_workspace(TEXT) FROM PUBLIC;

-- Grant minimal runtime privileges to bos_app_runtime when provisioned
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bos_app_runtime') THEN
    REVOKE ALL ON SCHEMA public FROM bos_app_runtime;
    GRANT USAGE ON SCHEMA public TO bos_app_runtime;

    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM bos_app_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      workspaces,
      backups,
      company_memory,
      events,
      workflow_runs,
      approvals,
      idempotency_keys,
      provider_webhooks,
      channel_bindings,
      message_deliveries,
      users,
      invitations,
      sessions
    TO bos_app_runtime;

    -- Append-only audit table: SELECT & INSERT only
    GRANT SELECT, INSERT ON immutable_audit TO bos_app_runtime;

    -- System tables: strict scoped access
    GRANT SELECT, INSERT ON webhook_quarantine TO bos_app_runtime;
    GRANT SELECT ON schema_migrations TO bos_app_runtime;

    -- Narrow SECURITY DEFINER system lookup functions
    GRANT EXECUTE ON FUNCTION sys_count_users() TO bos_app_runtime;
    GRANT EXECUTE ON FUNCTION sys_list_workspace_ids() TO bos_app_runtime;
    GRANT EXECUTE ON FUNCTION sys_workspace_exists(TEXT) TO bos_app_runtime;
    GRANT EXECUTE ON FUNCTION sys_authenticate_user_lookup(TEXT) TO bos_app_runtime;
    GRANT EXECUTE ON FUNCTION sys_validate_session_lookup(TEXT) TO bos_app_runtime;
    GRANT EXECUTE ON FUNCTION sys_resolve_invitation_workspace(TEXT) TO bos_app_runtime;
    GRANT EXECUTE ON FUNCTION sys_resolve_user_workspace(TEXT) TO bos_app_runtime;
    GRANT EXECUTE ON FUNCTION sys_resolve_session_workspace(TEXT) TO bos_app_runtime;
    GRANT EXECUTE ON FUNCTION sys_resolve_channel_binding(TEXT, TEXT) TO bos_app_runtime;
    GRANT EXECUTE ON FUNCTION sys_resolve_delivery_workspaces(TEXT, TEXT) TO bos_app_runtime;
    GRANT EXECUTE ON FUNCTION sys_peek_next_due_event_workspace(TIMESTAMPTZ) TO bos_app_runtime;
    GRANT EXECUTE ON FUNCTION sys_resolve_event_workspace(TEXT) TO bos_app_runtime;
  END IF;
END
$$;

INSERT INTO schema_migrations (version, name)
VALUES (2, 'production_postgres_multitenant_v2'),
       (3, 'p11_tenant_webhooks_quarantine_single_owner_v3'),
       (4, 'p12_postgres_row_level_security_rls_v4'),
       (5, 'p12_3_fail_closed_rls_and_runtime_roles_v5'),
       (6, 'p12_3_1_strict_system_scope_and_fn_guards_v6'),
       (7, 'p12_4_immutable_audit_truncate_guard_v7')
ON CONFLICT (version) DO NOTHING;
