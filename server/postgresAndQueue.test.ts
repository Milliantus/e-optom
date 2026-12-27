import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server.ts';
import { CompanyDatabase, DEFAULT_WORKSPACE_ID, OwnerExistsError, ConflictError } from './db.ts';
import {
  assertProductionStorageConfigured,
  buildCloudSqlPoolConfig,
  inspectStorageEnvironment,
} from './database/postgresConfig.ts';
import {
  PostgresCompanyStorage,
  type PgClientLike,
  type PgPoolLike,
  type PgQueryResult,
} from './database/postgresStorage.ts';
import { ALL_PROTECTED_TABLES } from './database/protectedTables.ts';
import {
  TABLES_IN_ORDER,
  migrateSqliteToPostgres,
  verifyMigrationIntegrity,
} from './database/migrateSqliteToPostgres.ts';
import {
  EventWorker,
  GoogleCloudTasksQueue,
  GooglePubSubQueue,
  signWorkerPushPayload,
} from './worker.ts';

const execFileAsync = promisify(execFile);

function tmpDbPath(label: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `company-os-p1-${label}-`));
  return path.join(dir, 'test.sqlite');
}

/**
 * Stateful transactional in-memory Postgres engine implementing PgPoolLike
 * for deterministic P1 tests without external Cloud SQL network dependency.
 */
class RelationalMockPostgresPool implements PgPoolLike {
  tables = new Map<string, Array<Record<string, unknown>>>();
  snapshot: Map<string, Array<Record<string, unknown>>> | null = null;
  inTx = false;
  activeTenantId: string | null = null;
  activeSystemScope: string | null = null;
  poolEnded = false;
  failNextSelect1 = false;
  failOnSqlMatch: string | null = null;
  sqlLog: string[] = [];

  constructor() {
    for (const tbl of TABLES_IN_ORDER) {
      this.tables.set(tbl, []);
    }
  }

  private cloneTables(): Map<string, Array<Record<string, unknown>>> {
    const copy = new Map<string, Array<Record<string, unknown>>>();
    for (const [k, rows] of this.tables.entries()) {
      copy.set(k, rows.map((r) => structuredClone(r)));
    }
    return copy;
  }

  private rowsOf(tbl: string): Array<Record<string, unknown>> {
    const r = this.tables.get(tbl);
    if (!r) throw new Error(`Unknown table ${tbl}`);
    return r;
  }

  async connect(): Promise<PgClientLike> {
    return {
      query: <R = Record<string, unknown>>(sql: string, params?: unknown[]) =>
        this.query<R>(sql, params),
      release: () => {
        // No-op
      },
    };
  }

  async end(): Promise<void> {
    this.poolEnded = true;
  }

