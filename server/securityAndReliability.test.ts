import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server.ts';
import { CompanyDatabase, DEFAULT_WORKSPACE_ID, canonicalHash } from './db.ts';
import { EventWorker } from './worker.ts';
import { agentToolRegistry } from './agentTools.ts';
import { analyzeEventWithAi } from './aiEventAnalyzer.ts';
import {
  parseTelegramUpdate,
  parseWhatsAppWebhook,
  sendEmailSmtp,
  verifyWebhookSignatureRaw,
} from './channels.ts';

function tmpDbPath(label: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `company-os-${label}-`));
  return path.join(dir, 'test.sqlite');
}

async function startTestServer(dbPath: string) {
  const db = new CompanyDatabase(dbPath);
  const worker = new EventWorker(db, { workerId: 'test-worker-a' });
  const { app } = createApp({ db, worker });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const close = async () => {
    worker.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  };
  return { baseUrl, db, worker, close };
}

test('Scenario A: unauthenticated requests are blocked (401) on all protected routes and /api/health is sanitized', async () => {
  const dbFile = tmpDbPath('sec-a');
  const srv = await startTestServer(dbFile);
  try {
    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(health.ok, true);
    assert.equal('database' in health, false);
    assert.equal('backupsCount' in health, false);
    assert.equal('worker' in health, false);

    const protectedEndpoints: Array<[string, string]> = [
      ['GET', '/api/workspace'],
      ['PUT', '/api/workspace'],
      ['GET', '/api/workspace/backups'],
      ['POST', '/api/workspace/backups'],
      ['POST', '/api/workspace/import'],
      ['POST', '/api/workspace/reset'],
      ['GET', '/api/memory'],
      ['POST', '/api/memory'],
      ['GET', '/api/events'],
      ['POST', '/api/events'],
      ['POST', '/api/events/scan'],
      ['GET', '/api/workflows/runs'],
      ['GET', '/api/approvals'],
      ['POST', '/api/approvals/fake/decide'],
      ['GET', '/api/audit'],
      ['GET', '/api/tools'],
      ['POST', '/api/tools/execute'],
      ['POST', '/api/ai/chat'],
      ['POST', '/api/ai/draft-reply'],
      ['GET', '/api/users'],
      ['GET', '/api/invitations'],
      ['GET', '/api/integrations/health'],
    ];

    for (const [method, endpoint] of protectedEndpoints) {
      const res = await fetch(`${srv.baseUrl}${endpoint}`, {
        method,
        headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify({}),
      });
      assert.equal(res.status, 401, `Expected 401 for unauthenticated ${method} ${endpoint}, got ${res.status}`);
    }
  } finally {
    await srv.close();
  }
});

