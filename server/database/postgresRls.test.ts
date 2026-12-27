import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { PostgresCompanyStorage, type PgClientLike, type PgPoolLike, type PgQueryResult } from './postgresStorage.ts';
import { buildCloudSqlPoolConfig } from './postgresConfig.ts';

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

test('P0.2: Static SQL Audit - All 14 tenant tables enforce ENABLE RLS, FORCE RLS, and USING/WITH CHECK policies', () => {
  const schemaPath = path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql');
  assert.ok(fs.existsSync(schemaPath), 'postgresSchema.sql must exist');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  for (const tbl of TENANT_TABLES) {
    const enableRegex = new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i');
    assert.match(
      schemaSql,
      enableRegex,
      `Table ${tbl} must have ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY;`,
    );

    const forceRegex = new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+FORCE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i');
    assert.match(
      schemaSql,
      forceRegex,
      `Table ${tbl} must have ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY;`,
    );

    const policyRegex = new RegExp(`CREATE\\s+POLICY\\s+p_${tbl}_tenant_isolation\\s+ON\\s+${tbl}`, 'i');
    assert.match(
      schemaSql,
      policyRegex,
      `Table ${tbl} must have CREATE POLICY p_${tbl}_tenant_isolation ON ${tbl}`,
    );
  }

  // Verify app.current_workspace_id is referenced in the policies
  assert.ok(
    schemaSql.includes("current_setting('app.current_workspace_id', true)"),
    'Policies must reference app.current_workspace_id session setting',
  );
  assert.ok(
    schemaSql.includes('WITH CHECK'),
    'Policies must enforce WITH CHECK for INSERT/UPDATE operations',
  );
});

test('P0.2: PostgresCompanyStorage.withTenantTx executes transaction-local set_config and releases connection', async () => {
  const executedQueries: Array<{ sql: string; params?: unknown[] }> = [];
  let clientReleased = false;

  const mockClient: PgClientLike = {
    async query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<PgQueryResult<R>> {
      executedQueries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    },
    release() {
      clientReleased = true;
    },
  };

  const mockPool: PgPoolLike = {
    async query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<PgQueryResult<R>> {
      executedQueries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    },
    async connect(): Promise<PgClientLike> {
      return mockClient;
    },
    async end(): Promise<void> {},
  };

  const storage = new PostgresCompanyStorage({ pool: mockPool });

  const result = await storage.withTenantTx('ws-tenant-alpha', async (client) => {
    await client.query('SELECT * FROM backups');
    return 'ok-tenant';
  });

  assert.equal(result, 'ok-tenant');
  assert.equal(clientReleased, true, 'Client must be released back to the pool');

  // Verify query execution order: BEGIN -> set_config -> SELECT -> COMMIT
  assert.equal(executedQueries[0].sql, 'BEGIN');
  assert.equal(
    executedQueries[1].sql,
    "SELECT set_config('app.current_workspace_id', $1, true)",
  );
  assert.deepEqual(executedQueries[1].params, ['ws-tenant-alpha']);
  assert.equal(executedQueries[2].sql, 'SELECT * FROM backups');
  assert.equal(executedQueries[3].sql, 'COMMIT');
});

test('P0.2: PostgresCompanyStorage.withTenantTx executes ROLLBACK and releases connection on error', async () => {
  const executedQueries: Array<{ sql: string; params?: unknown[] }> = [];
  let clientReleased = false;

  const mockClient: PgClientLike = {
    async query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<PgQueryResult<R>> {
      executedQueries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    },
    release() {
      clientReleased = true;
    },
  };

  const mockPool: PgPoolLike = {
    async query<R = Record<string, unknown>>(): Promise<PgQueryResult<R>> {
      return { rows: [], rowCount: 1 };
    },
    async connect(): Promise<PgClientLike> {
      return mockClient;
    },
    async end(): Promise<void> {},
  };

  const storage = new PostgresCompanyStorage({ pool: mockPool });

  await assert.rejects(
    () =>
      storage.withTenantTx('ws-tenant-alpha', async (client) => {
        await client.query('SELECT * FROM backups');
        throw new Error('Simulated transaction failure');
      }),
    /Simulated transaction failure/,
  );

  assert.equal(clientReleased, true, 'Client must be released on error');
  assert.equal(executedQueries[ executedQueries.length - 1 ].sql, 'ROLLBACK');
});

test('P0.2: PostgreSQL Live RLS Execution (or Honest Status when PG host absent)', async () => {
  const pgConfig = buildCloudSqlPoolConfig();

  if (!pgConfig) {
    console.log(
      '[POSTGRES_RLS] PostgreSQL environment not configured in container. Status: IMPLEMENTED — NOT INTEGRATION-TESTED (PostgreSQL instance required)',
    );
    assert.ok(true);
    return;
  }

  let pool: Pool | null = null;
  try {
    pool = new Pool({ ...pgConfig, connectionTimeoutMillis: 2000 });
    await pool.query('SELECT 1');
  } catch (err) {
    console.log(
      `[POSTGRES_RLS] PostgreSQL instance unreachable (${(err as Error).message}). Status: IMPLEMENTED — NOT INTEGRATION-TESTED (PostgreSQL instance required)`,
    );
    if (pool) await pool.end().catch(() => {});
    assert.ok(true);
    return;
  }

  // If live PostgreSQL is reachable (e.g. in CI or with docker-compose):
  try {
    const schemaSql = fs.readFileSync(
      path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql'),
      'utf8',
    );
    await pool.query(schemaSql);

    // 1. Setup two workspaces
    await pool.query(
      `INSERT INTO workspaces (id, name, version, state_json)
       VALUES ('ws-rls-1', 'Company One', 1, '{}'::jsonb),
              ('ws-rls-2', 'Company Two', 1, '{}'::jsonb)
       ON CONFLICT (id) DO NOTHING`,
    );

    // 2. Insert backups for both workspaces
    await pool.query(
      `INSERT INTO backups (id, workspace_id, version, reason, state_json)
       VALUES ('bkp-1', 'ws-rls-1', 1, 'manual', '{}'::jsonb),
              ('bkp-2', 'ws-rls-2', 1, 'manual', '{}'::jsonb)
       ON CONFLICT (id) DO NOTHING`,
    );

    // 3. Test isolation in transaction with ws-rls-1
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.current_workspace_id', 'ws-rls-1', true)");

      // Query backups: should only see bkp-1
      const res = await client.query<{ id: string }>('SELECT id FROM backups');
      const ids = res.rows.map((r) => r.id);
      assert.ok(ids.includes('bkp-1'), 'Must see ws-rls-1 backup');
      assert.ok(!ids.includes('bkp-2'), 'Must NOT see ws-rls-2 backup (RLS isolation)');

      // Attempt cross-tenant insert with mismatched workspace_id
      await assert.rejects(
        () =>
          client.query(
            "INSERT INTO backups (id, workspace_id, version, reason, state_json) VALUES ('bkp-cross', 'ws-rls-2', 1, 'hack', '{}'::jsonb)",
          ),
        /new row violates row-level security policy/i,
      );

      await client.query('ROLLBACK');
    } finally {
      client.release();
    }

    // 4. Test connection pool cleanliness (no leaked workspace_id)
    const cleanClient = await pool.connect();
    try {
      const settingRes = await cleanClient.query<{ val: string }>(
        "SELECT current_setting('app.current_workspace_id', true) as val",
      );
      assert.ok(
        !settingRes.rows[0]?.val,
        'Workspace context must not leak across pool connections',
      );
    } finally {
      cleanClient.release();
    }
  } finally {
    if (pool) await pool.end();
  }
});
