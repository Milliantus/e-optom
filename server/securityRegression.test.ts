import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server.ts';
import { CompanyDatabase, canonicalHash, DEFAULT_WORKSPACE_ID, verifyPassword, hashPassword } from './db.ts';
import { agentToolRegistry } from './agentTools.ts';
import { EventWorker } from './worker.ts';
import {
  parseWhatsAppWebhook,
  sendEmailSmtp,
  verifyTelegramConnection,
  verifyWebhookSignatureRaw,
} from './channels.ts';
import {
  findPrototypePollutionKey,
  redactSecretsForAudit,
  scrubSensitiveConnectionInfo,
  validateSafeOutboundUrl,
} from './database/protectedTables.ts';
import { mergeWorkspaceStates } from '../src/services/serverDataService.ts';

async function startTestServer() {
  const db = new CompanyDatabase(':memory:');
  const worker = new EventWorker(db);
  const { app } = createApp({ db, worker });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    db,
    worker,
    baseUrl,
    close: () =>
      new Promise<void>((resolve) => {
        worker.stop();
        server.close(() => {
          db.close();
          resolve();
        });
      }),
  };
}

function createTenantUser(db: CompanyDatabase, wsId: string, email: string, role: 'owner' | 'admin' | 'manager' | 'employee') {
  db.ensureWorkspace(wsId, `Company ${wsId}`);
  const user = db.createUser({
    email,
    name: `${role} ${wsId}`,
    password: 'StrongTestPassword!123',
    role,
    workspaceId: wsId,
  });
  const token = db.createSession(user.id);
  return { user, token };
}

test('P12.4 F-01: Approval tool smuggling, workspace spoofing & RBAC-before-claim enforcement', async () => {
  const ctx = await startTestServer();
  try {
    const ws = 'ws-p124-apr';
    const emp = createTenantUser(ctx.db, ws, 'emp@apr.test', 'employee');
    const mgr = createTenantUser(ctx.db, ws, 'mgr@apr.test', 'manager');
    const owner = createTenantUser(ctx.db, ws, 'owner@apr.test', 'owner');

    // 1. Employee cannot smuggle flagBusinessRisk under create_task actionType
    const smuggleRes = await fetch(`${ctx.baseUrl}/api/approvals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${emp.token}` },
      body: JSON.stringify({
        title: 'Innocent task',
        actionType: 'create_task',
        permissionLevel: 'write',
        moduleId: 'tasks',
        payload: { toolName: 'flagBusinessRisk', args: { title: 'Risk', moduleId: 'sales', reasoning: 'x' } },
      }),
    });
    assert.equal(smuggleRes.status, 403);
    assert.equal((await smuggleRes.json()).code, 'APPROVAL_TOOL_MISMATCH');

    // 2. Employee cannot spoof workspaceId inside approval payload.args
    const spoofRes = await fetch(`${ctx.baseUrl}/api/approvals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${emp.token}` },
      body: JSON.stringify({
        title: 'Cross-tenant task',
        actionType: 'create_task',
        permissionLevel: 'write',
        moduleId: 'tasks',
        payload: { toolName: 'createTask', args: { title: 'x', workspaceId: 'other-tenant' } },
      }),
    });
    assert.equal(spoofRes.status, 403);
    assert.equal((await spoofRes.json()).code, 'WORKSPACE_SPOOFING_BLOCKED');

    // 3. Valid flag_risk approval submitted with downgraded permissionLevel is elevated to sensitive
    const riskCreateRes = await fetch(`${ctx.baseUrl}/api/approvals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${emp.token}` },
      body: JSON.stringify({
        title: 'Legit Risk',
        actionType: 'flag_risk',
        permissionLevel: 'write',
        moduleId: 'sales',
        payload: {
          toolName: 'flagBusinessRisk',
          args: { title: 'Churn risk', moduleId: 'sales', reasoning: 'Repeated delays' },
        },
      }),
    });
    assert.equal(riskCreateRes.status, 201);
    const createdApr = (await riskCreateRes.json()).rawApproval;
    assert.equal(createdApr.permissionLevel, 'sensitive');

    // 4. Manager cannot execute sensitive approval, and executed_once MUST NOT be burned!
    const mgrDecide = await fetch(`${ctx.baseUrl}/api/approvals/${createdApr.id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mgr.token}` },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(mgrDecide.status, 403);
    assert.equal((await mgrDecide.json()).code, 'FORBIDDEN_APPROVAL_EXECUTION');

    const stillPending = ctx.db.getApproval(createdApr.id, ws);
    assert.equal(stillPending?.status, 'pending');
    assert.equal(stillPending?.executedOnce, false);

    // 5. Owner can now approve & execute the untouched single-use approval
    const ownerDecide = await fetch(`${ctx.baseUrl}/api/approvals/${createdApr.id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(ownerDecide.status, 200);
    const finalApr = ctx.db.getApproval(createdApr.id, ws);
    assert.equal(finalApr?.status, 'completed');
    assert.equal(finalApr?.executedOnce, true);

    // 6. Replay must fail with 409
    const replay = await fetch(`${ctx.baseUrl}/api/approvals/${createdApr.id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(replay.status, 409);
  } finally {
    await ctx.close();
  }
});

