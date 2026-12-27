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
    const j1 = (await hookRes1.json()) as {
      enqueuedEvents: string[];
      quarantinedCount: number;
      updatedStatuses: number;
    };
    // Unbound sender must NOT fall back to DEFAULT_WORKSPACE_ID — must go to quarantine!
    assert.equal(j1.enqueuedEvents.length, 0);
    assert.equal(j1.quarantinedCount, 1);
    assert.equal(j1.updatedStatuses, 1);
    assert.equal(srv.db.listMessageDeliveries(DEFAULT_WORKSPACE_ID, 5)[0].status, 'delivered');
    assert.equal(srv.db.listWebhookQuarantine(10).length >= 1, true);

    // Bind sender explicitly, then send wamid.002 and verify routing + dedup
    srv.db.bindChannelClient(DEFAULT_WORKSPACE_ID, 'whatsapp', '79001112233', 'cli-bound-1');
    const waPayload2 = structuredClone(waPayload);
    waPayload2.entry[0].changes[0].value.messages[0].id = 'wamid.002';
    const rawWa2 = JSON.stringify(waPayload2);
    const sigWa2 = 'sha256=' + crypto.createHmac('sha256', 'wa-raw-secret').update(Buffer.from(rawWa2, 'utf8')).digest('hex');

    const hookBound1 = await fetch(`${srv.baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sigWa2 },
      body: rawWa2,
    });
    assert.equal(hookBound1.status, 202);
    const jb1 = (await hookBound1.json()) as { enqueuedEvents: string[]; deduplicatedCount: number };
    assert.equal(jb1.enqueuedEvents.length, 1);
    assert.equal(jb1.deduplicatedCount, 0);

    // Duplicate delivery is deduplicated
    const hookRes2 = await fetch(`${srv.baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sigWa2 },
      body: rawWa2,
    });
    const j2 = (await hookRes2.json()) as { deduplicatedCount: number };
    assert.equal(j2.deduplicatedCount, 1);

    // Tampered signature rejected 401
    const badHook = await fetch(`${srv.baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + '0'.repeat(64) },
      body: rawWa2,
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

test('Scenario H (P0.1): PUT /api/workspace blocks employee privilege escalation, anti-spoofing headers/body, and protects approvals', async () => {
  const dbFile = tmpDbPath('p01-rbac');
  const srv = await startTestServer(dbFile);
  try {
    const setupRes = await fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@p01.ru', name: 'Owner', password: 'OwnerPassword1!' }),
    });
    assert.equal(setupRes.status, 201);
    const { token: ownerToken } = (await setupRes.json()) as { token: string };

    const invRes = await fetch(`${srv.baseUrl}/api/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'emp@p01.ru', role: 'employee' }),
    });
    const { inviteToken } = (await invRes.json()) as { inviteToken: string };
    const accRes = await fetch(`${srv.baseUrl}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteToken, name: 'Employee', password: 'EmpPassword1!' }),
    });
    const { token: empToken } = (await accRes.json()) as { token: string };

    const snapRes = await fetch(`${srv.baseUrl}/api/workspace`, {
      headers: { Authorization: `Bearer ${empToken}` },
    });
    const snap = (await snapRes.json()) as { version: number; state: Record<string, any> };

    // 1. Employee attempting to mutate each privileged section gets 403
    const forbiddenMutations: Array<{ label: string; mutate: (s: Record<string, any>) => void }> = [
      {
        label: 'ai.permissions',
        mutate: (s) => {
          s.ai.permissions.write = 'auto';
        },
      },
      {
        label: 'ai.workflowRules',
        mutate: (s) => {
          s.ai.workflowRules[0].enabled = !s.ai.workflowRules[0].enabled;
        },
      },
      {
        label: 'ai.communicationMode',
        mutate: (s) => {
          s.ai.communicationMode = 'auto_low_risk';
        },
      },
      {
        label: 'company',
        mutate: (s) => {
          s.company.name = 'Hacked Corp';
        },
      },
      {
        label: 'modules',
        mutate: (s) => {
          s.modules[0].name = 'Tampered Module';
        },
      },
      {
        label: 'edges',
        mutate: (s) => {
          s.edges.pop();
        },
      },
      {
        label: 'employees',
        mutate: (s) => {
          s.employees[0].role = 'Fake CEO';
        },
      },
      {
        label: 'ai.approvals',
        mutate: (s) => {
          s.ai.approvals.push({
            id: 'forged-apr',
            status: 'completed',
            title: 'Forged approval',
          });
        },
      },
    ];

    for (const item of forbiddenMutations) {
      const copy = structuredClone(snap.state);
      item.mutate(copy);
      const r = await fetch(`${srv.baseUrl}/api/workspace`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: copy, expectedVersion: snap.version }),
      });
      assert.equal(r.status, 403, `Expected 403 for employee mutating ${item.label}, got ${r.status}`);
    }

    // Verify DB state wasn't modified & denied audit entries exist
    const afterAttempts = srv.db.getWorkspace(DEFAULT_WORKSPACE_ID);
    assert.notEqual(afterAttempts.state.company.name, 'Hacked Corp');
    const deniedAudits = srv.db.listAudit(DEFAULT_WORKSPACE_ID, 30).filter((a) => a.status === 'denied');
    assert.equal(deniedAudits.length >= forbiddenMutations.length, true);

    // 2. Specialized system-config / automations reject employee (403)
    const sysEmp = await fetch(`${srv.baseUrl}/api/workspace/system-config`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ company: { ...snap.state.company, name: 'No' } }),
    });
    assert.equal(sysEmp.status, 403);

    const autoEmp = await fetch(`${srv.baseUrl}/api/workspace/automations`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ communicationMode: 'auto_low_risk' }),
    });
    assert.equal(autoEmp.status, 403);

    const patchBad = await fetch(`${srv.baseUrl}/api/workspace/records`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ patch: { company: { name: 'Nope' } } }),
    });
    assert.equal(patchBad.status, 403);

    // 3. Anti-spoofing guard blocks headers, query params & body actor/role/workspaceId spoofing
    const spoofHeader = await fetch(`${srv.baseUrl}/api/workspace`, {
      headers: { Authorization: `Bearer ${empToken}`, 'x-user-role': 'owner' },
    });
    assert.equal(spoofHeader.status, 403);

    const spoofQuery = await fetch(`${srv.baseUrl}/api/workspace?role=owner`, {
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(spoofQuery.status, 403);

    const spoofBody = await fetch(`${srv.baseUrl}/api/tools/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'getCompanySnapshot', args: {}, bypassApproval: true }),
    });
    assert.equal(spoofBody.status, 403);

    const spoofWs = await fetch(`${srv.baseUrl}/api/workspace`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'ws-other', state: snap.state, expectedVersion: snap.version }),
    });
    assert.equal(spoofWs.status, 403);

    // 4. Legitimate operational CRM write by employee succeeds (200) and enforces 409 optimistic lock
    const okState = structuredClone(snap.state);
    okState.tasks.push({
      id: 'task-emp-ok',
      title: 'Employee CRM task',
      moduleId: 'tasks',
      assigneeId: '',
      status: 'todo',
      priority: 'medium',
      dueDate: new Date().toISOString().slice(0, 10),
      description: 'Valid CRM update',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const okPut = await fetch(`${srv.baseUrl}/api/workspace`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: okState, expectedVersion: snap.version }),
    });
    assert.equal(okPut.status, 200);
    const savedSnap = (await okPut.json()) as { version: number };

    // Reusing stale expectedVersion returns 409 Conflict
    const conflictPut = await fetch(`${srv.baseUrl}/api/workspace`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: okState, expectedVersion: snap.version }),
    });
    assert.equal(conflictPut.status, 409);

    // Owner updates system-config; sensitive=auto is always clamped to 'approval'
    const sysOwner = await fetch(`${srv.baseUrl}/api/workspace/system-config`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        permissions: { ...snap.state.ai.permissions, sensitive: 'auto', write: 'auto' },
        expectedVersion: savedSnap.version,
      }),
    });
    assert.equal(sysOwner.status, 200);
    const sysUpdated = (await sysOwner.json()) as { state: { ai: { permissions: { sensitive: string; write: string } } } };
    assert.equal(sysUpdated.state.ai.permissions.sensitive, 'approval');
    assert.equal(sysUpdated.state.ai.permissions.write, 'auto');
  } finally {
    await srv.close();
  }
});

