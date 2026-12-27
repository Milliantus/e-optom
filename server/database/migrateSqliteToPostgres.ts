/**
 * Safe, non-destructive migration script: SQLite -> Cloud SQL PostgreSQL (All 15 tables).
 * Preserves ALL workspace IDs, real workspace names, records, relationships,
 * events, workflow runs, approvals, immutable audit log, channel bindings, users, invitations, sessions, and quarantine.
 * Uses ON CONFLICT DO NOTHING so repeated runs are idempotent and never overwrite existing production records.
 *
 * P0.1 Content-level SHA-256 Migration Integrity:
 * - Canonical record SHA-256 hashing across all 15 tables
 * - Detects matching records, missing records, extra records, content mismatches, tenant mismatches, and JSON differences
 * - Strictly distinguishes NULL vs empty string
 * - CLI commands: --inspect, --migrate, --apply, --verify, --resume, --report
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';
import { buildCloudSqlPoolConfig } from './postgresConfig.ts';
import { scrubSensitiveConnectionInfo } from './protectedTables.ts';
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

export type TableName = (typeof TABLES_IN_ORDER)[number];

export interface RecordMismatchDetail {
  table: string;
  pk?: string;
  type: 'ROW_COUNT_MISMATCH' | 'MISSING_IN_POSTGRES' | 'EXTRA_IN_POSTGRES' | 'DATA_MISMATCH' | 'TENANT_MISMATCH';
  message: string;
  sqliteCount?: number;
  postgresCount?: number;
  sqliteHash?: string;
  postgresHash?: string;
  sqliteRow?: Record<string, unknown>;
  postgresRow?: Record<string, unknown>;
  diff?: Record<string, { sqlite: unknown; postgres: unknown }>;
}

export interface TableIntegrityReport {
  table: string;
  sqliteCount: number;
  postgresCount: number;
  matchedCount: number;
  missingCount: number;
  extraCount: number;
  mismatchCount: number;
  status: 'PASSED' | 'FAILED';
}

export interface IntegrityVerificationResult {
  ok: boolean;
  tables: Record<string, TableIntegrityReport>;
  mismatches: RecordMismatchDetail[];
  totalSqliteRecords: number;
  totalPostgresRecords: number;
  totalMatchedRecords: number;
}

export interface MigrationSummary {
  dryRun: boolean;
  tables: Record<string, number>;
  inserted: Record<string, number>;
  integrityOk: boolean;
  integrityMismatches: RecordMismatchDetail[];
  integrityReport?: Record<string, TableIntegrityReport>;
}

const DATE_COLUMNS = new Set([
  'created_at',
  'updated_at',
  'expires_at',
  'used_at',
  'revoked_at',
  'next_run_at',
  'lease_expires_at',
  'processed_at',
  'started_at',
  'completed_at',
  'timestamp',
  'received_at',
  'applied_at',
]);

const JSON_COLUMNS = new Set([
  'state_json',
  'payload_json',
  'steps_json',
  'result_json',
]);

export function getRecordPrimaryKey(tableName: string, row: Record<string, unknown>): string {
  if (tableName === 'idempotency_keys') {
    return String(row.key ?? '');
  }
  if (tableName === 'invitations' || tableName === 'sessions') {
    return String(row.token_hash ?? '');
  }
  if (tableName === 'provider_webhooks') {
    return `${row.workspace_id ?? ''}:${row.channel ?? ''}:${row.external_message_id ?? ''}`;
  }
  return String(row.id ?? '');
}

export function canonicalizeJson(val: unknown): unknown {
  if (val === null) return { __type: 'null' };
  if (val === undefined) return { __type: 'undefined' };
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map(canonicalizeJson);
  }
  const obj = val as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  const sortedObj: Record<string, unknown> = {};
  for (const k of sortedKeys) {
    sortedObj[k] = canonicalizeJson(obj[k]);
  }
  return sortedObj;
}

export function normalizeValue(key: string, val: unknown): unknown {
  // Strictly distinguish null vs empty string vs undefined
  if (val === null) {
    return { __type: 'null' };
  }
  if (val === undefined) {
    return { __type: 'undefined' };
  }

  if (JSON_COLUMNS.has(key)) {
    if (typeof val === 'string') {
      try {
        const parsed = JSON.parse(val);
        return canonicalizeJson(parsed);
      } catch {
        return val;
      }
    }
    return canonicalizeJson(val);
  }

  if (DATE_COLUMNS.has(key)) {
    if (val instanceof Date) {
      return val.toISOString();
    }
    if (typeof val === 'string' && val.trim() !== '') {
      const ms = Date.parse(val);
      if (!isNaN(ms)) {
        return new Date(ms).toISOString();
      }
    }
    return val;
  }

  // Boolean normalization (e.g. 0/1 in SQLite vs false/true in Postgres)
  if (typeof val === 'number' && (val === 0 || val === 1) && (key === 'executed_once' || key.startsWith('is_') || key.startsWith('has_'))) {
    return Boolean(val);
  }

  if (typeof val === 'number') {
    return val;
  }

  if (typeof val === 'boolean') {
    return val;
  }

  if (typeof val === 'string') {
    const trimmed = val.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        const parsed = JSON.parse(trimmed);
        return canonicalizeJson(parsed);
      } catch {
        // Not valid JSON, keep as string
      }
    }
    return val;
  }

  if (Array.isArray(val)) {
    return val.map((item) => normalizeValue(key, item));
  }

  if (typeof val === 'object') {
    return canonicalizeJson(val);
  }

  return String(val);
}

export function extractWorkspaceName(row: Record<string, unknown>): string {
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
  if (typeof row.state_json === 'object' && row.state_json !== null) {
    const parsed = row.state_json as { company?: { name?: unknown } };
    if (typeof parsed?.company?.name === 'string' && parsed.company.name.trim()) {
      return parsed.company.name.trim().slice(0, 120);
    }
  }
  return 'Основная компания';
}

export function normalizeRow(table: string, rawRow: Record<string, unknown>): Record<string, unknown> {
  const norm: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(rawRow)) {
    norm[key] = normalizeValue(key, val);
  }

  // Handle workspaces: if name is not present in row, extract from state_json
  if (table === 'workspaces' && (norm.name === undefined || norm.name === null || norm.name === '')) {
    norm.name = extractWorkspaceName(rawRow);
  }

  // Handle approvals: executed_once boolean normalization
  if (table === 'approvals' && 'executed_once' in rawRow) {
    norm.executed_once = Boolean(rawRow.executed_once);
  }

  return norm;
}

export function computeCanonicalRecordHash(table: string, rawRow: Record<string, unknown>): string {
  const norm = normalizeRow(table, rawRow);
  const sortedKeys = Object.keys(norm).sort();
  const canonicalObj: Record<string, unknown> = {};
  for (const k of sortedKeys) {
    canonicalObj[k] = norm[k];
  }
  return crypto.createHash('sha256').update(JSON.stringify(canonicalObj), 'utf8').digest('hex');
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

/**
 * P0.1 Full Record-level SHA-256 Migration Integrity Verification:
 * Compares every single record between SQLite and PostgreSQL across all 15 tables.
 * Validates matched count, detects missing records, extra records, content mismatches,
 * tenant mismatches, and specific JSON/field diffs.
 */
