import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PostgresCompanyStorage,
  type PgClientLike,
  type PgPoolLike,
  type PgQueryResult,
} from './postgresStorage.ts';
import {
  ALL_PROTECTED_TABLES,
  SYSTEM_PROTECTED_TABLES,
  TENANT_PROTECTED_TABLES,
  inspectProductionCredentialIssues,
} from './protectedTables.ts';
import {
  validateRuntimeRoleName,
  validateRuntimeRolePassword,
} from './bootstrapRuntimeRole.ts';
import { agentToolRegistry } from '../agentTools.ts';
import { EventWorker } from '../worker.ts';
import { CompanyDatabase } from '../db.ts';

/**
 * Spy PostgreSQL pool simulating full pg_roles, pg_tables, pg_auth_members, and pg_class catalogs
 * plus fail-closed transaction-local RLS semantics.
 */
class FailClosedRlsSpyPool implements PgPoolLike {
  rawPoolQueries: string[] = [];
  clientTxLog: Array<{ tenantId: string | null; systemScope: string | null; queries: string[] }> = [];
  roleMeta: {
    rolname: string;
    rolsuper: boolean;
    rolbypassrls: boolean;
    ownedTables: string[];
    privilegedMemberships: string[];
    missingForceRlsTables: string[];
    returnEmptyRoleRow?: boolean;
    throwOnRoleQuery?: boolean;
  } = {
    rolname: 'bos_app_runtime',
    rolsuper: false,
    rolbypassrls: false,
    ownedTables: [],
    privilegedMemberships: [],
    missingForceRlsTables: [],
  };

  private handleCatalogQuery<R>(sql: string): PgQueryResult<R> | null {
    const norm = sql.trim().replace(/\s+/g, ' ');
    if (norm.includes('FROM pg_roles') && norm.includes('pg_has_role')) {
      return {
        rows: this.roleMeta.privilegedMemberships.map((rolname) => ({ rolname })) as unknown as R[],
        rowCount: this.roleMeta.privilegedMemberships.length,
      };
    }
    if (norm.includes('FROM pg_roles')) {
      if (this.roleMeta.throwOnRoleQuery) {
        throw new Error('Simulated pg_roles read error for postgresql://user:secret@host/db');
      }
      if (this.roleMeta.returnEmptyRoleRow) {
        return { rows: [], rowCount: 0 };
      }
      return {
        rows: [
          {
            current_user: this.roleMeta.rolname,
            rolsuper: this.roleMeta.rolsuper,
            rolbypassrls: this.roleMeta.rolbypassrls,
          } as unknown as R,
        ],
        rowCount: 1,
      };
    }
    if (norm.includes('FROM pg_tables') && norm.includes('tableowner = current_user')) {
      return {
        rows: this.roleMeta.ownedTables.map((tablename) => ({ tablename })) as unknown as R[],
        rowCount: this.roleMeta.ownedTables.length,
      };
    }
    if (norm.includes('FROM pg_class') && norm.includes('relforcerowsecurity')) {
      const missing = new Set(this.roleMeta.missingForceRlsTables);
      const rows = ALL_PROTECTED_TABLES.map((relname) => ({
        relname,
        relrowsecurity: !missing.has(relname),
        relforcerowsecurity: !missing.has(relname),
      }));
      return { rows: rows as unknown as R[], rowCount: rows.length };
    }
    return null;
  }

