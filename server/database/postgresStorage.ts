import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { createSeedWorkspace } from '../../src/data/seedData.ts';
import type {
  CompanyEventType,
  PermissionDecision,
  PermissionLevel,
  PermissionPolicy,
  WorkflowActionType,
} from '../../src/types/ai.ts';
import type { ModuleId, WorkspaceState } from '../../src/types/business.ts';
import {
  ConflictError,
  DEFAULT_WORKSPACE_ID,
  OwnerExistsError,
  canonicalHash,
  genId,
  hashPassword,
  mapEventRow,
  mapMemoryRow,
  sha256,
  toFrontendApproval,
  validateWorkspaceState,
  verifyPassword,
  type CompanyMemoryRecord,
  type DbUser,
  type ImmutableAuditRecord,
  type InvitationRecord,
  type MemoryKind,
  type MemoryVerification,
  type MessageDeliveryRecord,
  type PersistentEventRecord,
  type QueueEventStatus,
  type ServerApprovalRecord,
  type ServerApprovalStatus,
  type UserRole,
  type WebhookQuarantineRecord,
  type WorkflowRunRecord,
  type WorkspaceSnapshot,
} from '../db.ts';
import type { PostgresPoolConfig } from './postgresConfig.ts';
import type { BackupMetadata, CompanyStorage, StorageHealthReport } from './storage.ts';

export interface PgQueryResult<R = Record<string, unknown>> {
  rows: R[];
  rowCount: number | null;
}

export interface PgClientLike {
  query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<PgQueryResult<R>>;
  release(): void;
}

export interface PgPoolLike {
  query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<PgQueryResult<R>>;
  connect(): Promise<PgClientLike>;
  end(): Promise<void>;
}

function parseJsonCol<T>(val: unknown): T {
  if (typeof val === 'string') return JSON.parse(val) as T;
  return val as T;
}

function mapPgApprovalRow(r: Record<string, unknown>): ServerApprovalRecord {
  return {
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    source: String(r.source) as ServerApprovalRecord['source'],
    trigger: String(r.trigger_text),
    actionType: String(r.action_type),
    permissionLevel: String(r.permission_level) as PermissionLevel,
    title: String(r.title),
    description: String(r.description),
    reasoning: String(r.reasoning),
    moduleId: String(r.module_id),
    targetEntityId: r.target_entity_id ? String(r.target_entity_id) : null,
    payload: parseJsonCol<Record<string, unknown>>(r.payload_json),
    payloadHash: String(r.payload_hash),
    status: String(r.status) as ServerApprovalStatus,
    resultMessage: r.result_message ? String(r.result_message) : null,
    executedOnce: Boolean(r.executed_once),
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
    expiresAt: new Date(String(r.expires_at)).toISOString(),
    decidedBy: r.decided_by ? String(r.decided_by) : null,
  };
}

export class PostgresCompanyStorage implements CompanyStorage {
  readonly providerName = 'postgres';
  private readonly pool: PgPoolLike;
  private readonly schemaPath: string;
  private readonly displayTarget: string;

  constructor(options: { pool?: PgPoolLike; config?: PostgresPoolConfig; schemaPath?: string }) {
    if (options.pool) {
      this.pool = options.pool;
      this.displayTarget = 'postgresql://pool';
    } else if (options.config) {
      this.pool = new Pool(options.config) as unknown as PgPoolLike;
      const host = options.config.host ?? 'connection-string';
      const db = options.config.database ?? 'cloudsql';
      this.displayTarget = `postgresql://${host}/${db}`;
    } else {
      throw new Error('PostgresCompanyStorage requires either pool or config.');
    }
    this.schemaPath =
      options.schemaPath ?? path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql');
  }

