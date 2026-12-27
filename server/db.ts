import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createSeedWorkspace } from '../src/data/seedData.ts';
import type {
  AgentActionRequest,
  ApprovalStatus,
  CompanyEvent,
  CompanyEventType,
  PermissionDecision,
  PermissionLevel,
  PermissionPolicy,
  WorkflowActionType,
} from '../src/types/ai.ts';
import type { ModuleId, WorkspaceState } from '../src/types/business.ts';
import type { CompanyStorage } from './database/storage.ts';
import { redactSecretsForAudit, scrubSensitiveConnectionInfo } from './database/protectedTables.ts';

export type UserRole = 'owner' | 'admin' | 'manager' | 'employee';
export type MemoryKind = 'knowledge' | 'operational' | 'conversation';
export type MemoryVerification = 'confirmed' | 'inferred' | 'recommendation';
export type QueueEventStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'dead_letter';
export type ServerApprovalStatus =
  | 'pending'
  | 'approved'
  | 'executing'
  | 'completed'
  | 'failed'
  | 'rejected'
  | 'expired'
  | 'requires_manual_recovery';

export interface DbUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  workspaceId: string;
  createdAt: string;
}

export interface CompanyMemoryRecord {
  id: string;
  workspaceId: string;
  kind: MemoryKind;
  category: string;
  title: string;
  content: string;
  verification: MemoryVerification;
  source: string;
  moduleId: string | null;
  entityId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersistentEventRecord {
  id: string;
  workspaceId: string;
  idempotencyKey: string;
  type: CompanyEventType;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  description: string;
  moduleId: string;
  entityId: string | null;
  responsibleEmployeeId: string | null;
  payload: Record<string, unknown>;
  status: QueueEventStatus;
  attempts: number;
  maxAttempts: number;
  nextRunAt: string;
  lastError: string | null;
  createdAt: string;
  processedAt: string | null;
}

export interface WorkflowStepLog {
  step: string;
  status: 'ok' | 'skipped' | 'failed' | 'awaiting_approval';
  detail: string;
  timestamp: string;
}

export interface WorkflowRunRecord {
  id: string;
  workspaceId: string;
  eventId: string;
  ruleId: string;
  ruleName: string;
  status: 'completed' | 'awaiting_approval' | 'failed' | 'skipped';
  steps: WorkflowStepLog[];
  error: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface ServerApprovalRecord {
  id: string;
  workspaceId: string;
  source: 'chat' | 'workflow' | 'communication' | 'tool';
  trigger: string;
  actionType: WorkflowActionType | string;
  permissionLevel: PermissionLevel;
  title: string;
  description: string;
  reasoning: string;
  moduleId: ModuleId;
  targetEntityId: string | null;
  payload: Record<string, unknown>;
  payloadHash: string;
  status: ServerApprovalStatus;
  resultMessage: string | null;
  executedOnce: boolean;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  decidedBy: string | null;
}

export interface InvitationRecord {
  tokenHash: string;
  workspaceId: string;
  email: string;
  role: Exclude<UserRole, 'owner'>;
  createdBy: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface MessageDeliveryRecord {
  id: string;
  workspaceId: string;
  channel: string;
  conversationId: string | null;
  recipient: string;
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'local_only';
  externalMessageId: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ImmutableAuditRecord {
  id: string;
  workspaceId: string;
  timestamp: string;
  actorType: 'user' | 'agent' | 'worker';
  actorId: string;
  initiatingEvent: string;
  targetModule: string;
  targetEntityId: string | null;
  operation: string;
  permissionLevel: string;
  permissionDecision: string;
  approvalId: string | null;
  payloadHash: string | null;
  status: 'ok' | 'pending' | 'denied' | 'failed';
  resultSummary: string;
  errorMessage: string | null;
}

export interface WorkspaceSnapshot {
  workspaceId: string;
  version: number;
  state: WorkspaceState;
  updatedAt: string;
}

export interface WebhookQuarantineRecord {
  id: string;
  channel: string;
  externalMessageId: string;
  senderExternalId: string;
  reason: string;
  payload: Record<string, unknown>;
  receivedAt: string;
}

export class ConflictError extends Error {
  currentVersion: number;
  constructor(message: string, currentVersion: number) {
    super(message);
    this.name = 'ConflictError';
    this.currentVersion = currentVersion;
  }
}

export class OwnerExistsError extends Error {
  code = 'OWNER_ALREADY_EXISTS';
  constructor(message = 'Владелец системы уже создан. Повторная инициализация заблокирована.') {
    super(message);
    this.name = 'OwnerExistsError';
  }
}

export const DEFAULT_WORKSPACE_ID = 'default-company';

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hashPayload(payload: unknown): string {
  return sha256(JSON.stringify(payload ?? {}, Object.keys((payload ?? {}) as object).sort()));
}

export function canonicalHash(value: unknown): string {
  const normalize = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(normalize);
    if (v && typeof v === 'object') {
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(v as Record<string, unknown>).sort()) {
        sorted[key] = normalize((v as Record<string, unknown>)[key]);
      }
      return sorted;
    }
    return v;
  };
  return sha256(JSON.stringify(normalize(value)));
}

export function genId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 10)}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (typeof password !== 'string' || !password || password.length > 256) return false;
  if (typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!/^[0-9a-f]{32}$/i.test(salt) || !/^[0-9a-f]{128}$/i.test(keyHex)) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

const REQUIRED_WORKSPACE_ARRAYS: Array<keyof WorkspaceState> = [
  'modules',
  'edges',
  'deals',
  'clients',
  'marketingChannels',
  'products',
  'orders',
  'productionJobs',
  'transactions',
  'employees',
  'tasks',
  'documents',
  'customItems',
  'auditLog',
];

export function validateWorkspaceState(candidate: unknown): candidate is WorkspaceState {
  if (!candidate || typeof candidate !== 'object') return false;
  const rec = candidate as Record<string, unknown>;
  if (!rec.company || typeof rec.company !== 'object') return false;
  for (const key of REQUIRED_WORKSPACE_ARRAYS) {
    if (!Array.isArray(rec[key])) return false;
  }
  return true;
}

export class CompanyDatabase implements CompanyStorage {
  readonly providerName = 'sqlite';
  readonly dbPath: string;
  private db: DatabaseSync;