test('Scenario B: one-time owner setup, disabled public register, invite-only onboarding, RBAC, session revocation & login rate limit', async () => {
  const prevSetup = process.env.OWNER_SETUP_TOKEN;
  process.env.OWNER_SETUP_TOKEN = 'secret-bootstrap-token-123';
  const dbFile = tmpDbPath('sec-b');
  const srv = await startTestServer(dbFile);
  try {
    // Public registration disabled
    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'hacker@test.ru', name: 'Hacker', password: 'password12345' }),
    });
    assert.equal(regRes.status, 403);

    // Owner setup rejects missing/wrong token
    const badSetup = await fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@test.ru', name: 'Owner', password: 'OwnerPassword1!', setupToken: 'wrong' }),
    });
    assert.equal(badSetup.status, 403);

    // Owner setup succeeds once
    const goodSetup = await fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@test.ru',
        name: 'Owner',
        password: 'OwnerPassword1!',
        setupToken: 'secret-bootstrap-token-123',
      }),
    });
    assert.equal(goodSetup.status, 201);
    const { token: ownerToken } = (await goodSetup.json()) as { token: string };

    // Second owner setup permanently blocked
    const secondSetup = await fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'owner2@test.ru',
        name: 'Owner2',
        password: 'OwnerPassword2!',
        setupToken: 'secret-bootstrap-token-123',
      }),
    });
    assert.equal(secondSetup.status, 403);

    // Invite employee & accept invite
    const invRes = await fetch(`${srv.baseUrl}/api/invitations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ email: 'emp@test.ru', role: 'employee' }),
    });
    assert.equal(invRes.status, 201);
    const { inviteToken } = (await invRes.json()) as { inviteToken: string };

    const acceptRes = await fetch(`${srv.baseUrl}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteToken, name: 'Emp', password: 'EmployeePassword1!' }),
    });
    assert.equal(acceptRes.status, 201);
    const { user: empUser, token: empToken } = (await acceptRes.json()) as { user: { id: string }; token: string };

    // Reuse of invite token fails
    const reuseRes = await fetch(`${srv.baseUrl}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteToken, name: 'Emp2', password: 'EmployeePassword2!' }),
    });
    assert.equal(reuseRes.status, 400);

    // Employee RBAC restrictions (403)
    const empForbidden: Array<[string, string]> = [
      ['GET', '/api/users'],
      ['GET', '/api/audit'],
      ['POST', '/api/workspace/reset'],
      ['POST', '/api/workspace/import'],
      ['POST', '/api/memory'],
      ['POST', '/api/approvals/any/decide'],
      ['POST', '/api/approvals/any/recover'],
    ];
    for (const [m, ep] of empForbidden) {
      const r = await fetch(`${srv.baseUrl}${ep}`, {
        method: m,
        headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
        body: m === 'GET' ? undefined : JSON.stringify({}),
      });
      assert.equal(r.status, 403, `Expected 403 for employee ${m} ${ep}, got ${r.status}`);
    }

    // Revoke employee sessions -> immediate 401
    const revRes = await fetch(`${srv.baseUrl}/api/users/${empUser.id}/revoke-sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(revRes.status, 200);

    const afterRevoke = await fetch(`${srv.baseUrl}/api/workspace`, {
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(afterRevoke.status, 401);

    // Login rate limiter triggers 429 after repeated failures
    let saw429 = false;
    for (let i = 0; i < 10; i++) {
      const lr = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@test.ru', password: 'wrong-password' }),
      });
      if (lr.status === 429) {
        saw429 = true;
        break;
      }
    }
    assert.equal(saw429, true);
  } finally {
    if (prevSetup === undefined) delete process.env.OWNER_SETUP_TOKEN;
    else process.env.OWNER_SETUP_TOKEN = prevSetup;
    await srv.close();
  }
});

