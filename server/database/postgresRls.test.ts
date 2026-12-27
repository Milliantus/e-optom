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
import {
  ALL_PROTECTED_TABLES,
  SECURITY_DEFINER_SYSTEM_FUNCTIONS,
  SYSTEM_PROTECTED_TABLES,
  TENANT_PROTECTED_TABLES,
} from './protectedTables.ts';

/**
 * Helper to extract every CREATE TABLE name from postgresSchema.sql.
 */
function extractCreatedTables(schemaSql: string): string[] {
  const withoutComments = schemaSql.replace(/--.*$/gm, '');
  const matches = [...withoutComments.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi)];
  return Array.from(new Set(matches.map((m) => m[1].toLowerCase()))).sort();
}

test('P12.3.1: Static SQL Audit — Complete 16-table parity, strict fail-closed RLS, password-free prod roles, guarded test bootstrap & pinned SECURITY DEFINER', () => {
  const schemaPath = path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql');
  const prodRolesPath = path.resolve(process.cwd(), 'server', 'database', 'postgresRoles.sql');
  const testRolesPath = path.resolve(process.cwd(), 'server', 'database', 'postgresRoles.test.sql');

  assert.ok(fs.existsSync(schemaPath), 'postgresSchema.sql must exist');
  assert.ok(fs.existsSync(prodRolesPath), 'postgresRoles.sql must exist');
  assert.ok(fs.existsSync(testRolesPath), 'postgresRoles.test.sql must exist');

  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const sqlWithoutComments = schemaSql.replace(/--.*$/gm, '');
  const prodRolesSql = fs.readFileSync(prodRolesPath, 'utf8');
  const testRolesSql = fs.readFileSync(testRolesPath, 'utf8');

  // 1. Exact parity between CREATE TABLE statements and centralized ALL_PROTECTED_TABLES
  const createdTables = extractCreatedTables(schemaSql);
  const expectedTables = [...ALL_PROTECTED_TABLES].sort();
  assert.deepEqual(
    createdTables,
    expectedTables,
    `Mismatch between postgresSchema.sql tables and ALL_PROTECTED_TABLES!`,
  );

  // 2. ZERO fail-open "IS NULL OR" clauses
  assert.equal(
    /IS\s+NULL\s+OR/i.test(sqlWithoutComments),
    false,
    'postgresSchema.sql MUST NOT contain any fail-open IS NULL OR RLS predicate',
  );

  // 3. ZERO `USING (true)` bypasses on ANY table (including schema_migrations!)
  assert.equal(
    /USING\s*\(\s*true\s*\)/i.test(sqlWithoutComments),
    false,
    'postgresSchema.sql MUST NOT contain any USING (true) policy predicate',
  );

  // 4. All 14 tenant tables have ENABLE + FORCE + strict tenant isolation policy
  for (const tbl of TENANT_PROTECTED_TABLES) {
    assert.match(
      sqlWithoutComments,
      new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i'),
      `Table ${tbl} must ENABLE ROW LEVEL SECURITY`,
    );
    assert.match(
      sqlWithoutComments,
      new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+FORCE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i'),
      `Table ${tbl} must FORCE ROW LEVEL SECURITY`,
    );
    assert.match(
      sqlWithoutComments,
      new RegExp(`CREATE\\s+POLICY\\s+p_${tbl}_tenant_isolation\\s+ON\\s+${tbl}`, 'i'),
      `Table ${tbl} must define tenant isolation policy`,
    );
  }

  // 5. Both system tables enforce ENABLE + FORCE RLS + explicit app.system_scope
  for (const tbl of SYSTEM_PROTECTED_TABLES) {
    assert.match(
      sqlWithoutComments,
      new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i'),
      `System table ${tbl} must ENABLE ROW LEVEL SECURITY`,
    );
    assert.match(
      sqlWithoutComments,
      new RegExp(`ALTER\\s+TABLE\\s+${tbl}\\s+FORCE\\s+ROW\\s+LEVEL\\s+SECURITY;`, 'i'),
      `System table ${tbl} must FORCE ROW LEVEL SECURITY`,
    );
  }
  assert.ok(
    sqlWithoutComments.includes("current_setting('app.system_scope', true) = 'webhook_quarantine'"),
    'webhook_quarantine must require explicit app.system_scope = webhook_quarantine',
  );
  assert.ok(
    sqlWithoutComments.includes("current_setting('app.system_scope', true) = 'schema_migrations'"),
    'schema_migrations must require explicit app.system_scope = schema_migrations',
  );

  // 6. Production postgresRoles.sql MUST contain ZERO passwords and default to NOLOGIN
  const prodRolesNoComments = prodRolesSql.replace(/--.*$/gm, '');
  assert.equal(
    /PASSWORD\s+'/i.test(prodRolesNoComments),
    false,
    'Production postgresRoles.sql MUST NOT hardcode any PASSWORD literal!',
  );
  assert.equal(
    prodRolesNoComments.includes('bos_runtime_test_password'),
    false,
    'Production postgresRoles.sql MUST NOT reference bos_runtime_test_password!',
  );
  assert.match(prodRolesNoComments, /\bNOLOGIN\b/i, 'Production role bootstrap must default to NOLOGIN');
  assert.match(prodRolesNoComments, /\bNOSUPERUSER\b/i);
  assert.match(prodRolesNoComments, /\bNOBYPASSRLS\b/i);

  // 7. Disposable test role bootstrap MUST guard against non-*_test databases
  assert.match(
    testRolesSql,
    /current_database\(\)\s*!~\s*'_test\$'/,
    'postgresRoles.test.sql MUST refuse execution outside *_test databases',
  );

  // 8. All SECURITY DEFINER functions pinned to search_path = public, pg_temp & revoked from PUBLIC
  for (const fnName of SECURITY_DEFINER_SYSTEM_FUNCTIONS) {
    assert.match(
      sqlWithoutComments,
      new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+${fnName}\\b`, 'i'),
      `Missing SECURITY DEFINER function ${fnName}`,
    );
    assert.match(
      sqlWithoutComments,
      new RegExp(`REVOKE\\s+ALL\\s+ON\\s+FUNCTION\\s+${fnName}\\([^)]*\\)\\s+FROM\\s+PUBLIC;`, 'i'),
      `Function ${fnName} must REVOKE ALL FROM PUBLIC`,
    );
  }
  const definerMatches = sqlWithoutComments.match(/SECURITY\s+DEFINER[\s\S]{0,80}/gi) ?? [];
  assert.equal(
    definerMatches.length,
    SECURITY_DEFINER_SYSTEM_FUNCTIONS.length,
    'Count of SECURITY DEFINER functions must match centralized SECURITY_DEFINER_SYSTEM_FUNCTIONS',
  );
  for (const block of definerMatches) {
    assert.match(
      block,
      /SET\s+search_path\s*=\s*public,\s*pg_temp/i,
      `Every SECURITY DEFINER function must pin SET search_path = public, pg_temp (offending: ${block})`,
    );
  }
  assert.match(
    sqlWithoutComments,
    /FUNCTION\s+prevent_immutable_audit_mutation\(\)[\s\S]*?SET\s+search_path\s*=\s*public,\s*pg_temp/i,
    'prevent_immutable_audit_mutation must pin search_path = public, pg_temp',
  );
  assert.match(
    sqlWithoutComments,
    /CREATE\s+TRIGGER\s+trg_immutable_audit_no_truncate[\s\S]*?BEFORE\s+TRUNCATE\s+ON\s+immutable_audit/i,
    'immutable_audit must enforce a BEFORE TRUNCATE statement-level trigger',
  );
  assert.match(
    sqlWithoutComments,
    /\(\s*7\s*,\s*'p12_4_immutable_audit_truncate_guard_v7'\s*\)/i,
    'schema_migrations must record v7 p12_4_immutable_audit_truncate_guard_v7',
  );
});

test('P12.3.1: PostgresCompanyStorage.withTenantTx sets transaction-local workspace context, rejects blank IDs, and rolls back safely', async () => {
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

test('P12.3.1: Real PostgreSQL 15+ Fail-Closed RLS, Full 16-Table Isolation, Pool Safety & SECURITY DEFINER Suite', async () => {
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

  // Optional separate migration/owner bootstrap (used by docker-compose local runs; CI runs bootstrap explicitly before this step)
  const migrationUrl = process.env.PG_MIGRATION_URL?.trim();
  let migrationPool: Pool | null = null;
  let runtimePool: Pool | null = null;

  try {
    if (migrationUrl) {
      migrationPool = new Pool({ connectionString: migrationUrl, connectionTimeoutMillis: 5000 });
      await migrationPool.query('SELECT 1');
      await migrationPool.query(
        fs.readFileSync(path.resolve(process.cwd(), 'server', 'database', 'postgresRoles.sql'), 'utf8'),
      );
      await migrationPool.query(
        fs.readFileSync(path.resolve(process.cwd(), 'server', 'database', 'postgresRoles.test.sql'), 'utf8'),
      );
      await migrationPool.query(
        fs.readFileSync(path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql'), 'utf8'),
      );
    }

    // max: 1 guarantees EVERY consecutive operation reuses the SAME physical PostgreSQL backend connection
    runtimePool = new Pool({ ...pgConfig, max: 1, connectionTimeoutMillis: 5000 });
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

    // Ensure baseline default workspace exists for health checks
    const defaultExists = await storage.workspaceExists('default-company');
    if (!defaultExists) {
      await storage.ensureWorkspace('default-company', 'Основная компания', true);
    }

    // =========================================================================
    // 1. COMPLETE RUNTIME ROLE SECURITY PROOF (ALL 16 PROTECTED TABLES)
    // =========================================================================
    const roleSec = await storage.verifyRuntimeRoleSecurity();
    assert.equal(roleSec.verified, true, 'Role security verification must succeed');
    assert.equal(roleSec.isSuperuser, false, `Runtime role "${roleSec.roleName}" MUST NOT be SUPERUSER`);
    assert.equal(roleSec.hasBypassRls, false, `Runtime role "${roleSec.roleName}" MUST NOT have BYPASSRLS`);
    assert.equal(roleSec.ownsProtectedTables, false, `Runtime role "${roleSec.roleName}" MUST NOT own ANY protected table`);
    assert.deepEqual(roleSec.ownedProtectedTables, []);
    assert.equal(roleSec.checkedTablesCount, ALL_PROTECTED_TABLES.length);
    assert.equal(roleSec.inheritsPrivilegedRole, false, 'Runtime role MUST NOT inherit privileged/owner roles');
    assert.deepEqual(roleSec.privilegedMemberships, []);
    assert.deepEqual(roleSec.unprotectedTables, [], 'ALL 16 tables must have ENABLE + FORCE RLS');
    assert.equal(roleSec.enforced, true, 'Full RLS enforcement check must pass');

    // Runtime role cannot tamper with RLS, policies, schema, functions, or roles
    await assert.rejects(
      () => livePool.query('ALTER TABLE backups DISABLE ROW LEVEL SECURITY'),
      /must be owner of table|permission denied/i,
    );
    await assert.rejects(
      () => livePool.query('DROP POLICY p_backups_tenant_isolation ON backups'),
      /must be owner of table|permission denied/i,
    );
    await assert.rejects(
      () => livePool.query('CREATE TABLE rogue_runtime_table (id TEXT)'),
      /permission denied/i,
    );
    await assert.rejects(
      () =>
        livePool.query(
          "CREATE FUNCTION rogue_definer() RETURNS INT LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'",
        ),
      /permission denied/i,
    );
    await assert.rejects(
      () => livePool.query('SET ROLE bos_migrator'),
      /permission denied/i,
    );

    // =========================================================================
    // 2. SEED REAL ROWS FOR TENANT A AND TENANT B IN ALL 14 TENANT TABLES
    // =========================================================================
    const runTag = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
    const wsA = `ws-rls-a-${runTag}`;
    const wsB = `ws-rls-b-${runTag}`;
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

    const evtA = await storage.enqueueEvent({
      workspaceId: wsA,
      idempotencyKey: `evt-key-a-${runTag}`,
      type: 'new_message',
      severity: 'info',
      title: 'Alpha Event',
      description: 'Alpha Event Desc',
      moduleId: 'clients',
    });
    const evtB = await storage.enqueueEvent({
      workspaceId: wsB,
      idempotencyKey: `evt-key-b-${runTag}`,
      type: 'new_message',
      severity: 'info',
      title: 'Beta Event',
      description: 'Beta Event Desc',
      moduleId: 'clients',
    });

    const wfA = await storage.recordWorkflowRun({
      workspaceId: wsA,
      eventId: evtA.event.id,
      ruleId: 'r-a',
      ruleName: 'Rule A',
      status: 'completed',
      steps: [],
      error: null,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    });
    const wfB = await storage.recordWorkflowRun({
      workspaceId: wsB,
      eventId: evtB.event.id,
      ruleId: 'r-b',
      ruleName: 'Rule B',
      status: 'completed',
      steps: [],
      error: null,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    });

    const aprA = await storage.createApproval({
      workspaceId: wsA,
      source: 'chat',
      trigger: 't-a',
      actionType: 'create_task',
      permissionLevel: 'write',
      title: 'Alpha Approval',
      description: 'd-a',
      reasoning: 'r-a',
      moduleId: 'tasks',
      payload: { a: 1 },
    });
    const aprB = await storage.createApproval({
      workspaceId: wsB,
      source: 'chat',
      trigger: 't-b',
      actionType: 'create_task',
      permissionLevel: 'write',
      title: 'Beta Approval',
      description: 'd-b',
      reasoning: 'r-b',
      moduleId: 'tasks',
      payload: { b: 2 },
    });

    const audA = await storage.appendAudit({
      workspaceId: wsA,
      actorType: 'user',
      actorId: `a-${runTag}@alpha.test`,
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
    const audB = await storage.appendAudit({
      workspaceId: wsB,
      actorType: 'user',
      actorId: `b-${runTag}@beta.test`,
      initiatingEvent: 'rls_test',
      targetModule: 'company',
      targetEntityId: null,
      operation: 'test_op',
      permissionLevel: 'read',
      permissionDecision: 'auto',
      approvalId: null,
      payloadHash: null,
      status: 'ok',
      resultSummary: 'Beta audit entry',
      errorMessage: null,
    });

    const idemKeyA = `idem-a-${runTag}`;
    const idemKeyB = `idem-b-${runTag}`;
    await storage.storeIdempotencyResult(idemKeyA, wsA, { tenant: 'A' });
    await storage.storeIdempotencyResult(idemKeyB, wsB, { tenant: 'B' });

    const whExtA = `wh-a-${runTag}`;
    const whExtB = `wh-b-${runTag}`;
    assert.equal(await storage.registerWebhookMessage(whExtA, 'whatsapp', wsA), true);
    assert.equal(await storage.registerWebhookMessage(whExtB, 'whatsapp', wsB), true);

    const chExtA = `ch-a-${runTag}`;
    const chExtB = `ch-b-${runTag}`;
    await storage.bindChannelClient(wsA, 'telegram', chExtA, 'cli-a');
    await storage.bindChannelClient(wsB, 'telegram', chExtB, 'cli-b');

    const dlvA = await storage.recordMessageDelivery({
      workspaceId: wsA,
      channel: 'telegram',
      conversationId: 'conv-a',
      recipient: 'rec-a',
      status: 'sent',
      externalMessageId: `ext-dlv-a-${runTag}`,
      error: null,
    });
    const dlvB = await storage.recordMessageDelivery({
      workspaceId: wsB,
      channel: 'telegram',
      conversationId: 'conv-b',
      recipient: 'rec-b',
      status: 'sent',
      externalMessageId: `ext-dlv-b-${runTag}`,
      error: null,
    });

    const userA = await storage.createUser({
      email: `alpha-${runTag}@example.test`,
      name: 'Alpha User',
      password: 'AlphaStrongPassword!99',
      role: 'admin',
      workspaceId: wsA,
    });
    const userB = await storage.createUser({
      email: `beta-${runTag}@example.test`,
      name: 'Beta User',
      password: 'BetaStrongPassword!99',
      role: 'admin',
      workspaceId: wsB,
    });

    const invA = await storage.createInvitation({
      workspaceId: wsA,
      email: `inv-a-${runTag}@example.test`,
      role: 'employee',
      createdBy: userA.email,
    });
    const invB = await storage.createInvitation({
      workspaceId: wsB,
      email: `inv-b-${runTag}@example.test`,
      role: 'employee',
      createdBy: userB.email,
    });

    const sessTokenA = await storage.createSession(userA.id, wsA);
    const sessTokenB = await storage.createSession(userB.id, wsB);

    // Fetch exact session token_hash values for direct SQL isolation matrix
    const sessHashA = await storage.withTenantTx(wsA, async (c) => {
      const r = await c.query<{ token_hash: string }>(
        'SELECT token_hash FROM sessions WHERE user_id = $1 LIMIT 1',
        [userA.id],
      );
      return String(r.rows[0].token_hash);
    });
    const sessHashB = await storage.withTenantTx(wsB, async (c) => {
      const r = await c.query<{ token_hash: string }>(
        'SELECT token_hash FROM sessions WHERE user_id = $1 LIMIT 1',
        [userB.id],
      );
      return String(r.rows[0].token_hash);
    });

    // =========================================================================
    // 3. FAIL-CLOSED CONTEXT PROOF FOR ALL 14 TENANT TABLES
    //    (unset, empty, whitespace, nonexistent, forged system_scope)
    // =========================================================================
    const failClosedModes = [
      'unset',
      'empty',
      'whitespace',
      'nonexistent',
      'system_scope_quarantine',
      'system_scope_migrations',
    ] as const;

    for (const mode of failClosedModes) {
      const client = await livePool.connect();
      try {
        await client.query('BEGIN');
        if (mode === 'empty') {
          await client.query("SELECT set_config('app.current_workspace_id', '', true)");
        } else if (mode === 'whitespace') {
          await client.query("SELECT set_config('app.current_workspace_id', '   ', true)");
        } else if (mode === 'nonexistent') {
          await client.query("SELECT set_config('app.current_workspace_id', 'ws-nonexistent-999', true)");
        } else if (mode === 'system_scope_quarantine') {
          await client.query("SELECT set_config('app.system_scope', 'webhook_quarantine', true)");
        } else if (mode === 'system_scope_migrations') {
          await client.query("SELECT set_config('app.system_scope', 'schema_migrations', true)");
        }

        for (const tbl of TENANT_PROTECTED_TABLES) {
          const sel = await client.query(`SELECT * FROM ${tbl}`);
          assert.equal(
            sel.rows.length,
            0,
            `FAIL-CLOSED VIOLATION (${mode}): SELECT FROM ${tbl} returned ${sel.rows.length} rows instead of 0!`,
          );
        }

        // Unscoped direct INSERT into tenant table must fail with RLS error
        await assert.rejects(
          () =>
            client.query(
              `INSERT INTO backups (id, workspace_id, version, reason, state_json) VALUES ($1, $2, 1, 'unscoped', '{}'::jsonb)`,
              [`bkp-fail-${mode}-${runTag}`, wsA],
            ),
          /row-level security policy/i,
        );

        await client.query('ROLLBACK');
      } finally {
        client.release();
      }
    }

    // =========================================================================
    // 4. COMPLETE 14-TABLE TENANT A vs TENANT B CRUD ISOLATION MATRIX
    // =========================================================================
    interface TenantTableSpec {
      table: string;
      pkCol: string;
      idA: string;
      idB: string;
      crossSelectSql: string;
      crossInsertSql: string;
      crossInsertParams: unknown[];
      crossUpdateBSql: string;
      crossUpdateBParams: unknown[];
      crossMoveAToBSql?: string;
      crossMoveAToBParams?: unknown[];
      crossDeleteBSql: string;
      crossDeleteBParams: unknown[];
      appendOnly?: boolean;
    }

    const matrix: TenantTableSpec[] = [
      {
        table: 'workspaces',
        pkCol: 'id',
        idA: wsA,
        idB: wsB,
        crossSelectSql: 'SELECT id FROM workspaces WHERE id = $1',
        crossInsertSql: "INSERT INTO workspaces (id, name, version, state_json) VALUES ($1, 'Hack', 1, '{}'::jsonb)",
        crossInsertParams: [`ws-hack-${runTag}`],
        crossUpdateBSql: "UPDATE workspaces SET name = 'HACKED' WHERE id = $1",
        crossUpdateBParams: [wsB],
        crossMoveAToBSql: 'UPDATE workspaces SET id = $1 WHERE id = $2',
        crossMoveAToBParams: [`ws-moved-${runTag}`, wsA],
        crossDeleteBSql: 'DELETE FROM workspaces WHERE id = $1',
        crossDeleteBParams: [wsB],
      },
      {
        table: 'backups',
        pkCol: 'id',
        idA: bkpA.id,
        idB: bkpB.id,
        crossSelectSql: 'SELECT id FROM backups WHERE id = $1',
        crossInsertSql: "INSERT INTO backups (id, workspace_id, version, reason, state_json) VALUES ($1, $2, 1, 'h', '{}'::jsonb)",
        crossInsertParams: [`bkp-h-${runTag}`, wsB],
        crossUpdateBSql: "UPDATE backups SET reason = 'HACKED' WHERE id = $1",
        crossUpdateBParams: [bkpB.id],
        crossMoveAToBSql: 'UPDATE backups SET workspace_id = $1 WHERE id = $2',
        crossMoveAToBParams: [wsB, bkpA.id],
        crossDeleteBSql: 'DELETE FROM backups WHERE id = $1',
        crossDeleteBParams: [bkpB.id],
      },
      {
        table: 'company_memory',
        pkCol: 'id',
        idA: memA.id,
        idB: memB.id,
        crossSelectSql: 'SELECT id FROM company_memory WHERE id = $1',
        crossInsertSql:
          "INSERT INTO company_memory (id, workspace_id, kind, category, title, content, verification, source) VALUES ($1,$2,'knowledge','c','t','x','confirmed','s')",
        crossInsertParams: [`mem-h-${runTag}`, wsB],
        crossUpdateBSql: "UPDATE company_memory SET title = 'HACKED' WHERE id = $1",
        crossUpdateBParams: [memB.id],
        crossMoveAToBSql: 'UPDATE company_memory SET workspace_id = $1 WHERE id = $2',
        crossMoveAToBParams: [wsB, memA.id],
        crossDeleteBSql: 'DELETE FROM company_memory WHERE id = $1',
        crossDeleteBParams: [memB.id],
      },
      {
        table: 'events',
        pkCol: 'id',
        idA: evtA.event.id,
        idB: evtB.event.id,
        crossSelectSql: 'SELECT id FROM events WHERE id = $1',
        crossInsertSql:
          "INSERT INTO events (id, workspace_id, idempotency_key, type, severity, title, description, module_id) VALUES ($1,$2,$3,'new_message','info','h','h','clients')",
        crossInsertParams: [`evt-h-${runTag}`, wsB, `evt-hk-${runTag}`],
        crossUpdateBSql: "UPDATE events SET title = 'HACKED' WHERE id = $1",
        crossUpdateBParams: [evtB.event.id],
        crossMoveAToBSql: 'UPDATE events SET workspace_id = $1 WHERE id = $2',
        crossMoveAToBParams: [wsB, evtA.event.id],
        crossDeleteBSql: 'DELETE FROM events WHERE id = $1',
        crossDeleteBParams: [evtB.event.id],
      },
      {
        table: 'workflow_runs',
        pkCol: 'id',
        idA: wfA.id,
        idB: wfB.id,
        crossSelectSql: 'SELECT id FROM workflow_runs WHERE id = $1',
        crossInsertSql:
          "INSERT INTO workflow_runs (id, workspace_id, event_id, rule_id, rule_name, status) VALUES ($1,$2,$3,'r','n','completed')",
        crossInsertParams: [`wf-h-${runTag}`, wsB, evtB.event.id],
        crossUpdateBSql: "UPDATE workflow_runs SET rule_name = 'HACKED' WHERE id = $1",
        crossUpdateBParams: [wfB.id],
        crossMoveAToBSql: 'UPDATE workflow_runs SET workspace_id = $1 WHERE id = $2',
        crossMoveAToBParams: [wsB, wfA.id],
        crossDeleteBSql: 'DELETE FROM workflow_runs WHERE id = $1',
        crossDeleteBParams: [wfB.id],
      },
      {
        table: 'approvals',
        pkCol: 'id',
        idA: aprA.id,
        idB: aprB.id,
        crossSelectSql: 'SELECT id FROM approvals WHERE id = $1',
        crossInsertSql:
          "INSERT INTO approvals (id, workspace_id, source, trigger_text, action_type, permission_level, title, description, reasoning, module_id, payload_hash, expires_at) VALUES ($1,$2,'chat','t','create_task','write','h','d','r','tasks','ph',NOW()+INTERVAL '1 hour')",
        crossInsertParams: [`apr-h-${runTag}`, wsB],
        crossUpdateBSql: "UPDATE approvals SET title = 'HACKED' WHERE id = $1",
        crossUpdateBParams: [aprB.id],
        crossMoveAToBSql: 'UPDATE approvals SET workspace_id = $1 WHERE id = $2',
        crossMoveAToBParams: [wsB, aprA.id],
        crossDeleteBSql: 'DELETE FROM approvals WHERE id = $1',
        crossDeleteBParams: [aprB.id],
      },
      {
        table: 'immutable_audit',
        pkCol: 'id',
        idA: audA.id,
        idB: audB.id,
        crossSelectSql: 'SELECT id FROM immutable_audit WHERE id = $1',
        crossInsertSql:
          "INSERT INTO immutable_audit (id, workspace_id, actor_type, actor_id, initiating_event, target_module, operation, permission_level, permission_decision, status, result_summary) VALUES ($1,$2,'user','h','e','m','o','read','auto','ok','h')",
        crossInsertParams: [`aud-h-${runTag}`, wsB],
        crossUpdateBSql: "UPDATE immutable_audit SET result_summary = 'HACKED' WHERE id = $1",
        crossUpdateBParams: [audB.id],
        crossDeleteBSql: 'DELETE FROM immutable_audit WHERE id = $1',
        crossDeleteBParams: [audB.id],
        appendOnly: true,
      },
      {
        table: 'idempotency_keys',
        pkCol: 'key',
        idA: idemKeyA,
        idB: idemKeyB,
        crossSelectSql: 'SELECT key FROM idempotency_keys WHERE key = $1',
        crossInsertSql: "INSERT INTO idempotency_keys (key, workspace_id, result_json) VALUES ($1,$2,'{}'::jsonb)",
        crossInsertParams: [`idem-h-${runTag}`, wsB],
        crossUpdateBSql: "UPDATE idempotency_keys SET result_json = '{\"h\":1}'::jsonb WHERE key = $1",
        crossUpdateBParams: [idemKeyB],
        crossMoveAToBSql: 'UPDATE idempotency_keys SET workspace_id = $1 WHERE key = $2',
        crossMoveAToBParams: [wsB, idemKeyA],
        crossDeleteBSql: 'DELETE FROM idempotency_keys WHERE key = $1',
        crossDeleteBParams: [idemKeyB],
      },
      {
        table: 'provider_webhooks',
        pkCol: 'external_message_id',
        idA: whExtA,
        idB: whExtB,
        crossSelectSql: 'SELECT external_message_id FROM provider_webhooks WHERE external_message_id = $1',
        crossInsertSql: "INSERT INTO provider_webhooks (workspace_id, channel, external_message_id) VALUES ($1,'whatsapp',$2)",
        crossInsertParams: [wsB, `wh-h-${runTag}`],
        crossUpdateBSql: "UPDATE provider_webhooks SET channel = 'telegram' WHERE external_message_id = $1",
        crossUpdateBParams: [whExtB],
        crossMoveAToBSql: 'UPDATE provider_webhooks SET workspace_id = $1 WHERE external_message_id = $2',
        crossMoveAToBParams: [wsB, whExtA],
        crossDeleteBSql: 'DELETE FROM provider_webhooks WHERE external_message_id = $1',
        crossDeleteBParams: [whExtB],
      },
      {
        table: 'channel_bindings',
        pkCol: 'external_id',
        idA: chExtA,
        idB: chExtB,
        crossSelectSql: 'SELECT id FROM channel_bindings WHERE external_id = $1',
        crossInsertSql: "INSERT INTO channel_bindings (id, workspace_id, channel, external_id, client_id) VALUES ($1,$2,'telegram',$3,'c')",
        crossInsertParams: [`chb-h-${runTag}`, wsB, `chb-ext-h-${runTag}`],
        crossUpdateBSql: "UPDATE channel_bindings SET client_id = 'HACKED' WHERE external_id = $1",
        crossUpdateBParams: [chExtB],
        crossMoveAToBSql: 'UPDATE channel_bindings SET workspace_id = $1 WHERE external_id = $2',
        crossMoveAToBParams: [wsB, chExtA],
        crossDeleteBSql: 'DELETE FROM channel_bindings WHERE external_id = $1',
        crossDeleteBParams: [chExtB],
      },
      {
        table: 'message_deliveries',
        pkCol: 'id',
        idA: dlvA.id,
        idB: dlvB.id,
        crossSelectSql: 'SELECT id FROM message_deliveries WHERE id = $1',
        crossInsertSql:
          "INSERT INTO message_deliveries (id, workspace_id, channel, recipient, status) VALUES ($1,$2,'telegram','r','sent')",
        crossInsertParams: [`dlv-h-${runTag}`, wsB],
        crossUpdateBSql: "UPDATE message_deliveries SET recipient = 'HACKED' WHERE id = $1",
        crossUpdateBParams: [dlvB.id],
        crossMoveAToBSql: 'UPDATE message_deliveries SET workspace_id = $1 WHERE id = $2',
        crossMoveAToBParams: [wsB, dlvA.id],
        crossDeleteBSql: 'DELETE FROM message_deliveries WHERE id = $1',
        crossDeleteBParams: [dlvB.id],
      },
      {
        table: 'users',
        pkCol: 'id',
        idA: userA.id,
        idB: userB.id,
        crossSelectSql: 'SELECT id FROM users WHERE id = $1',
        crossInsertSql:
          "INSERT INTO users (id, email, name, role, workspace_id, password_hash) VALUES ($1,$2,'H','employee',$3,'ph')",
        crossInsertParams: [`usr-h-${runTag}`, `hack-${runTag}@example.test`, wsB],
        crossUpdateBSql: "UPDATE users SET name = 'HACKED' WHERE id = $1",
        crossUpdateBParams: [userB.id],
        crossMoveAToBSql: 'UPDATE users SET workspace_id = $1 WHERE id = $2',
        crossMoveAToBParams: [wsB, userA.id],
        crossDeleteBSql: 'DELETE FROM users WHERE id = $1',
        crossDeleteBParams: [userB.id],
      },
      {
        table: 'invitations',
        pkCol: 'token_hash',
        idA: invA.record.tokenHash,
        idB: invB.record.tokenHash,
        crossSelectSql: 'SELECT token_hash FROM invitations WHERE token_hash = $1',
        crossInsertSql:
          "INSERT INTO invitations (token_hash, workspace_id, email, role, created_by, expires_at) VALUES ($1,$2,$3,'employee','h',NOW()+INTERVAL '1 hour')",
        crossInsertParams: [`invh-${runTag}`, wsB, `invh-${runTag}@example.test`],
        crossUpdateBSql: "UPDATE invitations SET role = 'admin' WHERE token_hash = $1",
        crossUpdateBParams: [invB.record.tokenHash],
        crossMoveAToBSql: 'UPDATE invitations SET workspace_id = $1 WHERE token_hash = $2',
        crossMoveAToBParams: [wsB, invA.record.tokenHash],
        crossDeleteBSql: 'DELETE FROM invitations WHERE token_hash = $1',
        crossDeleteBParams: [invB.record.tokenHash],
      },
      {
        table: 'sessions',
        pkCol: 'token_hash',
        idA: sessHashA,
        idB: sessHashB,
        crossSelectSql: 'SELECT token_hash FROM sessions WHERE token_hash = $1',
        crossInsertSql:
          "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,NOW()+INTERVAL '1 hour')",
        crossInsertParams: [`sessh-${runTag}`, userB.id],
        crossUpdateBSql: 'UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1',
        crossUpdateBParams: [sessHashB],
        crossMoveAToBSql: 'UPDATE sessions SET user_id = $1 WHERE token_hash = $2',
        crossMoveAToBParams: [userB.id, sessHashA],
        crossDeleteBSql: 'DELETE FROM sessions WHERE token_hash = $1',
        crossDeleteBParams: [sessHashB],
      },
    ];

    assert.equal(
      matrix.length,
      TENANT_PROTECTED_TABLES.length,
      'CRUD isolation matrix must cover EVERY tenant-protected table',
    );

    for (const spec of matrix) {
      // Cross-tenant SELECT returns 0 rows
      await storage.withTenantTx(wsA, async (c) => {
        const resB = await c.query(spec.crossSelectSql, [spec.idB]);
        assert.equal(resB.rows.length, 0, `[${spec.table}] Tenant A SELECT saw Tenant B row!`);
        const resA = await c.query(spec.crossSelectSql, [spec.idA]);
        assert.equal(resA.rows.length, 1, `[${spec.table}] Tenant A SELECT must see its own row`);
      });

      // Cross-tenant INSERT fails with RLS violation
      await storage.withTenantTx(wsA, async (c) => {
        await assert.rejects(
          () => c.query(spec.crossInsertSql, spec.crossInsertParams),
          /row-level security policy/i,
          `[${spec.table}] Cross-tenant INSERT must be blocked by RLS`,
        );
      });

      // Cross-tenant UPDATE affects 0 rows (or rejected on append-only audit)
      await storage.withTenantTx(wsA, async (c) => {
        if (spec.appendOnly) {
          await assert.rejects(
            () => c.query(spec.crossUpdateBSql, spec.crossUpdateBParams),
            /permission denied|append-only/i,
            `[${spec.table}] UPDATE must be blocked`,
          );
        } else {
          const upd = await c.query(spec.crossUpdateBSql, spec.crossUpdateBParams);
          assert.equal(Number(upd.rowCount ?? 0), 0, `[${spec.table}] Cross-tenant UPDATE must affect 0 rows`);
        }
      });

      // Moving own row from Tenant A into Tenant B fails with RLS WITH CHECK violation
      if (spec.crossMoveAToBSql && spec.crossMoveAToBParams) {
        await storage.withTenantTx(wsA, async (c) => {
          await assert.rejects(
            () => c.query(spec.crossMoveAToBSql!, spec.crossMoveAToBParams!),
            /row-level security policy/i,
            `[${spec.table}] Reassigning row from Tenant A to Tenant B must be blocked by WITH CHECK`,
          );
        });
      }

      // Cross-tenant DELETE affects 0 rows (or rejected on append-only audit)
      await storage.withTenantTx(wsA, async (c) => {
        if (spec.appendOnly) {
          await assert.rejects(
            () => c.query(spec.crossDeleteBSql, spec.crossDeleteBParams),
            /permission denied|append-only/i,
            `[${spec.table}] DELETE must be blocked`,
          );
        } else {
          const del = await c.query(spec.crossDeleteBSql, spec.crossDeleteBParams);
          assert.equal(Number(del.rowCount ?? 0), 0, `[${spec.table}] Cross-tenant DELETE must affect 0 rows`);
        }
      });

      // Verify Tenant B row still intact after all attacks
      await storage.withTenantTx(wsB, async (c) => {
        const resB = await c.query(spec.crossSelectSql, [spec.idB]);
        assert.equal(resB.rows.length, 1, `[${spec.table}] Tenant B row must remain intact`);
      });
    }

    // =========================================================================
    // 5. SYSTEM TABLES ISOLATION (webhook_quarantine & schema_migrations)
    // =========================================================================
    await storage.quarantineWebhookMessage({
      channel: 'whatsapp',
      externalMessageId: `q-${runTag}`,
      senderExternalId: '79009998877',
      reason: 'unbound_external_sender',
      payload: { test: true },
    });

    // Without scope -> 0 rows on BOTH system tables
    assert.equal((await livePool.query('SELECT * FROM webhook_quarantine')).rows.length, 0);
    assert.equal((await livePool.query('SELECT * FROM schema_migrations')).rows.length, 0);

    // Inside tenant tx (wrong scope) -> 0 rows on BOTH system tables
    await storage.withTenantTx(wsA, async (c) => {
      assert.equal((await c.query('SELECT * FROM webhook_quarantine')).rows.length, 0);
      assert.equal((await c.query('SELECT * FROM schema_migrations')).rows.length, 0);
    });

    // Wrong system scope -> 0 rows
    await storage.withSystemTx('webhook_quarantine', async (c) => {
      assert.ok((await c.query('SELECT * FROM webhook_quarantine')).rows.length >= 1);
      assert.equal((await c.query('SELECT * FROM schema_migrations')).rows.length, 0);
      assert.equal((await c.query('SELECT * FROM backups')).rows.length, 0);
      await assert.rejects(() => c.query('DELETE FROM webhook_quarantine'), /permission denied|row-level security/i);
    });

    await storage.withSystemTx('schema_migrations', async (c) => {
      const migs = await c.query<{ version: number }>('SELECT version FROM schema_migrations');
      assert.ok(migs.rows.length >= 4);
      assert.equal((await c.query('SELECT * FROM webhook_quarantine')).rows.length, 0);
      assert.equal((await c.query('SELECT * FROM workspaces')).rows.length, 0);
      await assert.rejects(
        () => c.query("INSERT INTO schema_migrations (version, name) VALUES (999, 'hack')"),
        /permission denied|row-level security/i,
      );
      await assert.rejects(() => c.query('DELETE FROM schema_migrations'), /permission denied|row-level security/i);
    });

    const migrations = await storage.listSchemaMigrations();
    assert.ok(migrations.some((m) => m.version === 6), 'Migration v6 must be applied');

    // =========================================================================
    // 6. CONNECTION POOL REUSE & ROLLBACK SAFETY (max: 1)
    // =========================================================================
    await storage.withTenantTx(wsA, async (c) => {
      const a = await c.query<{ id: string }>('SELECT id FROM backups');
      assert.deepEqual(a.rows.map((r) => r.id), [bkpA.id]);
    });
    // After COMMIT, same physical connection must have empty context & 0 rows
    const afterCommitSetting = await livePool.query<{ val: string | null }>(
      "SELECT NULLIF(current_setting('app.current_workspace_id', true), '') AS val",
    );
    assert.equal(afterCommitSetting.rows[0]?.val ?? null, null);
    assert.equal((await livePool.query('SELECT * FROM backups')).rows.length, 0);

    // Force ROLLBACK inside Tenant A tx
    await assert.rejects(
      () =>
        storage.withTenantTx(wsA, async (c) => {
          assert.equal((await c.query('SELECT id FROM backups')).rows.length, 1);
          throw new Error('force_rollback_on_pool_conn');
        }),
      /force_rollback_on_pool_conn/,
    );
    const afterRollbackSetting = await livePool.query<{ val: string | null }>(
      "SELECT NULLIF(current_setting('app.current_workspace_id', true), '') AS val",
    );
    assert.equal(afterRollbackSetting.rows[0]?.val ?? null, null);
    assert.equal((await livePool.query('SELECT * FROM backups')).rows.length, 0);

    // Tenant B on SAME physical connection sees ONLY Tenant B
    const bAfterRollback = await storage.listBackups(wsB);
    assert.deepEqual(bAfterRollback.map((b) => b.id), [bkpB.id]);

    // =========================================================================
    // 7. SECURITY DEFINER FUNCTION PRIVILEGE & NEGATIVE TESTS (ALL 12 FUNCTIONS)
    // =========================================================================
    for (const fnName of SECURITY_DEFINER_SYSTEM_FUNCTIONS) {
      const privRes = await livePool.query<{
        prosecdef: boolean;
        proconfig: string[] | null;
        pub_exec: boolean;
        rt_exec: boolean;
      }>(
        `SELECT
           p.prosecdef,
           p.proconfig,
           has_function_privilege('public', p.oid, 'EXECUTE') AS pub_exec,
           has_function_privilege(current_user, p.oid, 'EXECUTE') AS rt_exec
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = $1`,
        [fnName],
      );
      assert.equal(privRes.rows.length, 1, `Expected function ${fnName} to exist`);
      const meta = privRes.rows[0];
      assert.equal(meta.prosecdef, true, `${fnName} must be SECURITY DEFINER`);
      assert.ok(
        (meta.proconfig ?? []).some((cfg) => cfg.replace(/\s+/g, '') === 'search_path=public,pg_temp'),
        `${fnName} must pin search_path=public, pg_temp (got: ${JSON.stringify(meta.proconfig)})`,
      );
      assert.equal(meta.pub_exec, false, `${fnName} must NOT grant EXECUTE to PUBLIC`);
      assert.equal(meta.rt_exec, true, `${fnName} must grant EXECUTE to bos_app_runtime`);
    }

    // Negative inputs (NULL / empty / whitespace / unknown) must return false / null / 0 rows
    for (const bad of [null, '', '   ', `unknown-${runTag}`]) {
      assert.equal((await livePool.query('SELECT sys_workspace_exists($1) AS v', [bad])).rows[0].v, false);
      assert.equal((await livePool.query('SELECT * FROM sys_authenticate_user_lookup($1)', [bad])).rows.length, 0);
      assert.equal((await livePool.query('SELECT * FROM sys_validate_session_lookup($1)', [bad])).rows.length, 0);
      assert.equal((await livePool.query('SELECT sys_resolve_invitation_workspace($1) AS v', [bad])).rows[0].v, null);
      assert.equal((await livePool.query('SELECT sys_resolve_user_workspace($1) AS v', [bad])).rows[0].v, null);
      assert.equal((await livePool.query('SELECT sys_resolve_session_workspace($1) AS v', [bad])).rows[0].v, null);
      assert.equal((await livePool.query('SELECT sys_resolve_event_workspace($1) AS v', [bad])).rows[0].v, null);
      assert.equal((await livePool.query('SELECT * FROM sys_resolve_channel_binding($1, $1)', [bad])).rows.length, 0);
      assert.equal((await livePool.query('SELECT * FROM sys_resolve_delivery_workspaces($1, $1)', [bad])).rows.length, 0);
    }
    assert.equal(
      (await livePool.query('SELECT sys_peek_next_due_event_workspace(NULL) AS v')).rows[0].v,
      null,
    );

    // Valid session lookup must resolve ONLY owning tenant
    const sessUserA = await storage.getUserBySessionToken(sessTokenA);
    assert.equal(sessUserA?.workspaceId, wsA);
    const sessUserB = await storage.getUserBySessionToken(sessTokenB);
    assert.equal(sessUserB?.workspaceId, wsB);

    // Revoking Tenant B session from Tenant A tx must NOT affect Tenant B!
    await storage.deleteSession(sessTokenB, wsA);
    assert.equal((await storage.getUserBySessionToken(sessTokenB))?.workspaceId, wsB);

    // =========================================================================
    // 8. QUEUE CLAIM / COMPLETE & HEALTH CHECK
    // =========================================================================
    const claimed = await storage.claimNextPendingEvent(new Date().toISOString(), 'ci-worker', 60_000);
    assert.ok(claimed, 'claimNextPendingEvent must succeed via sys_peek + withTenantTx');
    await storage.completeEvent(claimed.id, claimed.workspaceId);
    const doneEvt = await storage.getEventById(claimed.id, claimed.workspaceId);
    assert.equal(doneEvt?.status, 'completed');

    // P12.4: immutable_audit must reject TRUNCATE as well as UPDATE/DELETE
    await assert.rejects(
      () => storage.withTenantTx(wsA, async (c) => c.query('TRUNCATE immutable_audit')),
      /permission denied|immutable|cannot/i,
      'TRUNCATE immutable_audit MUST be blocked for runtime role and by trigger',
    );

    const health = await storage.checkHealth();
    assert.equal(health.ok, true);
    assert.equal(health.rlsSecurity?.verified, true);
    assert.equal(health.rlsSecurity?.enforced, true);
    assert.equal(health.rlsSecurity?.ownsProtectedTables, false);
    assert.equal(health.rlsSecurity?.inheritsPrivilegedRole, false);
    assert.deepEqual(health.rlsSecurity?.unprotectedTables, []);

    console.log(
      `[POSTGRES_RLS] LIVE POSTGRESQL 15+ FAIL-CLOSED RLS SUITE PASSED (${ALL_PROTECTED_TABLES.length}/16 tables, ${SECURITY_DEFINER_SYSTEM_FUNCTIONS.length}/12 SECURITY DEFINER fns, role=${roleSec.roleName}).`,
    );
  } finally {
    if (runtimePool) await runtimePool.end().catch(() => {});
    if (migrationPool) await migrationPool.end().catch(() => {});
  }
});