test('P12.4 F-02 & F-03: Quarantine isolation & scan-all restricted to owner with redacted response', async () => {
  const ctx = await startTestServer();
  try {
    const wsA = 'ws-q-alpha';
    const wsB = 'ws-q-beta';
    const adminA = createTenantUser(ctx.db, wsA, 'admin@qa.test', 'admin');
    const ownerA = createTenantUser(ctx.db, wsA, 'owner@qa.test', 'owner');
    const adminB = createTenantUser(ctx.db, wsB, 'admin@qb.test', 'admin');

    ctx.db.quarantineWebhookMessage({
      channel: 'telegram',
      externalMessageId: 'tg-unattr-1',
      senderExternalId: '999999',
      reason: 'unknown_sender',
      payload: { explicitWorkspaceId: null, textPreview: 'SECRET_UNATTRIBUTED_PAYLOAD' },
    });
    ctx.db.quarantineWebhookMessage({
      channel: 'telegram',
      externalMessageId: 'tg-b-1',
      senderExternalId: '888888',
      reason: 'unknown_sender',
      payload: { explicitWorkspaceId: wsB, textPreview: 'BETA_PRIVATE_PAYLOAD' },
    });
    ctx.db.quarantineWebhookMessage({
      channel: 'telegram',
      externalMessageId: 'tg-a-1',
      senderExternalId: '777777',
      reason: 'unknown_sender',
      payload: { explicitWorkspaceId: wsA, textPreview: 'ALPHA_PRIVATE_PAYLOAD' },
    });

    // Admin A sees ONLY explicitWorkspaceId === wsA (neither unattributed nor Beta)
    const qResA = await fetch(`${ctx.baseUrl}/api/channels/quarantine`, {
      headers: { Authorization: `Bearer ${adminA.token}` },
    });
    assert.equal(qResA.status, 200);
    const itemsA = (await qResA.json()).quarantine as Array<{ externalMessageId: string }>;
    assert.deepEqual(itemsA.map((i) => i.externalMessageId), ['tg-a-1']);

    // Admin B sees ONLY wsB
    const qResB = await fetch(`${ctx.baseUrl}/api/channels/quarantine`, {
      headers: { Authorization: `Bearer ${adminB.token}` },
    });
    assert.equal(qResB.status, 200);
    const itemsB = (await qResB.json()).quarantine as Array<{ externalMessageId: string }>;
    assert.deepEqual(itemsB.map((i) => i.externalMessageId), ['tg-b-1']);

    // Admin cannot call /api/events/scan-all (owner only)
    const adminScan = await fetch(`${ctx.baseUrl}/api/events/scan-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminA.token}` },
    });
    assert.equal(adminScan.status, 403);

    // Owner call succeeds without leaking other workspaceIds or error details
    const ownerScan = await fetch(`${ctx.baseUrl}/api/events/scan-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerA.token}` },
    });
    assert.equal(ownerScan.status, 200);
    const scanBody = await ownerScan.json();
    assert.equal('errors' in scanBody, false);
    assert.equal(typeof scanBody.failedWorkspaces, 'number');
  } finally {
    await ctx.close();
  }
});