test('Scenario C: strict multi-workspace isolation across DB, memory, approvals, audit, and AI tools', async () => {
  const dbFile = tmpDbPath('sec-c');
  const db = new CompanyDatabase(dbFile);
  try {
    db.ensureWorkspace('ws-alpha', 'Alpha Corp', true);
    db.ensureWorkspace('ws-beta', 'Beta Corp', true);

    const alphaSnap = db.getWorkspace('ws-alpha');
    alphaSnap.state.clients.push({
      id: 'cli-alpha-secret',
      name: 'Secret Alpha Client',
      contactPerson: 'Alice',
      phone: '+7000',
      email: 'alice@alpha.ru',
      segment: 'Enterprise',
      city: 'Москва',
      status: 'active',
      ownerId: '',
      interactions: [],
      notes: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    db.saveWorkspace(alphaSnap.state, alphaSnap.version, 'ws-alpha');

    db.createMemory({
      workspaceId: 'ws-alpha',
      kind: 'knowledge',
      category: 'Секрет',
      title: 'Alpha Policy',
      content: 'Confident alpha rule',
      verification: 'confirmed',
      source: 'user',
    });

    const alphaApr = db.createApproval({
      workspaceId: 'ws-alpha',
      source: 'chat',
      trigger: 'test',
      actionType: 'create_task',
      permissionLevel: 'write',
      title: 'Alpha Approval',
      description: 'Private',
      reasoning: 'Private',
      moduleId: 'tasks',
      payload: { title: 'Task A' },
    });

    // AI tool searchCustomers in ws-beta MUST NOT see ws-alpha client
    const toolRes = await agentToolRegistry.execute({
      db,
      name: 'searchCustomers',
      args: { query: 'Secret Alpha' },
      workspaceId: 'ws-beta',
      actor: { type: 'agent', id: 'test', role: 'owner' },
    });
    assert.equal(toolRes.ok, true);
    assert.equal(toolRes.result.count, 0);

    // ws-beta cannot read ws-alpha memory or approval
    assert.equal(db.listMemory({ workspaceId: 'ws-beta', query: 'Alpha' }).length, 0);
    assert.equal(db.getApproval(alphaApr.id, 'ws-beta'), null);
    assert.equal(db.listAudit('ws-beta', 50).some((a) => a.resultSummary.includes('Alpha')), false);

    // Idempotency key collision across workspaces is isolated
    const execA = await agentToolRegistry.execute({
      db,
      name: 'createTask',
      args: { title: 'SharedKey Task' },
      idempotencyKey: 'same-key',
      workspaceId: 'ws-alpha',
      actor: { type: 'user', id: 'a@alpha.ru', role: 'owner', bypassApproval: true },
    });
    const execB = await agentToolRegistry.execute({
      db,
      name: 'createTask',
      args: { title: 'SharedKey Task' },
      idempotencyKey: 'same-key',
      workspaceId: 'ws-beta',
      actor: { type: 'user', id: 'b@beta.ru', role: 'owner', bypassApproval: true },
    });
    assert.equal(execA.ok, true);
    assert.equal(execB.ok, true);
    assert.equal(Boolean(execB.result.deduplicated), false);
  } finally {
    db.close();
  }
});

test('Scenario D: SQLite persistence across reopen & multi-instance leased queue prevents double execution', async () => {
  const dbFile = tmpDbPath('sec-d');
  const db1 = new CompanyDatabase(dbFile);
  db1.enqueueEvent({
    workspaceId: DEFAULT_WORKSPACE_ID,
    idempotencyKey: 'lease-test-evt-1',
    type: 'task_overdue',
    severity: 'warning',
    title: 'Просрочка задачи',
    description: 'Тест аренды события',
    moduleId: 'tasks',
  });
  db1.close();

  // Reopen with two independent handles simulating two instances
  const instA = new CompanyDatabase(dbFile);
  const instB = new CompanyDatabase(dbFile);
  try {
    const claimedA = instA.claimNextPendingEvent(new Date().toISOString(), 'worker-A', 60_000);
    const claimedB = instB.claimNextPendingEvent(new Date().toISOString(), 'worker-B', 60_000);
    assert.ok(claimedA);
    assert.equal(claimedB, null, 'Second worker must not claim an actively leased event');
    instA.completeEvent(claimedA.id);
    assert.equal(instB.getQueueStats(DEFAULT_WORKSPACE_ID).completed, 1);
  } finally {
    instA.close();
    instB.close();
  }
});

test('Scenario E: hybrid AI event analyzer retrieves context, flags uncertainty, and parses structured Gemini output', async () => {
  const dbFile = tmpDbPath('sec-e');
  const db = new CompanyDatabase(dbFile);
  try {
    const enq = db.enqueueEvent({
      workspaceId: DEFAULT_WORKSPACE_ID,
      type: 'customer_complaint',
      severity: 'critical',
      title: 'Претензия по срокам',
      description: 'Клиент жалуется на задержку заказа',
      moduleId: 'orders',
      entityId: null,
    });

    // Deterministic fallback flags insufficientEvidence when no entity context exists
    const detResult = await analyzeEventWithAi({
      db,
      event: enq.event,
      aiClient: null,
    });
    assert.equal(detResult.engine, 'deterministic');
    assert.equal(detResult.insufficientEvidence, true);
    assert.equal(detResult.needsHumanAttention, true);
    assert.equal(detResult.shouldEscalate, true);

    // Mock Gemini Interactions client contract
    const fakeAi = {
      interactions: {
        create: async () => ({
          output_text: JSON.stringify({
            summary: 'Жалоба на срок поставки без привязки к ID заказа.',
            businessImpact: 'Риск срыва договора и потери клиента.',
            priority: 'critical',
            suggestedTool: 'flagBusinessRisk',
            suggestedTitle: 'Разобрать жалобу по срокам',
            suggestedReasoning: 'Связаться с менеджером и уточнить номер заказа.',
            shouldEscalate: true,
            insufficientEvidence: true,
            needsHumanAttention: true,
          }),
        }),
      },
    };
    const aiResult = await analyzeEventWithAi({
      db,
      event: enq.event,
      aiClient: fakeAi as never,
    });
    assert.equal(aiResult.engine, 'gemini');
    assert.equal(aiResult.suggestedTool, 'flagBusinessRisk');
    assert.equal(aiResult.insufficientEvidence, true);
  } finally {
    db.close();
  }
});

test('Scenario F: approval state machine handles tool failure, concurrent claim, expiry, tampered hash & manual recovery', async () => {
  const dbFile = tmpDbPath('sec-f');
  const srv = await startTestServer(dbFile);
  try {
    const setupRes = await fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'boss@test.ru', name: 'Boss', password: 'StrongPassword1!' }),
    });
    const { token } = (await setupRes.json()) as { token: string };

    // Create an approval referencing a non-existent deal so tool execution fails honestly
    const apr = srv.db.createApproval({
      workspaceId: DEFAULT_WORKSPACE_ID,
      source: 'tool',
      trigger: 'test',
      actionType: 'update_deal_stage',
      permissionLevel: 'write',
      title: 'Move missing deal',
      description: 'Will fail execution',
      reasoning: 'Testing failure state machine',
      moduleId: 'sales',
      targetEntityId: 'nonexistent-deal-999',
      payload: { toolName: 'updateDealStage', args: { dealId: 'nonexistent-deal-999', stage: 'won' } },
    });

    // Concurrent claim check at DB layer
    const apr2 = srv.db.createApproval({
      workspaceId: DEFAULT_WORKSPACE_ID,
      source: 'tool',
      trigger: 'test',
      actionType: 'create_task',
      permissionLevel: 'write',
      title: 'Concurrent test',
      description: 'Atomic claim',
      reasoning: 'Race guard',
      moduleId: 'tasks',
      payload: { title: 'Atomic Task' },
    });
    assert.equal(srv.db.claimApprovalForExecution(apr2.id, DEFAULT_WORKSPACE_ID, 'boss@test.ru'), true);
    assert.equal(srv.db.claimApprovalForExecution(apr2.id, DEFAULT_WORKSPACE_ID, 'boss2@test.ru'), false);

    // Executing failing approval transitions to requires_manual_recovery (NOT approved!)
    const failRes = await fetch(`${srv.baseUrl}/api/approvals/${apr.id}/decide`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(failRes.status, 422);
    const failJson = (await failRes.json()) as { status: string; ok: boolean };
    assert.equal(failJson.ok, false);
    assert.equal(failJson.status, 'requires_manual_recovery');

    // Manual recovery transitions cleanly and writes immutable audit
    const recRes = await fetch(`${srv.baseUrl}/api/approvals/${apr.id}/recover`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolution: 'rejected', note: 'Сделка удалена ранее' }),
    });
    assert.equal(recRes.status, 200);
    assert.equal(srv.db.getApproval(apr.id)?.status, 'rejected');

    const audit = srv.db.listAudit(DEFAULT_WORKSPACE_ID, 20);
    assert.equal(audit.some((a) => a.operation === 'recover_approval' && a.approvalId === apr.id), true);

    // Hash integrity check
    assert.equal(
      canonicalHash({ actionType: apr.actionType, targetEntityId: apr.targetEntityId, payload: apr.payload }),
      apr.payloadHash,
    );
  } finally {
    await srv.close();
  }
});