  async init(): Promise<void> {
    // Verify real connectivity first, then execute schema DDL safely
    await this.pool.query('SELECT 1 AS ok');
    if (fs.existsSync(this.schemaPath)) {
      const sql = fs.readFileSync(this.schemaPath, 'utf8');
      await this.pool.query(sql);
    }
    await this.ensureWorkspace(DEFAULT_WORKSPACE_ID, 'Основная компания', true);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async withTx<T>(fn: (client: PgClientLike) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore secondary rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Executes a database transaction with PostgreSQL Row Level Security (RLS) tenant context.
   * Runs: SELECT set_config('app.current_workspace_id', $1, true);
   * The parameter is_local = true ensures the setting automatically reverts on COMMIT or ROLLBACK,
   * completely preventing connection pooling crosstalk or residual workspace context leaks.
   */
  async withTenantTx<T>(workspaceId: string, fn: (client: PgClientLike) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.current_workspace_id', $1, true)", [workspaceId]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore secondary rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async checkHealth(): Promise<StorageHealthReport> {
    try {
      await this.pool.query('SELECT 1 AS ok');
      const ws = await this.pool.query<{ version: number }>(
        'SELECT version FROM workspaces WHERE id = $1',
        [DEFAULT_WORKSPACE_ID],
      );
      const bkp = await this.pool.query<{ cnt: string }>(
        'SELECT COUNT(*)::text AS cnt FROM backups WHERE workspace_id = $1',
        [DEFAULT_WORKSPACE_ID],
      );
      return {
        ok: true,
        provider: 'Cloud SQL PostgreSQL (pg)',
        path: this.displayTarget,
        version: Number(ws.rows[0]?.version ?? 0),
        backupsCount: Number(bkp.rows[0]?.cnt ?? 0),
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'Cloud SQL PostgreSQL (pg)',
        path: this.displayTarget,
        version: 0,
        backupsCount: 0,
        error: err instanceof Error ? err.message : 'PostgreSQL connection failed',
      };
    }
  }

  async workspaceExists(workspaceId: string): Promise<boolean> {
    const res = await this.pool.query('SELECT 1 FROM workspaces WHERE id = $1', [workspaceId]);
    return res.rows.length > 0;
  }

  async listActiveWorkspaceIds(): Promise<string[]> {
    const res = await this.pool.query<{ id: string }>('SELECT id FROM workspaces ORDER BY id ASC');
    return res.rows.map((r) => String(r.id));
  }

  async ensureWorkspace(workspaceId: string, name = 'Основная компания', useEmptySeed = false): Promise<void> {
    const existing = await this.pool.query('SELECT id FROM workspaces WHERE id = $1', [workspaceId]);
    if (existing.rows.length > 0) return;
    const state = useEmptySeed
      ? { ...createSeedWorkspace(), deals: [], clients: [], orders: [], tasks: [], productionJobs: [] }
      : createSeedWorkspace();
    state.company.name = name;
    await this.pool.query(
      'INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES ($1, $2, 1, $3::jsonb, $4) ON CONFLICT (id) DO NOTHING',
      [workspaceId, name.slice(0, 120), JSON.stringify(state), new Date().toISOString()],
    );
  }

  async getWorkspace(workspaceId = DEFAULT_WORKSPACE_ID): Promise<WorkspaceSnapshot> {
    const res = await this.pool.query<{
      id: string;
      version: number;
      state_json: unknown;
      updated_at: string;
    }>('SELECT id, version, state_json, updated_at FROM workspaces WHERE id = $1', [workspaceId]);
    if (res.rows.length === 0) {
      throw new Error(`Рабочая область "${workspaceId}" не найдена.`);
    }
    const row = res.rows[0];
    const parsed = parseJsonCol<WorkspaceState>(row.state_json);
    const serverApprovals = await this.listApprovals(workspaceId);
    parsed.version = Number(row.version);
    parsed.ai = {
      ...parsed.ai,
      approvals: serverApprovals.map(toFrontendApproval),
    };
    return {
      workspaceId: String(row.id),
      version: Number(row.version),
      state: parsed,
      updatedAt: new Date(String(row.updated_at)).toISOString(),
    };
  }

  async saveWorkspace(
    state: WorkspaceState,
    expectedVersion?: number,
    workspaceId = DEFAULT_WORKSPACE_ID,
  ): Promise<WorkspaceSnapshot> {
    if (!validateWorkspaceState(state)) {
      throw new Error('Некорректная структура WorkspaceState.');
    }

    return this.withTx(async (client) => {
      const curRes = await client.query<{ version: number; state_json: unknown }>(
        'SELECT version, state_json FROM workspaces WHERE id = $1 FOR UPDATE',
        [workspaceId],
      );
      if (curRes.rows.length === 0) {
        throw new Error(`Рабочая область "${workspaceId}" не найдена.`);
      }
      const currentVersion = Number(curRes.rows[0].version);
      if (typeof expectedVersion === 'number' && expectedVersion !== currentVersion) {
        throw new ConflictError(
          `Конфликт версий (ожидалась v${expectedVersion}, на сервере v${currentVersion}).`,
          currentVersion,
        );
      }

      const nextVersion = currentVersion + 1;
      const now = new Date().toISOString();
      const aprRows = await client.query<Record<string, unknown>>(
        'SELECT * FROM approvals WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 200',
        [workspaceId],
      );
      const authApprovals = aprRows.rows.map(mapPgApprovalRow).map(toFrontendApproval);
      const companyName = (state.company?.name || 'Основная компания').slice(0, 120);

      const stateToSave: WorkspaceState = {
        ...state,
        version: nextVersion,
        lastUpdatedAt: now,
        ai: {
          ...state.ai,
          approvals: authApprovals,
        },
      };

      await client.query(
        'UPDATE workspaces SET name = $1, version = $2, state_json = $3::jsonb, updated_at = $4 WHERE id = $5',
        [companyName, nextVersion, JSON.stringify(stateToSave), now, workspaceId],
      );

      return { workspaceId, version: nextVersion, state: stateToSave, updatedAt: now };
    });
  }

  async createBackup(reason: string, workspaceId = DEFAULT_WORKSPACE_ID): Promise<BackupMetadata> {
    const snap = await this.getWorkspace(workspaceId);
    const id = genId('bkp');
    const now = new Date().toISOString();
    await this.pool.query(
      'INSERT INTO backups (id, workspace_id, version, reason, state_json, created_at) VALUES ($1, $2, $3, $4, $5::jsonb, $6)',
      [id, workspaceId, snap.version, reason.slice(0, 200), JSON.stringify(snap.state), now],
    );
    return { id, workspaceId, version: snap.version, reason, createdAt: now };
  }

  async listBackups(workspaceId = DEFAULT_WORKSPACE_ID, limit = 20): Promise<BackupMetadata[]> {
    const res = await this.pool.query<Record<string, unknown>>(
      'SELECT id, workspace_id, version, reason, created_at FROM backups WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT $2',
      [workspaceId, limit],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      version: Number(r.version),
      reason: String(r.reason),
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async importWorkspaceWithBackup(
    incomingState: WorkspaceState,
    actorId: string,
    workspaceId = DEFAULT_WORKSPACE_ID,
  ): Promise<WorkspaceSnapshot> {
    if (!validateWorkspaceState(incomingState)) {
      throw new Error('Отклонено: импортируемый файл не прошёл валидацию схемы WorkspaceState.');
    }
    const backup = await this.createBackup(`Перед импортом JSON (${actorId})`, workspaceId);
    const current = await this.getWorkspace(workspaceId);
    const saved = await this.saveWorkspace(incomingState, current.version, workspaceId);
    await this.appendAudit({
      workspaceId,
      actorType: 'user',
      actorId,
      initiatingEvent: 'workspace_import',
      targetModule: 'company',
      targetEntityId: null,
      operation: 'import_workspace',
      permissionLevel: 'sensitive',
      permissionDecision: 'approved',
      approvalId: null,
      payloadHash: canonicalHash(incomingState.company),
      status: 'ok',
      resultSummary: `Импортирован снимок рабочей области. Создана резервная копия ${backup.id} (v${backup.version}).`,
      errorMessage: null,
    });
    return saved;
  }

  async resetWorkspaceWithBackup(actorId: string, workspaceId = DEFAULT_WORKSPACE_ID): Promise<WorkspaceSnapshot> {
    const backup = await this.createBackup(`Перед сбросом данных (${actorId})`, workspaceId);
    const current = await this.getWorkspace(workspaceId);
    const seed = createSeedWorkspace();
    const saved = await this.saveWorkspace(seed, current.version, workspaceId);
    await this.appendAudit({
      workspaceId,
      actorType: 'user',
      actorId,
      initiatingEvent: 'workspace_reset',
      targetModule: 'company',
      targetEntityId: null,
      operation: 'reset_workspace',
      permissionLevel: 'sensitive',
      permissionDecision: 'approved',
      approvalId: null,
      payloadHash: null,
      status: 'ok',
      resultSummary: `Рабочая область сброшена до демонстрационной структуры. Создана резервная копия ${backup.id}.`,
      errorMessage: null,
    });
    return saved;
  }

  async listMemory(params: {
    workspaceId?: string;
    kind?: MemoryKind;
    moduleId?: string;
    query?: string;
    limit?: number;
  }): Promise<CompanyMemoryRecord[]> {
    const wsId = params.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const clauses: string[] = ['workspace_id = $1'];
    const args: unknown[] = [wsId];
    if (params.kind) {
      args.push(params.kind);
      clauses.push(`kind = $${args.length}`);
    }
    if (params.moduleId) {
      args.push(params.moduleId);
      clauses.push(`module_id = $${args.length}`);
    }
    if (params.query?.trim()) {
      const q = `%${params.query.trim().toLowerCase()}%`;
      args.push(q);
      const idx = args.length;
      clauses.push(`(LOWER(title) LIKE $${idx} OR LOWER(content) LIKE $${idx} OR LOWER(category) LIKE $${idx})`);
    }
    args.push(Math.min(Math.max(params.limit ?? 50, 1), 200));
    const sql = `SELECT * FROM company_memory WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC LIMIT $${args.length}`;
    const res = await this.pool.query<Record<string, unknown>>(sql, args);
    return res.rows.map(mapMemoryRow);
  }

  async retrieveRelevantMemory(
    queryText: string,
    workspaceId = DEFAULT_WORKSPACE_ID,
    limit = 6,
  ): Promise<CompanyMemoryRecord[]> {
    const tokens = queryText
      .toLowerCase()
      .split(/[\s,.;:!?()]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3)
      .slice(0, 6);
    const all = await this.listMemory({ workspaceId, limit: 150 });
    if (tokens.length === 0) return all.slice(0, limit);
    return all
      .map((rec) => {
        const hay = `${rec.title} ${rec.content} ${rec.category} ${rec.moduleId ?? ''}`.toLowerCase();
        const hits = tokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 1 : 0), 0);
        const trustBonus = rec.verification === 'confirmed' ? 0.5 : 0;
        return { rec, score: hits + trustBonus };
      })
      .filter((item) => item.score >= 1)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((item) => item.rec);
  }

  async createMemory(input: {
    workspaceId?: string;
    kind: MemoryKind;
    category: string;
    title: string;
    content: string;
    verification: MemoryVerification;
    source: string;
    moduleId?: string | null;
    entityId?: string | null;
  }): Promise<CompanyMemoryRecord> {
    const id = genId('mem');
    const now = new Date().toISOString();
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    await this.pool.query(
      `INSERT INTO company_memory (id, workspace_id, kind, category, title, content, verification, source, module_id, entity_id, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        id,
        wsId,
        input.kind,
        input.category.trim().slice(0, 80),
        input.title.trim().slice(0, 180),
        input.content.trim().slice(0, 3000),
        input.verification,
        input.source.trim().slice(0, 120),
        input.moduleId ?? null,
        input.entityId ?? null,
        now,
        now,
      ],
    );
    return {
      id,
      workspaceId: wsId,
      kind: input.kind,
      category: input.category,
      title: input.title,
      content: input.content,
      verification: input.verification,
      source: input.source,
      moduleId: input.moduleId ?? null,
      entityId: input.entityId ?? null,
      createdAt: now,
      updatedAt: now,
    };
  }

  async updateMemory(
    id: string,
    patch: Partial<Pick<CompanyMemoryRecord, 'title' | 'content' | 'category' | 'verification'>>,
    workspaceId = DEFAULT_WORKSPACE_ID,
  ): Promise<CompanyMemoryRecord | null> {
    const existingRes = await this.pool.query<Record<string, unknown>>(
      'SELECT * FROM company_memory WHERE id = $1 AND workspace_id = $2',
      [id, workspaceId],
    );
    if (existingRes.rows.length === 0) return null;
    const prev = mapMemoryRow(existingRes.rows[0]);
    const now = new Date().toISOString();
    const next = {
      title: patch.title?.trim().slice(0, 180) || prev.title,
      content: patch.content?.trim().slice(0, 3000) || prev.content,
      category: patch.category?.trim().slice(0, 80) || prev.category,
      verification: patch.verification ?? prev.verification,
    };
    await this.pool.query(
      'UPDATE company_memory SET title = $1, content = $2, category = $3, verification = $4, updated_at = $5 WHERE id = $6 AND workspace_id = $7',
      [next.title, next.content, next.category, next.verification, now, id, workspaceId],
    );
    return { ...prev, ...next, updatedAt: now };
  }

  async deleteMemory(id: string, workspaceId = DEFAULT_WORKSPACE_ID): Promise<boolean> {
    const res = await this.pool.query(
      'DELETE FROM company_memory WHERE id = $1 AND workspace_id = $2',
      [id, workspaceId],
    );
    return Number(res.rowCount ?? 0) > 0;
  }

  async enqueueEvent(input: {
    workspaceId?: string;
    idempotencyKey?: string;
    type: CompanyEventType;
    severity: 'critical' | 'warning' | 'info';
    title: string;
    description: string;
    moduleId: string;
    entityId?: string | null;
    responsibleEmployeeId?: string | null;
    payload?: Record<string, unknown>;
    maxAttempts?: number;
  }): Promise<{ event: PersistentEventRecord; deduplicated: boolean }> {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const idemKey =
      input.idempotencyKey ||
      `${wsId}:${input.type}:${input.entityId ?? 'none'}:${sha256(input.title).slice(0, 12)}:${Math.floor(Date.now() / 60_000)}`;

    const existing = await this.pool.query<Record<string, unknown>>(
      'SELECT * FROM events WHERE idempotency_key = $1',
      [idemKey],
    );
    if (existing.rows.length > 0) {
      return { event: mapEventRow(existing.rows[0]), deduplicated: true };
    }

    const id = genId('evt');
    const now = new Date().toISOString();
    const maxAttempts = input.maxAttempts ?? 3;
    const payload = input.payload ?? {};

    await this.pool.query(
      `INSERT INTO events
       (id, workspace_id, idempotency_key, type, severity, title, description, module_id, entity_id, responsible_employee_id, payload_json, status, attempts, max_attempts, next_run_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,'pending',0,$12,$13,$14)`,
      [
        id,
        wsId,
        idemKey,
        input.type,
        input.severity,
        input.title.slice(0, 200),
        input.description.slice(0, 2000),
        input.moduleId,
        input.entityId ?? null,
        input.responsibleEmployeeId ?? null,
        JSON.stringify(payload),
        maxAttempts,
        now,
        now,
      ],
    );

    return {
      event: {
        id,
        workspaceId: wsId,
        idempotencyKey: idemKey,
        type: input.type,
        severity: input.severity,
        title: input.title,
        description: input.description,
        moduleId: input.moduleId,
        entityId: input.entityId ?? null,
        responsibleEmployeeId: input.responsibleEmployeeId ?? null,
        payload,
        status: 'pending',
        attempts: 0,
        maxAttempts,
        nextRunAt: now,
        lastError: null,
        createdAt: now,
        processedAt: null,
      },
      deduplicated: false,
    };
  }

  async recoverStuckEvents(nowIso = new Date().toISOString()): Promise<number> {
    const res = await this.pool.query(
      `UPDATE events
       SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL
       WHERE status = 'processing' AND (lease_expires_at IS NULL OR lease_expires_at <= $1)`,
      [nowIso],
    );
    return Number(res.rowCount ?? 0);
  }

  async claimNextPendingEvent(
    nowIso = new Date().toISOString(),
    leaseOwner = 'default-worker',
    leaseDurationMs = 120_000,
  ): Promise<PersistentEventRecord | null> {
    const leaseExpires = new Date(Date.parse(nowIso) + leaseDurationMs).toISOString();
    const res = await this.pool.query<Record<string, unknown>>(
      `WITH candidate AS (
         SELECT id FROM events
         WHERE (status = 'pending' AND next_run_at <= $1)
            OR (status = 'processing' AND (lease_expires_at IS NULL OR lease_expires_at <= $1))
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE events e
       SET status = 'processing',
           attempts = e.attempts + 1,
           lease_owner = $2,
           lease_expires_at = $3
       FROM candidate
       WHERE e.id = candidate.id
       RETURNING e.*`,
      [nowIso, leaseOwner, leaseExpires],
    );
    if (res.rows.length === 0) return null;
    return mapEventRow(res.rows[0]);
  }

  async completeEvent(id: string): Promise<void> {
    await this.pool.query(
      "UPDATE events SET status = 'completed', processed_at = $1, last_error = NULL, lease_owner = NULL, lease_expires_at = NULL WHERE id = $2",
      [new Date().toISOString(), id],
    );
  }

  async failEvent(id: string, errorMessage: string): Promise<QueueEventStatus> {
    const res = await this.pool.query<{ attempts: number; max_attempts: number }>(
      'SELECT attempts, max_attempts FROM events WHERE id = $1',
      [id],
    );
    if (res.rows.length === 0) return 'dead_letter';
    const row = res.rows[0];
    const exhausted = Number(row.attempts) >= Number(row.max_attempts);
    const nextStatus: QueueEventStatus = exhausted ? 'dead_letter' : 'pending';
    const backoffMs = Math.min(60_000, 5_000 * Math.pow(2, Math.max(0, Number(row.attempts) - 1)));
    const nextRunAt = new Date(Date.now() + backoffMs).toISOString();
    await this.pool.query(
      'UPDATE events SET status = $1, last_error = $2, next_run_at = $3, lease_owner = NULL, lease_expires_at = NULL WHERE id = $4',
      [nextStatus, errorMessage.slice(0, 600), nextRunAt, id],
    );
    return nextStatus;
  }

  async listEvents(workspaceId = DEFAULT_WORKSPACE_ID, limit = 50): Promise<PersistentEventRecord[]> {
    const res = await this.pool.query<Record<string, unknown>>(
      'SELECT * FROM events WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT $2',
      [workspaceId, Math.min(Math.max(limit, 1), 200)],
    );
    return res.rows.map(mapEventRow);
  }

  async getEventById(id: string): Promise<PersistentEventRecord | null> {
    const res = await this.pool.query<Record<string, unknown>>('SELECT * FROM events WHERE id = $1', [id]);
    return res.rows[0] ? mapEventRow(res.rows[0]) : null;
  }

  async getQueueStats(workspaceId = DEFAULT_WORKSPACE_ID): Promise<{
    pending: number;
    processing: number;
    completed: number;
    deadLetter: number;
    lastProcessedAt: string | null;
  }> {
    const counts = await this.pool.query<{ status: string; cnt: string }>(
      'SELECT status, COUNT(*)::text AS cnt FROM events WHERE workspace_id = $1 GROUP BY status',
      [workspaceId],
    );
    const map = new Map(counts.rows.map((r) => [String(r.status), Number(r.cnt)]));
    const last = await this.pool.query<{ processed_at: string }>(
      "SELECT processed_at FROM events WHERE workspace_id = $1 AND status = 'completed' ORDER BY processed_at DESC LIMIT 1",
      [workspaceId],
    );
    return {
      pending: map.get('pending') ?? 0,
      processing: map.get('processing') ?? 0,
      completed: map.get('completed') ?? 0,
      deadLetter: map.get('dead_letter') ?? 0,
      lastProcessedAt: last.rows[0]?.processed_at
        ? new Date(String(last.rows[0].processed_at)).toISOString()
        : null,
    };
  }

  async recordWorkflowRun(run: Omit<WorkflowRunRecord, 'id'>): Promise<WorkflowRunRecord> {
    const id = genId('wfr');
    await this.pool.query(
      `INSERT INTO workflow_runs (id, workspace_id, event_id, rule_id, rule_name, status, steps_json, error, started_at, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)`,
      [
        id,
        run.workspaceId,
        run.eventId,
        run.ruleId,
        run.ruleName,
        run.status,
        JSON.stringify(run.steps),
        run.error,
        run.startedAt,
        run.completedAt,
      ],
    );
    return { id, ...run };
  }

  async listWorkflowRuns(workspaceId = DEFAULT_WORKSPACE_ID, limit = 50): Promise<WorkflowRunRecord[]> {
    const res = await this.pool.query<Record<string, unknown>>(
      'SELECT * FROM workflow_runs WHERE workspace_id = $1 ORDER BY started_at DESC LIMIT $2',
      [workspaceId, Math.min(Math.max(limit, 1), 200)],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      eventId: String(r.event_id),
      ruleId: String(r.rule_id),
      ruleName: String(r.rule_name),
      status: String(r.status) as WorkflowRunRecord['status'],
      steps: parseJsonCol(r.steps_json),
      error: r.error ? String(r.error) : null,
      startedAt: new Date(String(r.started_at)).toISOString(),
      completedAt: r.completed_at ? new Date(String(r.completed_at)).toISOString() : null,
    }));
  }

  async createApproval(input: {
    workspaceId?: string;
    source: 'chat' | 'workflow' | 'communication' | 'tool';
    trigger: string;
    actionType: WorkflowActionType | string;
    permissionLevel: PermissionLevel;
    title: string;
    description: string;
    reasoning: string;
    moduleId: ModuleId;
    targetEntityId?: string | null;
    payload: Record<string, unknown>;
    ttlHours?: number;
  }): Promise<ServerApprovalRecord> {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const id = genId('apr');
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + (input.ttlHours ?? 24) * 60 * 60 * 1000).toISOString();
    const payloadHash = canonicalHash({
      actionType: input.actionType,
      targetEntityId: input.targetEntityId ?? null,
      payload: input.payload,
    });
    await this.pool.query(
      `INSERT INTO approvals
       (id, workspace_id, source, trigger_text, action_type, permission_level, title, description, reasoning, module_id, target_entity_id, payload_json, payload_hash, status, executed_once, created_at, updated_at, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,'pending',FALSE,$14,$15,$16)`,
      [
        id,
        wsId,
        input.source,
        input.trigger,
        input.actionType,
        input.permissionLevel,
        input.title,
        input.description,
        input.reasoning,
        input.moduleId,
        input.targetEntityId ?? null,
        JSON.stringify(input.payload),
        payloadHash,
        now,
        now,
        expiresAt,
      ],
    );
    return {
      id,
      workspaceId: wsId,
      source: input.source,
      trigger: input.trigger,
      actionType: input.actionType,
      permissionLevel: input.permissionLevel,
      title: input.title,
      description: input.description,
      reasoning: input.reasoning,
      moduleId: input.moduleId,
      targetEntityId: input.targetEntityId ?? null,
      payload: input.payload,
      payloadHash,
      status: 'pending',
      resultMessage: null,
      executedOnce: false,
      createdAt: now,
      updatedAt: now,
      expiresAt,
      decidedBy: null,
    };
  }

  async getApproval(id: string, workspaceId?: string): Promise<ServerApprovalRecord | null> {
    const res = workspaceId
      ? await this.pool.query<Record<string, unknown>>(
          'SELECT * FROM approvals WHERE id = $1 AND workspace_id = $2',
          [id, workspaceId],
        )
      : await this.pool.query<Record<string, unknown>>('SELECT * FROM approvals WHERE id = $1', [id]);
    return res.rows[0] ? mapPgApprovalRow(res.rows[0]) : null;
  }

  async listApprovals(workspaceId = DEFAULT_WORKSPACE_ID, status?: string): Promise<ServerApprovalRecord[]> {
    const res = status
      ? await this.pool.query<Record<string, unknown>>(
          'SELECT * FROM approvals WHERE workspace_id = $1 AND status = $2 ORDER BY created_at DESC LIMIT 200',
          [workspaceId, status],
        )
      : await this.pool.query<Record<string, unknown>>(
          'SELECT * FROM approvals WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 200',
          [workspaceId],
        );
    return res.rows.map(mapPgApprovalRow);
  }

  async claimApprovalForExecution(id: string, workspaceId: string, decidedBy: string): Promise<boolean> {
    const now = new Date().toISOString();
    const res = await this.pool.query(
      `UPDATE approvals
       SET status = 'executing', executed_once = TRUE, decided_by = $1, updated_at = $2
       WHERE id = $3 AND workspace_id = $4 AND status = 'pending' AND executed_once = FALSE AND expires_at >= $2`,
      [decidedBy, now, id, workspaceId],
    );
    return Number(res.rowCount ?? 0) === 1;
  }

  async finalizeApprovalExecution(params: {
    id: string;
    workspaceId: string;
    finalStatus: 'completed' | 'failed' | 'requires_manual_recovery';
    resultMessage: string;
  }): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE approvals
       SET status = $1, result_message = $2, updated_at = $3
       WHERE id = $4 AND workspace_id = $5 AND status = 'executing'`,
      [params.finalStatus, params.resultMessage.slice(0, 1000), new Date().toISOString(), params.id, params.workspaceId],
    );
    return Number(res.rowCount ?? 0) === 1;
  }

  async markApprovalStatus(params: {
    id: string;
    workspaceId: string;
    expectedStatus: ServerApprovalStatus | ServerApprovalStatus[];
    nextStatus: ServerApprovalStatus;
    resultMessage: string;
    decidedBy: string;
  }): Promise<boolean> {
    const expected = Array.isArray(params.expectedStatus) ? params.expectedStatus : [params.expectedStatus];
    const res = await this.pool.query(
      `UPDATE approvals
       SET status = $1, result_message = $2, decided_by = $3, updated_at = $4
       WHERE id = $5 AND workspace_id = $6 AND status = ANY($7::text[])`,
      [
        params.nextStatus,
        params.resultMessage.slice(0, 1000),
        params.decidedBy,
        new Date().toISOString(),
        params.id,
        params.workspaceId,
        expected,
      ],
    );
    return Number(res.rowCount ?? 0) === 1;
  }

  async resolveManualRecovery(params: {
    id: string;
    workspaceId: string;
    resolution: 'completed' | 'rejected';
    note: string;
    resolvedBy: string;
  }): Promise<boolean> {
    return this.markApprovalStatus({
      id: params.id,
      workspaceId: params.workspaceId,
      expectedStatus: ['failed', 'requires_manual_recovery'],
      nextStatus: params.resolution,
      resultMessage: `Восстановлено вручную (${params.resolvedBy}): ${params.note.slice(0, 400)}`,
      decidedBy: params.resolvedBy,
    });
  }

  async recoverStuckExecutingApprovals(
    staleBeforeIso = new Date().toISOString(),
    workspaceId?: string,
  ): Promise<number> {
    const res = workspaceId
      ? await this.pool.query(
          `UPDATE approvals
           SET status = 'requires_manual_recovery',
               result_message = 'Выполнение прервано сбоем процесса (требуется ручная проверка).',
               updated_at = $1
           WHERE workspace_id = $2 AND status = 'executing' AND updated_at <= $3`,
          [new Date().toISOString(), workspaceId, staleBeforeIso],
        )
      : await this.pool.query(
          `UPDATE approvals
           SET status = 'requires_manual_recovery',
               result_message = 'Выполнение прервано сбоем процесса (требуется ручная проверка).',
               updated_at = $1
           WHERE status = 'executing' AND updated_at <= $2`,
          [new Date().toISOString(), staleBeforeIso],
        );
    return Number(res.rowCount ?? 0);
  }

  async appendAudit(entry: Omit<ImmutableAuditRecord, 'id' | 'timestamp'>): Promise<ImmutableAuditRecord> {
    const id = genId('iaud');
    const timestamp = new Date().toISOString();
    await this.pool.query(
      `INSERT INTO immutable_audit
       (id, workspace_id, timestamp, actor_type, actor_id, initiating_event, target_module, target_entity_id, operation, permission_level, permission_decision, approval_id, payload_hash, status, result_summary, error_message)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        id,
        entry.workspaceId,
        timestamp,
        entry.actorType,
        entry.actorId,
        entry.initiatingEvent.slice(0, 200),
        entry.targetModule,
        entry.targetEntityId,
        entry.operation,
        entry.permissionLevel,
        entry.permissionDecision,
        entry.approvalId,
        entry.payloadHash,
        entry.status,
        entry.resultSummary.slice(0, 1000),
        entry.errorMessage ? entry.errorMessage.slice(0, 1000) : null,
      ],
    );
    return { id, timestamp, ...entry };
  }

  async listAudit(workspaceId = DEFAULT_WORKSPACE_ID, limit = 100): Promise<ImmutableAuditRecord[]> {
    const res = await this.pool.query<Record<string, unknown>>(
      'SELECT * FROM immutable_audit WHERE workspace_id = $1 ORDER BY timestamp DESC LIMIT $2',
      [workspaceId, Math.min(Math.max(limit, 1), 300)],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      timestamp: new Date(String(r.timestamp)).toISOString(),
      actorType: String(r.actor_type) as ImmutableAuditRecord['actorType'],
      actorId: String(r.actor_id),
      initiatingEvent: String(r.initiating_event),
      targetModule: String(r.target_module),
      targetEntityId: r.target_entity_id ? String(r.target_entity_id) : null,
      operation: String(r.operation),
      permissionLevel: String(r.permission_level),
      permissionDecision: String(r.permission_decision),
      approvalId: r.approval_id ? String(r.approval_id) : null,
      payloadHash: r.payload_hash ? String(r.payload_hash) : null,
      status: String(r.status) as ImmutableAuditRecord['status'],
      resultSummary: String(r.result_summary),
      errorMessage: r.error_message ? String(r.error_message) : null,
    }));
  }

  async getIdempotencyResult(key: string, workspaceId?: string): Promise<Record<string, unknown> | null> {
    const res = workspaceId
      ? await this.pool.query<{ result_json: unknown }>(
          'SELECT result_json FROM idempotency_keys WHERE key = $1 AND workspace_id = $2',
          [key, workspaceId],
        )
      : await this.pool.query<{ result_json: unknown }>(
          'SELECT result_json FROM idempotency_keys WHERE key = $1',
          [key],
        );
    return res.rows[0] ? parseJsonCol<Record<string, unknown>>(res.rows[0].result_json) : null;
  }

  async storeIdempotencyResult(key: string, workspaceId: string, result: Record<string, unknown>): Promise<void> {
    await this.pool.query(
      'INSERT INTO idempotency_keys (key, workspace_id, result_json, created_at) VALUES ($1,$2,$3::jsonb,$4) ON CONFLICT (key) DO NOTHING',
      [key, workspaceId, JSON.stringify(result), new Date().toISOString()],
    );
  }

  async registerWebhookMessage(
    externalMessageId: string,
    channel: string,
    workspaceId = DEFAULT_WORKSPACE_ID,
  ): Promise<boolean> {
    const res = await this.pool.query(
      'INSERT INTO provider_webhooks (workspace_id, channel, external_message_id, received_at) VALUES ($1,$2,$3,$4) ON CONFLICT (workspace_id, channel, external_message_id) DO NOTHING',
      [workspaceId, channel, externalMessageId, new Date().toISOString()],
    );
    return Number(res.rowCount ?? 0) === 1;
  }

  async quarantineWebhookMessage(input: {
    channel: string;
    externalMessageId: string;
    senderExternalId: string;
    reason: string;
    payload: Record<string, unknown>;
  }): Promise<WebhookQuarantineRecord> {
    const id = genId('wq');
    const receivedAt = new Date().toISOString();
    await this.pool.query(
      `INSERT INTO webhook_quarantine (id, channel, external_message_id, sender_external_id, reason, payload_json, received_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
      [
        id,
        input.channel,
        input.externalMessageId.slice(0, 200),
        input.senderExternalId.slice(0, 200),
        input.reason.slice(0, 160),
        JSON.stringify(input.payload ?? {}),
        receivedAt,
      ],
    );
    return {
      id,
      channel: input.channel,
      externalMessageId: input.externalMessageId,
      senderExternalId: input.senderExternalId,
      reason: input.reason,
      payload: input.payload,
      receivedAt,
    };
  }

  async listWebhookQuarantine(limit = 50): Promise<WebhookQuarantineRecord[]> {
    const res = await this.pool.query<Record<string, unknown>>(
      'SELECT * FROM webhook_quarantine ORDER BY received_at DESC LIMIT $1',
      [Math.min(Math.max(limit, 1), 200)],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      channel: String(r.channel),
      externalMessageId: String(r.external_message_id),
      senderExternalId: String(r.sender_external_id),
      reason: String(r.reason),
      payload: parseJsonCol<Record<string, unknown>>(r.payload_json),
      receivedAt: new Date(String(r.received_at)).toISOString(),
    }));
  }

  async bindChannelClient(workspaceId: string, channel: string, externalId: string, clientId: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO channel_bindings (id, workspace_id, channel, external_id, client_id, created_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (workspace_id, channel, external_id) DO UPDATE SET client_id = EXCLUDED.client_id`,
      [genId('chb'), workspaceId, channel, externalId.trim(), clientId, new Date().toISOString()],
    );
  }

  async findClientByChannelExternalId(
    channel: string,
    externalId: string,
    workspaceId?: string,
  ): Promise<{ workspaceId: string; clientId: string } | null> {
    if (workspaceId) {
      const res = await this.pool.query<{ workspace_id: string; client_id: string }>(
        'SELECT workspace_id, client_id FROM channel_bindings WHERE workspace_id = $1 AND channel = $2 AND external_id = $3',
        [workspaceId, channel, externalId.trim()],
      );
      return res.rows[0] ? { workspaceId: res.rows[0].workspace_id, clientId: res.rows[0].client_id } : null;
    }
    const res = await this.pool.query<{ workspace_id: string; client_id: string }>(
      'SELECT workspace_id, client_id FROM channel_bindings WHERE channel = $1 AND external_id = $2 LIMIT 2',
      [channel, externalId.trim()],
    );
    if (res.rows.length !== 1) return null;
    return { workspaceId: res.rows[0].workspace_id, clientId: res.rows[0].client_id };
  }

  async resolveWebhookTarget(params: {
    channel: string;
    senderExternalId: string;
    explicitWorkspaceId?: string;
    payloadClientId?: string;
  }): Promise<
    | { resolved: true; workspaceId: string; clientId: string | null; matchedBinding: boolean }
    | { resolved: false; reason: 'unknown_workspace' | 'unbound_external_sender' | 'ambiguous_multi_tenant_sender' | 'client_mismatch' }
  > {
    if (params.explicitWorkspaceId) {
      if (!(await this.workspaceExists(params.explicitWorkspaceId))) {
        return { resolved: false, reason: 'unknown_workspace' };
      }
      const binding = await this.findClientByChannelExternalId(
        params.channel,
        params.senderExternalId,
        params.explicitWorkspaceId,
      );
      if (binding) {
        if (params.payloadClientId && params.payloadClientId !== binding.clientId) {
          return { resolved: false, reason: 'client_mismatch' };
        }
        return {
          resolved: true,
          workspaceId: binding.workspaceId,
          clientId: binding.clientId,
          matchedBinding: true,
        };
      }
      if (params.payloadClientId) {
        const snap = await this.getWorkspace(params.explicitWorkspaceId);
        const owns = snap.state.clients.some((c) => c.id === params.payloadClientId);
        if (!owns) return { resolved: false, reason: 'client_mismatch' };
        return {
          resolved: true,
          workspaceId: params.explicitWorkspaceId,
          clientId: params.payloadClientId,
          matchedBinding: false,
        };
      }
      return { resolved: false, reason: 'unbound_external_sender' };
    }

    const res = await this.pool.query<{ workspace_id: string; client_id: string }>(
      'SELECT workspace_id, client_id FROM channel_bindings WHERE channel = $1 AND external_id = $2 LIMIT 2',
      [params.channel, params.senderExternalId.trim()],
    );
    if (res.rows.length === 0) return { resolved: false, reason: 'unbound_external_sender' };
    if (res.rows.length > 1) return { resolved: false, reason: 'ambiguous_multi_tenant_sender' };
    if (params.payloadClientId && params.payloadClientId !== res.rows[0].client_id) {
      return { resolved: false, reason: 'client_mismatch' };
    }
    return {
      resolved: true,
      workspaceId: res.rows[0].workspace_id,
      clientId: res.rows[0].client_id,
      matchedBinding: true,
    };
  }

  async listChannelBindings(
    workspaceId: string,
  ): Promise<Array<{ id: string; channel: string; externalId: string; clientId: string; createdAt: string }>> {
    const res = await this.pool.query<Record<string, unknown>>(
      'SELECT id, channel, external_id, client_id, created_at FROM channel_bindings WHERE workspace_id = $1 ORDER BY created_at DESC',
      [workspaceId],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      channel: String(r.channel),
      externalId: String(r.external_id),
      clientId: String(r.client_id),
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async recordMessageDelivery(
    input: Omit<MessageDeliveryRecord, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<MessageDeliveryRecord> {
    const id = genId('dlv');
    const now = new Date().toISOString();
    await this.pool.query(
      `INSERT INTO message_deliveries (id, workspace_id, channel, conversation_id, recipient, status, external_message_id, error, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        id,
        input.workspaceId,
        input.channel,
        input.conversationId,
        input.recipient,
        input.status,
        input.externalMessageId,
        input.error,
        now,
        now,
      ],
    );
    return { id, ...input, createdAt: now, updatedAt: now };
  }

  async updateDeliveryStatusByExternalId(params: {
    workspaceId?: string;
    channel: string;
    externalMessageId: string;
    status: MessageDeliveryRecord['status'];
    error?: string | null;
  }): Promise<{ updated: boolean; workspaceId?: string; reason: 'updated' | 'not_found' | 'ambiguous_workspace' }> {
    const extId = params.externalMessageId.trim();
    if (!extId) return { updated: false, reason: 'not_found' };

    let targetWs = params.workspaceId;
    if (!targetWs) {
      const owners = await this.pool.query<{ workspace_id: string }>(
        'SELECT DISTINCT workspace_id FROM message_deliveries WHERE channel = $1 AND external_message_id = $2 LIMIT 2',
        [params.channel, extId],
      );
      if (owners.rows.length === 0) return { updated: false, reason: 'not_found' };
      if (owners.rows.length > 1) return { updated: false, reason: 'ambiguous_workspace' };
      targetWs = owners.rows[0].workspace_id;
    }

    const res = await this.pool.query(
      `UPDATE message_deliveries
       SET status = $1, error = COALESCE($2, error), updated_at = $3
       WHERE workspace_id = $4 AND channel = $5 AND external_message_id = $6`,
      [params.status, params.error ?? null, new Date().toISOString(), targetWs, params.channel, extId],
    );
    return Number(res.rowCount ?? 0) > 0
      ? { updated: true, workspaceId: targetWs, reason: 'updated' }
      : { updated: false, reason: 'not_found' };
  }

  async listMessageDeliveries(workspaceId: string, limit = 50): Promise<MessageDeliveryRecord[]> {
    const res = await this.pool.query<Record<string, unknown>>(
      'SELECT * FROM message_deliveries WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT $2',
      [workspaceId, Math.min(Math.max(limit, 1), 200)],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      channel: String(r.channel),
      conversationId: r.conversation_id ? String(r.conversation_id) : null,
      recipient: String(r.recipient),
      status: String(r.status) as MessageDeliveryRecord['status'],
      externalMessageId: r.external_message_id ? String(r.external_message_id) : null,
      error: r.error ? String(r.error) : null,
      createdAt: new Date(String(r.created_at)).toISOString(),
      updatedAt: new Date(String(r.updated_at)).toISOString(),
    }));
  }