  async query<R = Record<string, unknown>>(sql: string): Promise<PgQueryResult<R>> {
    const norm = sql.trim().replace(/\s+/g, ' ');
    this.rawPoolQueries.push(norm);
    if (norm.startsWith('SELECT 1')) {
      return { rows: [{ ok: 1 } as unknown as R], rowCount: 1 };
    }
    const cat = this.handleCatalogQuery<R>(norm);
    if (cat) return cat;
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
        const cat = self.handleCatalogQuery<R>(norm);
        if (cat) return cat;

        for (const tbl of TENANT_PROTECTED_TABLES) {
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

test('P12.3-P0.1: postgresSchema.sql MUST enforce strict fail-closed RLS on ALL 14 tenant + 2 system tables with ZERO fail-open bypasses', () => {
  const schemaPath = path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const sqlNoComments = schemaSql.replace(/--.*$/gm, '');

  assert.equal(/IS\s+NULL\s+OR/i.test(sqlNoComments), false);
  assert.equal(/USING\s*\(\s*true\s*\)/i.test(sqlNoComments), false);

  for (const tbl of [...TENANT_PROTECTED_TABLES, ...SYSTEM_PROTECTED_TABLES]) {
    assert.match(sqlNoComments, new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i'));
    assert.match(sqlNoComments, new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+FORCE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i'));
  }
});

test('P12.3.1-P0.2: verifyRuntimeRoleSecurity checks ALL 16 protected tables, privilege inheritance, FORCE RLS, and fails closed on unknown status', async () => {
  // 1. Detecting ownership of ANY single protected table (including non-legacy ones like company_memory, sessions, webhook_quarantine, schema_migrations)
  for (const tbl of ['company_memory', 'workflow_runs', 'idempotency_keys', 'sessions', 'webhook_quarantine', 'schema_migrations']) {
    const spy = new FailClosedRlsSpyPool();
    spy.roleMeta.ownedTables = [tbl];
    const storage = new PostgresCompanyStorage({ pool: spy });
    const report = await storage.verifyRuntimeRoleSecurity();
    assert.equal(report.verified, true);
    assert.equal(report.ownsProtectedTables, true, `Must detect ownership of ${tbl}`);
    assert.deepEqual(report.ownedProtectedTables, [tbl]);
    assert.equal(report.enforced, false, `Must fail enforcement when role owns ${tbl}`);
    assert.ok(report.issueCodes.includes('ROLE_OWNS_PROTECTED_TABLES'));
  }

  // 2. Inherited privileged role membership must fail closed
  const inheritSpy = new FailClosedRlsSpyPool();
  inheritSpy.roleMeta.privilegedMemberships = ['bos_migrator'];
  const inheritReport = await new PostgresCompanyStorage({ pool: inheritSpy }).verifyRuntimeRoleSecurity();
  assert.equal(inheritReport.inheritsPrivilegedRole, true);
  assert.equal(inheritReport.enforced, false);
  assert.ok(inheritReport.issueCodes.includes('ROLE_INHERITS_PRIVILEGED_ROLE'));

  // 3. Missing FORCE RLS on any protected table must fail closed
  const missingRlsSpy = new FailClosedRlsSpyPool();
  missingRlsSpy.roleMeta.missingForceRlsTables = ['invitations'];
  const missingRlsReport = await new PostgresCompanyStorage({ pool: missingRlsSpy }).verifyRuntimeRoleSecurity();
  assert.deepEqual(missingRlsReport.unprotectedTables, ['invitations']);
  assert.equal(missingRlsReport.enforced, false);
  assert.ok(missingRlsReport.issueCodes.includes('PROTECTED_TABLES_MISSING_FORCE_RLS'));

  // 4. Empty pg_roles row or query exception MUST return verified=false, enforced=false (never assumed safe!)
  const emptySpy = new FailClosedRlsSpyPool();
  emptySpy.roleMeta.returnEmptyRoleRow = true;
  const emptyReport = await new PostgresCompanyStorage({ pool: emptySpy }).verifyRuntimeRoleSecurity();
  assert.equal(emptyReport.verified, false);
  assert.equal(emptyReport.enforced, false);
  assert.ok(emptyReport.issueCodes.includes('ROLE_VERIFICATION_FAILED'));

  const errSpy = new FailClosedRlsSpyPool();
  errSpy.roleMeta.throwOnRoleQuery = true;
  const errReport = await new PostgresCompanyStorage({ pool: errSpy }).verifyRuntimeRoleSecurity();
  assert.equal(errReport.verified, false);
  assert.equal(errReport.enforced, false);
  assert.equal(errReport.warning?.includes('secret@host'), false, 'Must scrub sensitive connection URI from warnings');
});

test('P12.3.1-P0.2b: Production startup & /api/health return 503 on security failure, scrub secrets, and separate operational vs security readiness', async () => {
  const { createApp } = await import('../../server.ts');
  const prevEnv = process.env.NODE_ENV;
  const prevSqlPwd = process.env.SQL_PASSWORD;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.SQL_PASSWORD;

    // 1. SUPERUSER role blocks init & /api/health returns 503
    const superSpy = new FailClosedRlsSpyPool();
    superSpy.roleMeta.rolname = 'postgres';
    superSpy.roleMeta.rolsuper = true;
    superSpy.roleMeta.rolbypassrls = true;
    const superStorage = new PostgresCompanyStorage({ pool: superSpy });

    await assert.rejects(() => superStorage.init(), /CRITICAL_RLS_BYPASS_MISCONFIGURATION/);
    const { app, worker } = createApp({ db: superStorage });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      assert.equal(res.status, 503, 'Health MUST return HTTP 503 on critical security failure');
      const body = (await res.json()) as {
        ok: boolean;
        rlsEnforced: boolean | null;
        operational: { ok: boolean };
        security: { ready: boolean; rlsEnforced: boolean | null; roleVerified: boolean; issueCodes: string[] };
      };
      assert.equal(body.ok, false);
      assert.equal(body.rlsEnforced, false);
      assert.equal(body.security.ready, false);
      assert.equal(body.security.rlsEnforced, false);
      assert.ok(body.security.issueCodes.includes('ROLE_IS_SUPERUSER'));
      assert.equal(JSON.stringify(body).includes('password'), false, 'Health must never expose credentials');
    } finally {
      worker.stop();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // 2. Test password configured in production MUST block startup
    process.env.SQL_PASSWORD = 'bos_runtime_test_password';
    assert.ok(inspectProductionCredentialIssues(process.env).includes('INSECURE_TEST_DB_PASSWORD'));
    const cleanSpy = new FailClosedRlsSpyPool();
    await assert.rejects(
      () => new PostgresCompanyStorage({ pool: cleanSpy }).init(),
      /INSECURE_TEST_DB_PASSWORD/,
    );
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevSqlPwd === undefined) delete process.env.SQL_PASSWORD;
    else process.env.SQL_PASSWORD = prevSqlPwd;
  }
});

test('P12.3.1-P0.3: Bootstrap credential validator rejects empty, short, test passwords & privileged role names', () => {
  assert.equal(validateRuntimeRolePassword('', { isProduction: true }).valid, false);
  assert.equal(validateRuntimeRolePassword('bos_runtime_test_password', { isProduction: true }).valid, false);
  assert.equal(validateRuntimeRolePassword('bos_runtime_test_password', { isProduction: false }).valid, false);
  assert.equal(validateRuntimeRolePassword('short_pw_1', { isProduction: true }).valid, false);
  assert.equal(validateRuntimeRolePassword('Str0ng!Prod#Runtime$2026_Secure', { isProduction: true }).valid, true);

  assert.throws(() => validateRuntimeRoleName('postgres'), /privileged/i);
  assert.throws(() => validateRuntimeRoleName('bos_migrator'), /privileged/i);
  assert.equal(validateRuntimeRoleName('bos_app_runtime'), 'bos_app_runtime');
});

test('P12.3.1-P1: Automated static tenant query inventory — ZERO raw pool.query touching protected tables & ZERO silent DEFAULT_WORKSPACE_ID fallbacks in PostgresCompanyStorage', () => {
  const storageSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'server', 'database', 'postgresStorage.ts'),
    'utf8',
  );

  // 1. No raw this.pool.query calls touching any protected table directly
  const poolQueryMatches = [...storageSrc.matchAll(/this\.pool\.query[\s\S]{0,220}?\);/g)];
  for (const m of poolQueryMatches) {
    const snippet = m[0];
    for (const tbl of ALL_PROTECTED_TABLES) {
      assert.equal(
        new RegExp(`\\b(FROM|INTO|UPDATE|DELETE\\s+FROM)\\s+${tbl}\\b`, 'i').test(snippet),
        false,
        `CRITICAL: raw this.pool.query directly references protected table "${tbl}": ${snippet}`,
      );
    }
  }

  // 2. Zero silent "= DEFAULT_WORKSPACE_ID" or "?? DEFAULT_WORKSPACE_ID" fallbacks
  assert.equal(
    /=\s*DEFAULT_WORKSPACE_ID\b|\?\?\s*DEFAULT_WORKSPACE_ID\b/.test(storageSrc),
    false,
    'PostgresCompanyStorage MUST NOT fall back silently to DEFAULT_WORKSPACE_ID',
  );
});