  async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<PgQueryResult<R>> {
    const trimmed = sql.trim();
    const norm = trimmed.replace(/\s+/g, ' ');
    this.sqlLog.push(norm);

    if (this.failOnSqlMatch && norm.includes(this.failOnSqlMatch)) {
      throw new Error(`Injected SQL failure matching: ${this.failOnSqlMatch}`);
    }

    if (norm === 'BEGIN') {
      this.snapshot = this.cloneTables();
      this.inTx = true;
      this.activeTenantId = null;
      this.activeSystemScope = null;
      return { rows: [], rowCount: 0 };
    }
    if (norm === 'COMMIT') {
      this.snapshot = null;
      this.inTx = false;
      this.activeTenantId = null;
      this.activeSystemScope = null;
      return { rows: [], rowCount: 0 };
    }
    if (norm === 'ROLLBACK') {
      if (this.snapshot) {
        this.tables = this.snapshot;
      }
      this.snapshot = null;
      this.inTx = false;
      this.activeTenantId = null;
      this.activeSystemScope = null;
      return { rows: [], rowCount: 0 };
    }
    if (norm.includes("set_config('app.current_workspace_id'")) {
      this.activeTenantId = typeof params[0] === 'string' && params[0].trim() ? params[0] : null;
      return { rows: [{ set_config: this.activeTenantId } as unknown as R], rowCount: 1 };
    }
    if (norm.includes("set_config('app.system_scope'")) {
      this.activeSystemScope = typeof params[0] === 'string' && params[0].trim() ? params[0] : null;
      return { rows: [{ set_config: this.activeSystemScope } as unknown as R], rowCount: 1 };
    }
    if (norm.includes('FROM pg_roles') && norm.includes('pg_has_role')) {
      return { rows: [], rowCount: 0 };
    }
    if (norm.includes('FROM pg_roles')) {
      return {
        rows: [
          {
            current_user: 'bos_app_runtime',
            rolsuper: false,
            rolbypassrls: false,
          } as unknown as R,
        ],
        rowCount: 1,
      };
    }
    if (norm.includes('FROM pg_tables') && norm.includes('tableowner = current_user')) {
      return { rows: [], rowCount: 0 };
    }
    if (norm.includes('FROM pg_class') && norm.includes('relforcerowsecurity')) {
      return {
        rows: ALL_PROTECTED_TABLES.map((tbl) => ({
          relname: tbl,
          relrowsecurity: true,
          relforcerowsecurity: true,
        })) as unknown as R[],
        rowCount: ALL_PROTECTED_TABLES.length,
      };
    }
    if (norm.startsWith('SELECT 1')) {
      if (this.failNextSelect1) {
        this.failNextSelect1 = false;
        throw new Error('ECONNREFUSED 127.0.0.1:5432');
      }
      return { rows: [{ ok: 1 } as unknown as R], rowCount: 1 };
    }
    if (norm.includes('pg_advisory_xact_lock')) {
      return { rows: [], rowCount: 1 };
    }
    if (norm.includes('CREATE TABLE IF NOT EXISTS') || norm.includes('DO $$')) {
      return { rows: [], rowCount: 0 };
    }

    // Narrow SECURITY DEFINER system lookup functions
    if (norm.includes('sys_count_users()')) {
      return { rows: [{ cnt: this.rowsOf('users').length } as unknown as R], rowCount: 1 };
    }
    if (norm.includes('sys_workspace_exists($1)')) {
      const exists = this.rowsOf('workspaces').some((w) => w.id === params[0]);
      return { rows: [{ exists } as unknown as R], rowCount: 1 };
    }
    if (norm.includes('sys_list_workspace_ids()')) {
      const ids = this.rowsOf('workspaces')
        .map((w) => ({ id: String(w.id) }))
        .sort((a, b) => a.id.localeCompare(b.id));
      return { rows: ids as unknown as R[], rowCount: ids.length };
    }
    if (norm.includes('sys_authenticate_user_lookup($1)')) {
      const email = String(params[0] ?? '').trim().toLowerCase();
      const u = this.rowsOf('users').find((r) => String(r.email).toLowerCase() === email);
      return { rows: u ? [structuredClone(u) as unknown as R] : [], rowCount: u ? 1 : 0 };
    }
    if (norm.includes('sys_validate_session_lookup($1)')) {
      const s = this.rowsOf('sessions').find((r) => r.token_hash === params[0]);
      if (!s) return { rows: [], rowCount: 0 };
      const u = this.rowsOf('users').find((r) => r.id === s.user_id);
      if (!u) return { rows: [], rowCount: 0 };
      return {
        rows: [{ ...structuredClone(u), expires_at: s.expires_at, revoked_at: s.revoked_at } as unknown as R],
        rowCount: 1,
      };
    }
    if (norm.includes('sys_resolve_invitation_workspace($1)')) {
      const inv = this.rowsOf('invitations').find((r) => r.token_hash === params[0]);
      return { rows: [{ workspace_id: inv ? String(inv.workspace_id) : null } as unknown as R], rowCount: 1 };
    }
    if (norm.includes('sys_resolve_user_workspace($1)')) {
      const u = this.rowsOf('users').find((r) => r.id === params[0]);
      return { rows: [{ workspace_id: u ? String(u.workspace_id) : null } as unknown as R], rowCount: 1 };
    }
    if (norm.includes('sys_resolve_session_workspace($1)')) {
      const s = this.rowsOf('sessions').find((r) => r.token_hash === params[0]);
      const u = s ? this.rowsOf('users').find((r) => r.id === s.user_id) : null;
      return { rows: [{ workspace_id: u ? String(u.workspace_id) : null } as unknown as R], rowCount: 1 };
    }
    if (norm.includes('sys_resolve_channel_binding($1, $2)')) {
      const matches = this.rowsOf('channel_bindings')
        .filter((r) => r.channel === params[0] && r.external_id === params[1])
        .map((r) => ({ workspace_id: r.workspace_id, client_id: r.client_id }));
      return { rows: matches as unknown as R[], rowCount: matches.length };
    }
    if (norm.includes('sys_resolve_delivery_workspaces($1, $2)')) {
      const matches = this.rowsOf('message_deliveries').filter(
        (r) => r.channel === params[0] && r.external_message_id === params[1],
      );
      const uniqueWs = [...new Set(matches.map((m) => String(m.workspace_id)))].map((ws) => ({ workspace_id: ws }));
      return { rows: uniqueWs as unknown as R[], rowCount: uniqueWs.length };
    }
    if (norm.includes('sys_peek_next_due_event_workspace($1)')) {
      const nowIso = String(params[0]);
      const cand = this.rowsOf('events')
        .filter(
          (r) =>
            (r.status === 'pending' && String(r.next_run_at) <= nowIso) ||
            (r.status === 'processing' && (!r.lease_expires_at || String(r.lease_expires_at) <= nowIso)),
        )
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0];
      return { rows: [{ workspace_id: cand ? String(cand.workspace_id) : null } as unknown as R], rowCount: 1 };
    }
    if (norm.includes('sys_resolve_event_workspace($1)')) {
      const e = this.rowsOf('events').find((r) => r.id === params[0]);
      return { rows: [{ workspace_id: e ? String(e.workspace_id) : null } as unknown as R], rowCount: 1 };
    }

    // COUNT(*) FROM <table>
    const countMatch = /^SELECT COUNT\(\*\)(?:::text)? AS cnt FROM (\w+)(?: WHERE (.+))?$/i.exec(norm);
    if (countMatch) {
      const tbl = countMatch[1];
      const where = countMatch[2];
      let rows = this.rowsOf(tbl);
      if (where?.includes('workspace_id = $1')) {
        rows = rows.filter((r) => r.workspace_id === params[0]);
      }
      return { rows: [{ cnt: String(rows.length) } as unknown as R], rowCount: rows.length };
    }

    // INSERT INTO ...
    if (/^INSERT INTO /i.test(norm)) {
      return this.execInsert<R>(norm, params);
    }

    // SELECT queries
    if (/^SELECT /i.test(norm)) {
      return this.execSelect<R>(norm, params);
    }

    // UPDATE queries
    if (/^UPDATE /i.test(norm) || /^WITH candidate AS/i.test(norm)) {
      return this.execUpdate<R>(norm, params);
    }

    // DELETE queries
    if (/^DELETE FROM /i.test(norm)) {
      return this.execDelete<R>(norm, params);
    }

