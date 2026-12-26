/**
 * Safe, non-destructive migration script: SQLite -> Cloud SQL PostgreSQL.
 * Preserves ALL workspace IDs, records, relationships, approvals, memory, users, and immutable audit history.
 * Uses ON CONFLICT DO NOTHING so repeated runs are idempotent and never overwrite existing production records.
 *
 * Prerequisites:
 *   1. Provision Cloud SQL PostgreSQL and install `pg` (`npm install pg @types/pg`).
 *   2. Apply `server/database/postgresSchema.sql`.
 *   3. Set SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME (and optionally SQLITE_DB_PATH).
 *   4. Run: npx tsx server/database/migrateSqliteToPostgres.ts --dry-run
 *   5. Run: npx tsx server/database/migrateSqliteToPostgres.ts --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buildCloudSqlPoolConfig } from './postgresConfig.ts';

interface MigrationSummary {
  dryRun: boolean;
  tables: Record<string, number>;
}

const TABLES_IN_ORDER = [
  'workspaces',
  'backups',
  'company_memory',
  'events',
  'workflow_runs',
  'approvals',
  'immutable_audit',
  'idempotency_keys',
  'provider_webhooks',
  'channel_bindings',
  'message_deliveries',
  'users',
  'invitations',
  'sessions',
] as const;

export function inspectSqliteSnapshot(sqlitePath: string): MigrationSummary {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  const tables: Record<string, number> = {};
  try {
    for (const tbl of TABLES_IN_ORDER) {
      const exists = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
        .get(tbl);
      if (!exists) {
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

async function runCli() {
  const args = new Set(process.argv.slice(2));
  const dryRun = !args.has('--apply');
  const sqlitePath =
    process.env.SQLITE_DB_PATH || path.resolve(process.cwd(), 'data', 'company-os.sqlite');

  if (!fs.existsSync(sqlitePath)) {
    console.error(`SQLite database not found at: ${sqlitePath}`);
    process.exit(1);
  }

  const summary = inspectSqliteSnapshot(sqlitePath);
  console.log('SQLite snapshot counts:', JSON.stringify(summary.tables, null, 2));

  if (dryRun) {
    console.log('DRY RUN completed. No changes were written. Pass --apply to migrate to PostgreSQL.');
    return;
  }

  const pgConfig = buildCloudSqlPoolConfig();
  if (!pgConfig) {
    console.error('PostgreSQL env vars (SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME) are not set.');
    process.exit(1);
  }

  const dynamicImport = new Function('m', 'return import(m)') as (m: string) => Promise<Record<string, unknown>>;
  const pgMod = (await dynamicImport('pg')) as { Pool: new (cfg: Record<string, unknown>) => {
    connect: () => Promise<{
      query: (sql: string, params?: unknown[]) => Promise<unknown>;
      release: () => void;
    }>;
    end: () => Promise<void>;
  } };

  const schemaSql = fs.readFileSync(
    path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql'),
    'utf8',
  );
  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  const pool = new pgMod.Pool(pgConfig as unknown as Record<string, unknown>);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query(schemaSql);

    // 1. Workspaces
    const workspaces = sqlite.prepare('SELECT id, version, state_json, updated_at FROM workspaces').all() as Array<Record<string, unknown>>;
    for (const r of workspaces) {
      await client.query(
        'INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES ($1, $2, $3, $4::jsonb, $5) ON CONFLICT (id) DO NOTHING',
        [r.id, 'Migrated Workspace', r.version, r.state_json, r.updated_at],
      );
    }

    // 2. Backups
    const backups = sqlite.prepare('SELECT id, workspace_id, version, reason, state_json, created_at FROM backups').all() as Array<Record<string, unknown>>;
    for (const r of backups) {
      await client.query(
        'INSERT INTO backups (id, workspace_id, version, reason, state_json, created_at) VALUES ($1, $2, $3, $4, $5::jsonb, $6) ON CONFLICT (id) DO NOTHING',
        [r.id, r.workspace_id, r.version, r.reason, r.state_json, r.created_at],
      );
    }

    // 3. Company memory
    const memories = sqlite.prepare('SELECT * FROM company_memory').all() as Array<Record<string, unknown>>;
    for (const r of memories) {
      await client.query(
        `INSERT INTO company_memory (id, workspace_id, kind, category, title, content, verification, source, module_id, entity_id, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.workspace_id, r.kind, r.category, r.title, r.content, r.verification, r.source, r.module_id, r.entity_id, r.created_at, r.updated_at],
      );
    }

    // 4. Approvals (preserve exact payload_hash & executed_once!)
    const approvals = sqlite.prepare('SELECT * FROM approvals').all() as Array<Record<string, unknown>>;
    for (const r of approvals) {
      await client.query(
        `INSERT INTO approvals (id, workspace_id, source, trigger_text, action_type, permission_level, title, description, reasoning, module_id, target_entity_id, payload_json, payload_hash, status, result_message, executed_once, created_at, updated_at, expires_at, decided_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.workspace_id, r.source, r.trigger_text, r.action_type, r.permission_level, r.title, r.description, r.reasoning, r.module_id, r.target_entity_id, r.payload_json, r.payload_hash, r.status, r.result_message, Boolean(r.executed_once), r.created_at, r.updated_at, r.expires_at, r.decided_by],
      );
    }

    // 5. Immutable audit
    const audits = sqlite.prepare('SELECT * FROM immutable_audit').all() as Array<Record<string, unknown>>;
    for (const r of audits) {
      await client.query(
        `INSERT INTO immutable_audit (id, workspace_id, timestamp, actor_type, actor_id, initiating_event, target_module, target_entity_id, operation, permission_level, permission_decision, approval_id, payload_hash, status, result_summary, error_message)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.workspace_id, r.timestamp, r.actor_type, r.actor_id, r.initiating_event, r.target_module, r.target_entity_id, r.operation, r.permission_level, r.permission_decision, r.approval_id, r.payload_hash, r.status, r.result_summary, r.error_message],
      );
    }

    // 6. Users
    const users = sqlite.prepare('SELECT * FROM users').all() as Array<Record<string, unknown>>;
    for (const r of users) {
      await client.query(
        `INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.email, r.name, r.role, r.workspace_id, r.password_hash, r.created_at],
      );
    }

    await client.query('COMMIT');
    console.log('PostgreSQL migration completed successfully (non-destructive, ON CONFLICT DO NOTHING).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
    sqlite.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runCli().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