  constructor(customPath?: string) {
    this.dbPath = customPath || process.env.SQLITE_DB_PATH || path.resolve(process.cwd(), 'data', 'company-os.sqlite');
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
    this.seedIfEmpty();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        version INTEGER NOT NULL DEFAULT 1,
        state_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS backups (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        reason TEXT NOT NULL,
        state_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS company_memory (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        verification TEXT NOT NULL,
        source TEXT NOT NULL,
        module_id TEXT,
        entity_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_memory_ws ON company_memory(workspace_id, kind);

      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        module_id TEXT NOT NULL,
        entity_id TEXT,
        responsible_employee_id TEXT,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        next_run_at TEXT NOT NULL,
        last_error TEXT,
        created_at TEXT NOT NULL,
        processed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_events_queue ON events(status, next_run_at);

      CREATE TABLE IF NOT EXISTS workflow_runs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        rule_id TEXT NOT NULL,
        rule_name TEXT NOT NULL,
        status TEXT NOT NULL,
        steps_json TEXT NOT NULL,
        error TEXT,
        started_at TEXT NOT NULL,
        completed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_wf_runs_ws ON workflow_runs(workspace_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        source TEXT NOT NULL,
        trigger_text TEXT NOT NULL,
        action_type TEXT NOT NULL,
        permission_level TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        reasoning TEXT NOT NULL,
        module_id TEXT NOT NULL,
        target_entity_id TEXT,
        payload_json TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        result_message TEXT,
        executed_once INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        decided_by TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_approvals_ws ON approvals(workspace_id, status);

      CREATE TABLE IF NOT EXISTS immutable_audit (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        initiating_event TEXT NOT NULL,
        target_module TEXT NOT NULL,
        target_entity_id TEXT,
        operation TEXT NOT NULL,
        permission_level TEXT NOT NULL,
        permission_decision TEXT NOT NULL,
        approval_id TEXT,
        payload_hash TEXT,
        status TEXT NOT NULL,
        result_summary TEXT NOT NULL,
        error_message TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_audit_ws ON immutable_audit(workspace_id, timestamp DESC);

      CREATE TRIGGER IF NOT EXISTS trg_immutable_audit_no_update
      BEFORE UPDATE ON immutable_audit
      BEGIN
        SELECT RAISE(ABORT, 'immutable_audit rows cannot be modified');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_immutable_audit_no_delete
      BEFORE DELETE ON immutable_audit
      BEGIN
        SELECT RAISE(ABORT, 'immutable_audit rows cannot be deleted');
      END;

      CREATE TABLE IF NOT EXISTS idempotency_keys (
        key TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        result_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS provider_webhooks (
        workspace_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        external_message_id TEXT NOT NULL,
        received_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, channel, external_message_id)
      );

      CREATE TABLE IF NOT EXISTS webhook_quarantine (
        id TEXT PRIMARY KEY,
        channel TEXT NOT NULL,
        external_message_id TEXT NOT NULL,
        sender_external_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        received_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_quarantine_channel ON webhook_quarantine(channel, received_at DESC);

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_owner ON users(role) WHERE role = 'owner';

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        revoked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS invitations (
        token_hash TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        email TEXT NOT NULL,
        role TEXT NOT NULL,
        created_by TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS channel_bindings (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        external_id TEXT NOT NULL,
        client_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(workspace_id, channel, external_id)
      );
      CREATE INDEX IF NOT EXISTS idx_bindings_lookup ON channel_bindings(channel, external_id);

      CREATE TABLE IF NOT EXISTS message_deliveries (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        conversation_id TEXT,
        recipient TEXT NOT NULL,
        status TEXT NOT NULL,
        external_message_id TEXT,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_deliveries_ext_id ON message_deliveries(external_message_id);
      CREATE INDEX IF NOT EXISTS idx_deliveries_ws ON message_deliveries(workspace_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_deliveries_tenant_ext ON message_deliveries(workspace_id, channel, external_message_id);
    `);

    // Safe non-destructive migration for pre-existing provider_webhooks single-column PK
    const pwDef = this.db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='provider_webhooks'")
      .get() as { sql?: string } | undefined;
    if (pwDef?.sql && !pwDef.sql.includes('PRIMARY KEY (workspace_id, channel, external_message_id)')) {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS provider_webhooks_v3 (
          workspace_id TEXT NOT NULL,
          channel TEXT NOT NULL,
          external_message_id TEXT NOT NULL,
          received_at TEXT NOT NULL,
          PRIMARY KEY (workspace_id, channel, external_message_id)
        );
        INSERT OR IGNORE INTO provider_webhooks_v3 (workspace_id, channel, external_message_id, received_at)
        SELECT workspace_id, channel, external_message_id, received_at FROM provider_webhooks;
        DROP TABLE provider_webhooks;
        ALTER TABLE provider_webhooks_v3 RENAME TO provider_webhooks;
      `);
    }

    // Safe additive column migrations for pre-existing SQLite databases
    this.ensureColumn('workspaces', 'name', "TEXT NOT NULL DEFAULT 'Основная компания'");
    this.ensureColumn('events', 'lease_owner', 'TEXT');
    this.ensureColumn('events', 'lease_expires_at', 'TEXT');
    this.ensureColumn('sessions', 'revoked_at', 'TEXT');

    const applied = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 3')
      .get() as { version: number } | undefined;
    if (!applied) {
      this.db
        .prepare('INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(1, 'initial_company_os_schema', new Date().toISOString());
      this.db
        .prepare('INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(2, 'security_rbac_leasing_approvals_channels_v2', new Date().toISOString());
      this.db
        .prepare('INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(3, 'p11_tenant_webhooks_quarantine_single_owner_v3', new Date().toISOString());
    }
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  private seedIfEmpty(): void {
    const existing = this.db
      .prepare('SELECT id FROM workspaces WHERE id = ?')
      .get(DEFAULT_WORKSPACE_ID) as { id: string } | undefined;
    if (existing) return;

    const now = new Date().toISOString();
    const seed = createSeedWorkspace();
    this.db
      .prepare('INSERT INTO workspaces (id, version, state_json, updated_at) VALUES (?, ?, ?, ?)')
      .run(DEFAULT_WORKSPACE_ID, 1, JSON.stringify(seed), now);

    // Seed initial company knowledge memory separated into confirmed facts vs operational rules
    const initialMemory: Array<Omit<CompanyMemoryRecord, 'id' | 'workspaceId' | 'createdAt' | 'updatedAt'>> = [
      {
        kind: 'knowledge',
        category: 'Профиль компании',
        title: seed.company.name,
        content: `${seed.company.tagline}. Отрасль: ${seed.company.industry}. Город: ${seed.company.city}. (Тестовые данные MVP)`,
        verification: 'confirmed',
        source: 'seed:company-profile',
        moduleId: 'company',
        entityId: null,
      },
      {
        kind: 'knowledge',
        category: 'Коммерческие условия',
        title: 'Политика предоплаты и запуска в цех',
        content: 'Закупка сырья и запуск заказа в производство не начинаются без подтверждения авансового платежа в модуле Финансы.',
        verification: 'confirmed',
        source: 'seed:policy',
        moduleId: 'finance',
        entityId: null,
      },
      {
        kind: 'knowledge',
        category: 'Регламент сервиса',
        title: 'Эскалация жалоб и споров',
        content: 'Любые жалобы, претензии по браку, задержки оплаченных заказов и споры по условиям договора требуют обязательного участия руководителя.',
        verification: 'confirmed',
        source: 'seed:policy',
        moduleId: 'clients',
        entityId: null,
      },
      {
        kind: 'operational',
        category: 'Текущие приоритеты',
        title: 'Контроль отгрузки ЗК-2026-105',
        content: 'Заказ ЗК-2026-105 (ПромАгро Урал) оплачен полностью; инженер ОТК Елена Киселёва в отпуске — требуется контроль дублёра.',
        verification: 'inferred',
        source: 'system:seed-analysis',
        moduleId: 'production',
        entityId: 'prdjob-2',
      },
    ];

    const insertMem = this.db.prepare(
      `INSERT INTO company_memory
       (id, workspace_id, kind, category, title, content, verification, source, module_id, entity_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const m of initialMemory) {
      insertMem.run(
        genId('mem'),
        DEFAULT_WORKSPACE_ID,
        m.kind,
        m.category,
        m.title,
        m.content,
        m.verification,
        m.source,
        m.moduleId,
        m.entityId,
        now,
        now,
      );
    }

    // Seed initial approvals into authoritative SQLite approvals table
    const insertApr = this.db.prepare(
      `INSERT OR IGNORE INTO approvals
       (id, workspace_id, source, trigger_text, action_type, permission_level, title, description, reasoning, module_id, target_entity_id, payload_json, payload_hash, status, result_message, executed_once, created_at, updated_at, expires_at, decided_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const expires = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
    for (const apr of seed.ai.approvals) {
      const payloadObj = apr.payload ?? {};
      insertApr.run(
        apr.id,
        DEFAULT_WORKSPACE_ID,
        apr.source,
        apr.trigger,
        apr.actionType,
        apr.permissionLevel,
        apr.title,
        apr.description,
        apr.reasoning,
        apr.moduleId,
        apr.targetEntityId ?? null,
        JSON.stringify(payloadObj),
        canonicalHash({ actionType: apr.actionType, targetEntityId: apr.targetEntityId ?? null, payload: payloadObj }),
        apr.status,
        apr.resultMessage ?? null,
        0,
        apr.createdAt,
        apr.updatedAt,
        expires,
        null,
      );
    }

    this.appendAudit({
      workspaceId: DEFAULT_WORKSPACE_ID,
      actorType: 'worker',
      actorId: 'system-bootstrap',
      initiatingEvent: 'db_migration_seed',
      targetModule: 'company',
      targetEntityId: null,
      operation: 'seed_workspace',
      permissionLevel: 'system',
      permissionDecision: 'auto',
      approvalId: null,
      payloadHash: null,
      status: 'ok',
      resultSummary: 'База данных SQLite инициализирована тестовой рабочей областью «Вектор Групп».',
      errorMessage: null,
    });
  }

  close(): void {
    this.db.close();
  }

  checkHealth(): { ok: boolean; provider: string; path: string; version: number; backupsCount: number; error?: string } {
    try {
      const row = this.db
        .prepare('SELECT version FROM workspaces WHERE id = ?')
        .get(DEFAULT_WORKSPACE_ID) as { version: number } | undefined;
      const bkp = this.db
        .prepare('SELECT COUNT(*) as cnt FROM backups WHERE workspace_id = ?')
        .get(DEFAULT_WORKSPACE_ID) as { cnt: number };
      return {
        ok: true,
        provider: 'SQLite (server-side WAL)',
        path: this.dbPath === ':memory:' ? ':memory:' : path.basename(this.dbPath),
        version: row?.version ?? 0,
        backupsCount: Number(bkp?.cnt ?? 0),
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'SQLite (server-side WAL)',
        path: path.basename(this.dbPath),
        version: 0,
        backupsCount: 0,
        error: scrubSensitiveConnectionInfo(err instanceof Error ? err.message : 'Ошибка проверки SQLite'),
      };
    }
  }

  // --- Workspace with Optimistic Concurrency & Backups ---

  workspaceExists(workspaceId: string): boolean {
    const row = this.db
      .prepare('SELECT 1 as ok FROM workspaces WHERE id = ?')
      .get(workspaceId) as { ok: number } | undefined;
    return Boolean(row);
  }

  listActiveWorkspaceIds(): string[] {
    const rows = this.db
      .prepare('SELECT id FROM workspaces ORDER BY id ASC')
      .all() as Array<{ id: string }>;
    return rows.map((r) => String(r.id));
  }

  getWorkspace(workspaceId = DEFAULT_WORKSPACE_ID): WorkspaceSnapshot {
    const row = this.db
      .prepare('SELECT id, version, state_json, updated_at FROM workspaces WHERE id = ?')
      .get(workspaceId) as { id: string; version: number; state_json: string; updated_at: string } | undefined;
    if (!row) {
      throw new Error(`Рабочая область ${workspaceId} не найдена.`);
    }
    const state = JSON.parse(row.state_json) as WorkspaceState;
    // Always sync authoritative approvals from the approvals table into returned state
    state.ai = {
      ...state.ai,
      approvals: this.listApprovals(workspaceId).map(toFrontendApproval),
    };
    return {
      workspaceId: row.id,
      version: row.version,
      state,
      updatedAt: row.updated_at,
    };
  }

  saveWorkspace(
    state: WorkspaceState,
    expectedVersion?: number,
    workspaceId = DEFAULT_WORKSPACE_ID,
  ): WorkspaceSnapshot {
    if (!validateWorkspaceState(state)) {
      throw new Error('Некорректная структура WorkspaceState.');
    }
    const now = new Date().toISOString();
    const authoritativeApprovals = this.listApprovals(workspaceId).map(toFrontendApproval);
    const payload: WorkspaceState = {
      ...state,
      ai: {
        ...state.ai,
        approvals: authoritativeApprovals,
      },
      lastUpdatedAt: now,
    };

    const current = this.db
      .prepare('SELECT version FROM workspaces WHERE id = ?')
      .get(workspaceId) as { version: number } | undefined;

    if (!current) {
      this.db
        .prepare('INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(workspaceId, (state.company.name || 'Основная компания').slice(0, 120), 1, JSON.stringify(payload), now);
      return { workspaceId, version: 1, state: payload, updatedAt: now };
    }

    if (typeof expectedVersion === 'number' && current.version !== expectedVersion) {
      throw new ConflictError(
        `Конфликт версий: ожидалась версия ${expectedVersion}, в базе уже ${current.version}. Обновите данные.`,
        current.version,
      );
    }

    const nextVersion = current.version + 1;
    this.db
      .prepare('UPDATE workspaces SET name = ?, version = ?, state_json = ?, updated_at = ? WHERE id = ?')
      .run((state.company.name || 'Основная компания').slice(0, 120), nextVersion, JSON.stringify(payload), now, workspaceId);

    return { workspaceId, version: nextVersion, state: payload, updatedAt: now };
  }

  ensureWorkspace(workspaceId: string, name: string, useEmptySeed = false): WorkspaceSnapshot {
    const existing = this.db
      .prepare('SELECT id FROM workspaces WHERE id = ?')
      .get(workspaceId) as { id: string } | undefined;
    if (existing) return this.getWorkspace(workspaceId);

    const now = new Date().toISOString();
    const seed = createSeedWorkspace();
    if (useEmptySeed) {
      seed.company.name = name;
      seed.deals = [];
      seed.clients = [];
      seed.orders = [];
      seed.productionJobs = [];
      seed.transactions = [];
      seed.tasks = [];
      seed.documents = [];
      seed.ai.conversations = [];
      seed.ai.events = [];
      seed.ai.approvals = [];
      seed.ai.agentAuditLog = [];
      seed.ai.chatHistory = [];
    } else {
      seed.company.name = name;
    }
    this.db
      .prepare('INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES (?, ?, 1, ?, ?)')
      .run(workspaceId, name.slice(0, 120), JSON.stringify(seed), now);
    return this.getWorkspace(workspaceId);
  }

  createBackup(reason: string, workspaceId = DEFAULT_WORKSPACE_ID): { id: string; workspaceId: string; version: number; createdAt: string; reason: string } {
    const current = this.db
      .prepare('SELECT version, state_json FROM workspaces WHERE id = ?')
      .get(workspaceId) as { version: number; state_json: string } | undefined;
    if (!current) {
      throw new Error('Нет данных для резервной копии.');
    }
    const id = genId('bkp');
    const now = new Date().toISOString();
    this.db
      .prepare('INSERT INTO backups (id, workspace_id, version, reason, state_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, workspaceId, current.version, reason.slice(0, 160), current.state_json, now);
    return { id, workspaceId, version: current.version, createdAt: now, reason };
  }

  listBackups(workspaceId = DEFAULT_WORKSPACE_ID, limit = 30): Array<{ id: string; workspaceId: string; version: number; reason: string; createdAt: string; sizeBytes: number }> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const rows = this.db
      .prepare('SELECT id, version, reason, length(state_json) as size_bytes, created_at FROM backups WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(workspaceId, safeLimit) as Array<{ id: string; version: number; reason: string; size_bytes: number; created_at: string }>;
    return rows.map((r) => ({
      id: r.id,
      workspaceId,
      version: r.version,
      reason: r.reason,
      sizeBytes: Number(r.size_bytes ?? 0),
      createdAt: r.created_at,
    }));
  }

  importWorkspaceWithBackup(rawState: unknown, actorId: string, workspaceId = DEFAULT_WORKSPACE_ID): WorkspaceSnapshot {
    if (!validateWorkspaceState(rawState)) {
      throw new Error('Импортируемый JSON не соответствует схеме WorkspaceState.');
    }
    this.createBackup('Перед импортом/миграцией JSON', workspaceId);
    const current = this.getWorkspace(workspaceId);
    // Preserve server-authoritative audit logs & events and enforce sensitive approval invariant
    const sanitizedState: WorkspaceState = {
      ...rawState,
      auditLog: current.state.auditLog,
      ai: {
        ...rawState.ai,
        events: current.state.ai.events,
        agentAuditLog: current.state.ai.agentAuditLog,
        permissions: {
          ...rawState.ai.permissions,
          sensitive: rawState.ai.permissions?.sensitive === 'denied' ? 'denied' : 'approval',
        },
        workflowRules: Array.isArray(rawState.ai.workflowRules)
          ? rawState.ai.workflowRules.map((r) => ({
              ...r,
              autoRunLowRisk:
                r.permissionLevel === 'sensitive' || r.permissionLevel === 'external_message'
                  ? false
                  : Boolean(r.autoRunLowRisk),
            }))
          : current.state.ai.workflowRules,
      },
    };
    const saved = this.saveWorkspace(sanitizedState, current.version, workspaceId);
    this.appendAudit({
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
      payloadHash: canonicalHash({ version: saved.version, company: rawState.company.name }),
      status: 'ok',
      resultSummary: `Выполнен безопасный импорт рабочей области (версия ${saved.version}) с предварительным бэкапом.`,
      errorMessage: null,
    });
    return saved;
  }

  resetWorkspaceWithBackup(actorId: string, workspaceId = DEFAULT_WORKSPACE_ID): WorkspaceSnapshot {
    this.createBackup('Перед сбросом к тестовым данным', workspaceId);
    const seed = createSeedWorkspace();
    const saved = this.saveWorkspace(seed, undefined, workspaceId);
    this.appendAudit({
      workspaceId,
      actorType: 'user',
      actorId,
      initiatingEvent: 'workspace_reset',
      targetModule: 'company',
      targetEntityId: null,
      operation: 'reset_to_demo',
      permissionLevel: 'sensitive',
      permissionDecision: 'approved',
      approvalId: null,
      payloadHash: null,
      status: 'ok',
      resultSummary: `Сброс к тестовым данным (создан бэкап предыдущей версии). Новая версия: ${saved.version}.`,
      errorMessage: null,
    });
    return saved;
  }

  // --- Company Knowledge & Long-Term Memory ---

  listMemory(params: { workspaceId?: string; kind?: MemoryKind; query?: string; moduleId?: string; entityId?: string; limit?: number } = {}): CompanyMemoryRecord[] {
    const wsId = params.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const clauses = ['workspace_id = ?'];
    const args: Array<string | number> = [wsId];

    if (params.kind) {
      clauses.push('kind = ?');
      args.push(params.kind);
    }
    if (params.moduleId) {
      clauses.push('module_id = ?');
      args.push(params.moduleId);
    }
    if (params.entityId) {
      clauses.push('entity_id = ?');
      args.push(params.entityId);
    }
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
    const q = params.query?.trim().toLowerCase() || '';
    const sqlLimit = q ? 200 : limit;
    args.push(sqlLimit);

    const rows = this.db
      .prepare(
        `SELECT * FROM company_memory WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(...args) as Array<Record<string, unknown>>;

    const mapped = rows.map(mapMemoryRow);
    if (!q) return mapped;
    return mapped
      .filter(
        (rec) =>
          rec.title.toLowerCase().includes(q) ||
          rec.content.toLowerCase().includes(q) ||
          rec.category.toLowerCase().includes(q),
      )
      .slice(0, limit);
  }

  retrieveRelevantMemory(question: string, workspaceId = DEFAULT_WORKSPACE_ID, limit = 8): CompanyMemoryRecord[] {
    const tokens = question
      .toLowerCase()
      .split(/[^a-zа-яё0-9]+/i)
      .filter((t) => t.length >= 3)
      .slice(0, 8);
    const all = this.listMemory({ workspaceId, limit: 100 });
    if (tokens.length === 0) return all.slice(0, limit);
    const scored = all.map((rec) => {
      const hay = `${rec.title} ${rec.content} ${rec.category} ${rec.moduleId ?? ''}`.toLowerCase();
      let score = rec.verification === 'confirmed' ? 1 : 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 2;
      }
      return { rec, score };
    });
    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((s) => s.rec);
  }

  createMemory(input: {
    workspaceId?: string;
    kind: MemoryKind;
    category: string;
    title: string;
    content: string;
    verification: MemoryVerification;
    source: string;
    moduleId?: string | null;
    entityId?: string | null;
  }): CompanyMemoryRecord {
    const now = new Date().toISOString();
    const id = genId('mem');
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    this.db
      .prepare(
        `INSERT INTO company_memory
         (id, workspace_id, kind, category, title, content, verification, source, module_id, entity_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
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
      );
    const row = this.db.prepare('SELECT * FROM company_memory WHERE id = ?').get(id) as Record<string, unknown>;
    return mapMemoryRow(row);
  }

  updateMemory(
    id: string,
    patch: Partial<Pick<CompanyMemoryRecord, 'title' | 'content' | 'category' | 'verification'>>,
    workspaceId = DEFAULT_WORKSPACE_ID,
  ): CompanyMemoryRecord | null {
    const existing = this.db
      .prepare('SELECT * FROM company_memory WHERE id = ? AND workspace_id = ?')
      .get(id, workspaceId) as Record<string, unknown> | undefined;
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE company_memory
         SET title = ?, content = ?, category = ?, verification = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`,
      )
      .run(
        (patch.title ?? String(existing.title)).trim().slice(0, 180),
        (patch.content ?? String(existing.content)).trim().slice(0, 3000),
        (patch.category ?? String(existing.category)).trim().slice(0, 80),
        patch.verification ?? String(existing.verification),
        now,
        id,
        workspaceId,
      );
    return mapMemoryRow(
      this.db
        .prepare('SELECT * FROM company_memory WHERE id = ? AND workspace_id = ?')
        .get(id, workspaceId) as Record<string, unknown>,
    );
  }

  deleteMemory(id: string, workspaceId = DEFAULT_WORKSPACE_ID): boolean {
    const res = this.db
      .prepare('DELETE FROM company_memory WHERE id = ? AND workspace_id = ?')
      .run(id, workspaceId);
    return Number(res.changes ?? 0) > 0;
  }

  // --- Persistent Event Queue ---

  enqueueEvent(input: {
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
  }): { event: PersistentEventRecord; deduplicated: boolean } {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const rawIdemKey = input.idempotencyKey?.trim() || `${wsId}:${input.type}:${input.entityId ?? 'none'}:${canonicalHash({ title: input.title, payload: input.payload ?? {} }).slice(0, 16)}`;

    // Always check within the caller's workspace first — NEVER return another tenant's event row
    const existingOwn = this.db
      .prepare('SELECT * FROM events WHERE idempotency_key = ? AND workspace_id = ?')
      .get(rawIdemKey, wsId) as Record<string, unknown> | undefined;
    if (existingOwn) {
      return { event: mapEventRow(existingOwn), deduplicated: true };
    }

    let idemKey = rawIdemKey;
    const existingOther = this.db
      .prepare('SELECT 1 AS hit FROM events WHERE idempotency_key = ? AND workspace_id != ?')
      .get(rawIdemKey, wsId) as { hit: number } | undefined;
    if (existingOther) {
      // Namespace key on cross-tenant collision so neither tenant leaks nor blocks the other
      idemKey = `${wsId}::${rawIdemKey}`;
      const existingScoped = this.db
        .prepare('SELECT * FROM events WHERE idempotency_key = ? AND workspace_id = ?')
        .get(idemKey, wsId) as Record<string, unknown> | undefined;
      if (existingScoped) {
        return { event: mapEventRow(existingScoped), deduplicated: true };
      }
    }

    const now = new Date().toISOString();
    const id = genId('evt');
    this.db
      .prepare(
        `INSERT INTO events
         (id, workspace_id, idempotency_key, type, severity, title, description, module_id, entity_id, responsible_employee_id, payload_json, status, attempts, max_attempts, next_run_at, last_error, created_at, processed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, NULL, ?, NULL)`,
      )
      .run(
        id,
        wsId,
        idemKey,
        input.type,
        input.severity,
        input.title.trim().slice(0, 200),
        input.description.trim().slice(0, 2000),
        input.moduleId,
        input.entityId ?? null,
        input.responsibleEmployeeId ?? null,
        JSON.stringify(input.payload ?? {}),
        input.maxAttempts ?? 3,
        now,
        now,
      );
    const created = this.db.prepare('SELECT * FROM events WHERE id = ?').get(id) as Record<string, unknown>;
    return { event: mapEventRow(created), deduplicated: false };
  }

  recoverStuckEvents(nowIso = new Date().toISOString()): number {
    const res = this.db
      .prepare(
        `UPDATE events
         SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL
         WHERE status = 'processing' AND (lease_expires_at IS NULL OR lease_expires_at <= ?)`,
      )
      .run(nowIso);
    return Number(res.changes ?? 0);
  }

  claimNextPendingEvent(
    nowIso = new Date().toISOString(),
    leaseOwner = 'local-worker',
    leaseMs = 120_000,
  ): PersistentEventRecord | null {
    const candidate = this.db
      .prepare(
        `SELECT * FROM events
         WHERE (status = 'pending' AND next_run_at <= ?)
            OR (status = 'processing' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?)
         ORDER BY created_at ASC LIMIT 1`,
      )
      .get(nowIso, nowIso) as Record<string, unknown> | undefined;
    if (!candidate) return null;

    const id = String(candidate.id);
    const leaseExpires = new Date(Date.now() + leaseMs).toISOString();
    const res = this.db
      .prepare(
        `UPDATE events
         SET status = 'processing', attempts = attempts + 1, lease_owner = ?, lease_expires_at = ?
         WHERE id = ? AND (status = 'pending' OR (status = 'processing' AND lease_expires_at <= ?))`,
      )
      .run(leaseOwner, leaseExpires, id, nowIso);
    if (Number(res.changes ?? 0) === 0) return null;
    const updated = this.db.prepare('SELECT * FROM events WHERE id = ?').get(id) as Record<string, unknown>;
    return mapEventRow(updated);
  }

  completeEvent(id: string, workspaceId?: string): void {
    if (workspaceId) {
      this.db
        .prepare(
          "UPDATE events SET status = 'completed', processed_at = ?, last_error = NULL, lease_owner = NULL, lease_expires_at = NULL WHERE id = ? AND workspace_id = ?",
        )
        .run(new Date().toISOString(), id, workspaceId);
      return;
    }
    this.db
      .prepare(
        "UPDATE events SET status = 'completed', processed_at = ?, last_error = NULL, lease_owner = NULL, lease_expires_at = NULL WHERE id = ?",
      )
      .run(new Date().toISOString(), id);
  }

  failEvent(id: string, errorMessage: string, workspaceId?: string): QueueEventStatus {
    const row = (workspaceId
      ? this.db.prepare('SELECT attempts, max_attempts FROM events WHERE id = ? AND workspace_id = ?').get(id, workspaceId)
      : this.db.prepare('SELECT attempts, max_attempts FROM events WHERE id = ?').get(id)) as
      | { attempts: number; max_attempts: number }
      | undefined;
    if (!row) return 'dead_letter';

    const exhausted = row.attempts >= row.max_attempts;
    const nextStatus: QueueEventStatus = exhausted ? 'dead_letter' : 'pending';
    const backoffMs = Math.min(60_000, 5_000 * Math.pow(2, Math.max(0, row.attempts - 1)));
    const nextRunAt = new Date(Date.now() + backoffMs).toISOString();

    if (workspaceId) {
      this.db
        .prepare(
          'UPDATE events SET status = ?, last_error = ?, next_run_at = ?, lease_owner = NULL, lease_expires_at = NULL WHERE id = ? AND workspace_id = ?',
        )
        .run(nextStatus, errorMessage.slice(0, 600), nextRunAt, id, workspaceId);
    } else {
      this.db
        .prepare('UPDATE events SET status = ?, last_error = ?, next_run_at = ?, lease_owner = NULL, lease_expires_at = NULL WHERE id = ?')
        .run(nextStatus, errorMessage.slice(0, 600), nextRunAt, id);
    }
    return nextStatus;
  }

  listEvents(workspaceId = DEFAULT_WORKSPACE_ID, limit = 50): PersistentEventRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM events WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(workspaceId, Math.min(Math.max(limit, 1), 200)) as Array<Record<string, unknown>>;
    return rows.map(mapEventRow);
  }

  getEventById(id: string, workspaceId?: string): PersistentEventRecord | null {
    const row = (workspaceId
      ? this.db.prepare('SELECT * FROM events WHERE id = ? AND workspace_id = ?').get(id, workspaceId)
      : this.db.prepare('SELECT * FROM events WHERE id = ?').get(id)) as Record<string, unknown> | undefined;
    return row ? mapEventRow(row) : null;
  }

  getQueueStats(workspaceId = DEFAULT_WORKSPACE_ID): {
    pending: number;
    processing: number;
    completed: number;
    deadLetter: number;
    lastProcessedAt: string | null;
  } {
    const counts = this.db
      .prepare(
        `SELECT status, COUNT(*) as cnt FROM events WHERE workspace_id = ? GROUP BY status`,
      )
      .all(workspaceId) as Array<{ status: string; cnt: number }>;
    const map = new Map(counts.map((c) => [c.status, Number(c.cnt)]));
    const last = this.db
      .prepare("SELECT processed_at FROM events WHERE workspace_id = ? AND status = 'completed' ORDER BY processed_at DESC LIMIT 1")
      .get(workspaceId) as { processed_at: string } | undefined;
    return {
      pending: map.get('pending') ?? 0,
      processing: map.get('processing') ?? 0,
      completed: map.get('completed') ?? 0,
      deadLetter: map.get('dead_letter') ?? 0,
      lastProcessedAt: last?.processed_at ?? null,
    };
  }

  // --- Workflow Runs ---

  recordWorkflowRun(run: Omit<WorkflowRunRecord, 'id'>): WorkflowRunRecord {
    const id = genId('wfr');
    this.db
      .prepare(
        `INSERT INTO workflow_runs
         (id, workspace_id, event_id, rule_id, rule_name, status, steps_json, error, started_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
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
      );
    return { id, ...run };
  }

  listWorkflowRuns(workspaceId = DEFAULT_WORKSPACE_ID, limit = 50): WorkflowRunRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM workflow_runs WHERE workspace_id = ? ORDER BY started_at DESC LIMIT ?')
      .all(workspaceId, Math.min(Math.max(limit, 1), 200)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      eventId: String(r.event_id),
      ruleId: String(r.rule_id),
      ruleName: String(r.rule_name),
      status: String(r.status) as WorkflowRunRecord['status'],
      steps: JSON.parse(String(r.steps_json)) as WorkflowStepLog[],
      error: r.error ? String(r.error) : null,
      startedAt: String(r.started_at),
      completedAt: r.completed_at ? String(r.completed_at) : null,
    }));
  }

  // --- Bound, Single-Use Approvals ---

  createApproval(input: {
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
    payload?: Record<string, unknown>;
    ttlHours?: number;
  }): ServerApprovalRecord {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const now = new Date().toISOString();
    const expires = new Date(Date.now() + (input.ttlHours ?? 72) * 60 * 60 * 1000).toISOString();
    const payload = input.payload ?? {};
    const payloadHash = canonicalHash({
      actionType: input.actionType,
      targetEntityId: input.targetEntityId ?? null,
      payload,
    });
    const id = genId('apr');

    this.db
      .prepare(
        `INSERT INTO approvals
         (id, workspace_id, source, trigger_text, action_type, permission_level, title, description, reasoning, module_id, target_entity_id, payload_json, payload_hash, status, result_message, executed_once, created_at, updated_at, expires_at, decided_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, 0, ?, ?, ?, NULL)`,
      )
      .run(
        id,
        wsId,
        input.source,
        input.trigger.slice(0, 180),
        input.actionType,
        input.permissionLevel,
        input.title.slice(0, 220),
        input.description.slice(0, 2000),
        input.reasoning.slice(0, 2000),
        input.moduleId,
        input.targetEntityId ?? null,
        JSON.stringify(payload),
        payloadHash,
        now,
        now,
        expires,
      );
    return this.getApproval(id)!;
  }

  getApproval(id: string, workspaceId?: string): ServerApprovalRecord | null {
    const row = workspaceId
      ? (this.db.prepare('SELECT * FROM approvals WHERE id = ? AND workspace_id = ?').get(id, workspaceId) as Record<string, unknown> | undefined)
      : (this.db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as Record<string, unknown> | undefined);
    return row ? mapApprovalRow(row) : null;
  }

  listApprovals(workspaceId = DEFAULT_WORKSPACE_ID, status?: string): ServerApprovalRecord[] {
    const rows = status && status !== 'all'
      ? (this.db
          .prepare('SELECT * FROM approvals WHERE workspace_id = ? AND status = ? ORDER BY created_at DESC LIMIT 200')
          .all(workspaceId, status) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM approvals WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 200')
          .all(workspaceId) as Array<Record<string, unknown>>);
    return rows.map(mapApprovalRow);
  }

  markApprovalStatus(params: {
    id: string;
    workspaceId?: string;
    expectedStatus: ServerApprovalStatus | ServerApprovalStatus[];
    nextStatus: ServerApprovalStatus;
    resultMessage: string;
    decidedBy: string;
    executedOnce?: boolean;
  }): boolean {
    const setExec = params.executedOnce ? 1 : 0;
    const expectedList = Array.isArray(params.expectedStatus)
      ? params.expectedStatus
      : [params.expectedStatus];
    if (expectedList.length === 0) return false;
    const statusPlaceholders = expectedList.map(() => '?').join(', ');
    const res = params.workspaceId
      ? this.db
          .prepare(
            `UPDATE approvals
             SET status = ?, result_message = ?, decided_by = ?, executed_once = CASE WHEN ? = 1 THEN 1 ELSE executed_once END, updated_at = ?
             WHERE id = ? AND workspace_id = ? AND status IN (${statusPlaceholders})`,
          )
          .run(
            params.nextStatus,
            params.resultMessage.slice(0, 1000),
            params.decidedBy,
            setExec,
            new Date().toISOString(),
            params.id,
            params.workspaceId,
            ...expectedList,
          )
      : this.db
          .prepare(
            `UPDATE approvals
             SET status = ?, result_message = ?, decided_by = ?, executed_once = CASE WHEN ? = 1 THEN 1 ELSE executed_once END, updated_at = ?
             WHERE id = ? AND status IN (${statusPlaceholders})`,
          )
          .run(
            params.nextStatus,
            params.resultMessage.slice(0, 1000),
            params.decidedBy,
            setExec,
            new Date().toISOString(),
            params.id,
            ...expectedList,
          );
    return Number(res.changes ?? 0) === 1;
  }

  /**
   * Atomically claims a pending approval for execution so concurrent clicks cannot execute twice.
   * Transitions: pending -> executing (and locks executed_once = 1).
   */
  claimApprovalForExecution(id: string, workspaceId: string, decidedBy: string): boolean {
    const res = this.db
      .prepare(
        `UPDATE approvals
         SET status = 'executing', decided_by = ?, executed_once = 1, result_message = 'Выполняется...', updated_at = ?
         WHERE id = ? AND workspace_id = ? AND status = 'pending' AND executed_once = 0`,
      )
      .run(decidedBy, new Date().toISOString(), id, workspaceId);
    return Number(res.changes ?? 0) === 1;
  }

  finalizeApprovalExecution(params: {
    id: string;
    workspaceId: string;
    finalStatus: 'completed' | 'failed' | 'requires_manual_recovery';
    resultMessage: string;
  }): boolean {
    const res = this.db
      .prepare(
        `UPDATE approvals
         SET status = ?, result_message = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ? AND status = 'executing'`,
      )
      .run(params.finalStatus, params.resultMessage.slice(0, 1000), new Date().toISOString(), params.id, params.workspaceId);
    return Number(res.changes ?? 0) === 1;
  }

  resolveManualRecovery(params: {
    id: string;
    workspaceId: string;
    resolution: 'completed' | 'rejected';
    note: string;
    resolvedBy: string;
  }): boolean {
    const res = this.db
      .prepare(
        `UPDATE approvals
         SET status = ?, result_message = ?, decided_by = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ? AND status IN ('failed', 'requires_manual_recovery')`,
      )
      .run(
        params.resolution,
        `[Ручное восстановление] ${params.note}`.slice(0, 1000),
        params.resolvedBy,
        new Date().toISOString(),
        params.id,
        params.workspaceId,
      );
    return Number(res.changes ?? 0) === 1;
  }

  /**
   * Moves approvals left stuck in `executing` (e.g. crash mid-execution) into
   * `requires_manual_recovery` so they are never falsely marked `completed` and require explicit admin review.
   */
  recoverStuckExecutingApprovals(staleBeforeIso = new Date().toISOString(), workspaceId?: string): number {
    const res = workspaceId
      ? this.db
          .prepare(
            `UPDATE approvals
             SET status = 'requires_manual_recovery',
                 result_message = 'Выполнение прервано сбоем процесса (требуется ручная проверка).',
                 updated_at = ?
             WHERE workspace_id = ? AND status = 'executing' AND updated_at <= ?`,
          )
          .run(new Date().toISOString(), workspaceId, staleBeforeIso)
      : this.db
          .prepare(
            `UPDATE approvals
             SET status = 'requires_manual_recovery',
                 result_message = 'Выполнение прервано сбоем процесса (требуется ручная проверка).',
                 updated_at = ?
             WHERE status = 'executing' AND updated_at <= ?`,
          )
          .run(new Date().toISOString(), staleBeforeIso);
    return Number(res.changes ?? 0);
  }

  // --- Immutable Audit Log (append-only) ---

  appendAudit(entry: Omit<ImmutableAuditRecord, 'id' | 'timestamp'>): ImmutableAuditRecord {
    const id = genId('iaud');
    const timestamp = new Date().toISOString();
    const safeSummary = redactSecretsForAudit(entry.resultSummary).slice(0, 1000);
    const safeError = entry.errorMessage ? redactSecretsForAudit(entry.errorMessage).slice(0, 1000) : null;
    this.db
      .prepare(
        `INSERT INTO immutable_audit
         (id, workspace_id, timestamp, actor_type, actor_id, initiating_event, target_module, target_entity_id, operation, permission_level, permission_decision, approval_id, payload_hash, status, result_summary, error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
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
        safeSummary,
        safeError,
      );
    return { id, timestamp, ...entry, resultSummary: safeSummary, errorMessage: safeError };
  }

  listAudit(workspaceId = DEFAULT_WORKSPACE_ID, limit = 100): ImmutableAuditRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM immutable_audit WHERE workspace_id = ? ORDER BY timestamp DESC LIMIT ?')
      .all(workspaceId, Math.min(Math.max(limit, 1), 300)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      timestamp: String(r.timestamp),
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

  // --- Idempotency & Webhook Deduplication ---

  getIdempotencyResult(key: string, workspaceId?: string): Record<string, unknown> | null {
    const row = workspaceId
      ? (this.db.prepare('SELECT result_json FROM idempotency_keys WHERE key = ? AND workspace_id = ?').get(key, workspaceId) as { result_json: string } | undefined)
      : (this.db.prepare('SELECT result_json FROM idempotency_keys WHERE key = ?').get(key) as { result_json: string } | undefined);
    return row ? (JSON.parse(row.result_json) as Record<string, unknown>) : null;
  }

  storeIdempotencyResult(key: string, workspaceId: string, result: Record<string, unknown>): void {
    this.db
      .prepare('INSERT OR IGNORE INTO idempotency_keys (key, workspace_id, result_json, created_at) VALUES (?, ?, ?, ?)')
      .run(key, workspaceId, JSON.stringify(result), new Date().toISOString());
  }

  registerWebhookMessage(externalMessageId: string, channel: string, workspaceId = DEFAULT_WORKSPACE_ID): boolean {
    const res = this.db
      .prepare('INSERT OR IGNORE INTO provider_webhooks (workspace_id, channel, external_message_id, received_at) VALUES (?, ?, ?, ?)')
      .run(workspaceId, channel, externalMessageId, new Date().toISOString());
    return Number(res.changes ?? 0) === 1;
  }

  quarantineWebhookMessage(input: {
    channel: string;
    externalMessageId: string;
    senderExternalId: string;
    reason: string;
    payload: Record<string, unknown>;
  }): WebhookQuarantineRecord {
    const id = genId('wq');
    const receivedAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO webhook_quarantine (id, channel, external_message_id, sender_external_id, reason, payload_json, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.channel,
        input.externalMessageId.slice(0, 200),
        input.senderExternalId.slice(0, 200),
        input.reason.slice(0, 160),
        JSON.stringify(input.payload ?? {}),
        receivedAt,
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

  listWebhookQuarantine(limit = 50): WebhookQuarantineRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM webhook_quarantine ORDER BY received_at DESC LIMIT ?')
      .all(Math.min(Math.max(limit, 1), 200)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      channel: String(r.channel),
      externalMessageId: String(r.external_message_id),
      senderExternalId: String(r.sender_external_id),
      reason: String(r.reason),
      payload: JSON.parse(String(r.payload_json)) as Record<string, unknown>,
      receivedAt: String(r.received_at),
    }));
  }

  // --- Channel Bindings & Message Delivery Tracking ---

  bindChannelClient(workspaceId: string, channel: string, externalId: string, clientId: string): void {
    this.db
      .prepare(
        `INSERT INTO channel_bindings (id, workspace_id, channel, external_id, client_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, channel, external_id) DO UPDATE SET client_id = excluded.client_id`,
      )
      .run(genId('chb'), workspaceId, channel, externalId.trim(), clientId, new Date().toISOString());
  }

  findClientByChannelExternalId(
    channel: string,
    externalId: string,
    workspaceId?: string,
  ): { workspaceId: string; clientId: string } | null {
    if (workspaceId) {
      const row = this.db
        .prepare('SELECT workspace_id, client_id FROM channel_bindings WHERE workspace_id = ? AND channel = ? AND external_id = ?')
        .get(workspaceId, channel, externalId.trim()) as { workspace_id: string; client_id: string } | undefined;
      return row ? { workspaceId: row.workspace_id, clientId: row.client_id } : null;
    }
    const rows = this.db
      .prepare('SELECT workspace_id, client_id FROM channel_bindings WHERE channel = ? AND external_id = ? LIMIT 2')
      .all(channel, externalId.trim()) as Array<{ workspace_id: string; client_id: string }>;
    if (rows.length !== 1) return null;
    return { workspaceId: rows[0].workspace_id, clientId: rows[0].client_id };
  }

  resolveWebhookTarget(params: {
    channel: string;
    senderExternalId: string;
    explicitWorkspaceId?: string;
    payloadClientId?: string;
  }):
    | { resolved: true; workspaceId: string; clientId: string | null; matchedBinding: boolean }
    | { resolved: false; reason: 'unknown_workspace' | 'unbound_external_sender' | 'ambiguous_multi_tenant_sender' | 'client_mismatch' } {
    if (params.explicitWorkspaceId) {
      if (!this.workspaceExists(params.explicitWorkspaceId)) {
        return { resolved: false, reason: 'unknown_workspace' };
      }
      const binding = this.findClientByChannelExternalId(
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
        const ws = this.getWorkspace(params.explicitWorkspaceId).state;
        const ownsClient = ws.clients.some((c) => c.id === params.payloadClientId);
        if (!ownsClient) {
          return { resolved: false, reason: 'client_mismatch' };
        }
        return {
          resolved: true,
          workspaceId: params.explicitWorkspaceId,
          clientId: params.payloadClientId,
          matchedBinding: false,
        };
      }
      return { resolved: false, reason: 'unbound_external_sender' };
    }

    const matches = this.db
      .prepare('SELECT workspace_id, client_id FROM channel_bindings WHERE channel = ? AND external_id = ? LIMIT 2')
      .all(params.channel, params.senderExternalId.trim()) as Array<{ workspace_id: string; client_id: string }>;

    if (matches.length === 0) {
      return { resolved: false, reason: 'unbound_external_sender' };
    }
    if (matches.length > 1) {
      return { resolved: false, reason: 'ambiguous_multi_tenant_sender' };
    }
    if (params.payloadClientId && params.payloadClientId !== matches[0].client_id) {
      return { resolved: false, reason: 'client_mismatch' };
    }
    return {
      resolved: true,
      workspaceId: matches[0].workspace_id,
      clientId: matches[0].client_id,
      matchedBinding: true,
    };
  }

  listChannelBindings(workspaceId: string): Array<{ id: string; channel: string; externalId: string; clientId: string; createdAt: string }> {
    const rows = this.db
      .prepare('SELECT id, channel, external_id, client_id, created_at FROM channel_bindings WHERE workspace_id = ? ORDER BY created_at DESC')
      .all(workspaceId) as Array<{ id: string; channel: string; external_id: string; client_id: string; created_at: string }>;
    return rows.map((r) => ({ id: r.id, channel: r.channel, externalId: r.external_id, clientId: r.client_id, createdAt: r.created_at }));
  }

  recordMessageDelivery(input: Omit<MessageDeliveryRecord, 'id' | 'createdAt' | 'updatedAt'>): MessageDeliveryRecord {
    const id = genId('dlv');
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO message_deliveries (id, workspace_id, channel, conversation_id, recipient, status, external_message_id, error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.workspaceId, input.channel, input.conversationId, input.recipient, input.status, input.externalMessageId, input.error, now, now);
    return { id, ...input, createdAt: now, updatedAt: now };
  }

  updateDeliveryStatusByExternalId(params: {
    workspaceId?: string;
    channel: string;
    externalMessageId: string;
    status: MessageDeliveryRecord['status'];
    error?: string | null;
  }): { updated: boolean; workspaceId?: string; reason: 'updated' | 'not_found' | 'ambiguous_workspace' } {
    const extId = params.externalMessageId.trim();
    if (!extId) return { updated: false, reason: 'not_found' };

    let targetWs = params.workspaceId;
    if (!targetWs) {
      const owners = this.db
        .prepare('SELECT DISTINCT workspace_id FROM message_deliveries WHERE channel = ? AND external_message_id = ? LIMIT 2')
        .all(params.channel, extId) as Array<{ workspace_id: string }>;
      if (owners.length === 0) return { updated: false, reason: 'not_found' };
      if (owners.length > 1) return { updated: false, reason: 'ambiguous_workspace' };
      targetWs = owners[0].workspace_id;
    }

    const res = this.db
      .prepare(
        `UPDATE message_deliveries
         SET status = ?, error = COALESCE(?, error), updated_at = ?
         WHERE workspace_id = ? AND channel = ? AND external_message_id = ?`,
      )
      .run(params.status, params.error ?? null, new Date().toISOString(), targetWs, params.channel, extId);
    return Number(res.changes ?? 0) > 0
      ? { updated: true, workspaceId: targetWs, reason: 'updated' }
      : { updated: false, reason: 'not_found' };
  }

  listMessageDeliveries(workspaceId: string, limit = 50): MessageDeliveryRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM message_deliveries WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(workspaceId, Math.min(Math.max(limit, 1), 200)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      channel: String(r.channel),
      conversationId: r.conversation_id ? String(r.conversation_id) : null,
      recipient: String(r.recipient),
      status: String(r.status) as MessageDeliveryRecord['status'],
      externalMessageId: r.external_message_id ? String(r.external_message_id) : null,
      error: r.error ? String(r.error) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  // --- Auth Users & Sessions ---

  countUsers(): number {
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
    return Number(row.cnt ?? 0);
  }

  claimFirstOwner(input: {
    email: string;
    name: string;
    password: string;
    workspaceId?: string;
    companyName?: string;
  }): { user: DbUser; token: string } {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const email = input.email.trim().toLowerCase();
    const cleanName = input.name.trim().slice(0, 120);
    const id = genId('usr');
    const now = new Date().toISOString();
    const passwordHash = hashPassword(input.password);
    const sessionToken = crypto.randomBytes(32).toString('hex');
    const sessionHash = sha256(sessionToken);
    const sessionExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const countRow = this.db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
      if (Number(countRow.cnt ?? 0) > 0) {
        throw new OwnerExistsError();
      }
      const existingWs = this.db.prepare('SELECT id FROM workspaces WHERE id = ?').get(wsId) as { id: string } | undefined;
      if (!existingWs) {
        const seed = createSeedWorkspace();
        seed.company.name = (input.companyName || 'Основная компания').slice(0, 120);
        this.db
          .prepare('INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES (?, ?, 1, ?, ?)')
          .run(wsId, seed.company.name, JSON.stringify(seed), now);
      } else if (input.companyName?.trim()) {
        const snap = this.db.prepare('SELECT state_json FROM workspaces WHERE id = ?').get(wsId) as { state_json: string };
        const st = JSON.parse(snap.state_json) as WorkspaceState;
        st.company.name = input.companyName.trim().slice(0, 120);
        this.db
          .prepare('UPDATE workspaces SET name = ?, state_json = ?, updated_at = ? WHERE id = ?')
          .run(st.company.name, JSON.stringify(st), now, wsId);
      }

      this.db
        .prepare('INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, email, cleanName, 'owner', wsId, passwordHash, now);

      this.db
        .prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
        .run(sessionHash, id, sessionExpires, now);

      this.db.exec('COMMIT');
      return {
        user: { id, email, name: cleanName, role: 'owner', workspaceId: wsId, createdAt: now },
        token: sessionToken,
      };
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback if transaction was not active
      }
      if (err instanceof Error && err.message.includes('idx_users_single_owner')) {
        throw new OwnerExistsError();
      }
      throw err;
    }
  }

  createUser(input: { email: string; name: string; password: string; role: UserRole; workspaceId?: string }): DbUser {
    const email = input.email.trim().toLowerCase();
    const id = genId('usr');
    const now = new Date().toISOString();
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    this.db
      .prepare('INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, email, input.name.trim().slice(0, 120), input.role, wsId, hashPassword(input.password), now);
    return { id, email, name: input.name.trim(), role: input.role, workspaceId: wsId, createdAt: now };
  }

  authenticateUser(email: string, password: string): DbUser | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (!verifyPassword(password, String(row.password_hash))) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role) as UserRole,
      workspaceId: String(row.workspace_id),
      createdAt: String(row.created_at),
    };
  }

  createSession(userId: string): string {
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256(token);
    const now = new Date().toISOString();
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash, userId, expires, now);
    return token;
  }

  listUsersByWorkspace(workspaceId: string): DbUser[] {
    const rows = this.db
      .prepare('SELECT id, email, name, role, workspace_id, created_at FROM users WHERE workspace_id = ? ORDER BY created_at ASC')
      .all(workspaceId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      email: String(r.email),
      name: String(r.name),
      role: String(r.role) as UserRole,
      workspaceId: String(r.workspace_id),
      createdAt: String(r.created_at),
    }));
  }

  updateUserRole(userId: string, workspaceId: string, nextRole: UserRole): DbUser | null {
    const res = this.db
      .prepare('UPDATE users SET role = ? WHERE id = ? AND workspace_id = ?')
      .run(nextRole, userId, workspaceId);
    if (Number(res.changes ?? 0) === 0) return null;
    const row = this.db
      .prepare('SELECT id, email, name, role, workspace_id, created_at FROM users WHERE id = ?')
      .get(userId) as Record<string, unknown>;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role) as UserRole,
      workspaceId: String(row.workspace_id),
      createdAt: String(row.created_at),
    };
  }

  createInvitation(input: {
    workspaceId: string;
    email: string;
    role: Exclude<UserRole, 'owner'>;
    createdBy: string;
    ttlHours?: number;
  }): { inviteToken: string; record: InvitationRecord } {
    const inviteToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = sha256(inviteToken);
    const now = new Date().toISOString();
    const expires = new Date(Date.now() + (input.ttlHours ?? 72) * 60 * 60 * 1000).toISOString();
    const email = input.email.trim().toLowerCase();
    this.db
      .prepare(
        `INSERT INTO invitations (token_hash, workspace_id, email, role, created_by, expires_at, used_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
      )
      .run(tokenHash, input.workspaceId, email, input.role, input.createdBy, expires, now);
    return {
      inviteToken,
      record: { tokenHash, workspaceId: input.workspaceId, email, role: input.role, createdBy: input.createdBy, expiresAt: expires, usedAt: null, createdAt: now },
    };
  }

  listInvitations(workspaceId: string): Array<Omit<InvitationRecord, 'tokenHash'>> {
    const rows = this.db
      .prepare('SELECT workspace_id, email, role, created_by, expires_at, used_at, created_at FROM invitations WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(workspaceId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      workspaceId: String(r.workspace_id),
      email: String(r.email),
      role: String(r.role) as Exclude<UserRole, 'owner'>,
      createdBy: String(r.created_by),
      expiresAt: String(r.expires_at),
      usedAt: r.used_at ? String(r.used_at) : null,
      createdAt: String(r.created_at),
    }));
  }

  acceptInvitation(params: { inviteToken: string; name: string; password: string }): DbUser {
    const tokenHash = sha256(params.inviteToken.trim());
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const inv = this.db
        .prepare('SELECT * FROM invitations WHERE token_hash = ?')
        .get(tokenHash) as Record<string, unknown> | undefined;
      if (!inv) {
        throw new Error('Приглашение не найдено.');
      }
      if (inv.used_at) {
        throw new Error('Приглашение уже использовано.');
      }
      if (new Date(String(inv.expires_at)).getTime() < Date.now()) {
        throw new Error('Срок действия приглашения истёк.');
      }
      const now = new Date().toISOString();
      const claimed = this.db
        .prepare('UPDATE invitations SET used_at = ? WHERE token_hash = ? AND used_at IS NULL')
        .run(now, tokenHash);
      if (Number(claimed.changes ?? 0) !== 1) {
        throw new Error('Приглашение уже использовано.');
      }
      const user = this.createUser({
        email: String(inv.email),
        name: params.name,
        password: params.password,
        role: String(inv.role) as UserRole,
        workspaceId: String(inv.workspace_id),
      });
      this.db.exec('COMMIT');
      return user;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error
      }
      throw err;
    }
  }

  getUserBySessionToken(token: string): DbUser | null {
    if (!token) return null;
    const tokenHash = sha256(token);
    const row = this.db
      .prepare(
        `SELECT u.id, u.email, u.name, u.role, u.workspace_id, u.created_at, s.expires_at, s.revoked_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as Record<string, unknown> | undefined;
    if (!row || row.revoked_at) return null;
    if (new Date(String(row.expires_at)).getTime() < Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role) as UserRole,
      workspaceId: String(row.workspace_id),
      createdAt: String(row.created_at),
    };
  }

  deleteSession(token: string, workspaceId?: string): void {
    const tokenHash = sha256(token);
    const now = new Date().toISOString();
    if (workspaceId) {
      this.db
        .prepare(
          `UPDATE sessions SET revoked_at = ?
           WHERE token_hash = ? AND user_id IN (SELECT id FROM users WHERE workspace_id = ?)`,
        )
        .run(now, tokenHash, workspaceId);
      return;
    }
    this.db
      .prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ?')
      .run(now, tokenHash);
  }

  revokeUserSessions(userId: string, workspaceId?: string): number {
    const now = new Date().toISOString();
    if (workspaceId) {
      const res = this.db
        .prepare(
          `UPDATE sessions SET revoked_at = ?
           WHERE user_id = ? AND revoked_at IS NULL
             AND user_id IN (SELECT id FROM users WHERE id = ? AND workspace_id = ?)`,
        )
        .run(now, userId, userId, workspaceId);
      return Number(res.changes ?? 0);
    }
    const res = this.db
      .prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
      .run(now, userId);
    return Number(res.changes ?? 0);
  }

  checkPolicy(level: PermissionLevel, workspaceId = DEFAULT_WORKSPACE_ID): PermissionDecision {
    const ws = this.getWorkspace(workspaceId);
    const policy: PermissionPolicy = ws.state.ai.permissions;
    if (level === 'sensitive' && policy.sensitive === 'auto') {
      return 'approval';
    }
    return policy[level] ?? 'approval';
  }
}

export { CompanyDatabase as SQLiteCompanyStorage };

export function mapMemoryRow(r: Record<string, unknown>): CompanyMemoryRecord {
  return {
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    kind: String(r.kind) as MemoryKind,
    category: String(r.category),
    title: String(r.title),
    content: String(r.content),
    verification: String(r.verification) as MemoryVerification,
    source: String(r.source),
    moduleId: r.module_id ? String(r.module_id) : null,
    entityId: r.entity_id ? String(r.entity_id) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function mapEventRow(r: Record<string, unknown>): PersistentEventRecord {
  return {
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    idempotencyKey: String(r.idempotency_key),
    type: String(r.type) as CompanyEventType,
    severity: String(r.severity) as PersistentEventRecord['severity'],
    title: String(r.title),
    description: String(r.description),
    moduleId: String(r.module_id),
    entityId: r.entity_id ? String(r.entity_id) : null,
    responsibleEmployeeId: r.responsible_employee_id ? String(r.responsible_employee_id) : null,
    payload:
      typeof r.payload_json === 'string'
        ? (JSON.parse(r.payload_json) as Record<string, unknown>)
        : ((r.payload_json as Record<string, unknown>) ?? {}),
    status: String(r.status) as QueueEventStatus,
    attempts: Number(r.attempts),
    maxAttempts: Number(r.max_attempts),
    nextRunAt: String(r.next_run_at),
    lastError: r.last_error ? String(r.last_error) : null,
    createdAt: String(r.created_at),
    processedAt: r.processed_at ? String(r.processed_at) : null,
  };
}

export function mapApprovalRow(r: Record<string, unknown>): ServerApprovalRecord {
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
    payload: JSON.parse(String(r.payload_json)) as Record<string, unknown>,
    payloadHash: String(r.payload_hash),
    status: String(r.status) as ServerApprovalRecord['status'],
    resultMessage: r.result_message ? String(r.result_message) : null,
    executedOnce: Number(r.executed_once) === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    expiresAt: String(r.expires_at),
    decidedBy: r.decided_by ? String(r.decided_by) : null,
  };
}

export function toFrontendApproval(apr: ServerApprovalRecord): AgentActionRequest {
  return {
    id: apr.id,
    createdAt: apr.createdAt,
    updatedAt: apr.updatedAt,
    source: apr.source === 'tool' ? 'chat' : apr.source,
    trigger: apr.trigger,
    actionType: apr.actionType as WorkflowActionType,
    permissionLevel: apr.permissionLevel,
    title: apr.title,
    description: apr.description,
    reasoning: apr.reasoning,
    moduleId: apr.moduleId,
    targetEntityId: apr.targetEntityId ?? undefined,
    payload: apr.payload as AgentActionRequest['payload'],
    status:
      apr.status === 'expired'
        ? 'expired'
        : apr.status === 'completed'
          ? 'completed'
          : apr.status === 'executing'
            ? 'executing'
            : apr.status === 'requires_manual_recovery'
              ? 'requires_manual_recovery'
              : apr.status,
    resultMessage: apr.resultMessage ?? undefined,
    payloadHash: apr.payloadHash,
    expiresAt: apr.expiresAt,
    decidedBy: apr.decidedBy ?? undefined,
  };
}