  async countUsers(): Promise<number> {
    const res = await this.pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM users');
    return Number(res.rows[0]?.cnt ?? 0);
  }

  async claimFirstOwner(input: {
    email: string;
    name: string;
    password: string;
    workspaceId?: string;
    companyName?: string;
  }): Promise<{ user: DbUser; token: string }> {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const email = input.email.trim().toLowerCase();
    const cleanName = input.name.trim().slice(0, 120);
    const id = genId('usr');
    const now = new Date().toISOString();
    const passwordHash = hashPassword(input.password);
    const sessionToken = crypto.randomBytes(32).toString('hex');
    const sessionHash = sha256(sessionToken);
    const sessionExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    return this.withTx(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(78390163)');
      const countRes = await client.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM users');
      if (Number(countRes.rows[0]?.cnt ?? 0) > 0) {
        throw new OwnerExistsError();
      }
      const wsRes = await client.query<{ state_json: unknown }>(
        'SELECT state_json FROM workspaces WHERE id = $1',
        [wsId],
      );
      if (wsRes.rows.length === 0) {
        const seed = createSeedWorkspace();
        seed.company.name = (input.companyName || 'Основная компания').slice(0, 120);
        await client.query(
          'INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES ($1,$2,1,$3::jsonb,$4)',
          [wsId, seed.company.name, JSON.stringify(seed), now],
        );
      } else if (input.companyName?.trim()) {
        const st = parseJsonCol<WorkspaceState>(wsRes.rows[0].state_json);
        st.company.name = input.companyName.trim().slice(0, 120);
        await client.query(
          'UPDATE workspaces SET name = $1, state_json = $2::jsonb, updated_at = $3 WHERE id = $4',
          [st.company.name, JSON.stringify(st), now, wsId],
        );
      }

      try {
        await client.query(
          'INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [id, email, cleanName, 'owner', wsId, passwordHash, now],
        );
      } catch (err) {
        if (err instanceof Error && err.message.includes('idx_users_single_owner')) {
          throw new OwnerExistsError();
        }
        throw err;
      }

      await client.query(
        'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1,$2,$3,$4)',
        [sessionHash, id, sessionExpires, now],
      );

      return {
        user: { id, email, name: cleanName, role: 'owner', workspaceId: wsId, createdAt: now },
        token: sessionToken,
      };
    });
  }

  async createUser(input: {
    email: string;
    name: string;
    password: string;
    role: UserRole;
    workspaceId?: string;
  }): Promise<DbUser> {
    const email = input.email.trim().toLowerCase();
    const id = genId('usr');
    const now = new Date().toISOString();
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    await this.pool.query(
      'INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [id, email, input.name.trim().slice(0, 120), input.role, wsId, hashPassword(input.password), now],
    );
    return { id, email, name: input.name.trim(), role: input.role, workspaceId: wsId, createdAt: now };
  }

  async authenticateUser(email: string, password: string): Promise<DbUser | null> {
    const res = await this.pool.query<Record<string, unknown>>('SELECT * FROM users WHERE email = $1', [
      email.trim().toLowerCase(),
    ]);
    const row = res.rows[0];
    if (!row || !verifyPassword(password, String(row.password_hash))) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role) as UserRole,
      workspaceId: String(row.workspace_id),
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }

  async createSession(userId: string): Promise<string> {
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    await this.pool.query(
      'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1,$2,$3,$4)',
      [sha256(token), userId, expires, now],
    );
    return token;
  }

  async listUsersByWorkspace(workspaceId: string): Promise<DbUser[]> {
    const res = await this.pool.query<Record<string, unknown>>(
      'SELECT id, email, name, role, workspace_id, created_at FROM users WHERE workspace_id = $1 ORDER BY created_at ASC',
      [workspaceId],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      email: String(r.email),
      name: String(r.name),
      role: String(r.role) as UserRole,
      workspaceId: String(r.workspace_id),
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async updateUserRole(userId: string, workspaceId: string, nextRole: UserRole): Promise<DbUser | null> {
    const res = await this.pool.query<Record<string, unknown>>(
      'UPDATE users SET role = $1 WHERE id = $2 AND workspace_id = $3 RETURNING id, email, name, role, workspace_id, created_at',
      [nextRole, userId, workspaceId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role) as UserRole,
      workspaceId: String(row.workspace_id),
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }

  async createInvitation(input: {
    workspaceId: string;
    email: string;
    role: Exclude<UserRole, 'owner'>;
    createdBy: string;
    ttlHours?: number;
  }): Promise<{ inviteToken: string; record: InvitationRecord }> {
    const inviteToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = sha256(inviteToken);
    const now = new Date().toISOString();
    const expires = new Date(Date.now() + (input.ttlHours ?? 72) * 60 * 60 * 1000).toISOString();
    const email = input.email.trim().toLowerCase();
    await this.pool.query(
      'INSERT INTO invitations (token_hash, workspace_id, email, role, created_by, expires_at, used_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,NULL,$7)',
      [tokenHash, input.workspaceId, email, input.role, input.createdBy, expires, now],
    );
    return {
      inviteToken,
      record: {
        tokenHash,
        workspaceId: input.workspaceId,
        email,
        role: input.role,
        createdBy: input.createdBy,
        expiresAt: expires,
        usedAt: null,
        createdAt: now,
      },
    };
  }

  async listInvitations(workspaceId: string): Promise<Array<Omit<InvitationRecord, 'tokenHash'>>> {
    const res = await this.pool.query<Record<string, unknown>>(
      'SELECT workspace_id, email, role, created_by, expires_at, used_at, created_at FROM invitations WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 50',
      [workspaceId],
    );
    return res.rows.map((r) => ({
      workspaceId: String(r.workspace_id),
      email: String(r.email),
      role: String(r.role) as Exclude<UserRole, 'owner'>,
      createdBy: String(r.created_by),
      expiresAt: new Date(String(r.expires_at)).toISOString(),
      usedAt: r.used_at ? new Date(String(r.used_at)).toISOString() : null,
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async acceptInvitation(params: { inviteToken: string; name: string; password: string }): Promise<DbUser> {
    const tokenHash = sha256(params.inviteToken.trim());
    return this.withTx(async (client) => {
      const invRes = await client.query<Record<string, unknown>>(
        'SELECT * FROM invitations WHERE token_hash = $1 FOR UPDATE',
        [tokenHash],
      );
      const inv = invRes.rows[0];
      if (!inv) throw new Error('Приглашение не найдено.');
      if (inv.used_at) throw new Error('Приглашение уже использовано.');
      if (new Date(String(inv.expires_at)).getTime() < Date.now()) {
        throw new Error('Срок действия приглашения истёк.');
      }
      const now = new Date().toISOString();
      await client.query('UPDATE invitations SET used_at = $1 WHERE token_hash = $2', [now, tokenHash]);
      const id = genId('usr');
      const wsId = String(inv.workspace_id);
      const email = String(inv.email).toLowerCase();
      const role = String(inv.role) as UserRole;
      const cleanName = params.name.trim().slice(0, 120);
      await client.query(
        'INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [id, email, cleanName, role, wsId, hashPassword(params.password), now],
      );
      return { id, email, name: cleanName, role, workspaceId: wsId, createdAt: now };
    });
  }

  async getUserBySessionToken(token: string): Promise<DbUser | null> {
    if (!token) return null;
    const tokenHash = sha256(token);
    const res = await this.pool.query<Record<string, unknown>>(
      `SELECT u.id, u.email, u.name, u.role, u.workspace_id, u.created_at, s.expires_at, s.revoked_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1`,
      [tokenHash],
    );
    const row = res.rows[0];
    if (!row || row.revoked_at) return null;
    if (new Date(String(row.expires_at)).getTime() < Date.now()) {
      await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
      return null;
    }
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role) as UserRole,
      workspaceId: String(row.workspace_id),
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }

  async deleteSession(token: string): Promise<void> {
    await this.pool.query('UPDATE sessions SET revoked_at = $1 WHERE token_hash = $2', [
      new Date().toISOString(),
      sha256(token),
    ]);
  }

  async revokeUserSessions(userId: string): Promise<number> {
    const res = await this.pool.query(
      'UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL',
      [new Date().toISOString(), userId],
    );
    return Number(res.rowCount ?? 0);
  }

  async checkPolicy(level: PermissionLevel, workspaceId = DEFAULT_WORKSPACE_ID): Promise<PermissionDecision> {
    const ws = await this.getWorkspace(workspaceId);
    const policy: PermissionPolicy = ws.state.ai.permissions;
    if (level === 'sensitive' && policy.sensitive === 'auto') {
      return 'approval';
    }
    return policy[level] ?? 'approval';
  }
}