test('P12.3-P0.2: PostgresCompanyStorage executes ALL tenant operations inside withTenantTx and rejects empty workspaceId', async () => {
  const spy = new FailClosedRlsSpyPool();
  const storage = new PostgresCompanyStorage({ pool: spy });

  await assert.rejects(() => storage.withTenantTx('', async () => 'bad'), /workspaceId|tenant/i);
  await assert.rejects(() => storage.withTenantTx('   ', async () => 'bad'), /workspaceId|tenant/i);
  await assert.rejects(() => storage.getWorkspace(undefined), /workspaceId/i);
  await assert.rejects(() => storage.listBackups(undefined), /workspaceId/i);
  await assert.rejects(() => storage.listMemory({}), /workspaceId/i);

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
    TENANT_PROTECTED_TABLES.some((tbl) => new RegExp(`\\b(FROM|INTO|UPDATE)\\s+${tbl}\\b`, 'i').test(q)),
  );
  assert.equal(rawTenantQueries.length, 0);

  assert.ok(spy.clientTxLog.length >= 10);
  for (const tx of spy.clientTxLog) {
    assert.equal(tx.tenantId, 'ws-tenant-a');
  }
});

test('P12.3-Stage4: AI tool registry and EventWorker MUST fail closed when workspaceId is missing/empty/spoofed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bos-p12-3-s4-'));
  const db = new CompanyDatabase(path.join(dir, 'test.sqlite'));
  try {
    const missingWsTool = await agentToolRegistry.execute({
      db,
      name: 'searchCustomers',
      args: { query: 'test' },
      actor: { type: 'agent', id: 'rogue-agent', role: 'owner' },
      workspaceId: '',
    });
    assert.equal(missingWsTool.ok, false);
    assert.equal(missingWsTool.status, 'denied');

    const spoofedWsTool = await agentToolRegistry.execute({
      db,
      name: 'searchCustomers',
      args: { query: 'test', workspaceId: 'ws-victim-tenant' },
      actor: { type: 'agent', id: 'rogue-agent', role: 'owner' },
      workspaceId: 'default',
    });
    assert.equal(spoofedWsTool.ok, false);
    assert.equal(spoofedWsTool.status, 'denied');

    const worker = new EventWorker(db, { aiClientProvider: () => null });
    await assert.rejects(() => worker.runScheduledScan('   '), /workspaceId|tenant/i);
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
    );
  } finally {
    db.close();
  }
});