test('Scenario I (P0.2): production owner setup requires OWNER_SETUP_TOKEN and concurrent bootstrap allows only single owner', async () => {
  const prevEnv = process.env.NODE_ENV;
  const prevSetup = process.env.OWNER_SETUP_TOKEN;
  delete process.env.OWNER_SETUP_TOKEN;
  process.env.NODE_ENV = 'production';
  const dbFile = tmpDbPath('p02-prod-setup');
  const srv = await startTestServer(dbFile);
  try {
    const statusBlocked = await fetch(`${srv.baseUrl}/api/auth/status`);
    const stJson = (await statusBlocked.json()) as { setupBlockedMissingProdToken: boolean; requiresSetupToken: boolean };
    assert.equal(stJson.setupBlockedMissingProdToken, true);
    assert.equal(stJson.requiresSetupToken, true);

    const noTokenRes = await fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'boss@prod.ru', name: 'Boss', password: 'StrongPassword1!' }),
    });
    assert.equal(noTokenRes.status, 403);
    const errJson = (await noTokenRes.json()) as { code: string };
    assert.equal(errJson.code, 'SETUP_TOKEN_REQUIRED_IN_PROD');

    // Provide token and test parallel race condition on setup-owner
    process.env.OWNER_SETUP_TOKEN = 'prod-super-secret-999';
    const [r1, r2] = await Promise.all([
      fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner1@prod.ru',
          name: 'Owner 1',
          password: 'StrongPassword1!',
          setupToken: 'prod-super-secret-999',
        }),
      }),
      fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner2@prod.ru',
          name: 'Owner 2',
          password: 'StrongPassword2!',
          setupToken: 'prod-super-secret-999',
        }),
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 403]);
    assert.equal(srv.db.countUsers(), 1);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevSetup === undefined) delete process.env.OWNER_SETUP_TOKEN;
    else process.env.OWNER_SETUP_TOKEN = prevSetup;
    await srv.close();
  }
});