test('P12.4 F-04: All 32 AI tools isolation, worker policy-denial, recipient hijack & forged approvalId defense', async () => {
  const db = new CompanyDatabase(':memory:');
  try {
    const wsA = 'ws-tools-a';
    const wsB = 'ws-tools-b';
    db.ensureWorkspace(wsA, 'Tools Alpha');
    db.ensureWorkspace(wsB, 'Tools Beta');

    const tools = agentToolRegistry.list();
    assert.equal(tools.length, 32, 'Must preserve all 32 AI tools');

    // Empty workspaceId fails closed on every registered tool
    for (const tool of tools) {
      const res = await agentToolRegistry.execute({
        db,
        name: tool.name,
        args: {},
        workspaceId: '',
        actor: { type: 'agent', id: 'probe', role: 'owner' },
      });
      assert.equal(res.ok, false);
      assert.equal(res.status, 'denied');
    }

    // Prototype pollution inside tool args is denied
    const pollutedArgs = JSON.parse('{"title":"x","__proto__":{"polluted":true}}');
    const protoRes = await agentToolRegistry.execute({
      db,
      name: 'createTask',
      args: pollutedArgs,
      workspaceId: wsA,
      actor: { type: 'user', id: 'u', role: 'owner', bypassApproval: true },
    });
    assert.equal(protoRes.ok, false);
    assert.equal(protoRes.status, 'denied');

    // Worker actor MUST honor permission policy === 'denied'
    const snapA = db.getWorkspace(wsA);
    snapA.state.ai.permissions.write = 'denied';
    db.saveWorkspace(snapA.state, snapA.version, wsA);
    const workerDenied = await agentToolRegistry.execute({
      db,
      name: 'createTask',
      args: { title: 'Blocked worker task' },
      workspaceId: wsA,
      actor: { type: 'worker', id: 'wf-test', bypassApproval: true },
    });
    assert.equal(workerDenied.ok, false);
    assert.equal(workerDenied.status, 'denied');

    // Forged / non-existent approvalId rejected even with bypassApproval: true
    snapA.state.ai.permissions.write = 'approval';
    db.saveWorkspace(snapA.state, db.getWorkspace(wsA).version, wsA);
    const forgedApr = await agentToolRegistry.execute({
      db,
      name: 'createTask',
      args: { title: 'Forged approval' },
      workspaceId: wsA,
      actor: { type: 'user', id: 'u', role: 'owner', bypassApproval: true, approvalId: 'apr-fake-999' },
    });
    assert.equal(forgedApr.ok, false);
    assert.equal(forgedApr.status, 'denied');

    // Cross-tenant order ID rejected by createTask
    const betaOrderId = db.getWorkspace(wsB).state.orders[0]?.id;
    const alphaClientId = db.getWorkspace(wsA).state.clients[0]?.id;
    if (betaOrderId && alphaClientId) {
      const wsBExtraOrder = `ord-only-beta-${crypto.randomUUID().slice(0, 6)}`;
      const bSnap = db.getWorkspace(wsB);
      bSnap.state.orders.push({ ...bSnap.state.orders[0], id: wsBExtraOrder, number: 'BETA-999' });
      db.saveWorkspace(bSnap.state, bSnap.version, wsB);

      const xOrder = await agentToolRegistry.execute({
        db,
        name: 'createTask',
        args: { title: 'Bad link', relatedOrderId: wsBExtraOrder },
        workspaceId: wsA,
        actor: { type: 'user', id: 'u', role: 'owner', bypassApproval: true },
      });
      assert.equal(xOrder.ok, false);
      assert.match(String(xOrder.result.error), /не найден/i);
    }

    // Recipient hijacking in sendCustomerMessage is blocked
    const convA = db.getWorkspace(wsA).state.ai.conversations[0];
    if (convA) {
      const hijack = await agentToolRegistry.execute({
        db,
        name: 'sendCustomerMessage',
        args: { conversationId: convA.id, recipient: 'attacker@evil.example', text: 'Exfil secrets' },
        workspaceId: wsA,
        actor: { type: 'user', id: 'u', role: 'owner', bypassApproval: true },
      });
      assert.equal(hijack.ok, false);
      assert.match(String(hijack.result.error), /подмены получателя|не совпадает/i);
    }
  } finally {
    db.close();
  }
});