test('P12.3.1-Stage4b: /api/worker/push & cross-tenant API attacks MUST fail closed and write immutable audit denials', async () => {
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
  const ownerA = db.claimFirstOwner({
    email: 'owner-a@push.test',
    name: 'Owner A',
    password: 'StrongPassword!A1',
    workspaceId: 'ws-push-a',
  });

  const { app, worker } = createApp({ db });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Missing workspaceId in signed push payload -> 400
    const noWsBody = JSON.stringify({ eventId: event.id });
    const noWsRes = await fetch(`${baseUrl}/api/worker/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-push-signature': signWorkerPushPayload(noWsBody, 'p12-3-worker-secret'),
      },
      body: noWsBody,
    });
    assert.equal(noWsRes.status, 400);

    // 2. Cross-tenant workspaceId mismatch -> 404 + immutable audit denial recorded in ws-push-b
    const crossWsBody = JSON.stringify({ eventId: event.id, workspaceId: 'ws-push-b' });
    const crossWsRes = await fetch(`${baseUrl}/api/worker/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-push-signature': signWorkerPushPayload(crossWsBody, 'p12-3-worker-secret'),
      },
      body: crossWsBody,
    });
    assert.equal(crossWsRes.status, 404);
    const auditB = db.listAudit('ws-push-b', 10);
    assert.ok(
      auditB.some((a) => a.status === 'denied' && a.operation === 'worker_push_lookup'),
      'Cross-tenant worker push denial must be recorded in immutable audit',
    );

    // 3. Authenticated spoof attempt via header / query / body must be rejected (403)
    const spoofHeaderRes = await fetch(`${baseUrl}/api/workspace`, {
      headers: {
        Authorization: `Bearer ${ownerA.token}`,
        'x-workspace-id': 'ws-push-b',
      },
    });
    assert.equal(spoofHeaderRes.status, 403);

    const spoofToolRes = await fetch(`${baseUrl}/api/tools/execute`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'searchCustomers',
        args: { query: 'test', workspaceId: 'ws-push-b' },
      }),
    });
    assert.equal(spoofToolRes.status, 403);

    // 4. Matching workspaceId -> 200 completed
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
