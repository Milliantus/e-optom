/**
 * Safe, non-destructive migration script: SQLite -> Cloud SQL PostgreSQL (All 15 tables).
 * Preserves ALL workspace IDs, real workspace names, records, relationships,
 * events, workflow runs, approvals, immutable audit log, channel bindings, users, invitations, sessions, and quarantine.
 * Uses ON CONFLICT DO NOTHING so repeated runs are idempotent and never overwrite existing production records.
 *
 * Prerequisites:
 *   1. Provision Cloud SQL PostgreSQL (`pg` is already installed).
 *   2. Set SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME (or DATABASE_URL / PG*).
 *   3. Run: npx tsx server/database/migrateSqliteToPostgres.ts --dry-run
 *   4. Run: npx tsx server/database/migrateSqliteToPostgres.ts --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';
import { buildCloudSqlPoolConfig } from './postgresConfig.ts';
import type { PgPoolLike } from './postgresStorage.ts';

export const TABLES_IN_ORDER = [
  'workspaces',
  'backups',
  'company_memory',
  'events',
  'workflow_runs',
  'approvals',
  'immutable_audit',
  'idempotency_keys',
  'provider_webhooks',
  'webhook_quarantine',
  'channel_bindings',
  'message_deliveries',
  'users',
  'invitations',
  'sessions',
] as const;

export interface MigrationSummary {
  dryRun: boolean;
  tables: Record<string, number>;
  inserted: Record<string, number>;
  integrityOk: boolean;
  integrityMismatches: Array<{ table: string; sqliteCount: number; postgresCount: number }>;
}

function tableExists(db: DatabaseSync, tableName: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
    .get(tableName);
  return Boolean(row);
}

function safeSelectAll(db: DatabaseSync, tableName: string): Array<Record<string, unknown>> {
  if (!tableExists(db, tableName)) return [];
  return db.prepare(`SELECT * FROM ${tableName}`).all() as Array<Record<string, unknown>>;
}

function extractWorkspaceName(row: Record<string, unknown>): string {
  if (typeof row.name === 'string' && row.name.trim()) return row.name.trim().slice(0, 120);
  if (typeof row.state_json === 'string') {
    try {
      const parsed = JSON.parse(row.state_json) as { company?: { name?: unknown } };
      if (typeof parsed?.company?.name === 'string' && parsed.company.name.trim()) {
        return parsed.company.name.trim().slice(0, 120);
      }
    } catch {
      // Fallback below
    }
  }
  return 'Основная компания';
}

export function inspectSqliteSnapshot(sqlitePath: string): { dryRun: true; tables: Record<string, number> } {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  const tables: Record<string, number> = {};
  try {
    for (const tbl of TABLES_IN_ORDER) {
      if (!tableExists(db, tbl)) {
        tables[tbl] = 0;
        continue;
      }
      const row = db.prepare(`SELECT COUNT(*) as cnt FROM ${tbl}`).get() as { cnt: number };
      tables[tbl] = Number(row.cnt ?? 0);
    }
  } finally {
    db.close();
  }
  return { dryRun: true, tables };
}

export async function verifyMigrationIntegrity(
  sqlitePath: string,
  pool: PgPoolLike,
): Promise<{ ok: boolean; mismatches: Array<{ table: string; sqliteCount: number; postgresCount: number }> }> {
  const sqliteSummary = inspectSqliteSnapshot(sqlitePath);
  const mismatches: Array<{ table: string; sqliteCount: number; postgresCount: number }> = [];

  for (const tbl of TABLES_IN_ORDER) {
    const sqliteCount = sqliteSummary.tables[tbl] ?? 0;
    const pgRes = await pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM ${tbl}`);
    const postgresCount = Number(pgRes.rows[0]?.cnt ?? 0);
    if (postgresCount < sqliteCount) {
      mismatches.push({ table: tbl, sqliteCount, postgresCount });
    }
  }

  return { ok: mismatches.length === 0, mismatches };
}

export async function migrateSqliteToPostgres(options: {
  sqlitePath: string;
  dryRun?: boolean;
  pool?: PgPoolLike;
  schemaSqlPath?: string;
}): Promise<MigrationSummary> {
  const dryRun = options.dryRun ?? true;
  const snapshot = inspectSqliteSnapshot(options.sqlitePath);
  const inserted: Record<string, number> = Object.fromEntries(TABLES_IN_ORDER.map((t) => [t, 0]));

  if (dryRun) {
    return {
      dryRun: true,
      tables: snapshot.tables,
      inserted,
      integrityOk: true,
      integrityMismatches: [],
    };
  }

  let ownedPool: PgPoolLike | null = null;
  let pool = options.pool;
  if (!pool) {
    const pgConfig = buildCloudSqlPoolConfig();
    if (!pgConfig) {
      throw new Error(
        'PostgreSQL env vars (SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME, DATABASE_URL or PG*) are not set.',
      );
    }
    ownedPool = new Pool(pgConfig) as unknown as PgPoolLike;
    pool = ownedPool;
  }

  const schemaPath =
    options.schemaSqlPath ?? path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const sqlite = new DatabaseSync(options.sqlitePath, { readOnly: true });
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query(schemaSql);

    // 1. Workspaces (preserving real company name from row or state_json)
    for (const r of safeSelectAll(sqlite, 'workspaces')) {
      const res = await client.query(
        'INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES ($1, $2, $3, $4::jsonb, $5) ON CONFLICT (id) DO NOTHING',
        [r.id, extractWorkspaceName(r), r.version, r.state_json, r.updated_at],
      );
      inserted.workspaces += Number(res.rowCount ?? 0);
    }

    // 2. Backups
    for (const r of safeSelectAll(sqlite, 'backups')) {
      const res = await client.query(
        'INSERT INTO backups (id, workspace_id, version, reason, state_json, created_at) VALUES ($1, $2, $3, $4, $5::jsonb, $6) ON CONFLICT (id) DO NOTHING',
        [r.id, r.workspace_id, r.version, r.reason, r.state_json, r.created_at],
      );
      inserted.backups += Number(res.rowCount ?? 0);
    }

    // 3. Company memory
    for (const r of safeSelectAll(sqlite, 'company_memory')) {
      const res = await client.query(
        `INSERT INTO company_memory (id, workspace_id, kind, category, title, content, verification, source, module_id, entity_id, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (id) DO NOTHING`,
        [
          r.id,
          r.workspace_id,
          r.kind,
          r.category,
          r.title,
          r.content,
          r.verification,
          r.source,
          r.module_id,
          r.entity_id,
          r.created_at,
          r.updated_at,
        ],
      );
      inserted.company_memory += Number(res.rowCount ?? 0);
    }

    // 4. Events queue
    for (const r of safeSelectAll(sqlite, 'events')) {
      const res = await client.query(
        `INSERT INTO events (id, workspace_id, idempotency_key, type, severity, title, description, module_id, entity_id, responsible_employee_id, payload_json, status, attempts, max_attempts, next_run_at, lease_owner, lease_expires_at, last_error, created_at, processed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT (id) DO NOTHING`,
        [
          r.id,
          r.workspace_id,
          r.idempotency_key,
          r.type,
          r.severity,
          r.title,
          r.description,
          r.module_id,
          r.entity_id,
          r.responsible_employee_id,
          r.payload_json,
          r.status,
          r.attempts,
          r.max_attempts,
          r.next_run_at,
          r.lease_owner,
          r.lease_expires_at,
          r.last_error,
          r.created_at,
          r.processed_at,
        ],
      );
      inserted.events += Number(res.rowCount ?? 0);
    }

    // 5. Workflow runs
    for (const r of safeSelectAll(sqlite, 'workflow_runs')) {
      const res = await client.query(
        `INSERT INTO workflow_runs (id, workspace_id, event_id, rule_id, rule_name, status, steps_json, error, started_at, completed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
        [
          r.id,
          r.workspace_id,
          r.event_id,
          r.rule_id,
          r.rule_name,
          r.status,
          r.steps_json,
          r.error,
          r.started_at,
          r.completed_at,
        ],
      );
      inserted.workflow_runs += Number(res.rowCount ?? 0);
    }

    // 6. Approvals
    for (const r of safeSelectAll(sqlite, 'approvals')) {
      const res = await client.query(
        `INSERT INTO approvals (id, workspace_id, source, trigger_text, action_type, permission_level, title, description, reasoning, module_id, target_entity_id, payload_json, payload_hash, status, result_message, executed_once, created_at, updated_at, expires_at, decided_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT (id) DO NOTHING`,
        [
          r.id,
          r.workspace_id,
          r.source,
          r.trigger_text,
          r.action_type,
          r.permission_level,
          r.title,
          r.description,
          r.reasoning,
          r.module_id,
          r.target_entity_id,
          r.payload_json,
          r.payload_hash,
          r.status,
          r.result_message,
          Boolean(r.executed_once),
          r.created_at,
          r.updated_at,
          r.expires_at,
          r.decided_by,
        ],
      );
      inserted.approvals += Number(res.rowCount ?? 0);
    }

    // 7. Immutable audit
    for (const r of safeSelectAll(sqlite, 'immutable_audit')) {
      const res = await client.query(
        `INSERT INTO immutable_audit (id, workspace_id, timestamp, actor_type, actor_id, initiating_event, target_module, target_entity_id, operation, permission_level, permission_decision, approval_id, payload_hash, status, result_summary, error_message)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (id) DO NOTHING`,
        [
          r.id,
          r.workspace_id,
          r.timestamp,
          r.actor_type,
          r.actor_id,
          r.initiating_event,
          r.target_module,
          r.target_entity_id,
          r.operation,
          r.permission_level,
          r.permission_decision,
          r.approval_id,
          r.payload_hash,
          r.status,
          r.result_summary,
          r.error_message,
        ],
      );
      inserted.immutable_audit += Number(res.rowCount ?? 0);
    }

    // 8. Idempotency keys
    for (const r of safeSelectAll(sqlite, 'idempotency_keys')) {
      const res = await client.query(
        `INSERT INTO idempotency_keys (key, workspace_id, result_json, created_at)
         VALUES ($1,$2,$3::jsonb,$4) ON CONFLICT (key) DO NOTHING`,
        [r.key, r.workspace_id, r.result_json, r.created_at],
      );
      inserted.idempotency_keys += Number(res.rowCount ?? 0);
    }

    // 9. Provider webhooks (composite tenant PK)
    for (const r of safeSelectAll(sqlite, 'provider_webhooks')) {
      const res = await client.query(
        `INSERT INTO provider_webhooks (workspace_id, channel, external_message_id, received_at)
         VALUES ($1,$2,$3,$4) ON CONFLICT (workspace_id, channel, external_message_id) DO NOTHING`,
        [r.workspace_id, r.channel, r.external_message_id, r.received_at],
      );
      inserted.provider_webhooks += Number(res.rowCount ?? 0);
    }

    // 10. Webhook quarantine
    for (const r of safeSelectAll(sqlite, 'webhook_quarantine')) {
      const res = await client.query(
        `INSERT INTO webhook_quarantine (id, channel, external_message_id, sender_external_id, reason, payload_json, received_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT (id) DO NOTHING`,
        [
          r.id,
          r.channel,
          r.external_message_id,
          r.sender_external_id,
          r.reason,
          r.payload_json,
          r.received_at,
        ],
      );
      inserted.webhook_quarantine += Number(res.rowCount ?? 0);
    }

    // 11. Channel bindings
    for (const r of safeSelectAll(sqlite, 'channel_bindings')) {
      const res = await client.query(
        `INSERT INTO channel_bindings (id, workspace_id, channel, external_id, client_id, created_at)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (workspace_id, channel, external_id) DO NOTHING`,
        [r.id, r.workspace_id, r.channel, r.external_id, r.client_id, r.created_at],
      );
      inserted.channel_bindings += Number(res.rowCount ?? 0);
    }

    // 12. Message deliveries
    for (const r of safeSelectAll(sqlite, 'message_deliveries')) {
      const res = await client.query(
        `INSERT INTO message_deliveries (id, workspace_id, channel, conversation_id, recipient, status, external_message_id, error, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
        [
          r.id,
          r.workspace_id,
          r.channel,
          r.conversation_id,
          r.recipient,
          r.status,
          r.external_message_id,
          r.error,
          r.created_at,
          r.updated_at,
        ],
      );
      inserted.message_deliveries += Number(res.rowCount ?? 0);
    }

    // 13. Users
    for (const r of safeSelectAll(sqlite, 'users')) {
      const res = await client.query(
        `INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
        [r.id, r.email, r.name, r.role, r.workspace_id, r.password_hash, r.created_at],
      );
      inserted.users += Number(res.rowCount ?? 0);
    }

    // 14. Invitations
    for (const r of safeSelectAll(sqlite, 'invitations')) {
      const res = await client.query(
        `INSERT INTO invitations (token_hash, workspace_id, email, role, created_by, expires_at, used_at, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (token_hash) DO NOTHING`,
        [
          r.token_hash,
          r.workspace_id,
          r.email,
          r.role,
          r.created_by,
          r.expires_at,
          r.used_at,
          r.created_at,
        ],
      );
      inserted.invitations += Number(res.rowCount ?? 0);
    }

    // 15. Sessions
    for (const r of safeSelectAll(sqlite, 'sessions')) {
      const res = await client.query(
        `INSERT INTO sessions (token_hash, user_id, expires_at, created_at, revoked_at)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (token_hash) DO NOTHING`,
        [r.token_hash, r.user_id, r.expires_at, r.created_at, r.revoked_at],
      );
      inserted.sessions += Number(res.rowCount ?? 0);
    }

    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore secondary rollback error
    }
    throw err;
  } finally {
    client.release();
    sqlite.close();
  }

  try {
    const integrity = await verifyMigrationIntegrity(options.sqlitePath, pool);
    return {
      dryRun: false,
      tables: snapshot.tables,
      inserted,
      integrityOk: integrity.ok,
      integrityMismatches: integrity.mismatches,
    };
  } finally {
    if (ownedPool) {
      await ownedPool.end();
    }
  }
}

async function runCli() {
  const args = new Set(process.argv.slice(2));
  const dryRun = !args.has('--apply');
  const sqlitePath =
    process.env.SQLITE_DB_PATH || path.resolve(process.cwd(), 'data', 'company-os.sqlite');

  if (!fs.existsSync(sqlitePath)) {
    console.error(`SQLite database not found at: ${sqlitePath}`);
    process.exit(1);
  }

  const summary = await migrateSqliteToPostgres({ sqlitePath, dryRun });
  console.log('Migration summary:', JSON.stringify(summary, null, 2));
  if (!dryRun && !summary.integrityOk) {
    console.error('Migration integrity mismatches detected:', summary.integrityMismatches);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runCli().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
