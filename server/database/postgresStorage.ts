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
import {
  ALL_PROTECTED_TABLES,
  inspectProductionCredentialIssues,
  redactSecretsForAudit,
  scrubSensitiveConnectionInfo,
} from './protectedTables.ts';
import type {
  BackupMetadata,
  CompanyStorage,
  RuntimeRoleSecurityReport,
  StorageHealthReport,
} from './storage.ts';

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

export class InvalidTenantContextError extends Error {
  readonly code = 'INVALID_TENANT_CONTEXT';
  constructor(message = 'Missing or invalid workspaceId for tenant-scoped database transaction.') {
    super(message);
    this.name = 'InvalidTenantContextError';
  }
}

export class RlsBypassMisconfigurationError extends Error {
  readonly code = 'CRITICAL_RLS_BYPASS_MISCONFIGURATION';
  constructor(message: string) {
    super(message);
    this.name = 'RlsBypassMisconfigurationError';
  }
}

export function assertValidWorkspaceId(workspaceId: unknown): string {
  if (typeof workspaceId !== 'string') {
    throw new InvalidTenantContextError('Missing workspaceId: tenant-scoped query requires a non-empty workspaceId.');
  }
  const trimmed = workspaceId.trim();
  if (!trimmed || trimmed.length > 128) {
    throw new InvalidTenantContextError(
      'Invalid workspaceId: tenant-scoped query requires a non-empty workspaceId (1..128 chars).',
    );
  }
  return trimmed;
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
  private readonly isInjectedPool: boolean;
  private readonly autoApplySchema?: boolean;

  constructor(options: {
    pool?: PgPoolLike;
    config?: PostgresPoolConfig;
    schemaPath?: string;
    autoApplySchema?: boolean;
  }) {
    if (options.pool) {
      this.pool = options.pool;
      this.displayTarget = 'postgresql://pool';
      this.isInjectedPool = true;
    } else if (options.config) {
      this.pool = new Pool(options.config) as unknown as PgPoolLike;
      const host = options.config.host ?? 'connection-string';
      const db = options.config.database ?? 'cloudsql';
      this.displayTarget = `postgresql://${host}/${db}`;
      this.isInjectedPool = false;
    } else {
      throw new Error('PostgresCompanyStorage requires either pool or config.');
    }
    this.schemaPath =
      options.schemaPath ?? path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql');
    this.autoApplySchema = options.autoApplySchema;
  }

  /**
   * Inspects PostgreSQL pg_roles, pg_tables, pg_auth_members, and pg_class to verify
   * the active runtime DB role:
   *   1. is NOT SUPERUSER and does NOT have BYPASSRLS
   *   2. does NOT own ANY of the 16 protected tenant & system tables
   *   3. does NOT inherit privileges from any superuser/bypassrls/table-owner role
   *   4. sees ALL 16 protected tables with BOTH ENABLE and FORCE ROW LEVEL SECURITY
   *
   * Strictly fail-closed: any missing catalog row or query error returns verified=false, enforced=false.
   */
  async verifyRuntimeRoleSecurity(): Promise<RuntimeRoleSecurityReport> {
    const protectedList = [...ALL_PROTECTED_TABLES];
    const failClosed = (code: string, warning: string): RuntimeRoleSecurityReport => ({
      roleName: 'unknown',
      verified: false,
      isSuperuser: false,
      hasBypassRls: false,
      ownsProtectedTables: false,
      ownedProtectedTables: [],
      checkedTablesCount: protectedList.length,
      inheritsPrivilegedRole: false,
      privilegedMemberships: [],
      unprotectedTables: [],
      issueCodes: [code],
      enforced: false,
      warning,
    });

    try {
      const roleRes = await this.pool.query<{
        current_user?: string;
        rolsuper?: boolean;
        rolbypassrls?: boolean;
        owned_tables_count?: string | number;
      }>(
        `SELECT
           current_user AS current_user,
           r.rolsuper AS rolsuper,
           r.rolbypassrls AS rolbypassrls
         FROM pg_roles r
         WHERE r.rolname = current_user`,
      );

      const row = roleRes.rows[0];
      if (!row || !row.current_user) {
        return failClosed(
          'ROLE_VERIFICATION_FAILED',
          'Unable to verify PostgreSQL runtime role privileges via pg_roles.',
        );
      }

      const roleName = String(row.current_user);
      const isSuperuser = Boolean(row.rolsuper);
      const hasBypassRls = Boolean(row.rolbypassrls);

      const ownedRes = await this.pool.query<{ tablename: string }>(
        `SELECT tablename
         FROM pg_tables
         WHERE schemaname = 'public'
           AND tableowner = current_user
           AND tablename = ANY($1::text[])
         ORDER BY tablename ASC`,
        [protectedList],
      );
      const ownedProtectedTables = ownedRes.rows.map((r) => String(r.tablename));
      const ownsProtectedTables = ownedProtectedTables.length > 0;

      const memberRes = await this.pool.query<{ rolname: string }>(
        `SELECT DISTINCT r.rolname
         FROM pg_roles r
         WHERE r.rolname <> current_user
           AND pg_has_role(current_user, r.oid, 'MEMBER')
           AND (
             r.rolsuper = TRUE
             OR r.rolbypassrls = TRUE
             OR EXISTS (
               SELECT 1 FROM pg_tables t
               WHERE t.schemaname = 'public'
                 AND t.tableowner = r.rolname
                 AND t.tablename = ANY($1::text[])
             )
           )
         ORDER BY r.rolname ASC`,
        [protectedList],
      );
      const privilegedMemberships = memberRes.rows.map((r) => String(r.rolname));
      const inheritsPrivilegedRole = privilegedMemberships.length > 0;

      const rlsRes = await this.pool.query<{
        relname: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relname = ANY($1::text[])
         ORDER BY c.relname ASC`,
        [protectedList],
      );

      const rlsMap = new Map(
        rlsRes.rows.map((r) => [
          String(r.relname),
          Boolean(r.relrowsecurity) && Boolean(r.relforcerowsecurity),
        ]),
      );
      const unprotectedTables = protectedList.filter((tbl) => rlsMap.get(tbl) !== true);

      const issueCodes: string[] = [];
      const warnings: string[] = [];

      if (isSuperuser) {
        issueCodes.push('ROLE_IS_SUPERUSER');
        warnings.push(`Role "${roleName}" has SUPERUSER (bypasses PostgreSQL RLS).`);
      }
      if (hasBypassRls) {
        issueCodes.push('ROLE_HAS_BYPASSRLS');
        warnings.push(`Role "${roleName}" has BYPASSRLS (bypasses PostgreSQL RLS).`);
      }
      if (ownsProtectedTables) {
        issueCodes.push('ROLE_OWNS_PROTECTED_TABLES');
        warnings.push(
          `Role "${roleName}" owns protected table(s): ${ownedProtectedTables.join(', ')}. Use separate migration and runtime roles.`,
        );
      }
      if (inheritsPrivilegedRole) {
        issueCodes.push('ROLE_INHERITS_PRIVILEGED_ROLE');
        warnings.push(
          `Role "${roleName}" inherits membership from privileged/owner role(s): ${privilegedMemberships.join(', ')}.`,
        );
      }
      if (unprotectedTables.length > 0) {
        issueCodes.push('PROTECTED_TABLES_MISSING_FORCE_RLS');
        warnings.push(
          `Protected table(s) missing ENABLE+FORCE ROW LEVEL SECURITY: ${unprotectedTables.join(', ')}.`,
        );
      }

      const verified = true;
      const enforced = issueCodes.length === 0;

      return {
        roleName,
        verified,
        isSuperuser,
        hasBypassRls,
        ownsProtectedTables,
        ownedProtectedTables,
        checkedTablesCount: protectedList.length,
        inheritsPrivilegedRole,
        privilegedMemberships,
        unprotectedTables,
        issueCodes,
        enforced,
        ...(warnings.length > 0 ? { warning: warnings.join(' ') } : {}),
      };
    } catch (err) {
      return failClosed(
        'ROLE_VERIFICATION_QUERY_ERROR',
        scrubSensitiveConnectionInfo(
          err instanceof Error
            ? `Failed to verify PostgreSQL runtime role security: ${err.message}`
            : 'Failed to verify PostgreSQL runtime role security.',
        ),
      );
    }
  }

  private assertProductionRoleSafety(roleSec: RuntimeRoleSecurityReport): void {
    const isProd = process.env.NODE_ENV === 'production';
    if (!isProd) return;

    const credIssues = inspectProductionCredentialIssues(process.env);
    if (credIssues.length > 0) {
      throw new RlsBypassMisconfigurationError(
        `CRITICAL_RLS_BYPASS_MISCONFIGURATION: Unsafe production database configuration (${credIssues.join(', ')}).`,
      );
    }

    if (!roleSec.verified) {
      throw new RlsBypassMisconfigurationError(
        `CRITICAL_RLS_BYPASS_MISCONFIGURATION: Unable to verify PostgreSQL runtime role and table ownership security (${roleSec.issueCodes.join(', ') || 'UNVERIFIED'}).`,
      );
    }

    if (roleSec.isSuperuser || roleSec.hasBypassRls) {
      throw new RlsBypassMisconfigurationError(
        `CRITICAL_RLS_BYPASS_MISCONFIGURATION: Production runtime PostgreSQL role "${roleSec.roleName}" has ${[
          roleSec.isSuperuser ? 'SUPERUSER' : null,
          roleSec.hasBypassRls ? 'BYPASSRLS' : null,
        ]
          .filter(Boolean)
          .join(' & ')}. PostgreSQL Row Level Security would be bypassed. Connect with a NOSUPERUSER NOBYPASSRLS runtime role (e.g. bos_app_runtime).`,
      );
    }

    if (roleSec.ownsProtectedTables) {
      throw new RlsBypassMisconfigurationError(
        `CRITICAL_RLS_BYPASS_MISCONFIGURATION: Production runtime PostgreSQL role "${roleSec.roleName}" owns protected table(s): ${roleSec.ownedProtectedTables.join(', ')}. Use separate migration and runtime roles.`,
      );
    }

    if (roleSec.inheritsPrivilegedRole) {
      throw new RlsBypassMisconfigurationError(
        `CRITICAL_RLS_BYPASS_MISCONFIGURATION: Production runtime PostgreSQL role "${roleSec.roleName}" inherits privileged role(s): ${roleSec.privilegedMemberships.join(', ')}.`,
      );
    }

    if (roleSec.unprotectedTables.length > 0) {
      throw new RlsBypassMisconfigurationError(
        `CRITICAL_RLS_BYPASS_MISCONFIGURATION: Protected table(s) missing ENABLE+FORCE ROW LEVEL SECURITY: ${roleSec.unprotectedTables.join(', ')}.`,
      );
    }
  }

  async init(): Promise<void> {
    // 1. Verify real connectivity
    await this.pool.query('SELECT 1 AS ok');

    // 2. Verify runtime role cannot bypass RLS in production (fail closed before any data ops)
    const roleSec = await this.verifyRuntimeRoleSecurity();
    this.assertProductionRoleSafety(roleSec);

    if (roleSec.warning && process.env.NODE_ENV !== 'production') {
      console.warn(`[POSTGRES_RLS_WARNING] ${roleSec.warning}`);
    }

    // 3. Apply schema DDL only when running with migration/owner privileges or explicit opt-in
    //    (least-privilege bos_app_runtime cannot and must not run DDL in production).
    const shouldApplySchema =
      this.autoApplySchema ??
      (process.env.PG_APPLY_SCHEMA_ON_BOOT === 'true' ||
        (process.env.NODE_ENV !== 'production' &&
          (roleSec.isSuperuser || roleSec.ownsProtectedTables || this.isInjectedPool)));

    if (shouldApplySchema && fs.existsSync(this.schemaPath)) {
      const sql = fs.readFileSync(this.schemaPath, 'utf8');
      await this.pool.query(sql);
    }

    await this.ensureWorkspace(DEFAULT_WORKSPACE_ID, 'Основная компания', true);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  /**
   * Executes a database transaction with strict PostgreSQL Row Level Security (RLS) tenant context.
   * Rejects empty/missing workspaceId (fail-closed).
   * Runs: SELECT set_config('app.current_workspace_id', $1, true);
   * is_local = true guarantees automatic reset on COMMIT or ROLLBACK, preventing pool crosstalk.
   */
  async withTenantTx<T>(workspaceId: string, fn: (client: PgClientLike) => Promise<T>): Promise<T> {
    const validWsId = assertValidWorkspaceId(workspaceId);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.current_workspace_id', $1, true)", [validWsId]);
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
   * Executes a database transaction with explicit system scope
   * ('webhook_quarantine' | 'schema_migrations') for non-tenant system tables
   * protected by strict system-scope RLS.
   */
  async withSystemTx<T>(
    scope: 'webhook_quarantine' | 'schema_migrations',
    fn: (client: PgClientLike) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.system_scope', $1, true)", [scope]);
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

  async listSchemaMigrations(): Promise<Array<{ version: number; name: string; appliedAt: string }>> {
    return this.withSystemTx('schema_migrations', async (client) => {
      const res = await client.query<{ version: number; name: string; applied_at: string }>(
        'SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC',
      );
      return res.rows.map((r) => ({
        version: Number(r.version),
        name: String(r.name),
        appliedAt: new Date(String(r.applied_at)).toISOString(),
      }));
    });
  }

  async checkHealth(): Promise<StorageHealthReport> {
    try {
      await this.pool.query('SELECT 1 AS ok');
      const roleSec = await this.verifyRuntimeRoleSecurity();
      const isProd = process.env.NODE_ENV === 'production';
      const credIssues = inspectProductionCredentialIssues(process.env);
      const roleBlockedInProd = isProd && (!roleSec.verified || !roleSec.enforced || credIssues.length > 0);

      if (roleBlockedInProd) {
        const mergedCodes = Array.from(new Set([...roleSec.issueCodes, ...credIssues]));
        return {
          ok: false,
          provider: 'Cloud SQL PostgreSQL (pg)',
          path: this.displayTarget,
          version: 0,
          backupsCount: 0,
          rlsSecurity: {
            ...roleSec,
            issueCodes: mergedCodes,
            enforced: false,
          },
          error: `CRITICAL_RLS_BYPASS_MISCONFIGURATION: ${mergedCodes.join(', ') || 'Runtime role failed security verification.'}`,
        };
      }

      const { version, backupsCount } = await this.withTenantTx(DEFAULT_WORKSPACE_ID, async (client) => {
        const ws = await client.query<{ version: number }>(
          'SELECT version FROM workspaces WHERE id = $1',
          [DEFAULT_WORKSPACE_ID],
        );
        const bkp = await client.query<{ cnt: string }>(
          'SELECT COUNT(*)::text AS cnt FROM backups WHERE workspace_id = $1',
          [DEFAULT_WORKSPACE_ID],
        );
        return {
          version: Number(ws.rows[0]?.version ?? 0),
          backupsCount: Number(bkp.rows[0]?.cnt ?? 0),
        };
      });

      return {
        ok: true,
        provider: 'Cloud SQL PostgreSQL (pg)',
        path: this.displayTarget,
        version,
        backupsCount,
        rlsSecurity: roleSec,
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'Cloud SQL PostgreSQL (pg)',
        path: this.displayTarget,
        version: 0,
        backupsCount: 0,
        error: scrubSensitiveConnectionInfo(
          err instanceof Error ? err.message : 'PostgreSQL connection failed',
        ),
      };
    }
  }

  // ===== Narrow Pre-Tenant System Lookups (SECURITY DEFINER functions) =====

  async workspaceExists(workspaceId: string): Promise<boolean> {
    const validWsId = workspaceId?.trim();
    if (!validWsId) return false;
    const res = await this.pool.query<{ exists: boolean }>(
      'SELECT sys_workspace_exists($1) AS exists',
      [validWsId],
    );
    return Boolean(res.rows[0]?.exists);
  }

  async listActiveWorkspaceIds(): Promise<string[]> {
    const res = await this.pool.query<{ id: string }>('SELECT id FROM sys_list_workspace_ids()');
    return res.rows.map((r) => String(r.id));
  }

  private async resolveEventWorkspace(eventId: string): Promise<string | null> {
    const res = await this.pool.query<{ workspace_id: string | null }>(
      'SELECT sys_resolve_event_workspace($1) AS workspace_id',
      [eventId],
    );
    const ws = res.rows[0]?.workspace_id;
    return typeof ws === 'string' && ws.trim() ? ws.trim() : null;
  }

  private async resolveUserWorkspace(userId: string): Promise<string | null> {
    const res = await this.pool.query<{ workspace_id: string | null }>(
      'SELECT sys_resolve_user_workspace($1) AS workspace_id',
      [userId],
    );
    const ws = res.rows[0]?.workspace_id;
    return typeof ws === 'string' && ws.trim() ? ws.trim() : null;
  }

  private async resolveSessionWorkspace(tokenHash: string): Promise<string | null> {
    const res = await this.pool.query<{ workspace_id: string | null }>(
      'SELECT sys_resolve_session_workspace($1) AS workspace_id',
      [tokenHash],
    );
    const ws = res.rows[0]?.workspace_id;
    return typeof ws === 'string' && ws.trim() ? ws.trim() : null;
  }

  private async resolveInvitationWorkspace(tokenHash: string): Promise<string | null> {
    const res = await this.pool.query<{ workspace_id: string | null }>(
      'SELECT sys_resolve_invitation_workspace($1) AS workspace_id',
      [tokenHash],
    );
    const ws = res.rows[0]?.workspace_id;
    return typeof ws === 'string' && ws.trim() ? ws.trim() : null;
  }

  // ===== Workspaces & Backups (Strictly Tenant-Scoped via withTenantTx) =====

  async ensureWorkspace(workspaceId: string, name = 'Основная компания', useEmptySeed = false): Promise<void> {
    const wsId = assertValidWorkspaceId(workspaceId);
    await this.withTenantTx(wsId, async (client) => {
      const existing = await client.query('SELECT id FROM workspaces WHERE id = $1', [wsId]);
      if (existing.rows.length > 0) return;
      const state = useEmptySeed
        ? { ...createSeedWorkspace(), deals: [], clients: [], orders: [], tasks: [], productionJobs: [] }
        : createSeedWorkspace();
      state.company.name = name;
      await client.query(
        'INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES ($1, $2, 1, $3::jsonb, $4) ON CONFLICT (id) DO NOTHING',
        [wsId, name.slice(0, 120), JSON.stringify(state), new Date().toISOString()],
      );
    });
  }

  async getWorkspace(workspaceId?: string): Promise<WorkspaceSnapshot> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<{
        id: string;
        version: number;
        state_json: unknown;
        updated_at: string;
      }>('SELECT id, version, state_json, updated_at FROM workspaces WHERE id = $1', [wsId]);
      if (res.rows.length === 0) {
        throw new Error(`Рабочая область "${wsId}" не найдена.`);
      }
      const row = res.rows[0];
      const parsed = parseJsonCol<WorkspaceState>(row.state_json);
      const aprRows = await client.query<Record<string, unknown>>(
        'SELECT * FROM approvals WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 200',
        [wsId],
      );
      const serverApprovals = aprRows.rows.map(mapPgApprovalRow);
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
    });
  }

  async saveWorkspace(
    state: WorkspaceState,
    expectedVersion?: number,
    workspaceId?: string,
  ): Promise<WorkspaceSnapshot> {
    if (!validateWorkspaceState(state)) {
      throw new Error('Некорректная структура WorkspaceState.');
    }
    const wsId = assertValidWorkspaceId(workspaceId);

    return this.withTenantTx(wsId, async (client) => {
      const curRes = await client.query<{ version: number; state_json: unknown }>(
        'SELECT version, state_json FROM workspaces WHERE id = $1 FOR UPDATE',
        [wsId],
      );
      if (curRes.rows.length === 0) {
        throw new Error(`Рабочая область "${wsId}" не найдена.`);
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
        [wsId],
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
        [companyName, nextVersion, JSON.stringify(stateToSave), now, wsId],
      );

      return { workspaceId: wsId, version: nextVersion, state: stateToSave, updatedAt: now };
    });
  }

  async createBackup(reason: string, workspaceId?: string): Promise<BackupMetadata> {
    const wsId = assertValidWorkspaceId(workspaceId);
    const snap = await this.getWorkspace(wsId);
    const id = genId('bkp');
    const now = new Date().toISOString();
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
        'INSERT INTO backups (id, workspace_id, version, reason, state_json, created_at) VALUES ($1, $2, $3, $4, $5::jsonb, $6)',
        [id, wsId, snap.version, reason.slice(0, 200), JSON.stringify(snap.state), now],
      );
    });
    return { id, workspaceId: wsId, version: snap.version, reason, createdAt: now };
  }

  async listBackups(workspaceId?: string, limit = 20): Promise<BackupMetadata[]> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        'SELECT id, workspace_id, version, reason, created_at FROM backups WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT $2',
        [wsId, limit],
      );
      return res.rows.map((r) => ({
        id: String(r.id),
        workspaceId: String(r.workspace_id),
        version: Number(r.version),
        reason: String(r.reason),
        createdAt: new Date(String(r.created_at)).toISOString(),
      }));
    });
  }

  async importWorkspaceWithBackup(
    incomingState: WorkspaceState,
    actorId: string,
    workspaceId?: string,
  ): Promise<WorkspaceSnapshot> {
    if (!validateWorkspaceState(incomingState)) {
      throw new Error('Отклонено: импортируемый файл не прошёл валидацию схемы WorkspaceState.');
    }
    const wsId = assertValidWorkspaceId(workspaceId);
    const backup = await this.createBackup(`Перед импортом JSON (${actorId})`, wsId);
    const current = await this.getWorkspace(wsId);
    const sanitizedState: WorkspaceState = {
      ...incomingState,
      auditLog: current.state.auditLog,
      ai: {
        ...incomingState.ai,
        events: current.state.ai.events,
        agentAuditLog: current.state.ai.agentAuditLog,
        permissions: {
          ...incomingState.ai.permissions,
          sensitive: incomingState.ai.permissions?.sensitive === 'denied' ? 'denied' : 'approval',
        },
        workflowRules: Array.isArray(incomingState.ai.workflowRules)
          ? incomingState.ai.workflowRules.map((r) => ({
              ...r,
              autoRunLowRisk:
                r.permissionLevel === 'sensitive' || r.permissionLevel === 'external_message'
                  ? false
                  : Boolean(r.autoRunLowRisk),
            }))
          : current.state.ai.workflowRules,
      },
    };
    const saved = await this.saveWorkspace(sanitizedState, current.version, wsId);
    await this.appendAudit({
      workspaceId: wsId,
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

  async resetWorkspaceWithBackup(actorId: string, workspaceId?: string): Promise<WorkspaceSnapshot> {
    const wsId = assertValidWorkspaceId(workspaceId);
    const backup = await this.createBackup(`Перед сбросом данных (${actorId})`, wsId);
    const current = await this.getWorkspace(wsId);
    const seed = createSeedWorkspace();
    const saved = await this.saveWorkspace(seed, current.version, wsId);
    await this.appendAudit({
      workspaceId: wsId,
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

  // ===== Company Memory =====

  async listMemory(params: {
    workspaceId?: string;
    kind?: MemoryKind;
    moduleId?: string;
    query?: string;
    limit?: number;
  }): Promise<CompanyMemoryRecord[]> {
    const wsId = assertValidWorkspaceId(params.workspaceId);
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
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(sql, args);
      return res.rows.map(mapMemoryRow);
    });
  }

  async retrieveRelevantMemory(
    queryText: string,
    workspaceId?: string,
    limit = 6,
  ): Promise<CompanyMemoryRecord[]> {
    const wsId = assertValidWorkspaceId(workspaceId);
    const tokens = queryText
      .toLowerCase()
      .split(/[\s,.;:!?()]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3)
      .slice(0, 6);
    const all = await this.listMemory({ workspaceId: wsId, limit: 150 });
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
    const wsId = assertValidWorkspaceId(input.workspaceId);
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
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
    });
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
    workspaceId?: string,
  ): Promise<CompanyMemoryRecord | null> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const existingRes = await client.query<Record<string, unknown>>(
        'SELECT * FROM company_memory WHERE id = $1 AND workspace_id = $2',
        [id, wsId],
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
      await client.query(
        'UPDATE company_memory SET title = $1, content = $2, category = $3, verification = $4, updated_at = $5 WHERE id = $6 AND workspace_id = $7',
        [next.title, next.content, next.category, next.verification, now, id, wsId],
      );
      return { ...prev, ...next, updatedAt: now };
    });
  }

  async deleteMemory(id: string, workspaceId?: string): Promise<boolean> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query(
        'DELETE FROM company_memory WHERE id = $1 AND workspace_id = $2',
        [id, wsId],
      );
      return Number(res.rowCount ?? 0) > 0;
    });
  }

  // ===== Persistent Events Queue =====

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
    const wsId = assertValidWorkspaceId(input.workspaceId);
    const idemKey =
      input.idempotencyKey ||
      `${wsId}:${input.type}:${input.entityId ?? 'none'}:${sha256(input.title).slice(0, 12)}:${Math.floor(Date.now() / 60_000)}`;

    return this.withTenantTx(wsId, async (client) => {
      const existing = await client.query<Record<string, unknown>>(
        'SELECT * FROM events WHERE idempotency_key = $1 AND workspace_id = $2',
        [idemKey, wsId],
      );
      if (existing.rows.length > 0) {
        return { event: mapEventRow(existing.rows[0]), deduplicated: true };
      }

      const id = genId('evt');
      const now = new Date().toISOString();
      const maxAttempts = input.maxAttempts ?? 3;
      const payload = input.payload ?? {};

      await client.query(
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
    });
  }

  async recoverStuckEvents(nowIso = new Date().toISOString()): Promise<number> {
    const workspaceIds = await this.listActiveWorkspaceIds();
    let totalRecovered = 0;
    for (const wsId of workspaceIds) {
      const recovered = await this.withTenantTx(wsId, async (client) => {
        const res = await client.query(
          `UPDATE events
           SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL
           WHERE workspace_id = $2 AND status = 'processing' AND (lease_expires_at IS NULL OR lease_expires_at <= $1)`,
          [nowIso, wsId],
        );
        return Number(res.rowCount ?? 0);
      });
      totalRecovered += recovered;
    }
    return totalRecovered;
  }

  async claimNextPendingEvent(
    nowIso = new Date().toISOString(),
    leaseOwner = 'default-worker',
    leaseDurationMs = 120_000,
  ): Promise<PersistentEventRecord | null> {
    const leaseExpires = new Date(Date.parse(nowIso) + leaseDurationMs).toISOString();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const peek = await this.pool.query<{ workspace_id: string | null }>(
        'SELECT sys_peek_next_due_event_workspace($1) AS workspace_id',
        [nowIso],
      );
      const targetWs = peek.rows[0]?.workspace_id;
      if (!targetWs || !targetWs.trim()) return null;

      const claimed = await this.withTenantTx(targetWs, async (client) => {
        const res = await client.query<Record<string, unknown>>(
          `WITH candidate AS (
             SELECT id FROM events
             WHERE workspace_id = $4
               AND (
                 (status = 'pending' AND next_run_at <= $1)
                 OR (status = 'processing' AND (lease_expires_at IS NULL OR lease_expires_at <= $1))
               )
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
           WHERE e.id = candidate.id AND e.workspace_id = $4
           RETURNING e.*`,
          [nowIso, leaseOwner, leaseExpires, targetWs],
        );
        return res.rows[0] ? mapEventRow(res.rows[0]) : null;
      });

      if (claimed) return claimed;
    }

    return null;
  }

  async completeEvent(id: string, workspaceId?: string): Promise<void> {
    const wsId = workspaceId ? assertValidWorkspaceId(workspaceId) : await this.resolveEventWorkspace(id);
    if (!wsId) return;
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
        "UPDATE events SET status = 'completed', processed_at = $1, last_error = NULL, lease_owner = NULL, lease_expires_at = NULL WHERE id = $2 AND workspace_id = $3",
        [new Date().toISOString(), id, wsId],
      );
    });
  }

  async failEvent(id: string, errorMessage: string, workspaceId?: string): Promise<QueueEventStatus> {
    const wsId = workspaceId ? assertValidWorkspaceId(workspaceId) : await this.resolveEventWorkspace(id);
    if (!wsId) return 'dead_letter';
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<{ attempts: number; max_attempts: number }>(
        'SELECT attempts, max_attempts FROM events WHERE id = $1 AND workspace_id = $2',
        [id, wsId],
      );
      if (res.rows.length === 0) return 'dead_letter';
      const row = res.rows[0];
      const exhausted = Number(row.attempts) >= Number(row.max_attempts);
      const nextStatus: QueueEventStatus = exhausted ? 'dead_letter' : 'pending';
      const backoffMs = Math.min(60_000, 5_000 * Math.pow(2, Math.max(0, Number(row.attempts) - 1)));
      const nextRunAt = new Date(Date.now() + backoffMs).toISOString();
      await client.query(
        'UPDATE events SET status = $1, last_error = $2, next_run_at = $3, lease_owner = NULL, lease_expires_at = NULL WHERE id = $4 AND workspace_id = $5',
        [nextStatus, errorMessage.slice(0, 600), nextRunAt, id, wsId],
      );
      return nextStatus;
    });
  }

  async listEvents(workspaceId?: string, limit = 50): Promise<PersistentEventRecord[]> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        'SELECT * FROM events WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT $2',
        [wsId, Math.min(Math.max(limit, 1), 200)],
      );
      return res.rows.map(mapEventRow);
    });
  }

  async getEventById(id: string, workspaceId?: string): Promise<PersistentEventRecord | null> {
    const wsId = workspaceId ? assertValidWorkspaceId(workspaceId) : await this.resolveEventWorkspace(id);
    if (!wsId) return null;
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        'SELECT * FROM events WHERE id = $1 AND workspace_id = $2',
        [id, wsId],
      );
      return res.rows[0] ? mapEventRow(res.rows[0]) : null;
    });
  }

  async getQueueStats(workspaceId?: string): Promise<{
    pending: number;
    processing: number;
    completed: number;
    deadLetter: number;
    lastProcessedAt: string | null;
  }> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const counts = await client.query<{ status: string; cnt: string }>(
        'SELECT status, COUNT(*)::text AS cnt FROM events WHERE workspace_id = $1 GROUP BY status',
        [wsId],
      );
      const map = new Map(counts.rows.map((r) => [String(r.status), Number(r.cnt)]));
      const last = await client.query<{ processed_at: string }>(
        "SELECT processed_at FROM events WHERE workspace_id = $1 AND status = 'completed' ORDER BY processed_at DESC LIMIT 1",
        [wsId],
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
    });
  }

  // ===== Workflow Runs =====

  async recordWorkflowRun(run: Omit<WorkflowRunRecord, 'id'>): Promise<WorkflowRunRecord> {
    const wsId = assertValidWorkspaceId(run.workspaceId);
    const id = genId('wfr');
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
        `INSERT INTO workflow_runs (id, workspace_id, event_id, rule_id, rule_name, status, steps_json, error, started_at, completed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)`,
        [
          id,
          wsId,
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
    });
    return { id, ...run, workspaceId: wsId };
  }

  async listWorkflowRuns(workspaceId?: string, limit = 50): Promise<WorkflowRunRecord[]> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        'SELECT * FROM workflow_runs WHERE workspace_id = $1 ORDER BY started_at DESC LIMIT $2',
        [wsId, Math.min(Math.max(limit, 1), 200)],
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
    });
  }

  // ===== Approvals State Machine =====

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
    const wsId = assertValidWorkspaceId(input.workspaceId);
    const id = genId('apr');
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + (input.ttlHours ?? 24) * 60 * 60 * 1000).toISOString();
    const payloadHash = canonicalHash({
      actionType: input.actionType,
      targetEntityId: input.targetEntityId ?? null,
      payload: input.payload,
    });
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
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
    });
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
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        'SELECT * FROM approvals WHERE id = $1 AND workspace_id = $2',
        [id, wsId],
      );
      return res.rows[0] ? mapPgApprovalRow(res.rows[0]) : null;
    });
  }

  async listApprovals(workspaceId?: string, status?: string): Promise<ServerApprovalRecord[]> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = status
        ? await client.query<Record<string, unknown>>(
            'SELECT * FROM approvals WHERE workspace_id = $1 AND status = $2 ORDER BY created_at DESC LIMIT 200',
            [wsId, status],
          )
        : await client.query<Record<string, unknown>>(
            'SELECT * FROM approvals WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 200',
            [wsId],
          );
      return res.rows.map(mapPgApprovalRow);
    });
  }

  async claimApprovalForExecution(id: string, workspaceId: string, decidedBy: string): Promise<boolean> {
    const wsId = assertValidWorkspaceId(workspaceId);
    const now = new Date().toISOString();
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query(
        `UPDATE approvals
         SET status = 'executing', executed_once = TRUE, decided_by = $1, updated_at = $2
         WHERE id = $3 AND workspace_id = $4 AND status = 'pending' AND executed_once = FALSE AND expires_at >= $2`,
        [decidedBy, now, id, wsId],
      );
      return Number(res.rowCount ?? 0) === 1;
    });
  }

  async finalizeApprovalExecution(params: {
    id: string;
    workspaceId: string;
    finalStatus: 'completed' | 'failed' | 'requires_manual_recovery';
    resultMessage: string;
  }): Promise<boolean> {
    const wsId = assertValidWorkspaceId(params.workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query(
        `UPDATE approvals
         SET status = $1, result_message = $2, updated_at = $3
         WHERE id = $4 AND workspace_id = $5 AND status = 'executing'`,
        [params.finalStatus, params.resultMessage.slice(0, 1000), new Date().toISOString(), params.id, wsId],
      );
      return Number(res.rowCount ?? 0) === 1;
    });
  }

  async markApprovalStatus(params: {
    id: string;
    workspaceId: string;
    expectedStatus: ServerApprovalStatus | ServerApprovalStatus[];
    nextStatus: ServerApprovalStatus;
    resultMessage: string;
    decidedBy: string;
  }): Promise<boolean> {
    const wsId = assertValidWorkspaceId(params.workspaceId);
    const expected = Array.isArray(params.expectedStatus) ? params.expectedStatus : [params.expectedStatus];
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query(
        `UPDATE approvals
         SET status = $1, result_message = $2, decided_by = $3, updated_at = $4
         WHERE id = $5 AND workspace_id = $6 AND status = ANY($7::text[])`,
        [
          params.nextStatus,
          params.resultMessage.slice(0, 1000),
          params.decidedBy,
          new Date().toISOString(),
          params.id,
          wsId,
          expected,
        ],
      );
      return Number(res.rowCount ?? 0) === 1;
    });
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
    const targets = workspaceId ? [assertValidWorkspaceId(workspaceId)] : await this.listActiveWorkspaceIds();
    let total = 0;
    for (const wsId of targets) {
      const recovered = await this.withTenantTx(wsId, async (client) => {
        const res = await client.query(
          `UPDATE approvals
           SET status = 'requires_manual_recovery',
               result_message = 'Выполнение прервано сбоем процесса (требуется ручная проверка).',
               updated_at = $1
           WHERE workspace_id = $2 AND status = 'executing' AND updated_at <= $3`,
          [new Date().toISOString(), wsId, staleBeforeIso],
        );
        return Number(res.rowCount ?? 0);
      });
      total += recovered;
    }
    return total;
  }

  // ===== Immutable Audit =====

  async appendAudit(entry: Omit<ImmutableAuditRecord, 'id' | 'timestamp'>): Promise<ImmutableAuditRecord> {
    const wsId = assertValidWorkspaceId(entry.workspaceId);
    const id = genId('iaud');
    const timestamp = new Date().toISOString();
    const safeSummary = redactSecretsForAudit(entry.resultSummary).slice(0, 1000);
    const safeError = entry.errorMessage ? redactSecretsForAudit(entry.errorMessage).slice(0, 1000) : null;
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
        `INSERT INTO immutable_audit
         (id, workspace_id, timestamp, actor_type, actor_id, initiating_event, target_module, target_entity_id, operation, permission_level, permission_decision, approval_id, payload_hash, status, result_summary, error_message)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          id,
          wsId,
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
        ],
      );
    });
    return { id, timestamp, ...entry, workspaceId: wsId, resultSummary: safeSummary, errorMessage: safeError };
  }

  async listAudit(workspaceId?: string, limit = 100): Promise<ImmutableAuditRecord[]> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        'SELECT * FROM immutable_audit WHERE workspace_id = $1 ORDER BY timestamp DESC LIMIT $2',
        [wsId, Math.min(Math.max(limit, 1), 300)],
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
    });
  }

  // ===== Idempotency & Webhooks =====

  async getIdempotencyResult(key: string, workspaceId?: string): Promise<Record<string, unknown> | null> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<{ result_json: unknown }>(
        'SELECT result_json FROM idempotency_keys WHERE key = $1 AND workspace_id = $2',
        [key, wsId],
      );
      return res.rows[0] ? parseJsonCol<Record<string, unknown>>(res.rows[0].result_json) : null;
    });
  }

  async storeIdempotencyResult(key: string, workspaceId: string, result: Record<string, unknown>): Promise<void> {
    const wsId = assertValidWorkspaceId(workspaceId);
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
        'INSERT INTO idempotency_keys (key, workspace_id, result_json, created_at) VALUES ($1,$2,$3::jsonb,$4) ON CONFLICT (key) DO NOTHING',
        [key, wsId, JSON.stringify(result), new Date().toISOString()],
      );
    });
  }

  async registerWebhookMessage(
    externalMessageId: string,
    channel: string,
    workspaceId?: string,
  ): Promise<boolean> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query(
        'INSERT INTO provider_webhooks (workspace_id, channel, external_message_id, received_at) VALUES ($1,$2,$3,$4) ON CONFLICT (workspace_id, channel, external_message_id) DO NOTHING',
        [wsId, channel, externalMessageId, new Date().toISOString()],
      );
      return Number(res.rowCount ?? 0) === 1;
    });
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
    await this.withSystemTx('webhook_quarantine', async (client) => {
      await client.query(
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
    });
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
    return this.withSystemTx('webhook_quarantine', async (client) => {
      const res = await client.query<Record<string, unknown>>(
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
    });
  }

  // ===== Channels & Deliveries =====

  async bindChannelClient(workspaceId: string, channel: string, externalId: string, clientId: string): Promise<void> {
    const wsId = assertValidWorkspaceId(workspaceId);
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
        `INSERT INTO channel_bindings (id, workspace_id, channel, external_id, client_id, created_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (workspace_id, channel, external_id) DO UPDATE SET client_id = EXCLUDED.client_id`,
        [genId('chb'), wsId, channel, externalId.trim(), clientId, new Date().toISOString()],
      );
    });
  }

  async findClientByChannelExternalId(
    channel: string,
    externalId: string,
    workspaceId?: string,
  ): Promise<{ workspaceId: string; clientId: string } | null> {
    if (workspaceId) {
      const wsId = assertValidWorkspaceId(workspaceId);
      return this.withTenantTx(wsId, async (client) => {
        const res = await client.query<{ workspace_id: string; client_id: string }>(
          'SELECT workspace_id, client_id FROM channel_bindings WHERE workspace_id = $1 AND channel = $2 AND external_id = $3',
          [wsId, channel, externalId.trim()],
        );
        return res.rows[0] ? { workspaceId: res.rows[0].workspace_id, clientId: res.rows[0].client_id } : null;
      });
    }
    const res = await this.pool.query<{ workspace_id: string; client_id: string }>(
      'SELECT workspace_id, client_id FROM sys_resolve_channel_binding($1, $2)',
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
    if (params.explicitWorkspaceId !== undefined) {
      const explicitWs = assertValidWorkspaceId(params.explicitWorkspaceId);
      if (!(await this.workspaceExists(explicitWs))) {
        return { resolved: false, reason: 'unknown_workspace' };
      }
      const binding = await this.findClientByChannelExternalId(
        params.channel,
        params.senderExternalId,
        explicitWs,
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
        const snap = await this.getWorkspace(explicitWs);
        const owns = snap.state.clients.some((c) => c.id === params.payloadClientId);
        if (!owns) return { resolved: false, reason: 'client_mismatch' };
        return {
          resolved: true,
          workspaceId: explicitWs,
          clientId: params.payloadClientId,
          matchedBinding: false,
        };
      }
      return { resolved: false, reason: 'unbound_external_sender' };
    }

    const res = await this.pool.query<{ workspace_id: string; client_id: string }>(
      'SELECT workspace_id, client_id FROM sys_resolve_channel_binding($1, $2)',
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
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        'SELECT id, channel, external_id, client_id, created_at FROM channel_bindings WHERE workspace_id = $1 ORDER BY created_at DESC',
        [wsId],
      );
      return res.rows.map((r) => ({
        id: String(r.id),
        channel: String(r.channel),
        externalId: String(r.external_id),
        clientId: String(r.client_id),
        createdAt: new Date(String(r.created_at)).toISOString(),
      }));
    });
  }

  async recordMessageDelivery(
    input: Omit<MessageDeliveryRecord, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<MessageDeliveryRecord> {
    const wsId = assertValidWorkspaceId(input.workspaceId);
    const id = genId('dlv');
    const now = new Date().toISOString();
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
        `INSERT INTO message_deliveries (id, workspace_id, channel, conversation_id, recipient, status, external_message_id, error, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          id,
          wsId,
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
    });
    return { id, ...input, workspaceId: wsId, createdAt: now, updatedAt: now };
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
        'SELECT workspace_id FROM sys_resolve_delivery_workspaces($1, $2)',
        [params.channel, extId],
      );
      if (owners.rows.length === 0) return { updated: false, reason: 'not_found' };
      if (owners.rows.length > 1) return { updated: false, reason: 'ambiguous_workspace' };
      targetWs = owners.rows[0].workspace_id;
    }

    const wsId = assertValidWorkspaceId(targetWs);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query(
        `UPDATE message_deliveries
         SET status = $1, error = COALESCE($2, error), updated_at = $3
         WHERE workspace_id = $4 AND channel = $5 AND external_message_id = $6`,
        [params.status, params.error ?? null, new Date().toISOString(), wsId, params.channel, extId],
      );
      return Number(res.rowCount ?? 0) > 0
        ? { updated: true, workspaceId: wsId, reason: 'updated' }
        : { updated: false, reason: 'not_found' };
    });
  }

  async listMessageDeliveries(workspaceId: string, limit = 50): Promise<MessageDeliveryRecord[]> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        'SELECT * FROM message_deliveries WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT $2',
        [wsId, Math.min(Math.max(limit, 1), 200)],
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
    });
  }

  // ===== Auth, Users, Invitations, Sessions =====

  async countUsers(): Promise<number> {
    const res = await this.pool.query<{ cnt: string | number }>('SELECT sys_count_users() AS cnt');
    return Number(res.rows[0]?.cnt ?? 0);
  }

  async claimFirstOwner(input: {
    email: string;
    name: string;
    password: string;
    workspaceId?: string;
    companyName?: string;
  }): Promise<{ user: DbUser; token: string }> {
    const wsId = assertValidWorkspaceId(input.workspaceId);
    const email = input.email.trim().toLowerCase();
    const cleanName = input.name.trim().slice(0, 120);
    const id = genId('usr');
    const now = new Date().toISOString();
    const passwordHash = hashPassword(input.password);
    const sessionToken = crypto.randomBytes(32).toString('hex');
    const sessionHash = sha256(sessionToken);
    const sessionExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    return this.withTenantTx(wsId, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(78390163)');
      const countRes = await client.query<{ cnt: string | number }>('SELECT sys_count_users() AS cnt');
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
    const wsId = assertValidWorkspaceId(input.workspaceId);
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
        'INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [id, email, input.name.trim().slice(0, 120), input.role, wsId, hashPassword(input.password), now],
      );
    });
    return { id, email, name: input.name.trim(), role: input.role, workspaceId: wsId, createdAt: now };
  }

  async authenticateUser(email: string, password: string): Promise<DbUser | null> {
    const res = await this.pool.query<Record<string, unknown>>(
      'SELECT * FROM sys_authenticate_user_lookup($1)',
      [email.trim().toLowerCase()],
    );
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

  async createSession(userId: string, workspaceId?: string): Promise<string> {
    const wsId = workspaceId ? assertValidWorkspaceId(workspaceId) : await this.resolveUserWorkspace(userId);
    if (!wsId) {
      throw new InvalidTenantContextError(`Cannot create session: user "${userId}" workspace not found.`);
    }
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
        'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1,$2,$3,$4)',
        [sha256(token), userId, expires, now],
      );
    });
    return token;
  }

  async listUsersByWorkspace(workspaceId: string): Promise<DbUser[]> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        'SELECT id, email, name, role, workspace_id, created_at FROM users WHERE workspace_id = $1 ORDER BY created_at ASC',
        [wsId],
      );
      return res.rows.map((r) => ({
        id: String(r.id),
        email: String(r.email),
        name: String(r.name),
        role: String(r.role) as UserRole,
        workspaceId: String(r.workspace_id),
        createdAt: new Date(String(r.created_at)).toISOString(),
      }));
    });
  }

  async updateUserRole(userId: string, workspaceId: string, nextRole: UserRole): Promise<DbUser | null> {
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        'UPDATE users SET role = $1 WHERE id = $2 AND workspace_id = $3 RETURNING id, email, name, role, workspace_id, created_at',
        [nextRole, userId, wsId],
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
    });
  }

  async createInvitation(input: {
    workspaceId: string;
    email: string;
    role: Exclude<UserRole, 'owner'>;
    createdBy: string;
    ttlHours?: number;
  }): Promise<{ inviteToken: string; record: InvitationRecord }> {
    const wsId = assertValidWorkspaceId(input.workspaceId);
    const inviteToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = sha256(inviteToken);
    const now = new Date().toISOString();
    const expires = new Date(Date.now() + (input.ttlHours ?? 72) * 60 * 60 * 1000).toISOString();
    const email = input.email.trim().toLowerCase();
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
        'INSERT INTO invitations (token_hash, workspace_id, email, role, created_by, expires_at, used_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,NULL,$7)',
        [tokenHash, wsId, email, input.role, input.createdBy, expires, now],
      );
    });
    return {
      inviteToken,
      record: {
        tokenHash,
        workspaceId: wsId,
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
    const wsId = assertValidWorkspaceId(workspaceId);
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        'SELECT workspace_id, email, role, created_by, expires_at, used_at, created_at FROM invitations WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 50',
        [wsId],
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
    });
  }

  async acceptInvitation(params: { inviteToken: string; name: string; password: string }): Promise<DbUser> {
    const tokenHash = sha256(params.inviteToken.trim());
    const wsId = await this.resolveInvitationWorkspace(tokenHash);
    if (!wsId) {
      throw new Error('Приглашение не найдено.');
    }

    return this.withTenantTx(wsId, async (client) => {
      const invRes = await client.query<Record<string, unknown>>(
        'SELECT * FROM invitations WHERE token_hash = $1 AND workspace_id = $2 FOR UPDATE',
        [tokenHash, wsId],
      );
      const inv = invRes.rows[0];
      if (!inv) throw new Error('Приглашение не найдено.');
      if (inv.used_at) throw new Error('Приглашение уже использовано.');
      if (new Date(String(inv.expires_at)).getTime() < Date.now()) {
        throw new Error('Срок действия приглашения истёк.');
      }
      const now = new Date().toISOString();
      await client.query('UPDATE invitations SET used_at = $1 WHERE token_hash = $2 AND workspace_id = $3', [
        now,
        tokenHash,
        wsId,
      ]);
      const id = genId('usr');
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
      'SELECT * FROM sys_validate_session_lookup($1)',
      [tokenHash],
    );
    const row = res.rows[0];
    if (!row || row.revoked_at) return null;
    const wsId = String(row.workspace_id);
    if (new Date(String(row.expires_at)).getTime() < Date.now()) {
      await this.withTenantTx(wsId, async (client) => {
        await client.query(
          'DELETE FROM sessions WHERE token_hash = $1 AND user_id IN (SELECT id FROM users WHERE workspace_id = $2)',
          [tokenHash, wsId],
        );
      });
      return null;
    }
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role) as UserRole,
      workspaceId: wsId,
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }

  async deleteSession(token: string, workspaceId?: string): Promise<void> {
    if (!token) return;
    const tokenHash = sha256(token);
    const wsId = workspaceId ? assertValidWorkspaceId(workspaceId) : await this.resolveSessionWorkspace(tokenHash);
    if (!wsId) return;
    await this.withTenantTx(wsId, async (client) => {
      await client.query(
        'UPDATE sessions SET revoked_at = $1 WHERE token_hash = $2 AND user_id IN (SELECT id FROM users WHERE workspace_id = $3)',
        [new Date().toISOString(), tokenHash, wsId],
      );
    });
  }

  async revokeUserSessions(userId: string, workspaceId?: string): Promise<number> {
    const wsId = workspaceId ? assertValidWorkspaceId(workspaceId) : await this.resolveUserWorkspace(userId);
    if (!wsId) return 0;
    return this.withTenantTx(wsId, async (client) => {
      const res = await client.query(
        'UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE workspace_id = $3)',
        [new Date().toISOString(), userId, wsId],
      );
      return Number(res.rowCount ?? 0);
    });
  }

  async checkPolicy(level: PermissionLevel, workspaceId?: string): Promise<PermissionDecision> {
    const ws = await this.getWorkspace(workspaceId);
    const policy: PermissionPolicy = ws.state.ai.permissions;
    if (level === 'sensitive' && policy.sensitive === 'auto') {
      return 'approval';
    }
    return policy[level] ?? 'approval';
  }
}