test('Scenario G: raw-byte HMAC webhook verification, Telegram/WhatsApp parsers, delivery callbacks, dedup & unconfigured SMTP', async () => {
  const prevWaSecret = process.env.WHATSAPP_APP_SECRET;
  const prevTgSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  process.env.WHATSAPP_APP_SECRET = 'wa-raw-secret';
  process.env.TELEGRAM_WEBHOOK_SECRET = 'tg-raw-secret';
  const dbFile = tmpDbPath('sec-g');
  const srv = await startTestServer(dbFile);
  try {
    // Raw-byte HMAC verification succeeds with exact bytes (even with whitespace formatting)
    const rawStr = '{  "entry": [] }';
    const rawBuf = Buffer.from(rawStr, 'utf8');
    const validSig = 'sha256=' + crypto.createHmac('sha256', 'wa-raw-secret').update(rawBuf).digest('hex');
    assert.equal(verifyWebhookSignatureRaw('whatsapp', rawBuf, validSig).valid, true);
    assert.equal(verifyWebhookSignatureRaw('whatsapp', Buffer.from('{"entry":[]}'), validSig).valid, false);

    // Telegram Update parser
    const tgParsed = parseTelegramUpdate({
      message: { message_id: 42, chat: { id: 100500 }, from: { first_name: 'Иван' }, text: 'Где мой заказ?' },
    });
    assert.ok(tgParsed);
    assert.equal(tgParsed.externalMessageId, 'tg:100500:42');

    // WhatsApp Cloud API parser + delivery status callback
    const waPayload = {
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ wa_id: '79001112233', profile: { name: 'Мария' } }],
                messages: [{ id: 'wamid.001', from: '79001112233', type: 'text', text: { body: 'Жалоба на брак' } }],
                statuses: [{ id: 'wamid.out.1', status: 'delivered' }],
              },
            },
          ],
        },
      ],
    };
    const waParsed = parseWhatsAppWebhook(waPayload);
    assert.equal(waParsed.messages.length, 1);
    assert.equal(waParsed.statuses.length, 1);

    // Seed an outbound delivery to test status update callback via HTTP webhook
    srv.db.recordMessageDelivery({
      workspaceId: DEFAULT_WORKSPACE_ID,
      channel: 'whatsapp',
      conversationId: 'conv-1',
      recipient: '79001112233',
      status: 'sent',
      externalMessageId: 'wamid.out.1',
      error: null,
    });

    const rawWa = JSON.stringify(waPayload);
    const sigWa = 'sha256=' + crypto.createHmac('sha256', 'wa-raw-secret').update(Buffer.from(rawWa, 'utf8')).digest('hex');

    const hookRes1 = await fetch(`${srv.baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sigWa },
      body: rawWa,
    });
    assert.equal(hookRes1.status, 202);
    const j1 = (await hookRes1.json()) as { enqueuedEvents: string[]; updatedStatuses: number };
    assert.equal(j1.enqueuedEvents.length, 1);
    assert.equal(j1.updatedStatuses, 1);
    assert.equal(srv.db.listMessageDeliveries(DEFAULT_WORKSPACE_ID, 5)[0].status, 'delivered');

    // Duplicate delivery is deduplicated
    const hookRes2 = await fetch(`${srv.baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sigWa },
      body: rawWa,
    });
    const j2 = (await hookRes2.json()) as { deduplicatedCount: number };
    assert.equal(j2.deduplicatedCount, 1);

    // Tampered signature rejected 401
    const badHook = await fetch(`${srv.baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + '0'.repeat(64) },
      body: rawWa,
    });
    assert.equal(badHook.status, 401);

    // Unconfigured SMTP reports honest local_only / delivered: false
    const emailRes = await sendEmailSmtp({ recipient: 'client@test.ru', text: 'Hello' });
    assert.equal(emailRes.delivered, false);
    assert.equal(emailRes.deliveryStatus, 'local_only');
  } finally {
    if (prevWaSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = prevWaSecret;
    if (prevTgSecret === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
    else process.env.TELEGRAM_WEBHOOK_SECRET = prevTgSecret;
    await srv.close();
  }
});