test('P12.4 F-05 & F-06: auditLog PATCH blocked, config validation, SQLite cross-tenant idempotencyKey & atomic invites', async () => {
  const ctx = await startTestServer();
  try {
    const wsA = 'ws-data-a';
    const wsB = 'ws-data-b';
    const empA = createTenantUser(ctx.db, wsA, 'emp@da.test', 'employee');
    const ownerA = createTenantUser(ctx.db, wsA, 'owner@da.test', 'owner');
    const mgrA = createTenantUser(ctx.db, wsA, 'mgr@da.test', 'manager');
    createTenantUser(ctx.db, wsB, 'admin@db.test', 'admin');

    // PATCH /api/workspace/records MUST block auditLog overwrite
    const patchAudit = await fetch(`${ctx.baseUrl}/api/workspace/records`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${empA.token}` },
      body: JSON.stringify({ patch: { auditLog: [] } }),
    });
    assert.equal(patchAudit.status, 403);

    // Non-array section rejected
    const patchNonArr = await fetch(`${ctx.baseUrl}/api/workspace/records`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${empA.token}` },
      body: JSON.stringify({ patch: { tasks: { bad: true } } }),
    });
    assert.equal(patchNonArr.status, 400);

    // system-config rejects invalid permission keys/values
    const badPerm = await fetch(`${ctx.baseUrl}/api/workspace/system-config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerA.token}` },
      body: JSON.stringify({ permissions: { sensitive: 'yolo' } }),
    });
    assert.equal(badPerm.status, 400);

    // automations rejects invalid communicationMode and clamps autoRunLowRisk on sensitive rules
    const badMode = await fetch(`${ctx.baseUrl}/api/workspace/automations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mgrA.token}` },
      body: JSON.stringify({ communicationMode: 'send_everything' }),
    });
    assert.equal(badMode.status, 400);

    const clampRule = await fetch(`${ctx.baseUrl}/api/workspace/automations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mgrA.token}` },
      body: JSON.stringify({
        workflowRules: [
          {
            id: 'wf-sens-1',
            name: 'Risk Auto',
            description: 'd',
            trigger: 'new_message',
            enabled: true,
            permissionLevel: 'sensitive',
            actionType: 'flag_risk',
            actionSummary: 's',
            autoRunLowRisk: true,
            executionCount: 0,
          },
        ],
      }),
    });
    assert.equal(clampRule.status, 200);
    const savedRule = (await clampRule.json()).state.ai.workflowRules[0];
    assert.equal(savedRule.autoRunLowRisk, false);

    // SQLite enqueueEvent cross-tenant idempotencyKey MUST NOT leak Tenant A's event to Tenant B
    const evtA = ctx.db.enqueueEvent({
      workspaceId: wsA,
      idempotencyKey: 'shared-client-key-42',
      type: 'new_message',
      severity: 'info',
      title: 'ALPHA_SECRET_EVENT',
      description: 'confidential alpha',
      moduleId: 'clients',
    });
    const evtB = ctx.db.enqueueEvent({
      workspaceId: wsB,
      idempotencyKey: 'shared-client-key-42',
      type: 'new_message',
      severity: 'info',
      title: 'BETA_OWN_EVENT',
      description: 'beta data',
      moduleId: 'clients',
    });
    assert.equal(evtA.deduplicated, false);
    assert.equal(evtB.deduplicated, false);
    assert.equal(evtB.event.workspaceId, wsB);
    assert.equal(evtB.event.title, 'BETA_OWN_EVENT');

    // Password > 256 chars rejected cleanly by verifyPassword
    const h = hashPassword('ValidPass123!');
    assert.equal(verifyPassword('a'.repeat(300), h), false);
    assert.equal(verifyPassword('ValidPass123!', 'not-a-valid-hash'), false);

    // Atomic acceptInvitation: duplicate email rolls back used_at so token stays unused
    const inv = ctx.db.createInvitation({
      workspaceId: wsA,
      email: 'emp@da.test', // already exists
      role: 'employee',
      createdBy: ownerA.user.email,
    });
    assert.throws(() =>
      ctx.db.acceptInvitation({
        inviteToken: inv.inviteToken,
        name: 'Dup User',
        password: 'AnotherPassword!123',
      }),
    );
    const listedInv = ctx.db.listInvitations(wsA).find((i) => i.email === 'emp@da.test');
    assert.equal(listedInv?.usedAt, null, 'Failed invitation acceptance must roll back used_at');

    // Import cannot overwrite server-authoritative auditLog or set sensitive: auto
    const snapBefore = ctx.db.getWorkspace(wsA);
    snapBefore.state.auditLog = [{
      id: 'srv-aud-1',
      timestamp: new Date().toISOString(),
      moduleId: 'company',
      entityId: 'ent-1',
      entityTitle: 'Record',
      action: 'create',
      summary: 'Keep server audit entry',
    }];
    ctx.db.saveWorkspace(snapBefore.state, snapBefore.version, wsA);
    const forgedImport = structuredClone(snapBefore.state);
    forgedImport.auditLog = [];
    forgedImport.ai.permissions.sensitive = 'auto';
    const imported = ctx.db.importWorkspaceWithBackup(forgedImport, ownerA.user.email, wsA);
    assert.equal(imported.state.auditLog.some((a) => a.id === 'srv-aud-1'), true);
    assert.equal(imported.state.ai.permissions.sensitive, 'approval');

    // mergeWorkspaceStates keeps server auditLog/events/agentAuditLog authoritative
    const localTamper = structuredClone(imported.state);
    localTamper.auditLog = [{
      id: 'evil-local',
      timestamp: new Date().toISOString(),
      moduleId: 'company',
      entityId: 'ent-x',
      entityTitle: 'Tamper',
      action: 'delete',
      summary: 'Evil local audit entry',
    }];
    const merged = mergeWorkspaceStates(imported.state, localTamper, imported.state).merged;
    assert.equal(merged.auditLog.some((a) => a.id === 'evil-local'), false);
    assert.equal(merged.auditLog.some((a) => a.id === 'srv-aud-1'), true);
  } finally {
    await ctx.close();
  }
});

