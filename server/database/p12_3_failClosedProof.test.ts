import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PostgresCompanyStorage,
  type PgClientLike,
  type PgPoolLike,
  type PgQueryResult,
} from './postgresStorage.ts';
import { agentToolRegistry } from '../agentTools.ts';
import { EventWorker } from '../worker.ts';
import { CompanyDatabase } from '../db.ts';
import os from 'node:os';

const TENANT_TABLES = [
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

const SYSTEM_TABLES = ['webhook_quarantine', 'schema_migrations'] as const;

/**
 * Spy PostgreSQL pool that enforces fail-closed transaction-local RLS semantics
 * (mimicking PostgreSQL 15+ FORCE ROW LEVEL SECURITY for a NOSUPERUSER NOBYPASSRLS role).
 */
class FailClosedRlsSpyPool implements PgPoolLike {
  rawPoolQueries: string[] = [];
  clientTxLog: Array<{ tenantId: string | null; systemScope: string | null; queries: string[] }> = [];
  roleMeta = { rolname: 'bos_app_runtime', rolsuper: false, rolbypassrls: false, ownsTables: false };

  async query<R = Record<string, unknown>>(sql: string): Promise<PgQueryResult<R>> {
    const norm = sql.trim().replace(/\s+/g, ' ');
    this.rawPoolQueries.push(norm);
    if (norm.startsWith('SELECT 1')) {
      return { rows: [{ ok: 1 } as unknown as R], rowCount: 1 };
    }
    if (norm.includes('pg_roles')) {
      return {
        rows: [
          {
            current_user: this.roleMeta.rolname,
            rolsuper: this.roleMeta.rolsuper,
            rolbypassrls: this.roleMeta.rolbypassrls,
            owned_tables_count: this.roleMeta.ownsTables ? '14' : '0',
          } as unknown as R,
        ],
        rowCount: 1,
      };
    }
    // Fail-closed simulation: any direct query against a tenant table without transaction-local context returns 0 rows
    return { rows: [], rowCount: 0 };
  }

  async connect(): Promise<PgClientLike> {
    let activeTenant: string | null = null;
    let activeSystemScope: string | null = null;
    let inTx = false;
    let currentTxQueries: string[] = [];

    const self = this;
    return {
      async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<PgQueryResult<R>> {
        const norm = sql.trim().replace(/\s+/g, ' ');
        if (norm === 'BEGIN') {
          inTx = true;
          activeTenant = null;
          activeSystemScope = null;
          currentTxQueries = [];
          return { rows: [], rowCount: 0 };
        }
        if (norm === 'COMMIT' || norm === 'ROLLBACK') {
          self.clientTxLog.push({
            tenantId: activeTenant,
            systemScope: activeSystemScope,
            queries: [...currentTxQueries],
          });
          inTx = false;
          activeTenant = null;
          activeSystemScope = null;
          currentTxQueries = [];
          return { rows: [], rowCount: 0 };
        }
        if (norm.includes("set_config('app.current_workspace_id'")) {
          if (!inTx) throw new Error('set_config must run inside transaction');
          activeTenant = typeof params[0] === 'string' && params[0].trim() ? params[0] : null;
          currentTxQueries.push(norm);
          return { rows: [{ set_config: activeTenant } as unknown as R], rowCount: 1 };
        }
        if (norm.includes("set_config('app.system_scope'")) {
          if (!inTx) throw new Error('set_config must run inside transaction');
          activeSystemScope = typeof params[0] === 'string' && params[0].trim() ? params[0] : null;
          currentTxQueries.push(norm);
          return { rows: [{ set_config: activeSystemScope } as unknown as R], rowCount: 1 };
        }

        currentTxQueries.push(norm);

        if (norm.includes('pg_roles')) {
          return {
            rows: [
              {
                current_user: self.roleMeta.rolname,
                rolsuper: self.roleMeta.rolsuper,
                rolbypassrls: self.roleMeta.rolbypassrls,
                owned_tables_count: self.roleMeta.ownsTables ? '14' : '0',
              } as unknown as R,
            ],
            rowCount: 1,
          };
        }

        // Enforce fail-closed on tenant tables inside client query too
        for (const tbl of TENANT_TABLES) {
          const touchesTable = new RegExp(`\\b(FROM|INTO|UPDATE)\\s+${tbl}\\b`, 'i').test(norm);
          if (touchesTable && !activeTenant) {
            if (/^\s*(INSERT|UPDATE|DELETE)/i.test(norm)) {
              throw new Error(`new row violates row-level security policy for table "${tbl}"`);
            }
            return { rows: [], rowCount: 0 };
          }
        }

        if (norm.includes('FROM workspaces WHERE id = $1')) {
          return {
            rows: [
              {
                id: activeTenant,
                version: 1,
                state_json: {
                  version: 1,
                  company: { name: 'Test Co', industry: 'B2B', currency: 'RUB' },
                  modules: [],
                  edges: [],
                  deals: [],
                  clients: [],
                  marketingChannels: [],
                  products: [],
                  orders: [],
                  productionJobs: [],
                  transactions: [],
                  tasks: [],
                  documents: [],
                  customItems: [],
                  auditLog: [],
                  employees: [],
                  ai: {
                    permissions: { read: 'auto', analyze: 'auto', suggest: 'auto', write: 'approval', communication: 'approval', workflow: 'approval', sensitive: 'approval', system: 'denied' },
                    workflowRules: [],
                    approvals: [],
                    chatHistory: [],
                    events: [],
                    recommendations: [],
                  },
                  lastUpdatedAt: new Date().toISOString(),
                },
                updated_at: new Date().toISOString(),
              } as unknown as R,
            ],
            rowCount: 1,
          };
        }

        return { rows: [], rowCount: 0 };
      },
      release() {},
    };
  }

  async end(): Promise<void> {}
}

test('P12.3-P0.1: postgresSchema.sql MUST enforce strict fail-closed RLS on ALL 14 tenant + 2 system tables with ZERO fail-open IS NULL OR bypasses', () => {
  const schemaPath = path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  // 1. ZERO fail-open "IS NULL OR" clauses anywhere in RLS policies
  assert.equal(
    /IS\s+NULL\s+OR/i.test(schemaSql),
    false,
    'CRITICAL P0.1: postgresSchema.sql contains fail-open "IS NULL OR" RLS policy bypass!',
  );

  // 2. All 14 tenant tables + 2 system tables have ENABLE + FORCE RLS
  for (const tbl of [...TENANT_TABLES, ...SYSTEM_TABLES]) {
    assert.match(
      schemaSql,
      new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i'),
      `Table ${tbl} must ENABLE ROW LEVEL SECURITY`,
    );
    assert.match(
      schemaSql,
      new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+FORCE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i'),
      `Table ${tbl} must FORCE ROW LEVEL SECURITY`,
    );
  }

  // 3. Narrow SECURITY DEFINER system lookup functions must pin search_path = public, pg_temp
  assert.match(schemaSql, /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+sys_authenticate_user_lookup/i);
  assert.match(schemaSql, /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+sys_validate_session_lookup/i);
  assert.match(schemaSql, /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+sys_list_workspace_ids/i);
  assert.match(schemaSql, /SECURITY\s+DEFINER[\s\S]*?SET\s+search_path\s*=\s*public,\s*pg_temp/i);

  // 4. Non-superuser runtime role definition / grants exist
  assert.match(schemaSql, /bos_app_runtime/i, 'Schema must configure least-privilege bos_app_runtime role');
});

test('P12.3-P0.2: PostgresCompanyStorage MUST execute ALL tenant operations inside withTenantTx and reject empty workspaceId', async () => {
  const spy = new FailClosedRlsSpyPool();
  const storage = new PostgresCompanyStorage({ pool: spy });

  // Reject empty/whitespace workspaceId fail-closed
  await assert.rejects(
    () => storage.withTenantTx('', async () => 'bad'),
    /workspaceId|tenant/i,
    'withTenantTx must reject empty workspaceId',
  );
  await assert.rejects(
    () => storage.withTenantTx('   ', async () => 'bad'),
    /workspaceId|tenant/i,
    'withTenantTx must reject whitespace workspaceId',
  );

  // Run tenant operations and prove NONE hit raw pool.query directly
  await storage.listBackups('ws-tenant-a', 10);
  await storage.listMemory({ workspaceId: 'ws-tenant-a' });
  await storage.listEvents('ws-tenant-a', 10);
  await storage.listApprovals('ws-tenant-a');
  await storage.listAudit('ws-tenant-a', 10);
  await storage.listUsersByWorkspace('ws-tenant-a');
  await storage.listInvitations('ws-tenant-a');
  await storage.listChannelBindings('ws-tenant-a');
  await storage.listMessageDeliveries('ws-tenant-a', 10);
  await storage.getQueueStats('ws-tenant-a');

  const rawTenantQueries = spy.rawPoolQueries.filter((q) =>
    TENANT_TABLES.some((tbl) => new RegExp(`\\b(FROM|INTO|UPDATE)\\s+${tbl}\\b`, 'i').test(q)),
  );
  assert.equal(
    rawTenantQueries.length,
    0,
    `CRITICAL P0.2: Found ${rawTenantQueries.length} tenant queries bypassing withTenantTx via raw pool.query: ${rawTenantQueries.join(' | ')}`,
  );

  // Every transaction recorded must have app.current_workspace_id = 'ws-tenant-a'
  assert.ok(spy.clientTxLog.length >= 10, 'Expected at least 10 tenant-scoped transactions');
  for (const tx of spy.clientTxLog) {
    assert.equal(tx.tenantId, 'ws-tenant-a', `Transaction missed tenant context: ${tx.queries.join('; ')}`);
  }
});

test('P12.3-Stage3: Production PostgreSQL init/health MUST block SUPERUSER or BYPASSRLS runtime role', async () => {
  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    const superSpy = new FailClosedRlsSpyPool();
    superSpy.roleMeta = { rolname: 'postgres', rolsuper: true, rolbypassrls: true, ownsTables: true };
    const storage = new PostgresCompanyStorage({ pool: superSpy });

    await assert.rejects(
      () => storage.init(),
      /CRITICAL_RLS_BYPASS_MISCONFIGURATION|SUPERUSER|BYPASSRLS/i,
      'Production init MUST fail closed if DB runtime role has SUPERUSER or BYPASSRLS',
    );

    const health = await storage.checkHealth();
    assert.equal(health.ok, false, 'Health check MUST report ok=false when runtime role can bypass RLS in production');
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test('P12.3-Stage4: AI tool registry and EventWorker MUST fail closed when workspaceId is missing/empty', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bos-p12-3-s4-'));
  const db = new CompanyDatabase(path.join(dir, 'test.sqlite'));
  try {
    // AI Tool without workspaceId must NOT fall back to DEFAULT_WORKSPACE_ID
    const missingWsTool = await agentToolRegistry.execute({
      db,
      name: 'searchCustomers',
      args: { query: 'test' },
      actor: { type: 'agent', id: 'rogue-agent', role: 'owner' },
      workspaceId: '',
    });
    assert.equal(missingWsTool.ok, false, 'AI tool must reject empty workspaceId');
    assert.equal(missingWsTool.status, 'denied', 'AI tool must deny execution when workspaceId is missing');

    // AI Tool attempting to spoof another workspaceId inside args must be denied & audited
    const spoofedWsTool = await agentToolRegistry.execute({
      db,
      name: 'searchCustomers',
      args: { query: 'test', workspaceId: 'ws-victim-tenant' },
      actor: { type: 'agent', id: 'rogue-agent', role: 'owner' },
      workspaceId: 'default',
    });
    assert.equal(spoofedWsTool.ok, false, 'AI tool must reject spoofed workspaceId in args');
    assert.equal(spoofedWsTool.status, 'denied', 'AI tool must deny spoofed workspaceId in args');

    // EventWorker.runScheduledScan must reject empty workspaceId
    const worker = new EventWorker(db, { aiClientProvider: () => null });
    await assert.rejects(
      () => worker.runScheduledScan('   '),
      /workspaceId|tenant/i,
      'runScheduledScan must reject blank workspaceId',
    );

    // EventWorker.processEvent must reject event with empty workspaceId
    await assert.rejects(
      () =>
        worker.processEvent({
          id: 'evt-bad-ws',
          workspaceId: '',
          idempotencyKey: 'k-bad',
          type: 'new_message',
          severity: 'info',
          title: 'Bad',
          description: 'No workspace',
          moduleId: 'clients',
          entityId: null,
          responsibleEmployeeId: null,
          payload: {},
          status: 'processing',
          attempts: 1,
          maxAttempts: 3,
          nextRunAt: new Date().toISOString(),
          lastError: null,
          createdAt: new Date().toISOString(),
          processedAt: null,
        }),
      /workspaceId|tenant/i,
      'processEvent must reject empty workspaceId',
    );
  } finally {
    db.close();
  }
});

test('P12.3-Stage4b: /api/worker/push MUST reject missing workspaceId and cross-tenant workspaceId mismatch', async () => {
  const { createApp } = await import('../../server.ts');
  const { signWorkerPushPayload } = await import('../worker.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bos-p12-3-push-'));
  const db = new CompanyDatabase(path.join(dir, 'test.sqlite'));
  const prevSecret = process.env.WORKER_PUSH_SECRET;
  process.env.WORKER_PUSH_SECRET = 'p12-3-worker-secret';

  db.ensureWorkspace('ws-push-a', 'Push Alpha', true);
  db.ensureWorkspace('ws-push-b', 'Push Beta', true);
  const { event } = db.enqueueEvent({
    workspaceId: 'ws-push-a',
    type: 'new_message',
    severity: 'info',
    title: 'Tenant A event',
    description: 'Scoped to ws-push-a',
    moduleId: 'clients',
  });

  const { app, worker } = createApp({ db });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Missing workspaceId in signed push payload -> 400 fail-closed
    const noWsBody = JSON.stringify({ eventId: event.id });
    const noWsRes = await fetch(`${baseUrl}/api/worker/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-push-signature': signWorkerPushPayload(noWsBody, 'p12-3-worker-secret'),
      },
      body: noWsBody,
    });
    assert.equal(noWsRes.status, 400, 'Signed worker push without workspaceId must be rejected with 400');

    // 2. Cross-tenant workspaceId mismatch -> 404 (event not found in ws-push-b)
    const crossWsBody = JSON.stringify({ eventId: event.id, workspaceId: 'ws-push-b' });
    const crossWsRes = await fetch(`${baseUrl}/api/worker/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-push-signature': signWorkerPushPayload(crossWsBody, 'p12-3-worker-secret'),
      },
      body: crossWsBody,
    });
    assert.equal(crossWsRes.status, 404, 'Signed worker push with wrong workspaceId must not access another tenant event');

    // 3. Matching workspaceId -> 200 completed
    const okBody = JSON.stringify({ eventId: event.id, workspaceId: 'ws-push-a' });
    const okRes = await fetch(`${baseUrl}/api/worker/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-push-signature': signWorkerPushPayload(okBody, 'p12-3-worker-secret'),
      },
      body: okBody,
    });
    assert.equal(okRes.status, 200);
    assert.equal(db.getEventById(event.id, 'ws-push-a')?.status, 'completed');
  } finally {
    process.env.WORKER_PUSH_SECRET = prevSecret;
    worker.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});