export async function verifyMigrationIntegrity(
  sqlitePath: string,
  pool: PgPoolLike,
): Promise<IntegrityVerificationResult> {
  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  const tablesReport: Record<string, TableIntegrityReport> = {};
  const mismatches: RecordMismatchDetail[] = [];

  let totalSqlite = 0;
  let totalPostgres = 0;
  let totalMatched = 0;

  try {
    for (const tbl of TABLES_IN_ORDER) {
      const sqliteRows = safeSelectAll(sqlite, tbl);
      let pgRows: Array<Record<string, unknown>> = [];
      try {
        const pgRes = await pool.query<Record<string, unknown>>(`SELECT * FROM ${tbl}`);
        pgRows = pgRes.rows;
      } catch (err) {
        mismatches.push({
          table: tbl,
          type: 'DATA_MISMATCH',
          message: `Failed to query table ${tbl} in PostgreSQL: ${(err as Error).message}`,
        });
        tablesReport[tbl] = {
          table: tbl,
          sqliteCount: sqliteRows.length,
          postgresCount: 0,
          matchedCount: 0,
          missingCount: sqliteRows.length,
          extraCount: 0,
          mismatchCount: 0,
          status: 'FAILED',
        };
        continue;
      }

      totalSqlite += sqliteRows.length;
      totalPostgres += pgRows.length;

      const sqliteMap = new Map<string, { row: Record<string, unknown>; hash: string; norm: Record<string, unknown> }>();
      for (const r of sqliteRows) {
        const pk = getRecordPrimaryKey(tbl, r);
        const norm = normalizeRow(tbl, r);
        const sortedKeys = Object.keys(norm).sort();
        const can: Record<string, unknown> = {};
        for (const k of sortedKeys) can[k] = norm[k];
        const hash = crypto.createHash('sha256').update(JSON.stringify(can), 'utf8').digest('hex');
        sqliteMap.set(pk, { row: r, hash, norm });
      }

      const pgMap = new Map<string, { row: Record<string, unknown>; hash: string; norm: Record<string, unknown> }>();
      for (const r of pgRows) {
        const pk = getRecordPrimaryKey(tbl, r);
        const norm = normalizeRow(tbl, r);
        const sortedKeys = Object.keys(norm).sort();
        const can: Record<string, unknown> = {};
        for (const k of sortedKeys) can[k] = norm[k];
        const hash = crypto.createHash('sha256').update(JSON.stringify(can), 'utf8').digest('hex');
        pgMap.set(pk, { row: r, hash, norm });
      }

      let matchedCount = 0;
      let missingCount = 0;
      let extraCount = 0;
      let mismatchCount = 0;

      // 1. Check all SQLite records against PostgreSQL
      for (const [pk, sData] of sqliteMap.entries()) {
        const pData = pgMap.get(pk);
        if (!pData) {
          missingCount++;
          mismatches.push({
            table: tbl,
            pk,
            type: 'MISSING_IN_POSTGRES',
            message: `Record ${pk} in table ${tbl} is present in SQLite but missing in PostgreSQL`,
            sqliteCount: sqliteRows.length,
            postgresCount: pgRows.length,
            sqliteHash: sData.hash,
            sqliteRow: sData.row,
          });
          continue;
        }

        if (sData.hash === pData.hash) {
          matchedCount++;
          totalMatched++;
        } else {
          mismatchCount++;
          // Compute field diffs
          const diff: Record<string, { sqlite: unknown; postgres: unknown }> = {};
          const allKeys = Array.from(new Set([...Object.keys(sData.norm), ...Object.keys(pData.norm)]));
          for (const k of allKeys) {
            if (JSON.stringify(sData.norm[k]) !== JSON.stringify(pData.norm[k])) {
              diff[k] = { sqlite: sData.norm[k], postgres: pData.norm[k] };
            }
          }

          const isTenantMismatch = diff['workspace_id'] !== undefined;
          const type = isTenantMismatch ? 'TENANT_MISMATCH' : 'DATA_MISMATCH';

          mismatches.push({
            table: tbl,
            pk,
            type,
            message: `Record ${pk} in table ${tbl} has differing content: fields changed: [${Object.keys(diff).join(', ')}]`,
            sqliteCount: sqliteRows.length,
            postgresCount: pgRows.length,
            sqliteHash: sData.hash,
            postgresHash: pData.hash,
            sqliteRow: sData.row,
            postgresRow: pData.row,
            diff,
          });
        }
      }

      // 2. Check for extra PostgreSQL records not in SQLite
      for (const [pk, pData] of pgMap.entries()) {
        if (!sqliteMap.has(pk)) {
          extraCount++;
          mismatches.push({
            table: tbl,
            pk,
            type: 'EXTRA_IN_POSTGRES',
            message: `Record ${pk} in table ${tbl} is present in PostgreSQL but not in SQLite`,
            sqliteCount: sqliteRows.length,
            postgresCount: pgRows.length,
            postgresHash: pData.hash,
            postgresRow: pData.row,
          });
        }
      }

      tablesReport[tbl] = {
        table: tbl,
        sqliteCount: sqliteRows.length,
        postgresCount: pgRows.length,
        matchedCount,
        missingCount,
        extraCount,
        mismatchCount,
        status: missingCount === 0 && extraCount === 0 && mismatchCount === 0 ? 'PASSED' : 'FAILED',
      };
    }
  } finally {
    sqlite.close();
  }

  return {
    ok: mismatches.length === 0,
    tables: tablesReport,
    mismatches,
    totalSqliteRecords: totalSqlite,
    totalPostgresRecords: totalPostgres,
    totalMatchedRecords: totalMatched,
  };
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
      integrityReport: integrity.tables,
    };
  } finally {
    if (ownedPool) {
      await ownedPool.end();
    }
  }
}

