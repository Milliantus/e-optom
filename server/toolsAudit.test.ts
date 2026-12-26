import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../server.ts';
import { agentToolRegistry } from './agentTools.ts';
import {
  sendExternalMessage,
  verifyChannelConnections,
  verifyTelegramConnection,
  verifyWhatsAppConnection,
} from './channels.ts';
import { CompanyDatabase, DEFAULT_WORKSPACE_ID } from './db.ts';
import { runCompanyAiOrchestrator } from './orchestrator.ts';
import { EventWorker } from './worker.ts';

function tmpDbPath(prefix: string): string {
  return path.join(os.tmpdir(), `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}.sqlite`);
}

async function startTestServer(dbPath: string) {
  const db = new CompanyDatabase(dbPath);
  const worker = new EventWorker(db, { workerId: 'test-tools-worker' });
  const { app } = createApp({ db, worker });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    db,
    worker,
    close: async () => {
      worker.stop();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
      for (const suffix of ['', '-wal', '-shm']) {
        try {
          fs.unlinkSync(dbPath + suffix);
        } catch {
          // ignore cleanup
        }
      }
    },
  };
}

test('P3.1: All 32 tools in AgentToolRegistry execute, enforce workspaceId isolation, RBAC, validation, policy gating, and idempotency', async () => {
  const db = new CompanyDatabase(':memory:');
  try {
    const tools = agentToolRegistry.list();
    assert.equal(tools.length, 32, `Expected 32 registered tools, got ${tools.length}`);

    // Seed secondary workspace ws-other with different entity IDs/names to prove isolation
    db.ensureWorkspace('ws-other', 'Чужая компания', true);
    const otherSnap = db.getWorkspace('ws-other');
    otherSnap.state.clients.push({
      id: 'cli-other-secret',
      name: 'Секретный Клиент Другого Тенанта',
      segment: 'Enterprise',
      contactPerson: 'Секрет',
      email: 'secret@other.ru',
      phone: '+79990009999',
      city: 'Казань',
      status: 'active',
      ownerId: '',
      notes: '',
      interactions: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    db.saveWorkspace(otherSnap.state, otherSnap.version, 'ws-other');

    // Also add an email client and a knowledge memory record in DEFAULT_WORKSPACE_ID
    const mem = db.createMemory({
      workspaceId: DEFAULT_WORKSPACE_ID,
      kind: 'knowledge',
      category: 'SLA',
      title: 'Регламент отгрузки',
      content: 'Отгрузка по подтверждённым заказам выполняется за 24 часа.',
      verification: 'confirmed',
      source: 'test',
    });
    assert.ok(mem.id);

    const ws = db.getWorkspace(DEFAULT_WORKSPACE_ID).state;
    const clientId = ws.clients[0].id;
    const dealId = ws.deals[0].id;
    const order = ws.orders[0];
    const empId = ws.employees.find((e) => e.status === 'active')?.id ?? ws.employees[0].id;
    const existingConvId = ws.ai.conversations[0].id;
    const existingRuleId = ws.ai.workflowRules[0].id;

    // Default policy uses 'approval' for write/workflow/external_message/sensitive -> verify gating FIRST
    const ownerAgent = { type: 'agent' as const, id: 'agent-test', role: 'owner' as const };
    const gatedCreate = await agentToolRegistry.execute({
      db,
      name: 'createTask',
      args: { title: 'Gated task test' },
      workspaceId: DEFAULT_WORKSPACE_ID,
      actor: ownerAgent,
    });
    assert.equal(gatedCreate.status, 'approval_required');
    assert.ok(gatedCreate.approval?.id);

    // Enable auto-run policy temporarily in DEFAULT_WORKSPACE_ID permissions to test actual DB execution of write/automation tools
    const latestSnap = db.getWorkspace(DEFAULT_WORKSPACE_ID);
    latestSnap.state.ai.permissions = {
      ...latestSnap.state.ai.permissions,
      read: 'auto',
      analyze: 'auto',
      draft: 'auto',
      write: 'auto',
      workflow: 'auto',
      external_message: 'auto',
      sensitive: 'approval', // Always locked to approval
    };
    db.saveWorkspace(latestSnap.state, latestSnap.version, DEFAULT_WORKSPACE_ID);

    const ownerBypass = { type: 'user' as const, id: 'owner@test.ru', role: 'owner' as const, bypassApproval: true };
    const empActor = { type: 'agent' as const, id: 'emp@test.ru', role: 'employee' as const };

    // Record every tool executed so we assert 32/32 coverage
    const verifiedTools = new Set<string>();
    const runTool = async (name: string, args: Record<string, unknown>, actor: typeof ownerAgent | typeof ownerBypass | typeof empActor = ownerBypass, wsId = DEFAULT_WORKSPACE_ID, idemKey?: string) => {
      const res = await agentToolRegistry.execute({ db, name, args, actor, workspaceId: wsId, idempotencyKey: idemKey });
      assert.equal(res.ok, true, `Tool ${name} failed: ${JSON.stringify(res.result)}`);
      verifiedTools.add(name);
      return res;
    };

    // --- Read Tools (14) ---
    const sc = await runTool('searchCustomers', { query: ws.clients[0].name.slice(0, 4) });
    assert.equal((sc.result.count as number) >= 1, true);
    assert.equal(JSON.stringify(sc.result).includes('cli-other-secret'), false);

    await runTool('getCustomer', { clientId });
    await runTool('getCustomerHistory', { clientId });
    await runTool('searchDeals', { query: '' });
    await runTool('getDeal', { dealId });
    await runTool('getOrder', { orderIdOrNumber: order.number });
    await runTool('getOrderDetails', { orderId: order.id });
    await runTool('getProductionStatus', {});
    await runTool('getEmployeeWorkload', {});
    await runTool('getTasks', {});
    await runTool('getFinanceSummary', {});
    await runTool('getCompanyMetrics', {});
    await runTool('searchCompanyDocuments', { query: '' });
    const sk = await runTool('searchCompanyKnowledge', { query: 'Регламент' });
    assert.equal((sk.result.count as number) >= 1, true);

    // Cross-tenant read must fail cleanly
    const crossRead = await agentToolRegistry.execute({
      db,
      name: 'getCustomer',
      args: { clientId: 'cli-other-secret' },
      workspaceId: DEFAULT_WORKSPACE_ID,
      actor: ownerBypass,
    });
    assert.equal(crossRead.ok, false);

    // Missing required parameter fails with validation error
    const missingArg = await agentToolRegistry.execute({
      db,
      name: 'createTask',
      args: {},
      workspaceId: DEFAULT_WORKSPACE_ID,
      actor: ownerBypass,
    });
    assert.equal(missingArg.ok, false);
    assert.equal(missingArg.status, 'error');

    // --- Action Tools (9) ---
    const t1 = await runTool('createTask', { title: 'Audit 32 tool task', priority: 'high' }, ownerBypass, DEFAULT_WORKSPACE_ID, 'idem-t1');
    const createdTaskId = String(t1.result.entityId);
    // Replay with same idempotencyKey must deduplicate without creating second task
    const tasksCountAfterFirst = db.getWorkspace(DEFAULT_WORKSPACE_ID).state.tasks.length;
    const t1Replay = await runTool('createTask', { title: 'Audit 32 tool task', priority: 'high' }, ownerBypass, DEFAULT_WORKSPACE_ID, 'idem-t1');
    assert.equal(t1Replay.result.deduplicated, true);
    assert.equal(db.getWorkspace(DEFAULT_WORKSPACE_ID).state.tasks.length, tasksCountAfterFirst);

    await runTool('updateTask', { taskId: createdTaskId, status: 'in_progress', description: 'Updated by audit' });
    await runTool('assignTask', { taskId: createdTaskId, assigneeId: empId });
    await runTool('addCustomerNote', { clientId, summary: 'Контакт в рамках аудита 32 инструментов', type: 'call' });
    await runTool('createFollowUp', { clientId, title: 'Контрольный звонок по аудиту' });
    await runTool('updateDealStage', { dealId, stage: 'negotiation' });
    assert.equal(db.getWorkspace(DEFAULT_WORKSPACE_ID).state.deals.find((d) => d.id === dealId)?.stage, 'negotiation');
    await runTool('updateOrderStatus', { orderId: order.id, status: 'in_production' });
    assert.equal(db.getWorkspace(DEFAULT_WORKSPACE_ID).state.orders.find((o) => o.id === order.id)?.status, 'in_production');
    await runTool('flagBusinessRisk', { title: 'Риск по поставке', moduleId: 'production', targetEntityId: order.id, reasoning: 'Проверка риска' });
    await runTool('createApprovalRequest', {
      title: 'Manual approval request test',
      description: 'Requested via tool',
      reasoning: 'Needs owner review',
      moduleId: 'sales',
      permissionLevel: 'write',
    });

    // --- Communication Tools (5) ---
    // Employee must succeed on communication read/analyze tools!
    await runTool('getConversation', { conversationId: existingConvId }, empActor);
    await runTool('searchConversations', { query: '' }, empActor);
    const clsRes = await runTool('classifyIncomingMessage', { text: 'Срочно жалоба на брак!' }, empActor);
    assert.equal(clsRes.result.shouldEscalate, true);

    await runTool('draftCustomerReply', { conversationId: existingConvId, draftText: 'Здравствуйте, заказ в работе.' });
    const sendLocal = await runTool('sendCustomerMessage', { conversationId: existingConvId, text: 'Ответ клиенту' });
    assert.equal(sendLocal.result.deliveredExternally, false);
    assert.equal(sendLocal.result.deliveryStatus, 'local_only');

    // --- Automation Tools (4) ---
    const createdAuto = await runTool('createAutomation', {
      name: 'Audit Rule',
      trigger: 'new_lead',
      actionSummary: 'Создать задачу менеджеру',
    });
    const newRuleId = String(createdAuto.result.entityId);
    await runTool('disableAutomation', { ruleId: existingRuleId });
    assert.equal(db.getWorkspace(DEFAULT_WORKSPACE_ID).state.ai.workflowRules.find((r) => r.id === existingRuleId)?.enabled, false);
    await runTool('enableAutomation', { ruleId: existingRuleId });
    assert.equal(db.getWorkspace(DEFAULT_WORKSPACE_ID).state.ai.workflowRules.find((r) => r.id === existingRuleId)?.enabled, true);
    await runTool('disableAutomation', { ruleId: newRuleId });
    await runTool('getAutomationHistory', { limit: 10 }, empActor);

    // RBAC denial checks for employee on privileged tools
    for (const restrictedTool of [
      { name: 'createAutomation', args: { name: 'X', trigger: 'new_lead', actionSummary: 'Y' } },
      { name: 'enableAutomation', args: { ruleId: existingRuleId } },
      { name: 'disableAutomation', args: { ruleId: existingRuleId } },
      { name: 'flagBusinessRisk', args: { title: 'Risk', moduleId: 'sales', reasoning: 'Test' } },
      { name: 'sendCustomerMessage', args: { conversationId: existingConvId, text: 'Hi' } },
    ]) {
      const denied = await agentToolRegistry.execute({
        db,
        name: restrictedTool.name,
        args: restrictedTool.args,
        workspaceId: DEFAULT_WORKSPACE_ID,
        actor: empActor,
      });
      assert.equal(denied.status, 'denied', `Employee should be denied ${restrictedTool.name}`);
    }

    // Prove ALL 32 registered tools were executed & asserted
    assert.equal(verifiedTools.size, 32, `Covered ${verifiedTools.size}/32 tools`);
    // Prove ws-other remained completely clean (no new tasks leaked into ws-other)
    assert.equal(db.getWorkspace('ws-other').state.tasks.length, 0);
  } finally {
    db.close();
  }
});

test('P3.2: End-to-end Company AI orchestrator multi-turn tool call -> pending approval -> owner approve -> DB mutation + immutable audit', async () => {
  const dbFile = tmpDbPath('p32-e2e');
  const srv = await startTestServer(dbFile);
  try {
    const setupRes = await fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@ai-e2e.ru', name: 'Owner', password: 'StrongPassword1!' }),
    });
    assert.equal(setupRes.status, 201);
    const { token: ownerToken } = (await setupRes.json()) as { token: string };

    // Stateful mock Gemini client modeling 2 tool-calling rounds + final response
    let callCounter = 0;
    const capturedInputs: unknown[] = [];
    const mockAi = {
      interactions: {
        create: async (req: { input: unknown[] }) => {
          callCounter += 1;
          capturedInputs.push(req.input);
          if (callCounter === 1) {
            return {
              steps: [
                { type: 'thought', content: 'Нужно проверить клиентов и создать задачу.' },
                { type: 'function_call', id: 'call-1', name: 'searchCustomers', arguments: { query: '' } },
                {
                  type: 'function_call',
                  id: 'call-2',
                  name: 'createTask',
                  arguments: { title: 'Связаться по договору E2E', priority: 'high', reasoning: 'План Company AI' },
                },
              ],
              output_text: '',
            };
          }
          return {
            steps: [],
            output_text: 'Клиенты проверены, задача «Связаться по договору E2E» поставлена в очередь одобрений.',
          };
        },
      },
    };

    const tasksBefore = srv.db.getWorkspace(DEFAULT_WORKSPACE_ID).state.tasks.length;

    const orchRes = await runCompanyAiOrchestrator({
      ai: mockAi as never,
      db: srv.db,
      workspaceId: DEFAULT_WORKSPACE_ID,
      actorId: 'owner@ai-e2e.ru',
      actorRole: 'owner',
      question: 'Проверь клиентов и поставь задачу связаться по договору',
    });

    assert.equal(orchRes.roundsUsed, 2);
    assert.equal(orchRes.executedTools.length, 2);
    assert.equal(orchRes.executedTools[0].status, 'executed');
    assert.equal(orchRes.executedTools[1].status, 'approval_required');
    const aprId = orchRes.executedTools[1].approvalId;
    assert.ok(aprId, 'Orchestrator must return created approvalId');

    // Verify step/call_id linkage in second round input
    const secondInput = capturedInputs[1] as Array<Record<string, unknown>>;
    assert.equal(secondInput.some((s) => s.type === 'function_result' && s.call_id === 'call-1'), true);
    assert.equal(secondInput.some((s) => s.type === 'function_result' && s.call_id === 'call-2'), true);

    // Task must NOT be created before human approval
    assert.equal(srv.db.getWorkspace(DEFAULT_WORKSPACE_ID).state.tasks.length, tasksBefore);

    // Owner approves via HTTP API
    const decideRes = await fetch(`${srv.baseUrl}/api/approvals/${aprId}/decide`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(decideRes.status, 200);
    const decideJson = (await decideRes.json()) as { status: string };
    assert.equal(decideJson.status, 'completed');

    // Task is now persisted in DB + immutable audit has both approval request & execution
    const tasksAfter = srv.db.getWorkspace(DEFAULT_WORKSPACE_ID).state.tasks;
    assert.equal(tasksAfter.length, tasksBefore + 1);
    assert.equal(tasksAfter.some((t) => t.title === 'Связаться по договору E2E'), true);

    const audits = srv.db.listAudit(DEFAULT_WORKSPACE_ID, 20);
    assert.equal(audits.some((a) => a.approvalId === aprId && a.status === 'pending'), true);
    assert.equal(audits.some((a) => a.approvalId === aprId && a.status === 'ok'), true);
  } finally {
    await srv.close();
  }
});

test('P4: Live Telegram/WhatsApp verification probes, WHATSAPP_API_TOKEN/WHATSAPP_TOKEN unification, outbound delivery, and webhook hardening', async () => {
  const prevTg = process.env.TELEGRAM_BOT_TOKEN;
  const prevWa = process.env.WHATSAPP_API_TOKEN;
  const prevWaAlias = process.env.WHATSAPP_TOKEN;
  const prevWaPhone = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const prevWaSecret = process.env.WHATSAPP_APP_SECRET;

  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.WHATSAPP_API_TOKEN;
  delete process.env.WHATSAPP_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;

  const dbFile = tmpDbPath('p4-channels');
  const srv = await startTestServer(dbFile);

  try {
    // 1. Unconfigured channels NEVER fake 'connected'
    const tgMissing = await verifyTelegramConnection();
    assert.equal(tgMissing.ok, false);
    assert.equal(tgMissing.state, 'disconnected');

    const waMissing = await verifyWhatsAppConnection();
    assert.equal(waMissing.ok, false);
    assert.equal(waMissing.state, 'disconnected');

    // 2. Configured channels report 'error' when provider fails and 'connected' ONLY on real 200 JSON response
    process.env.TELEGRAM_BOT_TOKEN = '123:tg-mock';
    process.env.WHATSAPP_TOKEN = 'wa-alias-token'; // Also test alias unification
    process.env.WHATSAPP_PHONE_NUMBER_ID = '999888777';

    const failFetch = (async () =>
      new Response(JSON.stringify({ ok: false, description: 'Unauthorized', error: { message: 'Invalid token' } }), {
        status: 401,
      })) as typeof fetch;

    const tgFail = await verifyTelegramConnection(failFetch);
    assert.equal(tgFail.ok, false);
    assert.equal(tgFail.state, 'error');

    const waFail = await verifyWhatsAppConnection(failFetch);
    assert.equal(waFail.ok, false);
    assert.equal(waFail.state, 'error');

    const okFetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('api.telegram.org')) {
        return new Response(JSON.stringify({ ok: true, result: { username: 'company_os_bot' } }), { status: 200 });
      }
      if (u.includes('graph.facebook.com')) {
        return new Response(JSON.stringify({ id: '999888777', display_phone_number: '+7 900 123-45-67' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const verifyAll = await verifyChannelConnections(undefined, okFetch);
    assert.equal(verifyAll.results.telegram.ok, true);
    assert.equal(verifyAll.results.telegram.state, 'connected');
    assert.equal(verifyAll.results.whatsapp.ok, true);
    assert.equal(verifyAll.results.whatsapp.state, 'connected');

    // 3. Outbound delivery formatting + error capture for Telegram & WhatsApp
    const sendFetchOk = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('sendMessage')) {
        return new Response(JSON.stringify({ ok: true, result: { message_id: 777 } }), { status: 200 });
      }
      if (u.includes('/messages')) {
        return new Response(JSON.stringify({ messages: [{ id: 'wamid.out.999' }] }), { status: 200 });
      }
      return new Response('{}', { status: 500 });
    }) as typeof fetch;

    const tgSend = await sendExternalMessage({ channel: 'telegram', recipient: '100500', text: 'Привет!' }, sendFetchOk);
    assert.equal(tgSend.delivered, true);
    assert.equal(tgSend.externalMessageId, '777');

    const waSend = await sendExternalMessage({ channel: 'whatsapp', recipient: '79001112233', text: 'Заказ готов' }, sendFetchOk);
    assert.equal(waSend.delivered, true);
    assert.equal(waSend.externalMessageId, 'wamid.out.999');

    // 4. HTTP RBAC on /api/channels/verify & sender-spoofing quarantine
    const setupRes = await fetch(`${srv.baseUrl}/api/auth/setup-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@p4.ru', name: 'Owner', password: 'StrongPassword1!' }),
    });
    const { token: ownerToken } = (await setupRes.json()) as { token: string };

    const invRes = await fetch(`${srv.baseUrl}/api/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'emp@p4.ru', role: 'employee' }),
    });
    const { inviteToken } = (await invRes.json()) as { inviteToken: string };
    const accRes = await fetch(`${srv.baseUrl}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteToken, name: 'Emp', password: 'EmpPassword1!' }),
    });
    const { token: empToken } = (await accRes.json()) as { token: string };

    const empVerify = await fetch(`${srv.baseUrl}/api/channels/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${empToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'email' }),
    });
    assert.equal(empVerify.status, 403);

    const ownerVerify = await fetch(`${srv.baseUrl}/api/channels/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'email' }),
    });
    assert.equal(ownerVerify.status, 200);
    const verifyJson = (await ownerVerify.json()) as { results: { email: { state: string } } };
    assert.equal(verifyJson.results.email.state, 'disconnected');

    // Sender spoofing test: bind CRM webhook sender to cli-1, send payload claiming clientId: 'cli-victim' -> quarantine!
    process.env.CRM_WEBHOOK_SECRET = 'crm-spoof-secret';
    srv.db.bindChannelClient(DEFAULT_WORKSPACE_ID, 'crm_webhook', 'ext-crm-sender', 'cli-1');
    const spoofBody = JSON.stringify({
      externalMessageId: 'crm-evt-spoof-1',
      senderId: 'ext-crm-sender',
      clientId: 'cli-victim',
      text: 'Подмена клиента в CRM webhook',
    });
    const spoofSig = 'sha256=' + crypto.createHmac('sha256', 'crm-spoof-secret').update(Buffer.from(spoofBody, 'utf8')).digest('hex');
    const spoofHookRes = await fetch(`${srv.baseUrl}/api/webhooks/crm_webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': spoofSig },
      body: spoofBody,
    });
    assert.equal(spoofHookRes.status, 202);
    const spoofHookJson = (await spoofHookRes.json()) as { quarantinedCount: number; enqueuedEvents: string[] };
    assert.equal(spoofHookJson.quarantinedCount, 1);
    assert.equal(spoofHookJson.enqueuedEvents.length, 0);
  } finally {
    if (prevTg === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prevTg;
    if (prevWa === undefined) delete process.env.WHATSAPP_API_TOKEN;
    else process.env.WHATSAPP_API_TOKEN = prevWa;
    if (prevWaAlias === undefined) delete process.env.WHATSAPP_TOKEN;
    else process.env.WHATSAPP_TOKEN = prevWaAlias;
    if (prevWaPhone === undefined) delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    else process.env.WHATSAPP_PHONE_NUMBER_ID = prevWaPhone;
    if (prevWaSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = prevWaSecret;
    delete process.env.CRM_WEBHOOK_SECRET;
    await srv.close();
  }
});