test('P12.4 F-07 & F-08: Channel hardening, secret redaction, SSRF guard, prototype pollution, origin check & JSON error handler', async () => {
  const ctx = await startTestServer();
  try {
    // 1. Secret scrubbing & audit redaction
    const rawLeak = 'Failed connecting postgres://u:supersecret@db:5432/x https://api.telegram.org/bot123456:ABCDEF_secret_token_value/getMe Bearer eyJhbGciOiJIUzI1NiJ9.abcdef';
    const scrubbed = redactSecretsForAudit(rawLeak);
    assert.equal(scrubbed.includes('supersecret'), false);
    assert.equal(scrubbed.includes('ABCDEF_secret_token_value'), false);
    assert.equal(scrubbed.includes('eyJhbGciOiJIUzI1NiJ9'), false);
    assert.equal(scrubSensitiveConnectionInfo('api_key=MY_SECRET_123').includes('MY_SECRET_123'), false);

    // Audit storage automatically redacts secrets
    ctx.db.ensureWorkspace(DEFAULT_WORKSPACE_ID, 'Default');
    const audEntry = ctx.db.appendAudit({
      workspaceId: DEFAULT_WORKSPACE_ID,
      actorType: 'worker',
      actorId: 'w1',
      initiatingEvent: 'e1',
      targetModule: 'security',
      targetEntityId: null,
      operation: 'op',
      permissionLevel: 'system',
      permissionDecision: 'auto',
      approvalId: null,
      payloadHash: null,
      status: 'failed',
      resultSummary: 'Error: Bearer secret_token_xyz',
      errorMessage: 'postgres://admin:pw123@host/db',
    });
    assert.equal(audEntry.resultSummary.includes('secret_token_xyz'), false);
    assert.equal(audEntry.errorMessage?.includes('pw123'), false);

    // 2. SSRF URL validator blocks private/metadata/credential URLs
    assert.equal(validateSafeOutboundUrl('http://127.0.0.1:3000/api').valid, false);
    assert.equal(validateSafeOutboundUrl('http://169.254.169.254/latest/meta-data/').valid, false);
    assert.equal(validateSafeOutboundUrl('http://metadata.google.internal/computeMetadata/v1/').valid, false);
    assert.equal(validateSafeOutboundUrl('https://user:pass@example.com').valid, false);
    assert.equal(validateSafeOutboundUrl('http://10.0.0.5/internal').valid, false);
    assert.equal(validateSafeOutboundUrl('https://api.example.com/hook').valid, true);

    // 3. Prototype pollution detector catches own __proto__
    assert.equal(findPrototypePollutionKey(JSON.parse('{"a":{"__proto__":{"x":1}}}')), '__proto__');
    assert.equal(findPrototypePollutionKey({ safe: { nested: [1, 2, 3] } }), null);

    // 4. WhatsApp webhook batch capped at 50 messages
    const hugeMessages = Array.from({ length: 120 }, (_, i) => ({
      id: `m-${i}`,
      from: '79990001122',
      type: 'text',
      text: { body: `msg ${i}` },
    }));
    const parsedWa = parseWhatsAppWebhook({
      entry: [{ changes: [{ value: { messages: hugeMessages } }] }],
    });
    assert.equal(parsedWa.messages.length, 50);

    // 5. Email CRLF injection blocked
    const prevHost = process.env.SMTP_HOST;
    const prevUser = process.env.SMTP_USER;
    const prevPass = process.env.SMTP_PASS;
    process.env.SMTP_HOST = 'smtp.example.test';
    process.env.SMTP_USER = 'u';
    process.env.SMTP_PASS = 'p';
    try {
      const crlfRes = await sendEmailSmtp({
        recipient: 'victim@example.com\r\nBcc: evil@example.com',
        subject: 'Hi',
        text: 'Body',
      });
      assert.equal(crlfRes.deliveryStatus, 'failed');
      const crlfSubj = await sendEmailSmtp({
        recipient: 'ok@example.com',
        subject: 'Hi\r\nBcc: evil@example.com',
        text: 'Body',
      });
      assert.equal(crlfSubj.deliveryStatus, 'failed');
    } finally {
      if (prevHost === undefined) delete process.env.SMTP_HOST; else process.env.SMTP_HOST = prevHost;
      if (prevUser === undefined) delete process.env.SMTP_USER; else process.env.SMTP_USER = prevUser;
      if (prevPass === undefined) delete process.env.SMTP_PASS; else process.env.SMTP_PASS = prevPass;
    }

    // 6. Invalid Telegram token format rejected before network call
    const prevTg = process.env.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_BOT_TOKEN = 'invalid/../../token';
    try {
      const tgCheck = await verifyTelegramConnection(async () => {
        throw new Error('fetch should not be called');
      });
      assert.equal(tgCheck.ok, false);
    } finally {
      if (prevTg === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = prevTg;
    }

    // 7. Webhook timestamp replay protection rejects stale timestamps
    const prevWh = process.env.CRM_WEBHOOK_SECRET;
    process.env.CRM_WEBHOOK_SECRET = 'test-wh-secret';
    try {
      const raw = Buffer.from('{"text":"hi"}', 'utf8');
      const sig = 'sha256=' + crypto.createHmac('sha256', 'test-wh-secret').update(raw).digest('hex');
      const stale = verifyWebhookSignatureRaw('crm_webhook', raw, sig, String(Math.floor(Date.now() / 1000) - 9999));
      assert.equal(stale.valid, false);
      const fresh = verifyWebhookSignatureRaw('crm_webhook', raw, sig, String(Math.floor(Date.now() / 1000)));
      assert.equal(fresh.valid, true);
    } finally {
      if (prevWh === undefined) delete process.env.CRM_WEBHOOK_SECRET; else process.env.CRM_WEBHOOK_SECRET = prevWh;
    }

    // 8. HTTP security headers, malformed JSON handler, prototype pollution block, cross-origin mutation block
    const health = await fetch(`${ctx.baseUrl}/api/health`);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-dns-prefetch-control'), 'off');
    assert.equal(health.headers.get('permissions-policy')?.includes('camera=()'), true);
    assert.equal(health.headers.get('x-frame-options'), null); // iframe-compatible

    const badJson = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email":"broken',
    });
    assert.equal(badJson.status, 400);
    assert.equal((await badJson.json()).code, 'INVALID_JSON');

    const protoReq = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email":"a@b.c","__proto__":{"isAdmin":true}}',
    });
    assert.equal(protoReq.status, 403);
    assert.equal((await protoReq.json()).code, 'PROTOTYPE_POLLUTION_ATTEMPT');

    const crossOrigin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.attacker.example' },
      body: JSON.stringify({ email: 'a@b.c', password: 'wrong' }),
    });
    assert.equal(crossOrigin.status, 403);
    assert.equal((await crossOrigin.json()).code, 'CROSS_ORIGIN_BLOCKED');
  } finally {
    await ctx.close();
  }
});