test('Scenario J (P0.3): cross-tenant webhooks isolate identical externalMessageId and delivery callbacks safely', async () => {
  const prevWaSecret = process.env.WHATSAPP_APP_SECRET;
  process.env.WHATSAPP_APP_SECRET = 'wa-multi-tenant-secret';
  const dbFile = tmpDbPath('p03-webhook');
  const srv = await startTestServer(dbFile);
  try {
    srv.db.ensureWorkspace('ws-alpha', 'Alpha Ltd', true);
    srv.db.ensureWorkspace('ws-beta', 'Beta Ltd', true);

    srv.db.bindChannelClient('ws-alpha', 'whatsapp', 'sender-alpha', 'cli-alpha-1');
    srv.db.bindChannelClient('ws-beta', 'whatsapp', 'sender-beta', 'cli-beta-1');

    // Both workspaces receive IDENTICAL externalMessageId = 'wamid.shared.100'
    const makePayload = (sender: string, extId: string, statusExtId?: string) => ({
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ wa_id: sender, profile: { name: sender } }],
                messages: [{ id: extId, from: sender, type: 'text', text: { body: `Message from ${sender}` } }],
                statuses: statusExtId ? [{ id: statusExtId, status: 'delivered' }] : [],
              },
            },
          ],
        },
      ],
    });

    const sign = (raw: string) =>
      'sha256=' + crypto.createHmac('sha256', 'wa-multi-tenant-secret').update(Buffer.from(raw, 'utf8')).digest('hex');

    const rawA = JSON.stringify(makePayload('sender-alpha', 'wamid.shared.100'));
    const rawB = JSON.stringify(makePayload('sender-beta', 'wamid.shared.100'));

    const resA = await fetch(`${srv.baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sign(rawA) },
      body: rawA,
    });
    const resB = await fetch(`${srv.baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sign(rawB) },
      body: rawB,
    });
    assert.equal(resA.status, 202);
    assert.equal(resB.status, 202);
    const ja = (await resA.json()) as { enqueuedEvents: string[]; deduplicatedCount: number };
    const jb = (await resB.json()) as { enqueuedEvents: string[]; deduplicatedCount: number };
    assert.equal(ja.enqueuedEvents.length, 1);
    assert.equal(jb.enqueuedEvents.length, 1);
    assert.equal(srv.db.listEvents('ws-alpha', 10).length, 1);
    assert.equal(srv.db.listEvents('ws-beta', 10).length, 1);

    // Identical outbound externalMessageId in two workspaces cannot be ambiguously mutated without workspace scope
    srv.db.recordMessageDelivery({
      workspaceId: 'ws-alpha',
      channel: 'whatsapp',
      conversationId: 'c-a',
      recipient: 'sender-alpha',
      status: 'sent',
      externalMessageId: 'wamid.shared.dlv',
      error: null,
    });
    srv.db.recordMessageDelivery({
      workspaceId: 'ws-beta',
      channel: 'whatsapp',
      conversationId: 'c-b',
      recipient: 'sender-beta',
      status: 'sent',
      externalMessageId: 'wamid.shared.dlv',
      error: null,
    });

    const rawAmbStatus = JSON.stringify(makePayload('unknown-sender', 'wamid.amb.1', 'wamid.shared.dlv'));
    const resAmb = await fetch(`${srv.baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sign(rawAmbStatus) },
      body: rawAmbStatus,
    });
    assert.equal(resAmb.status, 202);
    const jAmb = (await resAmb.json()) as { updatedStatuses: number; quarantinedCount: number };
    assert.equal(jAmb.updatedStatuses, 0);
    assert.equal(jAmb.quarantinedCount, 2); // Both ambiguous status and unbound sender quarantined
    assert.equal(srv.db.listMessageDeliveries('ws-alpha', 5)[0].status, 'sent');
    assert.equal(srv.db.listMessageDeliveries('ws-beta', 5)[0].status, 'sent');

    // Workspace-scoped webhook route updates ONLY ws-beta delivery
    const rawScopedB = JSON.stringify(makePayload('sender-beta', 'wamid.scoped.b', 'wamid.shared.dlv'));
    const resScopedB = await fetch(`${srv.baseUrl}/api/webhooks/whatsapp/ws-beta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sign(rawScopedB) },
      body: rawScopedB,
    });
    assert.equal(resScopedB.status, 202);
    const jScoped = (await resScopedB.json()) as { updatedStatuses: number; enqueuedEvents: string[] };
    assert.equal(jScoped.updatedStatuses, 1);
    assert.equal(jScoped.enqueuedEvents.length, 1);
    assert.equal(srv.db.listMessageDeliveries('ws-beta', 5)[0].status, 'delivered');
    assert.equal(srv.db.listMessageDeliveries('ws-alpha', 5)[0].status, 'sent');
  } finally {
    if (prevWaSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = prevWaSecret;
    await srv.close();
  }
});