async function runCli() {
  const args = new Set(process.argv.slice(2));
  const sqlitePath =
    process.env.SQLITE_DB_PATH || path.resolve(process.cwd(), 'data', 'company-os.sqlite');

  if (!fs.existsSync(sqlitePath)) {
    console.error(`SQLite database not found at: ${sqlitePath}`);
    process.exit(1);
  }

  // CLI commands: --inspect, --migrate, --apply, --verify, --resume, --report
  const isInspect = args.has('--inspect');
  const isVerify = args.has('--verify');
  const isReport = args.has('--report');
  const isResume = args.has('--resume');
  const isApply = args.has('--apply') || args.has('--migrate') || isResume;

  if (isInspect) {
    const snapshot = inspectSqliteSnapshot(sqlitePath);
    console.log('SQLite Snapshot (Inspect mode):');
    console.log(JSON.stringify(snapshot, null, 2));
    return;
  }

  if (isVerify) {
    const pgConfig = buildCloudSqlPoolConfig();
    if (!pgConfig) {
      console.error('PostgreSQL configuration not found in environment.');
      process.exit(1);
    }
    const pool = new Pool(pgConfig);
    try {
      const integrity = await verifyMigrationIntegrity(sqlitePath, pool as unknown as PgPoolLike);
      console.log('Integrity Verification Result:');
      console.log(JSON.stringify(integrity, null, 2));
      if (!integrity.ok) {
        process.exit(1);
      }
    } finally {
      await pool.end();
    }
    return;
  }

  const dryRun = !isApply;
  const summary = await migrateSqliteToPostgres({ sqlitePath, dryRun });

  if (isReport) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log('Migration summary:', JSON.stringify({
      dryRun: summary.dryRun,
      tables: summary.tables,
      inserted: summary.inserted,
      integrityOk: summary.integrityOk,
      mismatchCount: summary.integrityMismatches.length,
    }, null, 2));
  }

  if (!dryRun && !summary.integrityOk) {
    console.error('Migration integrity mismatches detected:', JSON.stringify(summary.integrityMismatches, null, 2));
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runCli().catch((err) => {
    const msg = scrubSensitiveConnectionInfo(err instanceof Error ? err.message : String(err));
    console.error('Migration failed:', msg);
    process.exit(1);
  });
}
