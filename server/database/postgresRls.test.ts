import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import {
  PostgresCompanyStorage,
  type PgClientLike,
  type PgPoolLike,
  type PgQueryResult,
} from './postgresStorage.ts';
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

const SYSTEM_TABLES = ['webhook_quarantine', 'schema_migrations'] as const;

test('P12.3: Static SQL Audit — Strict Fail-Closed RLS on ALL 14 tenant + 2 system tables, ZERO IS NULL OR bypasses, pinned SECURITY DEFINER functions', () => {
  const schemaPath = path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql');
  assert.ok(fs.existsSync(schemaPath), 'postgresSchema.sql must exist');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  // 1. ZERO fail-open "IS NULL OR" clauses
  assert.equal(
    /IS\s+NULL\s+OR/i.test(schemaSql),
    false,
    'postgresSchema.sql MUST NOT contain any fail-open IS NULL OR RLS predicate',
  );

  // 2. All 14 tenant tables have ENABLE + FORCE + strict USING/WITH CHECK policy
  for (const tbl of TENANT_TABLES) {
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
    assert.match(
      schemaSql,
      new RegExp(`CREATE\\s+POLICY\\s+p_${tbl}_tenant_isolation\\s+ON\\s+${tbl}`, 'i'),
      `Table ${tbl} must define tenant isolation policy`,
    );
  }

  // 3. System tables also enforce ENABLE + FORCE RLS
  for (const tbl of SYSTEM_TABLES) {
    assert.match(
      schemaSql,
      new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i'),
      `System table ${tbl} must ENABLE ROW LEVEL SECURITY`,
    );
    assert.match(
      schemaSql,
      new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+FORCE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i'),
      `System table ${tbl} must FORCE ROW LEVEL SECURITY`,
    );
  }

  // 4. Fail-closed NULLIF(current_setting(...), '') + WITH CHECK + least-privilege runtime role grants
  assert.ok(
    schemaSql.includes("NULLIF(current_setting('app.current_workspace_id', true), '')"),
    'Policies must use NULLIF(current_setting(\'app.current_workspace_id\', true), \'\')',
  );
  assert.ok(
    schemaSql.includes("current_setting('app.system_scope', true) = 'webhook_quarantine'"),
    'webhook_quarantine must require explicit app.system_scope = webhook_quarantine',
  );
  assert.ok(schemaSql.includes('WITH CHECK'), 'Policies must enforce WITH CHECK');
  assert.match(schemaSql, /bos_app_runtime/i, 'Schema must grant minimal privileges to bos_app_runtime');

  // 5. All SECURITY DEFINER functions (ignoring SQL comments) must pin search_path = public, pg_temp
  const sqlWithoutComments = schemaSql.replace(/--.*$/gm, '');
  const definerMatches = sqlWithoutComments.match(/SECURITY\s+DEFINER[\s\S]{0,80}/gi) ?? [];
  assert.ok(definerMatches.length >= 10, 'Expected narrow SECURITY DEFINER system lookup functions');
  for (const block of definerMatches) {
    assert.match(
      block,
      /SET\s+search_path\s*=\s*public,\s*pg_temp/i,
      `Every SECURITY DEFINER function must pin SET search_path = public, pg_temp (offending: ${block})`,
    );
  }
});

test('P12.3: PostgresCompanyStorage.withTenantTx sets transaction-local workspace context, rejects blank IDs, and rolls back safely', async () => {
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

  await assert.rejects(() => storage.withTenantTx('', async () => 'fail'), /workspaceId/i);
  await assert.rejects(() => storage.withTenantTx('   ', async () => 'fail'), /workspaceId/i);

  const result = await storage.withTenantTx('ws-tenant-alpha', async (client) => {
    await client.query('SELECT * FROM backups');
    return 'ok-tenant';
  });

  assert.equal(result, 'ok-tenant');
  assert.equal(clientReleased, true, 'Client must be released back to the pool');
  assert.equal(executedQueries[0].sql, 'BEGIN');
  assert.equal(executedQueries[1].sql, "SELECT set_config('app.current_workspace_id', $1, true)");
  assert.deepEqual(executedQueries[1].params, ['ws-tenant-alpha']);
  assert.equal(executedQueries[2].sql, 'SELECT * FROM backups');
  assert.equal(executedQueries[3].sql, 'COMMIT');

  // Verify ROLLBACK on error
  clientReleased = false;
  await assert.rejects(
    () =>
      storage.withTenantTx('ws-tenant-alpha', async (client) => {
        await client.query('SELECT * FROM backups');
        throw new Error('Simulated failure');
      }),
    /Simulated failure/,
  );
  assert.equal(clientReleased, true);
  assert.equal(executedQueries[executedQueries.length - 1].sql, 'ROLLBACK');
});