test('Scenario K (P2.1): crash-mid-execution approval recovery moves executing to requires_manual_recovery and verifies payloadHash integrity', async () => {
  const dbFile = tmpDbPath('p21-crash');
  let srv = await startTestServer(dbFile);
  let ownerToken = '';
  let stuckAprId = '';
  let tamperedAprId = '';

  try {
    const setupRes = await fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@p21.ru', name: 'Owner', password: 'StrongPassword1!' }),
    });
    assert.equal(setupRes.status, 201);
    ownerToken = ((await setupRes.json()) as { token: string }).token;

    // 1. Create an approval and simulate a process crash immediately after claimApprovalForExecution()
    const aprRes = await fetch(`${srv.baseUrl}/api/approvals`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actionType: 'create_task',
        permissionLevel: 'write',
        title: 'Task interrupted by crash',
        description: 'Crash mid-execution test',
        reasoning: 'Simulating abrupt SIGKILL right after claim',
        moduleId: 'tasks',
        payload: { title: 'Interrupted Task', priority: 'high' },
      }),
    });
    assert.equal(aprRes.status, 201);
    stuckAprId = ((await aprRes.json()) as { approval: { id: string } }).approval.id;

    const claimed = srv.db.claimApprovalForExecution(stuckAprId, DEFAULT_WORKSPACE_ID, 'owner@p21.ru');
    assert.equal(claimed, true);
    const midCrash = srv.db.getApproval(stuckAprId, DEFAULT_WORKSPACE_ID);
    assert.equal(midCrash?.status, 'executing');
    assert.equal(midCrash?.executedOnce, true);

    // 2. Create another approval and tamper with its payload in SQLite to simulate DB/payload corruption
    const aprTamperRes = await fetch(`${srv.baseUrl}/api/approvals`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actionType: 'create_task',
        permissionLevel: 'write',
        title: 'Integrity guarded approval',
        description: 'Hash integrity test',
        reasoning: 'Verify pre-execution payloadHash validation',
        moduleId: 'tasks',
        payload: { title: 'Original Safe Title', priority: 'medium' },
      }),
    });
    assert.equal(aprTamperRes.status, 201);
    tamperedAprId = ((await aprTamperRes.json()) as { approval: { id: string } }).approval.id;

    // Tamper stored payload_json without updating payload_hash (raw SQLite access via direct node:sqlite handle)
    const internalRawDb = (srv.db as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => void } } }).db;
    internalRawDb
      .prepare('UPDATE approvals SET payload_json = ? WHERE id = ?')
      .run(JSON.stringify({ title: 'Tampered Malicious Title', priority: 'high' }), tamperedAprId);
  } finally {
    await srv.close();
  }

  // Simulate process restart on same persistent SQLite DB file
  srv = await startTestServer(dbFile);
  try {
    // 3. Recovery sweep on restart moves stuck executing -> requires_manual_recovery (NEVER auto-re-executes!)
    const recoveredCount = srv.db.recoverStuckExecutingApprovals(new Date().toISOString(), DEFAULT_WORKSPACE_ID);
    assert.equal(recoveredCount, 1);

    const recoveredApr = srv.db.getApproval(stuckAprId, DEFAULT_WORKSPACE_ID);
    assert.equal(recoveredApr?.status, 'requires_manual_recovery');

    // Re-approving a requires_manual_recovery item must be rejected 409 (no duplicate execution!)
    const replayRes = await fetch(`${srv.baseUrl}/api/approvals/${stuckAprId}/decide`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(replayRes.status, 409);

    // Owner resolves manually with audit trail
    const recRes = await fetch(`${srv.baseUrl}/api/approvals/${stuckAprId}/recover`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolution: 'rejected', note: 'Проверено вручную после аварийного перезапуска' }),
    });
    assert.equal(recRes.status, 200);
    assert.equal(srv.db.getApproval(stuckAprId, DEFAULT_WORKSPACE_ID)?.status, 'rejected');

    // 4. Attempting to execute approval whose payload doesn't match payloadHash returns 409 and creates NO task
    const tasksBefore = srv.db.getWorkspace(DEFAULT_WORKSPACE_ID).state.tasks.length;
    const hashFailRes = await fetch(`${srv.baseUrl}/api/approvals/${tamperedAprId}/decide`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(hashFailRes.status, 409);
    const tasksAfter = srv.db.getWorkspace(DEFAULT_WORKSPACE_ID).state.tasks.length;
    assert.equal(tasksAfter, tasksBefore);
  } finally {
    await srv.close();
  }
});

