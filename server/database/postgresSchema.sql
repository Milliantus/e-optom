-- Production PostgreSQL Schema for Company AI OS ("Карта компании — Business OS")
-- Compatible with Cloud SQL for PostgreSQL 15+
-- Enforce strict workspace_id isolation, optimistic concurrency, leasing, and immutable audit triggers.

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
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'immutable_audit rows are append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_audit_no_update ON immutable_audit;
CREATE TRIGGER trg_immutable_audit_no_update
  BEFORE UPDATE ON immutable_audit
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_audit_mutation();

DROP TRIGGER IF EXISTS trg_immutable_audit_no_delete ON immutable_audit;
CREATE TRIGGER trg_immutable_audit_no_delete
  BEFORE DELETE ON immutable_audit
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_audit_mutation();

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

INSERT INTO schema_migrations (version, name)
VALUES (2, 'production_postgres_multitenant_v2'),
       (3, 'p11_tenant_webhooks_quarantine_single_owner_v3'),
       (4, 'p12_postgres_row_level_security_rls_v4')
ON CONFLICT (version) DO NOTHING;

-- ============================================================================
-- P0.2 PostgreSQL Row Level Security (RLS) & Multi-Tenant Isolation Policies
-- Enforces tenant boundary at the database engine level via app.current_workspace_id
-- ============================================================================

-- 1. Workspaces
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_workspaces_tenant_isolation ON workspaces;
CREATE POLICY p_workspaces_tenant_isolation ON workspaces
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR id = current_setting('app.current_workspace_id', true)
  );

-- 2. Backups
ALTER TABLE backups ENABLE ROW LEVEL SECURITY;
ALTER TABLE backups FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_backups_tenant_isolation ON backups;
CREATE POLICY p_backups_tenant_isolation ON backups
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 3. Company memory
ALTER TABLE company_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_memory FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_company_memory_tenant_isolation ON company_memory;
CREATE POLICY p_company_memory_tenant_isolation ON company_memory
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 4. Events
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_events_tenant_isolation ON events;
CREATE POLICY p_events_tenant_isolation ON events
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 5. Workflow runs
ALTER TABLE workflow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_runs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_workflow_runs_tenant_isolation ON workflow_runs;
CREATE POLICY p_workflow_runs_tenant_isolation ON workflow_runs
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 6. Approvals
ALTER TABLE approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE approvals FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_approvals_tenant_isolation ON approvals;
CREATE POLICY p_approvals_tenant_isolation ON approvals
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 7. Immutable audit
ALTER TABLE immutable_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE immutable_audit FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_immutable_audit_tenant_isolation ON immutable_audit;
CREATE POLICY p_immutable_audit_tenant_isolation ON immutable_audit
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 8. Idempotency keys
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_idempotency_keys_tenant_isolation ON idempotency_keys;
CREATE POLICY p_idempotency_keys_tenant_isolation ON idempotency_keys
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 9. Provider webhooks
ALTER TABLE provider_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_webhooks FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_provider_webhooks_tenant_isolation ON provider_webhooks;
CREATE POLICY p_provider_webhooks_tenant_isolation ON provider_webhooks
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 10. Channel bindings
ALTER TABLE channel_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_bindings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_channel_bindings_tenant_isolation ON channel_bindings;
CREATE POLICY p_channel_bindings_tenant_isolation ON channel_bindings
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 11. Message deliveries
ALTER TABLE message_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_deliveries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_message_deliveries_tenant_isolation ON message_deliveries;
CREATE POLICY p_message_deliveries_tenant_isolation ON message_deliveries
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 12. Users
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_users_tenant_isolation ON users;
CREATE POLICY p_users_tenant_isolation ON users
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 13. Invitations
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_invitations_tenant_isolation ON invitations;
CREATE POLICY p_invitations_tenant_isolation ON invitations
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR workspace_id = current_setting('app.current_workspace_id', true)
  );

-- 14. Sessions
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_sessions_tenant_isolation ON sessions;
CREATE POLICY p_sessions_tenant_isolation ON sessions
  FOR ALL
  USING (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR user_id IN (SELECT id FROM users WHERE workspace_id = current_setting('app.current_workspace_id', true))
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_workspace_id', true), '') IS NULL
    OR user_id IN (SELECT id FROM users WHERE workspace_id = current_setting('app.current_workspace_id', true))
  );