test('P12.3: Real PostgreSQL 15+ Fail-Closed RLS & Non-Superuser Runtime Role Integration Suite', async () => {
  const requireLive = process.env.REQUIRE_LIVE_POSTGRES === 'true';
  const pgConfig = buildCloudSqlPoolConfig();

  if (!pgConfig) {
    const msg =
      '[POSTGRES_RLS] PostgreSQL env not configured in this environment. Status: NOT INTEGRATION-TESTED ON LIVE POSTGRES (PostgreSQL 15+ instance required).';
    console.log(msg);
    if (requireLive) {
      assert.fail(msg);
    }
    assert.ok(true);
    return;
  }

  // Optional separate migration/owner connection for applying schema + role bootstrap in CI/Docker
  const migrationUrl = process.env.PG_MIGRATION_URL?.trim();
  let migrationPool: Pool | null = null;
  let runtimePool: Pool | null = null;

  try {
    if (migrationUrl) {
      migrationPool = new Pool({ connectionString: migrationUrl, connectionTimeoutMillis: 3000 });
      await migrationPool.query('SELECT 1');
      const rolesSql = fs.readFileSync(
        path.resolve(process.cwd(), 'server', 'database', 'postgresRoles.sql'),
        'utf8',
      );
      const schemaSql = fs.readFileSync(
        path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql'),
        'utf8',
      );
      await migrationPool.query(rolesSql);
      await migrationPool.query(schemaSql);
    }

    // Use max: 1 to PROVE connection pool reuse safety (same physical connection reused across Tenant A -> unset -> rollback -> Tenant B!)
    runtimePool = new Pool({ ...pgConfig, max: 1, connectionTimeoutMillis: 3000 });
    await runtimePool.query('SELECT 1');
  } catch (err) {
    const msg = `[POSTGRES_RLS] PostgreSQL instance unreachable (${(err as Error).message}). Status: NOT INTEGRATION-TESTED ON LIVE POSTGRES.`;
    console.log(msg);
    if (migrationPool) await migrationPool.end().catch(() => {});
    if (runtimePool) await runtimePool.end().catch(() => {});
    if (requireLive) {
      assert.fail(msg);
    }
    assert.ok(true);
    return;
  }

  try {
    const livePool = runtimePool!;
    const storage = new PostgresCompanyStorage({
      pool: livePool as unknown as PgPoolLike,
      autoApplySchema: false,
    });

    // 1. RUNTIME DB ROLE SECURITY PROOF
    const roleSec = await storage.verifyRuntimeRoleSecurity();
    assert.equal(roleSec.isSuperuser, false, `Runtime role "${roleSec.roleName}" MUST NOT be SUPERUSER`);
    assert.equal(roleSec.hasBypassRls, false, `Runtime role "${roleSec.roleName}" MUST NOT have BYPASSRLS`);
    assert.equal(roleSec.ownsProtectedTables, false, `Runtime role "${roleSec.roleName}" MUST NOT own protected tables`);
    assert.equal(roleSec.enforced, true, 'RLS enforcement check must pass for runtime role');

    // Runtime role MUST NOT be able to disable RLS
    await assert.rejects(
      () => livePool.query('ALTER TABLE backups DISABLE ROW LEVEL SECURITY'),
      /must be owner of table|permission denied/i,
      'Runtime role must NOT be able to disable RLS',
    );

    // 2. SEED TWO ISOLATED TENANTS VIA PostgresCompanyStorage (ALL via withTenantTx!)
    const wsA = `ws-rls-a-${Date.now()}`;
    const wsB = `ws-rls-b-${Date.now()}`;
    await storage.ensureWorkspace(wsA, 'Компания Альфа', true);
    await storage.ensureWorkspace(wsB, 'Компания Бета', true);

    const bkpA = await storage.createBackup('alpha-backup', wsA);
    const bkpB = await storage.createBackup('beta-backup', wsB);
    const memA = await storage.createMemory({
      workspaceId: wsA,
      kind: 'knowledge',
      category: 'finance',
      title: 'Alpha Secret',
      content: 'Confidential Alpha Pricing',
      verification: 'confirmed',
      source: 'test',
    });
    const memB = await storage.createMemory({
      workspaceId: wsB,
      kind: 'knowledge',
      category: 'finance',
      title: 'Beta Secret',
      content: 'Confidential Beta Pricing',
      verification: 'confirmed',
      source: 'test',
    });
    await storage.appendAudit({
      workspaceId: wsA,
      actorType: 'user',
      actorId: 'a@alpha.test',
      initiatingEvent: 'rls_test',
      targetModule: 'company',
      targetEntityId: null,
      operation: 'test_op',
      permissionLevel: 'read',
      permissionDecision: 'auto',
      approvalId: null,
      payloadHash: null,
      status: 'ok',
      resultSummary: 'Alpha audit entry',
      errorMessage: null,
    });

    // 3. FAIL-CLOSED PROOF: NO CONTEXT / EMPTY CONTEXT / NON-EXISTENT CONTEXT
    for (const ctxMode of ['unset', 'empty', 'nonexistent'] as const) {
      const client = await livePool.connect();
      try {
        await client.query('BEGIN');
        if (ctxMode === 'empty') {
          await client.query("SELECT set_config('app.current_workspace_id', '', true)");
        } else if (ctxMode === 'nonexistent') {
          await client.query("SELECT set_config('app.current_workspace_id', 'ws-does-not-exist-999', true)");
        }

        for (const tbl of TENANT_TABLES) {
          const sel = await client.query(`SELECT * FROM ${tbl}`);
          assert.equal(
            sel.rows.length,
            0,
            `FAIL-CLOSED VIOLATION (${ctxMode}): SELECT FROM ${tbl} returned ${sel.rows.length} rows instead of 0!`,
          );
        }

        // INSERT without matching tenant context MUST fail with RLS violation
        await assert.rejects(
          () =>
            client.query(
              `INSERT INTO backups (id, workspace_id, version, reason, state_json) VALUES ('bkp-fail-${ctxMode}', $1, 1, 'unscoped', '{}'::jsonb)`,
              [wsA],
            ),
          /row-level security policy/i,
          `INSERT into backups must fail with RLS error when context is ${ctxMode}`,
        );

        await client.query('ROLLBACK');
      } finally {
        client.release();
      }
    }

    // System table webhook_quarantine MUST also fail closed without app.system_scope = 'webhook_quarantine'
    await storage.quarantineWebhookMessage({
      channel: 'whatsapp',
      externalMessageId: `q-${Date.now()}`,
      senderExternalId: '79009998877',
      reason: 'unbound_external_sender',
      payload: { test: true },
    });
    const noScopeQ = await livePool.query('SELECT * FROM webhook_quarantine');
    assert.equal(noScopeQ.rows.length, 0, 'webhook_quarantine must return 0 rows without system scope');
    await assert.rejects(
      () =>
        livePool.query(
          "INSERT INTO webhook_quarantine (id, channel, external_message_id, sender_external_id, reason, payload_json) VALUES ('wq-fail', 'whatsapp', 'm1', 's1', 'r', '{}'::jsonb)",
        ),
      /row-level security policy/i,
    );
    const scopedQ = await storage.listWebhookQuarantine(10);
    assert.ok(scopedQ.length >= 1, 'listWebhookQuarantine via withSystemTx must succeed');

    // 4. TENANT A vs TENANT B ISOLATION (SELECT / INSERT / UPDATE / DELETE)
    await storage.withTenantTx(wsA, async (client) => {
      const backups = await client.query<{ id: string }>('SELECT id FROM backups');
      assert.deepEqual(backups.rows.map((r) => r.id), [bkpA.id], 'Tenant A must only see Tenant A backups');

      const mems = await client.query<{ id: string }>('SELECT id FROM company_memory');
      assert.deepEqual(mems.rows.map((r) => r.id), [memA.id], 'Tenant A must only see Tenant A memory');

      // Cross-tenant INSERT must fail
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO backups (id, workspace_id, version, reason, state_json) VALUES ('bkp-cross-ins', $1, 1, 'hack', '{}'::jsonb)`,
            [wsB],
          ),
        /row-level security policy/i,
      );
    });

    // Cross-tenant UPDATE and DELETE from Tenant A against Tenant B rows must affect 0 rows
    await storage.withTenantTx(wsA, async (client) => {
      const upd = await client.query("UPDATE company_memory SET title = 'HACKED' WHERE id = $1", [memB.id]);
      assert.equal(Number(upd.rowCount ?? 0), 0, 'Tenant A UPDATE on Tenant B row must affect 0 rows');

      const del = await client.query('DELETE FROM backups WHERE id = $1', [bkpB.id]);
      assert.equal(Number(del.rowCount ?? 0), 0, 'Tenant A DELETE on Tenant B row must affect 0 rows');
    });

    // Verify Tenant B data remained completely intact
    const bMems = await storage.listMemory({ workspaceId: wsB });
    assert.equal(bMems.find((m) => m.id === memB.id)?.title, 'Beta Secret');
    const bBackups = await storage.listBackups(wsB);
    assert.ok(bBackups.some((b) => b.id === bkpB.id));

    // 5. CONNECTION POOL REUSE & ROLLBACK SAFETY (pool.max = 1 guarantees identical physical connection)
    await assert.rejects(
      () =>
        storage.withTenantTx(wsA, async (client) => {
          const check = await client.query<{ id: string }>('SELECT id FROM backups');
          assert.equal(check.rows.length, 1);
          throw new Error('force_rollback_on_pool_conn');
        }),
      /force_rollback_on_pool_conn/,
    );

    // Immediately reuse the SAME single pooled connection without tenant context -> MUST see 0 rows & empty setting
    const afterRollbackSetting = await livePool.query<{ val: string | null }>(
      "SELECT NULLIF(current_setting('app.current_workspace_id', true), '') AS val",
    );
    assert.equal(afterRollbackSetting.rows[0]?.val ?? null, null, 'Tenant context MUST NOT leak after rollback');
    const afterRollbackRows = await livePool.query('SELECT * FROM backups');
    assert.equal(afterRollbackRows.rows.length, 0, 'Reused connection without tenant context must see 0 rows');

    // Immediately run Tenant B on SAME connection -> sees ONLY Tenant B
    const bAfterRollback = await storage.listBackups(wsB);
    assert.deepEqual(bAfterRollback.map((b) => b.id), [bkpB.id]);

    // 6. IMMUTABLE AUDIT APPEND-ONLY CHECK (runtime role has no UPDATE/DELETE privilege + trigger)
    await storage.withTenantTx(wsA, async (client) => {
      await assert.rejects(
        () => client.query("UPDATE immutable_audit SET result_summary = 'tampered'"),
        /permission denied|append-only/i,
      );
      await assert.rejects(
        () => client.query('DELETE FROM immutable_audit'),
        /permission denied|append-only/i,
      );
    });

    // 7. QUEUE CLAIM / COMPLETE / AUTH FLOW OVER REAL POSTGRES AS NON-SUPERUSER RUNTIME ROLE
    const enq = await storage.enqueueEvent({
      workspaceId: wsA,
      type: 'new_message',
      severity: 'info',
      title: 'PG Live RLS Event',
      description: 'Testing queue over strict RLS',
      moduleId: 'clients',
    });
    const claimed = await storage.claimNextPendingEvent(new Date().toISOString(), 'ci-worker', 60_000);
    assert.ok(claimed, 'claimNextPendingEvent must succeed via sys_peek + withTenantTx');
    await storage.completeEvent(claimed.id, claimed.workspaceId);
    const doneEvt = await storage.getEventById(enq.event.id, wsA);
    assert.equal(doneEvt?.status, 'completed');

    // Health check passes with enforced=true
    const health = await storage.checkHealth();
    assert.equal(health.ok, true);
    assert.equal(health.rlsSecurity?.enforced, true);
    console.log('[POSTGRES_RLS] LIVE POSTGRESQL 15+ FAIL-CLOSED RLS SUITE PASSED AS NON-SUPERUSER ROLE:', roleSec.roleName);
  } finally {
    if (runtimePool) await runtimePool.end().catch(() => {});
    if (migrationPool) await migrationPool.end().catch(() => {});
  }
});