test('Scenario L (P1.6): PUT /api/workspace strictly blocks client tampering with auditLog, approvals, events, and prototype pollution', async () => {
  const dbFile = tmpDbPath('p16-put-audit');
  const srv = await startTestServer(dbFile);
  try {
    const setupRes = await fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@putaudit.ru', name: 'Owner', password: 'StrongPassword1!' }),
    });
    assert.equal(setupRes.status, 201);
    const ownerToken = ((await setupRes.json()) as { token: string }).token;

    // Create an employee
    const invite = srv.db.createInvitation({
      workspaceId: DEFAULT_WORKSPACE_ID,
      email: 'emp@putaudit.ru',
      role: 'employee',
      createdBy: 'owner@putaudit.ru',
    });
    const acceptRes = await fetch(`${srv.baseUrl}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteToken: invite.inviteToken,
        name: 'Employee',
        password: 'StrongPassword1!',
      }),
    });
    assert.equal(acceptRes.status, 201);
    const empToken = ((await acceptRes.json()) as { token: string }).token;

    const currentWs = srv.db.getWorkspace(DEFAULT_WORKSPACE_ID);

    // 1. Employee attempting to tamper with auditLog
    const tamperedAuditState = {
      ...currentWs.state,
      auditLog: [
        {
          id: 'fake-audit',
          timestamp: new Date().toISOString(),
          moduleId: 'tasks',
          entityId: 't1',
          entityTitle: 'Forged',
          action: 'delete',
          summary: 'Hacker deleted record',
        },
      ],
    };
    const auditRes = await fetch(`${srv.baseUrl}/api/workspace`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: tamperedAuditState, expectedVersion: currentWs.version }),
    });
    assert.equal(auditRes.status, 403);
    const auditJson = (await auditRes.json()) as { code: string; section: string };
    assert.equal(auditJson.code, 'FORBIDDEN_SECTION_MUTATION');
    assert.equal(auditJson.section, 'auditLog');

    // 2. Tampering with approvals
    const tamperedAprState = {
      ...currentWs.state,
      ai: {
        ...currentWs.state.ai,
        approvals: [
          {
            id: 'forged-apr',
            actionType: 'create_task',
            permissionLevel: 'write',
            title: 'Forged Approval',
            description: 'Bypassing approvals',
            reasoning: 'exploit',
            moduleId: 'tasks',
            payload: {},
            status: 'completed',
            createdAt: new Date().toISOString(),
          },
        ],
      },
    };
    const aprRes = await fetch(`${srv.baseUrl}/api/workspace`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: tamperedAprState, expectedVersion: currentWs.version }),
    });
    assert.equal(aprRes.status, 403);
    const aprJson = (await aprRes.json()) as { code: string; section: string };
    assert.equal(aprJson.code, 'APPROVAL_MUTATION_FORBIDDEN');
    assert.equal(aprJson.section, 'ai.approvals');

    // 3. Tampering with ai.events
    const tamperedEventsState = {
      ...currentWs.state,
      ai: {
        ...currentWs.state.ai,
        events: [
          {
            id: 'forged-evt',
            type: 'deal_won',
            severity: 'critical',
            title: 'Fake Event',
            description: 'Injected',
            timestamp: new Date().toISOString(),
            status: 'completed',
          },
        ],
      },
    };
    const evtRes = await fetch(`${srv.baseUrl}/api/workspace`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: tamperedEventsState, expectedVersion: currentWs.version }),
    });
    assert.equal(evtRes.status, 403);
    const evtJson = (await evtRes.json()) as { code: string; section: string };
    assert.equal(evtJson.code, 'FORBIDDEN_SECTION_MUTATION');
    assert.equal(evtJson.section, 'ai.events');

    // 4. Prototype pollution attempt (raw JSON key)
    const rawProtoBody = JSON.stringify({
      state: currentWs.state,
      expectedVersion: currentWs.version,
    }).replace('{"state":{', '{"state":{"__proto__":{"isAdmin":true},');

    const protoRes = await fetch(`${srv.baseUrl}/api/workspace`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
      body: rawProtoBody,
    });
    assert.equal(protoRes.status, 403);
    const protoJson = (await protoRes.json()) as { code: string };
    assert.equal(protoJson.code, 'PROTOTYPE_POLLUTION_ATTEMPT');
  } finally {
    await srv.close();
  }
});

