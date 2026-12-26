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
       (3, 'p11_tenant_webhooks_quarantine_single_owner_v3')
ON CONFLICT (version) DO NOTHING;