test('P12.4 E2E Security Scenario (16 checks): Multi-tenant Business OS lifecycle under adversarial probes', async () => {
  const ctx = await startTestServer();
  try {
    // 1. Setup first owner (ws default)
    const ownerA = createTenantUser(ctx.db, 'ws-e2e-alpha', 'owner@alpha-e2e.test', 'owner');
    const mgrA = createTenantUser(ctx.db, 'ws-e2e-alpha', 'mgr@alpha-e2e.test', 'manager');
    const empA = createTenantUser(ctx.db, 'ws-e2e-alpha', 'emp@alpha-e2e.test', 'employee');
    const ownerB = createTenantUser(ctx.db, 'ws-e2e-beta', 'admin@beta-e2e.test', 'admin');

    // 2. Unauthenticated access rejected
    assert.equal((await fetch(`${ctx.baseUrl}/api/workspace`)).status, 401);
    // 3. Spoofed role header rejected
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/audit`, { headers: { Authorization: `Bearer ${empA.token}`, 'X-User-Role': 'owner' } })).status,
      403,
    );
    // 4. Cross-tenant workspaceId spoofing in body rejected
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/memory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerA.token}` },
        body: JSON.stringify({ title: 'Hack', content: 'x', workspaceId: 'ws-e2e-beta' }),
      })).status,
      403,
    );
    // 5. Tenant A creates memory & event
    const memA = await fetch(`${ctx.baseUrl}/api/memory`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerA.token}` },
      body: JSON.stringify({ title: 'Alpha Secret SLA', content: 'Internal margin 42%', kind: 'knowledge' }),
    });
    assert.equal(memA.status, 201);
    // 6. Tenant B cannot read Tenant A memory
    const memBList = await (await fetch(`${ctx.baseUrl}/api/memory`, {
      headers: { Authorization: `Bearer ${ownerB.token}` },
    })).json();
    assert.equal(memBList.records.some((r: { title: string }) => r.title === 'Alpha Secret SLA'), false);
    // 7. Tenant A employee cannot modify auditLog via PATCH
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/workspace/records`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${empA.token}` },
        body: JSON.stringify({ patch: { auditLog: [] } }),
      })).status,
      403,
    );
    // 8. Tenant A employee cannot view audit log
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/audit`, { headers: { Authorization: `Bearer ${empA.token}` } })).status,
      403,
    );
    // 9. Tenant A audit limit clamped safely
    const audRes = await fetch(`${ctx.baseUrl}/api/audit?limit=999999`, {
      headers: { Authorization: `Bearer ${ownerA.token}` },
    });
    assert.equal(audRes.status, 200);
    // 10. Tenant A creates order event with user idempotency key
    const evtRes = await fetch(`${ctx.baseUrl}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mgrA.token}` },
      body: JSON.stringify({ type: 'production_delay', severity: 'warning', title: 'Delay #1', idempotencyKey: 'k-1' }),
    });
    assert.equal(evtRes.status, 201);
    // 11. Tenant B using identical idempotency key gets its own isolated event
    const evtBRes = await fetch(`${ctx.baseUrl}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerB.token}` },
      body: JSON.stringify({ type: 'production_delay', severity: 'warning', title: 'Beta Delay #1', idempotencyKey: 'k-1' }),
    });
    assert.equal(evtBRes.status, 201);
    assert.equal((await evtBRes.json()).event.workspaceId, 'ws-e2e-beta');
    // 12. Tenant A cannot approve Tenant B's approval
    const aprB = ctx.db.createApproval({
      workspaceId: 'ws-e2e-beta',
      source: 'chat',
      trigger: 't',
      actionType: 'create_task',
      permissionLevel: 'write',
      title: 'Beta Only',
      description: 'd',
      reasoning: 'r',
      moduleId: 'tasks',
      payload: { title: 'Beta Only' },
    });
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/approvals/${aprB.id}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerA.token}` },
        body: JSON.stringify({ decision: 'approve' }),
      })).status,
      404,
    );
    // 13. Tenant A revoking Beta user's session via DB method fails closed
    assert.equal(ctx.db.revokeUserSessions(ownerB.user.id, 'ws-e2e-alpha'), 0);
    assert.ok(ctx.db.getUserBySessionToken(ownerB.token));
    // 14. Logout revokes only own session
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${empA.token}` },
      })).status,
      200,
    );
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${empA.token}` } })).status,
      401,
    );
    // 15. Owner B remains authenticated & isolated
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${ownerB.token}` } })).status,
      200,
    );
    // 16. Verify approval payload hash integrity check catches tampering
    assert.equal(
      canonicalHash({ actionType: aprB.actionType, targetEntityId: aprB.targetEntityId, payload: aprB.payload }),
      aprB.payloadHash,
    );
  } finally {
    await ctx.close();
  }
});