    throw new Error(`Unsupported mock SQL: ${norm.slice(0, 140)}`);
  }

  private execInsert<R>(norm: string, params: unknown[]): PgQueryResult<R> {
    const m = /^INSERT INTO (\w+)\s*\(([^)]+)\)\s*VALUES/i.exec(norm);
    if (!m) throw new Error(`Bad INSERT syntax: ${norm}`);
    const tbl = m[1];
    const cols = m[2].split(',').map((s) => s.trim());
    const rows = this.rowsOf(tbl);
    const onConflictDoNothing = /ON CONFLICT(?:\s*\([^)]+\))?\s+DO NOTHING/i.test(norm);

    const obj: Record<string, unknown> = {};
    // Map positional params and literal constants ('pending', 0, FALSE, NULL, 1)
    const valuesMatch = /VALUES\s*\(([^;]+?)\)(?:\s+ON CONFLICT|$)/i.exec(norm);
    const valTokens = valuesMatch ? valuesMatch[1].split(',').map((s) => s.trim()) : [];
    for (let i = 0; i < cols.length; i++) {
      const col = cols[i];
      const tok = valTokens[i] ?? `$${i + 1}`;
      const pMatch = /^\$(\d+)/.exec(tok);
      if (pMatch) {
        obj[col] = params[Number(pMatch[1]) - 1];
      } else if (tok === "'pending'") {
        obj[col] = 'pending';
      } else if (tok === '0') {
        obj[col] = 0;
      } else if (tok === '1') {
        obj[col] = 1;
      } else if (tok === 'FALSE') {
        obj[col] = false;
      } else if (tok === 'TRUE') {
        obj[col] = true;
      } else if (tok === 'NULL') {
        obj[col] = null;
      } else {
        obj[col] = tok.replace(/^'|'$/g, '');
      }
    }

    if (tbl === 'workspaces' && rows.some((r) => r.id === obj.id)) {
      if (onConflictDoNothing) return { rows: [], rowCount: 0 };
      throw new Error('duplicate key value violates unique constraint "workspaces_pkey"');
    }
    if (tbl === 'provider_webhooks') {
      const dup = rows.some(
        (r) =>
          r.workspace_id === obj.workspace_id &&
          r.channel === obj.channel &&
          r.external_message_id === obj.external_message_id,
      );
      if (dup) {
        if (onConflictDoNothing) return { rows: [], rowCount: 0 };
        throw new Error('duplicate key value violates unique constraint "provider_webhooks_pkey"');
      }
    }
    if (tbl === 'channel_bindings') {
      const existing = rows.find(
        (r) =>
          r.workspace_id === obj.workspace_id &&
          r.channel === obj.channel &&
          r.external_id === obj.external_id,
      );
      if (existing) {
        if (/DO UPDATE SET client_id/i.test(norm)) {
          existing.client_id = obj.client_id;
          return { rows: [], rowCount: 1 };
        }
        if (onConflictDoNothing) return { rows: [], rowCount: 0 };
        throw new Error('duplicate channel_binding');
      }
    }
    if (tbl === 'users') {
      if (rows.some((r) => r.id === obj.id || r.email === obj.email)) {
        if (onConflictDoNothing) return { rows: [], rowCount: 0 };
        throw new Error('duplicate user email or id');
      }
      if (obj.role === 'owner' && rows.some((r) => r.role === 'owner')) {
        if (/ON CONFLICT DO NOTHING/i.test(norm)) return { rows: [], rowCount: 0 };
        throw new Error('duplicate key value violates unique constraint "idx_users_single_owner"');
      }
    }
    if (['backups', 'company_memory', 'events', 'workflow_runs', 'approvals', 'immutable_audit', 'webhook_quarantine', 'message_deliveries'].includes(tbl)) {
      if (rows.some((r) => r.id === obj.id)) {
        if (onConflictDoNothing) return { rows: [], rowCount: 0 };
        throw new Error(`duplicate id in ${tbl}`);
      }
    }
    if (['invitations', 'sessions'].includes(tbl) && rows.some((r) => r.token_hash === obj.token_hash)) {
      if (onConflictDoNothing) return { rows: [], rowCount: 0 };
      throw new Error(`duplicate token_hash in ${tbl}`);
    }
    if (tbl === 'idempotency_keys' && rows.some((r) => r.key === obj.key)) {
      if (onConflictDoNothing) return { rows: [], rowCount: 0 };
      throw new Error('duplicate idempotency_key');
    }

    rows.push(obj);
    return { rows: [], rowCount: 1 };
  }

  private execSelect<R>(norm: string, params: unknown[]): PgQueryResult<R> {
    if (norm.startsWith('SELECT u.id, u.email') && norm.includes('FROM sessions s JOIN users u')) {
      const s = this.rowsOf('sessions').find((r) => r.token_hash === params[0]);
      if (!s) return { rows: [], rowCount: 0 };
      const u = this.rowsOf('users').find((r) => r.id === s.user_id);
      if (!u) return { rows: [], rowCount: 0 };
      return {
        rows: [{ ...u, expires_at: s.expires_at, revoked_at: s.revoked_at } as unknown as R],
        rowCount: 1,
      };
    }

    if (norm.startsWith('SELECT status, COUNT(*)::text AS cnt FROM events')) {
      const rows = this.rowsOf('events').filter((r) => r.workspace_id === params[0]);
      const counts = new Map<string, number>();
      for (const r of rows) {
        counts.set(String(r.status), (counts.get(String(r.status)) ?? 0) + 1);
      }
      const out = [...counts.entries()].map(([status, cnt]) => ({ status, cnt: String(cnt) }));
      return { rows: out as unknown as R[], rowCount: out.length };
    }

    if (norm.startsWith('SELECT processed_at FROM events WHERE workspace_id = $1 AND status = \'completed\'')) {
      const rows = this.rowsOf('events')
        .filter((r) => r.workspace_id === params[0] && r.status === 'completed' && r.processed_at)
        .sort((a, b) => String(b.processed_at).localeCompare(String(a.processed_at)));
      return { rows: rows.slice(0, 1) as unknown as R[], rowCount: rows.length > 0 ? 1 : 0 };
    }

    if (norm.includes('SELECT DISTINCT workspace_id FROM message_deliveries')) {
      const matches = this.rowsOf('message_deliveries').filter(
        (r) => r.channel === params[0] && r.external_message_id === params[1],
      );
      const uniqueWs = [...new Set(matches.map((m) => String(m.workspace_id)))].map((ws) => ({ workspace_id: ws }));
      return { rows: uniqueWs as unknown as R[], rowCount: uniqueWs.length };
    }

    const tblMatch = /FROM (\w+)/i.exec(norm);
    if (!tblMatch) throw new Error(`Cannot parse SELECT table: ${norm}`);
    const tbl = tblMatch[1];
    let rows = [...this.rowsOf(tbl)];

    if (norm.includes('WHERE id = $1 AND workspace_id = $2')) {
      rows = rows.filter((r) => r.id === params[0] && r.workspace_id === params[1]);
    } else if (norm.includes('WHERE id = $1')) {
      rows = rows.filter((r) => r.id === params[0]);
    } else if (norm.includes('WHERE idempotency_key = $1 AND workspace_id = $2')) {
      rows = rows.filter((r) => r.idempotency_key === params[0] && r.workspace_id === params[1]);
    } else if (norm.includes('WHERE idempotency_key = $1')) {
      rows = rows.filter((r) => r.idempotency_key === params[0]);
    } else if (norm.includes('WHERE email = $1')) {
      rows = rows.filter((r) => r.email === params[0]);
    } else if (norm.includes('WHERE token_hash = $1 AND workspace_id = $2')) {
      rows = rows.filter((r) => r.token_hash === params[0] && r.workspace_id === params[1]);
    } else if (norm.includes('WHERE token_hash = $1')) {
      rows = rows.filter((r) => r.token_hash === params[0]);
    } else if (norm.includes('WHERE key = $1 AND workspace_id = $2')) {
      rows = rows.filter((r) => r.key === params[0] && r.workspace_id === params[1]);
    } else if (norm.includes('WHERE key = $1')) {
      rows = rows.filter((r) => r.key === params[0]);
    } else if (norm.includes('WHERE workspace_id = $1 AND status = $2')) {
      rows = rows.filter((r) => r.workspace_id === params[0] && r.status === params[1]);
    } else if (norm.includes('WHERE workspace_id = $1 AND channel = $2 AND external_id = $3')) {
      rows = rows.filter(
        (r) => r.workspace_id === params[0] && r.channel === params[1] && r.external_id === params[2],
      );
    } else if (norm.includes('WHERE channel = $1 AND external_id = $2')) {
      rows = rows.filter((r) => r.channel === params[0] && r.external_id === params[1]);
    } else if (norm.includes('WHERE workspace_id = $1')) {
      rows = rows.filter((r) => r.workspace_id === params[0]);
    }

    rows = rows.map((r) => structuredClone(r));
    return { rows: rows as unknown as R[], rowCount: rows.length };
  }

  private execUpdate<R>(norm: string, params: unknown[]): PgQueryResult<R> {
    if (norm.startsWith('WITH candidate AS')) {
      const [nowIso, leaseOwner, leaseExpires, targetWs] = params as [string, string, string, string | undefined];
      const rows = this.rowsOf('events');
      const cand = rows
        .filter(
          (r) =>
            (!targetWs || r.workspace_id === targetWs) &&
            ((r.status === 'pending' && String(r.next_run_at) <= nowIso) ||
              (r.status === 'processing' && (!r.lease_expires_at || String(r.lease_expires_at) <= nowIso))),
        )
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0];
      if (!cand) return { rows: [], rowCount: 0 };
      cand.status = 'processing';
      cand.attempts = Number(cand.attempts) + 1;
      cand.lease_owner = leaseOwner;
      cand.lease_expires_at = leaseExpires;
      return { rows: [structuredClone(cand) as unknown as R], rowCount: 1 };
    }

    if (norm.startsWith('UPDATE workspaces SET name = $1, version = $2')) {
      const row = this.rowsOf('workspaces').find((r) => r.id === params[4]);
      if (!row) return { rows: [], rowCount: 0 };
      row.name = params[0];
      row.version = params[1];
      row.state_json = params[2];
      row.updated_at = params[3];
      return { rows: [], rowCount: 1 };
    }

    if (norm.startsWith('UPDATE workspaces SET name = $1, state_json = $2')) {
      const row = this.rowsOf('workspaces').find((r) => r.id === params[3]);
      if (!row) return { rows: [], rowCount: 0 };
      row.name = params[0];
      row.state_json = params[1];
      row.updated_at = params[2];
      return { rows: [], rowCount: 1 };
    }

    if (norm.includes("UPDATE events SET status = 'completed'")) {
      const row = this.rowsOf('events').find((r) => r.id === params[1]);
      if (!row) return { rows: [], rowCount: 0 };
      row.status = 'completed';
      row.processed_at = params[0];
      row.last_error = null;
      row.lease_owner = null;
      row.lease_expires_at = null;
      return { rows: [], rowCount: 1 };
    }

    if (norm.startsWith('UPDATE events SET status = \'pending\'')) {
      let count = 0;
      const nowIso = String(params[0]);
      for (const r of this.rowsOf('events')) {
        if (r.status === 'processing' && (!r.lease_expires_at || String(r.lease_expires_at) <= nowIso)) {
          r.status = 'pending';
          r.lease_owner = null;
          r.lease_expires_at = null;
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }

    if (norm.startsWith('UPDATE approvals SET status = \'executing\'')) {
      const [decidedBy, now, id, wsId] = params as [string, string, string, string];
      const row = this.rowsOf('approvals').find(
        (r) =>
          r.id === id &&
          r.workspace_id === wsId &&
          r.status === 'pending' &&
          !r.executed_once &&
          String(r.expires_at) >= now,
      );
      if (!row) return { rows: [], rowCount: 0 };
      row.status = 'executing';
      row.executed_once = true;
      row.decided_by = decidedBy;
      row.updated_at = now;
      return { rows: [], rowCount: 1 };
    }

    if (norm.startsWith('UPDATE approvals SET status = $1, result_message = $2, updated_at = $3')) {
      const [finalStatus, msg, now, id, wsId] = params as [string, string, string, string, string];
      const row = this.rowsOf('approvals').find(
        (r) => r.id === id && r.workspace_id === wsId && r.status === 'executing',
      );
      if (!row) return { rows: [], rowCount: 0 };
      row.status = finalStatus;
      row.result_message = msg;
      row.updated_at = now;
      return { rows: [], rowCount: 1 };
    }

    if (norm.startsWith('UPDATE approvals SET status = \'requires_manual_recovery\'')) {
      let count = 0;
      const now = String(params[0]);
      const wsId = params.length === 3 ? String(params[1]) : undefined;
      const cutoff = params.length === 3 ? String(params[2]) : String(params[1]);
      for (const r of this.rowsOf('approvals')) {
        if (
          r.status === 'executing' &&
          (!wsId || r.workspace_id === wsId) &&
          String(r.updated_at) <= cutoff
        ) {
          r.status = 'requires_manual_recovery';
          r.updated_at = now;
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }

    if (norm.startsWith('UPDATE approvals SET status = $1, result_message = $2, decided_by = $3')) {
      const [nextStatus, msg, decidedBy, now, id, wsId, expected] = params as [
        string,
        string,
        string,
        string,
        string,
        string,
        string[],
      ];
      const row = this.rowsOf('approvals').find(
        (r) => r.id === id && r.workspace_id === wsId && expected.includes(String(r.status)),
      );
      if (!row) return { rows: [], rowCount: 0 };
      row.status = nextStatus;
      row.result_message = msg;
      row.decided_by = decidedBy;
      row.updated_at = now;
      return { rows: [], rowCount: 1 };
    }

    if (norm.startsWith('UPDATE sessions SET revoked_at = $1 WHERE token_hash = $2')) {
      const row = this.rowsOf('sessions').find((r) => r.token_hash === params[1]);
      if (!row) return { rows: [], rowCount: 0 };
      row.revoked_at = params[0];
      return { rows: [], rowCount: 1 };
    }

    if (norm.startsWith('UPDATE sessions SET revoked_at = $1 WHERE user_id = $2')) {
      let cnt = 0;
      for (const r of this.rowsOf('sessions')) {
        if (r.user_id === params[1] && !r.revoked_at) {
          r.revoked_at = params[0];
          cnt += 1;
        }
      }
      return { rows: [], rowCount: cnt };
    }

    throw new Error(`Unsupported UPDATE: ${norm}`);
  }

  private execDelete<R>(norm: string, params: unknown[]): PgQueryResult<R> {
    if (norm.startsWith('DELETE FROM company_memory WHERE id = $1 AND workspace_id = $2')) {
      const rows = this.rowsOf('company_memory');
      const idx = rows.findIndex((r) => r.id === params[0] && r.workspace_id === params[1]);
      if (idx === -1) return { rows: [], rowCount: 0 };
      rows.splice(idx, 1);
      return { rows: [], rowCount: 1 };
    }
    if (norm.startsWith('DELETE FROM sessions WHERE token_hash = $1')) {
      const rows = this.rowsOf('sessions');
      const idx = rows.findIndex((r) => r.token_hash === params[0]);
      if (idx === -1) return { rows: [], rowCount: 0 };
      rows.splice(idx, 1);
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`Unsupported DELETE: ${norm}`);
  }
}

test('P1.1: production fails cleanly without PostgreSQL config and resolves SQL_*/DATABASE_URL/PG* uniformly', async () => {
  assert.throws(
    () => assertProductionStorageConfigured({ NODE_ENV: 'production' }),
    /CRITICAL STARTUP BLOCKER/,
  );

  // Real subprocess check: NODE_ENV=production without Postgres env vars MUST exit non-zero without SQLite fallback
  let exitCode = 0;
  let stderr = '';
  try {
    await execFileAsync('npx', ['--yes', 'tsx', 'server.ts'], {
      cwd: process.cwd(),
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: 'production',
      },
      timeout: 10_000,
    });
  } catch (err) {
    const e = err as { code?: number; stderr?: string };
    exitCode = Number(e.code ?? 1);
    stderr = String(e.stderr ?? '');
  }
  assert.notEqual(exitCode, 0);
  assert.ok(stderr.includes('CRITICAL STARTUP BLOCKER') || stderr.includes('server_start_failed'));

  // Config normalization across all 3 env conventions
  assert.equal(inspectStorageEnvironment({ NODE_ENV: 'development' }).mode, 'development_sqlite');
  const sqlCfg = buildCloudSqlPoolConfig({
    NODE_ENV: 'production',
    SQL_HOST: '10.0.0.5',
    SQL_USER: 'appuser',
    SQL_PASSWORD: 'secret',
    SQL_DB_NAME: 'business_os',
    SQL_SSL: 'true',
  });
  assert.equal(sqlCfg?.host, '10.0.0.5');
  assert.deepEqual(sqlCfg?.ssl, { rejectUnauthorized: true });

  const urlCfg = buildCloudSqlPoolConfig({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://u:p@db.internal:5432/bos',
  });
  assert.equal(urlCfg?.connectionString, 'postgres://u:p@db.internal:5432/bos');

  const pgCfg = buildCloudSqlPoolConfig({
    NODE_ENV: 'production',
    PGHOST: 'pg.local',
    PGUSER: 'pguser',
    PGPASSWORD: 'pg',
    PGDATABASE: 'pgdb',
  });
  assert.equal(pgCfg?.host, 'pg.local');
});

test('P1.2: PostgresCompanyStorage implements async CRUD, optimistic 409 lock, multi-tenant isolation, single-owner lock, HTTP routes & health', async () => {
  const pool = new RelationalMockPostgresPool();
  const pgStorage = new PostgresCompanyStorage({ pool });
  await pgStorage.init();

  try {
    assert.equal(await pgStorage.workspaceExists(DEFAULT_WORKSPACE_ID), true);
    await pgStorage.ensureWorkspace('ws-pg-alpha', 'Завод Альфа', true);
    await pgStorage.ensureWorkspace('ws-pg-beta', 'Завод Бета', true);

    const alpha = await pgStorage.getWorkspace('ws-pg-alpha');
    const saved = await pgStorage.saveWorkspace(alpha.state, alpha.version, 'ws-pg-alpha');
    assert.equal(saved.version, alpha.version + 1);

    await assert.rejects(
      () => pgStorage.saveWorkspace(alpha.state, alpha.version, 'ws-pg-alpha'),
      (err: unknown) => err instanceof ConflictError,
    );

    // Multi-tenant webhook composite key isolation
    assert.equal(await pgStorage.registerWebhookMessage('ext-shared', 'whatsapp', 'ws-pg-alpha'), true);
    assert.equal(await pgStorage.registerWebhookMessage('ext-shared', 'whatsapp', 'ws-pg-alpha'), false);
    assert.equal(await pgStorage.registerWebhookMessage('ext-shared', 'whatsapp', 'ws-pg-beta'), true);

    // Live Express server backed directly by PostgresCompanyStorage
    const { app, worker } = createApp({ db: pgStorage });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const setup1 = await fetch(`${baseUrl}/api/auth/setup-owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@pg.ru', name: 'PG Owner', password: 'StrongPgPassword1!' }),
      });
      assert.equal(setup1.status, 201);
      const { token } = (await setup1.json()) as { token: string };

      // Second owner fails atomically
      await assert.rejects(
        () =>
          pgStorage.claimFirstOwner({
            email: 'second@pg.ru',
            name: 'Two',
            password: 'StrongPgPassword2!',
            workspaceId: DEFAULT_WORKSPACE_ID,
          }),
        (err: unknown) => err instanceof OwnerExistsError,
      );

      // Health check passes when DB responds, returns 503 when DB fails
      const okHealth = await fetch(`${baseUrl}/api/health`);
      assert.equal(okHealth.status, 200);

      pool.failNextSelect1 = true;
      const badHealth = await fetch(`${baseUrl}/api/health`);
      assert.equal(badHealth.status, 503);
      assert.equal((await badHealth.json()).ok, false);

      // Authenticated workspace read/write works through PostgresCompanyStorage
      const wsRes = await fetch(`${baseUrl}/api/workspace`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(wsRes.status, 200);
    } finally {
      worker.stop();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    await pgStorage.close();
    assert.equal(pool.poolEnded, true);
  }
});

test('P1.3: migrateSqliteToPostgres migrates all 15 tables preserving names/tenants, validates integrity, and rolls back on SQL error', async () => {
  const sqliteFile = tmpDbPath('migrate15');
  const sqliteDb = new CompanyDatabase(sqliteFile);
  sqliteDb.ensureWorkspace('ws-custom', 'Технопром Восток', true);
  const { user } = sqliteDb.claimFirstOwner({
    email: 'mig@vostok.ru',
    name: 'Migrator',
    password: 'StrongPassword1!',
    workspaceId: 'ws-custom',
    companyName: 'Технопром Восток',
  });
  sqliteDb.createInvitation({ workspaceId: 'ws-custom', email: 'inv@vostok.ru', role: 'manager', createdBy: user.email });
  sqliteDb.createBackup('pre-mig', 'ws-custom');
  sqliteDb.createMemory({
    workspaceId: 'ws-custom',
    kind: 'knowledge',
    category: 'Регламент',
    title: 'Стандарты отгрузки',
    content: 'Отгрузка только после ОТК',
    verification: 'confirmed',
    source: 'owner',
  });
  const enq = sqliteDb.enqueueEvent({
    workspaceId: 'ws-custom',
    idempotencyKey: 'mig-evt-1',
    type: 'production_delay',
    severity: 'warning',
    title: 'Задержка смены',
    description: 'Тест миграции',
    moduleId: 'production',
  });
  sqliteDb.recordWorkflowRun({
    workspaceId: 'ws-custom',
    eventId: enq.event.id,
    ruleId: 'rule-1',
    ruleName: 'Контроль производства',
    status: 'completed',
    steps: [],
    error: null,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
  });
  sqliteDb.createApproval({
    workspaceId: 'ws-custom',
    source: 'workflow',
    trigger: 'test',
    actionType: 'create_task',
    permissionLevel: 'write',
    title: 'Создать задачу ОТК',
    description: 'Описание',
    reasoning: 'Причина',
    moduleId: 'production',
    payload: { title: 'Задача' },
  });
  sqliteDb.appendAudit({
    workspaceId: 'ws-custom',
    actorType: 'user',
    actorId: user.email,
    initiatingEvent: 'mig_test',
    targetModule: 'company',
    targetEntityId: null,
    operation: 'seed_audit',
    permissionLevel: 'read',
    permissionDecision: 'auto',
    approvalId: null,
    payloadHash: null,
    status: 'ok',
    resultSummary: 'Аудит для миграции',
    errorMessage: null,
  });
  sqliteDb.storeIdempotencyResult('idem-mig-1', 'ws-custom', { ok: true });
  sqliteDb.registerWebhookMessage('shared-wamid-1', 'whatsapp', DEFAULT_WORKSPACE_ID);
  sqliteDb.registerWebhookMessage('shared-wamid-1', 'whatsapp', 'ws-custom');
  sqliteDb.quarantineWebhookMessage({
    channel: 'whatsapp',
    externalMessageId: 'quar-1',
    senderExternalId: '79000000001',
    reason: 'unbound_external_sender',
    payload: { note: 'test' },
  });
  sqliteDb.bindChannelClient('ws-custom', 'whatsapp', '79009998877', 'cli-1');
  sqliteDb.recordMessageDelivery({
    workspaceId: 'ws-custom',
    channel: 'whatsapp',
    conversationId: 'conv-1',
    recipient: '79009998877',
    status: 'sent',
    externalMessageId: 'out-1',
    error: null,
  });
  sqliteDb.close();

  // 1. Dry-run reads all 15 tables accurately
  const dry = await migrateSqliteToPostgres({ sqlitePath: sqliteFile, dryRun: true });
  assert.equal(dry.dryRun, true);
  for (const tbl of TABLES_IN_ORDER) {
    assert.ok(dry.tables[tbl] >= 1, `Expected table ${tbl} to have >= 1 row in SQLite fixture`);
  }

  // 2. Apply inserts all 15 tables and preserves real company name
  const pgPool = new RelationalMockPostgresPool();
  const applied = await migrateSqliteToPostgres({ sqlitePath: sqliteFile, dryRun: false, pool: pgPool });
  assert.equal(applied.integrityOk, true);
  assert.deepEqual(applied.integrityMismatches, []);
  for (const tbl of TABLES_IN_ORDER) {
    assert.equal(applied.inserted[tbl], dry.tables[tbl], `Mismatch inserted count for ${tbl}`);
  }
  const pgWs = pgPool.tables.get('workspaces')!.find((w) => w.id === 'ws-custom');
  assert.equal(pgWs?.name, 'Технопром Восток');

  // 3. Re-running migration is idempotent (0 new inserts)
  const rerun = await migrateSqliteToPostgres({ sqlitePath: sqliteFile, dryRun: false, pool: pgPool });
  for (const tbl of TABLES_IN_ORDER) {
    assert.equal(rerun.inserted[tbl], 0);
  }

  // 4. Failure mid-migration rolls back cleanly (0 partial rows remain)
  const failingPool = new RelationalMockPostgresPool();
  failingPool.failOnSqlMatch = 'INSERT INTO webhook_quarantine';
  await assert.rejects(
    () => migrateSqliteToPostgres({ sqlitePath: sqliteFile, dryRun: false, pool: failingPool }),
    /Injected SQL failure/,
  );
  assert.equal(failingPool.tables.get('workspaces')!.length, 0);
  assert.equal(failingPool.tables.get('users')!.length, 0);
});

test('P0.1: verifyMigrationIntegrity detects SHA-256 content mismatch, null vs empty string, and tenant mismatch when row counts are identical', async () => {
  const sqliteFile = tmpDbPath('verify-integrity');
  const sqliteDb = new CompanyDatabase(sqliteFile);
  sqliteDb.ensureWorkspace('ws-integrity', 'Alpha Corp', true);
  const now = new Date().toISOString();
  const wsBefore = sqliteDb.getWorkspace('ws-integrity');

  // Setup Postgres mock with SAME row count (1 workspace), but DIFFERENT state content
  const pgPool = new RelationalMockPostgresPool();
  pgPool.tables.get('workspaces')!.push({
    id: 'ws-integrity',
    name: 'Alpha Corp',
    version: 1,
    state_json: { ...wsBefore.state, company: { ...wsBefore.state.company, name: 'Alpha Corp MODIFIED' } },
    updated_at: now,
  });

  // Verify should fail despite identical workspace row counts (1 == 1)
  const result = await verifyMigrationIntegrity(sqliteFile, pgPool);
  assert.equal(result.ok, false);
  const wsMismatch = result.mismatches.find((m) => m.pk === 'ws-integrity');
  assert.ok(wsMismatch, 'Expected workspace DATA_MISMATCH for ws-integrity');
  assert.equal(wsMismatch.type, 'DATA_MISMATCH');
  assert.equal(wsMismatch.pk, 'ws-integrity');
  assert.ok(wsMismatch.diff?.state_json);

  // Now perform actual migration into a fresh pgPool to achieve perfect match across all tables
  const matchingPgPool = new RelationalMockPostgresPool();
  const applied = await migrateSqliteToPostgres({ sqlitePath: sqliteFile, dryRun: false, pool: matchingPgPool });
  assert.equal(applied.integrityOk, true);
  assert.equal(applied.integrityMismatches.length, 0);

  const matchingResult = await verifyMigrationIntegrity(sqliteFile, matchingPgPool);
  assert.equal(matchingResult.ok, true);
  assert.equal(matchingResult.mismatches.length, 0);
  assert.equal(matchingResult.tables.workspaces.status, 'PASSED');

  // Null vs Empty String detection test
  const memRecord = sqliteDb.createMemory({
    workspaceId: 'ws-integrity',
    kind: 'knowledge',
    category: 'cat',
    title: 'title',
    content: 'content',
    verification: 'confirmed',
    source: 'src',
    moduleId: null,
    entityId: null,
  });

  // In Postgres, insert with empty string "" instead of null for module_id
  matchingPgPool.tables.get('company_memory')!.push({
    id: memRecord.id,
    workspace_id: memRecord.workspaceId,
    kind: memRecord.kind,
    category: memRecord.category,
    title: memRecord.title,
    content: memRecord.content,
    verification: memRecord.verification,
    source: memRecord.source,
    module_id: '', // empty string instead of null!
    entity_id: null,
    created_at: memRecord.createdAt,
    updated_at: memRecord.updatedAt,
  });

  const nullVsEmptyResult = await verifyMigrationIntegrity(sqliteFile, matchingPgPool);
  assert.equal(nullVsEmptyResult.ok, false);
  const memMismatch = nullVsEmptyResult.mismatches.find((m) => m.pk === memRecord.id);
  assert.ok(memMismatch, 'Should detect null vs empty string mismatch in company_memory');
  assert.equal(memMismatch?.type, 'DATA_MISMATCH');

  // Tenant mismatch test
  matchingPgPool.tables.get('company_memory')!.find((m) => m.id === memRecord.id)!.module_id = null; // fix null
  matchingPgPool.tables.get('company_memory')!.find((m) => m.id === memRecord.id)!.workspace_id = 'ws-OTHER'; // alter tenant

  const tenantMismatchResult = await verifyMigrationIntegrity(sqliteFile, matchingPgPool);
  assert.equal(tenantMismatchResult.ok, false);
  const tMismatch = tenantMismatchResult.mismatches.find((m) => m.pk === memRecord.id);
  assert.ok(tMismatch, 'Should detect tenant mismatch in company_memory');
  assert.equal(tMismatch?.type, 'TENANT_MISMATCH');

  sqliteDb.close();
});

test('P1.4: ExecutionQueue adapters verify real API reachability honestly and /api/worker/push enforces HMAC signature', async () => {
  // Cloud Tasks without token returns reachable=false (never fakes connected!)
  const noTokTasks = new GoogleCloudTasksQueue({
    queueResource: 'projects/demo/locations/europe-west2/queues/bos-queue',
    tokenProvider: async () => null,
  });
  const stNoTok = await noTokTasks.verifyConnection();
  assert.equal(stNoTok.reachable, false);
  assert.equal(stNoTok.durableExternalQueue, false);
  assert.equal(stNoTok.state, 'configured');

  // Cloud Tasks HTTP 500 returns error
  const errTasks = new GoogleCloudTasksQueue({
    queueResource: 'projects/demo/locations/europe-west2/queues/bos-queue',
    tokenProvider: async () => 'gcp-tok',
    fetchFn: async () => new Response('boom', { status: 500 }),
  });
  const stErr = await errTasks.verifyConnection();
  assert.equal(stErr.reachable, false);
  assert.equal(stErr.state, 'error');

  // Cloud Tasks HTTP 200 verifies real connection and signs push request
  let pushedBody = '';
  let pushedSig = '';
  const liveTasks = new GoogleCloudTasksQueue({
    queueResource: 'projects/demo/locations/europe-west2/queues/bos-queue',
    targetBaseUrl: 'https://bos.example.com',
    pushSecret: 'worker-secret-123',
    tokenProvider: async () => 'gcp-tok',
    fetchFn: async (input, init) => {
      const url = String(input);
      if (url.endsWith('/tasks')) {
        const parsed = JSON.parse(String(init?.body)) as {
          task: { httpRequest: { body: string; headers: Record<string, string> } };
        };
        pushedBody = Buffer.from(parsed.task.httpRequest.body, 'base64').toString('utf8');
        pushedSig = parsed.task.httpRequest.headers['X-Worker-Push-Signature'];
        return new Response(JSON.stringify({ name: 'projects/demo/.../tasks/t1' }), { status: 200 });
      }
      return new Response(JSON.stringify({ name: 'projects/demo/locations/europe-west2/queues/bos-queue' }), { status: 200 });
    },
  });
  const stLive = await liveTasks.verifyConnection();
  assert.equal(stLive.reachable, true);
  assert.equal(stLive.durableExternalQueue, true);
  assert.equal(stLive.state, 'connected');
  const enqTask = await liveTasks.enqueue({
    eventId: 'evt-push-1',
    workspaceId: DEFAULT_WORKSPACE_ID,
    eventType: 'task_overdue',
    idempotencyKey: 'k-1',
  });
  assert.equal(enqTask.enqueued, true);
  assert.ok(pushedSig.startsWith('sha256='));

  // Pub/Sub connection check (no token -> configured/unreachable; HTTP 200 -> connected)
  const pubsubNoTok = new GooglePubSubQueue({
    topicResource: 'projects/demo/topics/bos-events',
    tokenProvider: async () => null,
  });
  assert.equal((await pubsubNoTok.verifyConnection()).reachable, false);
  const pubsubLive = new GooglePubSubQueue({
    topicResource: 'projects/demo/topics/bos-events',
    tokenProvider: async () => 'gcp-tok',
    fetchFn: async () => new Response(JSON.stringify({ messageIds: ['msg-1'] }), { status: 200 }),
  });
  assert.equal((await pubsubLive.verifyConnection()).state, 'connected');
  assert.equal(
    (
      await pubsubLive.enqueue({
        eventId: 'evt-ps-1',
        workspaceId: DEFAULT_WORKSPACE_ID,
        eventType: 'task_overdue',
        idempotencyKey: 'k-2',
      })
    ).remoteTaskId,
    'msg-1',
  );

  // /api/worker/push endpoint verifies HMAC signature and processes queued event
  const prevSecret = process.env.WORKER_PUSH_SECRET;
  process.env.WORKER_PUSH_SECRET = 'worker-secret-123';
  const db = new CompanyDatabase(tmpDbPath('push'));
  const { app, worker } = createApp({ db });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    const evt = db.enqueueEvent({
      workspaceId: DEFAULT_WORKSPACE_ID,
      idempotencyKey: 'push-evt-1',
      type: 'task_overdue',
      severity: 'warning',
      title: 'Просрочка задачи пуш',
      description: 'Проверка signed worker push',
      moduleId: 'tasks',
    }).event;

    const payload = JSON.stringify({ eventId: evt.id, workspaceId: DEFAULT_WORKSPACE_ID });
    const badRes = await fetch(`${baseUrl}/api/worker/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Worker-Push-Signature': 'sha256=' + 'f'.repeat(64) },
      body: payload,
    });
    assert.equal(badRes.status, 401);

    const goodSig = signWorkerPushPayload(payload, 'worker-secret-123');
    const goodRes = await fetch(`${baseUrl}/api/worker/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Worker-Push-Signature': goodSig },
      body: payload,
    });
    assert.equal(goodRes.status, 200);
    assert.equal(db.getEventById(evt.id)?.status, 'completed');

    // Duplicate push skips cleanly
    const dupRes = await fetch(`${baseUrl}/api/worker/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Worker-Push-Signature': goodSig },
      body: payload,
    });
    assert.equal((await dupRes.json()).skipped, true);
  } finally {
    if (prevSecret === undefined) delete process.env.WORKER_PUSH_SECRET;
    else process.env.WORKER_PUSH_SECRET = prevSecret;
    worker.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('P1.5: EventWorker.runScheduledScanAll scans every active workspace cleanly with strict isolation', async () => {
  const db = new CompanyDatabase(tmpDbPath('scan-all'));
  db.ensureWorkspace('ws-one', 'Завод 1', false);
  db.ensureWorkspace('ws-two', 'Завод 2', false);

  // Give ws-one and ws-two unique markers so events prove separate workspace provenance
  const s1 = db.getWorkspace('ws-one');
  s1.state.deals[0].title = 'Сделка Только Первого Тенанта';
  db.saveWorkspace(s1.state, s1.version, 'ws-one');

  const s2 = db.getWorkspace('ws-two');
  s2.state.deals[0].title = 'Сделка Только Второго Тенанта';
  db.saveWorkspace(s2.state, s2.version, 'ws-two');

  const worker = new EventWorker(db);
  try {
    const res = await worker.runScheduledScanAll('2026-12-26T12:00:00Z');
    assert.equal(res.scannedWorkspaces, 3); // default + ws-one + ws-two
    assert.equal(res.errors.length, 0);
    assert.ok(res.enqueued >= 3);

    const events1 = db.listEvents('ws-one', 50);
    const events2 = db.listEvents('ws-two', 50);
    assert.ok(events1.length >= 1);
    assert.ok(events2.length >= 1);
    assert.equal(events1.some((e) => e.workspaceId !== 'ws-one'), false);
    assert.equal(events2.some((e) => e.workspaceId !== 'ws-two'), false);
  } finally {
    db.close();
  }
});
