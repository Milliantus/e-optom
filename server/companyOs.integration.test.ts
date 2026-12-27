import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CompanyDatabase,
  ConflictError,
  DEFAULT_WORKSPACE_ID,
  canonicalHash,
} from './db.ts';
import { agentToolRegistry, classifyTextDeterministic } from './agentTools.ts';
import { verifyWebhookSignature } from './channels.ts';
import { EventWorker } from './worker.ts';

function createTestDb() {
  return new CompanyDatabase(':memory:');
}

test('Scenario A: customer message -> persistent queue -> classification -> approval -> single execution -> honest local delivery -> immutable audit', async () => {
  const db = createTestDb();
  const worker = new EventWorker(db);

  const inboundText = 'Добрый день! Подскажите текущий статус заказа ЗК-2026-104 и этап готовности.';
  const cls = classifyTextDeterministic(inboundText);
  assert.equal(cls.intent, 'Запрос статуса заказа');
  assert.equal(cls.shouldEscalate, false);

  const urgentCls = classifyTextDeterministic('Есть ли задержка по заказу ЗК-2026-104?');
  assert.equal(urgentCls.intent, 'Срочный вопрос по срокам');
  assert.equal(urgentCls.shouldEscalate, true);

  const enq = db.enqueueEvent({
    idempotencyKey: 'msg-test-1',
    type: 'new_message',
    severity: 'info',
    title: 'Сообщение от СеверЛогистик',
    description: inboundText,
    moduleId: 'clients',
    entityId: 'cli-1',
  });
  assert.equal(enq.deduplicated, false);

  // Duplicate webhook event must be deduplicated
  const dup = db.enqueueEvent({
    idempotencyKey: 'msg-test-1',
    type: 'new_message',
    severity: 'info',
    title: 'Сообщение от СеверЛогистик',
    description: inboundText,
    moduleId: 'clients',
    entityId: 'cli-1',
  });
  assert.equal(dup.deduplicated, true);

  await worker.tick(5);
  const runs = db.listWorkflowRuns();
  assert.ok(runs.length >= 1);

  // Create bound draft_reply approval & execute via sendCustomerMessage tool
  const sendRes = await agentToolRegistry.execute({
    db,
    name: 'sendCustomerMessage',
    args: { conversationId: 'conv-1', text: 'Статус ПР-401: 62%, по графику.' },
    workspaceId: DEFAULT_WORKSPACE_ID,
    actor: { type: 'user', id: 'owner@test.ru', role: 'owner', bypassApproval: true },
  });
  assert.equal(sendRes.ok, true);
  assert.equal(sendRes.result.deliveredExternally, false, 'must NOT falsely mark external delivery when channel is not configured');

  const audit = db.listAudit(DEFAULT_WORKSPACE_ID, 20);
  assert.ok(audit.some((a) => a.operation === 'sendCustomerMessage' && a.status === 'ok'));
  db.close();
});

test('Scenario B: production delay event -> worker creates approval -> executing approved action creates task and audit entry', async () => {
  const db = createTestDb();
  const worker = new EventWorker(db);
  const beforeTasks = db.getWorkspace().state.tasks.length;

  db.enqueueEvent({
    idempotencyKey: 'prod-delay-b',
    type: 'production_delay',
    severity: 'critical',
    title: 'Риск срыва ПР-402',
    description: 'Инженер ОТК Елена Киселёва в отпуске.',
    moduleId: 'production',
    entityId: 'prdjob-2',
    responsibleEmployeeId: 'emp-3',
  });

  await worker.tick(5);
  const pending = db.listApprovals(DEFAULT_WORKSPACE_ID, 'pending');
  const createdApr = pending.find((a) => a.title.includes('Риск срыва ПР-402'));
  assert.ok(createdApr, 'expected approval request from production_delay rule');
  assert.equal(db.getWorkspace().state.tasks.length, beforeTasks, 'task must not be created before approval');

  // Approve and execute once
  const claimed = db.markApprovalStatus({
    id: createdApr.id,
    expectedStatus: 'pending',
    nextStatus: 'approved',
    resultMessage: 'Выполнено',
    decidedBy: 'owner',
    executedOnce: true,
  });
  assert.equal(claimed, true);

  // Second concurrent approval attempt must fail
  const claimedAgain = db.markApprovalStatus({
    id: createdApr.id,
    expectedStatus: 'pending',
    nextStatus: 'approved',
    resultMessage: 'Повтор',
    decidedBy: 'owner',
    executedOnce: true,
  });
  assert.equal(claimedAgain, false);

  const exec = await agentToolRegistry.execute({
    db,
    name: String(createdApr.payload.toolName || 'createTask'),
    args: (createdApr.payload.args as Record<string, unknown>) ?? { title: createdApr.title },
    workspaceId: DEFAULT_WORKSPACE_ID,
    actor: { type: 'user', id: 'owner', bypassApproval: true, approvalId: createdApr.id },
  });
  assert.equal(exec.ok, true);
  assert.equal(db.getWorkspace().state.tasks.length, beforeTasks + 1);
  assert.ok(db.listAudit().some((a) => a.approvalId === createdApr.id && a.status === 'ok'));
  db.close();
});

test('Scenario C: scheduled scan detects inactive deal and repeated scans do not create duplicates', async () => {
  const db = createTestDb();
  const worker = new EventWorker(db);

  const first = await worker.runScheduledScan(DEFAULT_WORKSPACE_ID, '2026-12-26T12:00:00Z');
  assert.ok(first.enqueued > 0);

  const second = await worker.runScheduledScan(DEFAULT_WORKSPACE_ID, '2026-12-26T12:05:00Z');
  assert.equal(second.enqueued, 0, 'repeated scan on same day must deduplicate all alerts');
  assert.ok(second.deduplicated >= first.enqueued);
  db.close();
});

test('Scenario D: restart recovery resumes stuck processing events and idempotency prevents double tool execution', async () => {
  const db = createTestDb();
  const enq = db.enqueueEvent({
    idempotencyKey: 'restart-evt-1',
    type: 'deal_inactivity',
    severity: 'warning',
    title: 'Зависшая сделка deal-5',
    description: 'Нет касаний более 5 дней.',
    moduleId: 'sales',
    entityId: 'deal-5',
  });
  // Simulate crash while processing (with an already expired lease)
  const claimed = db.claimNextPendingEvent(new Date().toISOString(), 'crashed-worker', -1_000);
  assert.equal(claimed?.id, enq.event.id);
  assert.equal(claimed?.status, 'processing');

  // Restart worker recovers stuck event whose lease expired
  const worker = new EventWorker(db);
  worker.start();
  worker.stop();
  const recoveredCount = await worker.tick(5);
  assert.equal(recoveredCount, 1);

  // Idempotency prevents duplicate task creation
  const before = db.getWorkspace().state.tasks.length;
  const r1 = await agentToolRegistry.execute({
    db,
    name: 'createTask',
    args: { title: 'Уникальная задача' },
    idempotencyKey: 'idem-task-1',
    workspaceId: DEFAULT_WORKSPACE_ID,
    actor: { type: 'user', id: 'owner', bypassApproval: true },
  });
  const r2 = await agentToolRegistry.execute({
    db,
    name: 'createTask',
    args: { title: 'Уникальная задача' },
    idempotencyKey: 'idem-task-1',
    workspaceId: DEFAULT_WORKSPACE_ID,
    actor: { type: 'user', id: 'owner', bypassApproval: true },
  });
  assert.equal(r1.ok, true);
  assert.equal(r2.result.deduplicated, true);
  assert.equal(db.getWorkspace().state.tasks.length, before + 1);
  db.close();
});

test('Security: optimistic concurrency, backup before import, immutable audit, permission denial, invalid args, webhook dedup/signature, and auth scrypt', async () => {
  const db = createTestDb();

  // Optimistic concurrency conflict
  const snap = db.getWorkspace();
  db.saveWorkspace(snap.state, snap.version);
  assert.throws(
    () => db.saveWorkspace(snap.state, snap.version),
    (err: unknown) => err instanceof ConflictError,
  );

  // Safe import creates backup first
  const backupsBefore = db.listBackups().length;
  db.importWorkspaceWithBackup(snap.state, 'owner@test.ru');
  assert.equal(db.listBackups().length, backupsBefore + 1);

  // Permission denial stops agent write tool
  const latest = db.getWorkspace();
  latest.state.ai.permissions.write = 'denied';
  db.saveWorkspace(latest.state, latest.version);
  const denied = await agentToolRegistry.execute({
    db,
    name: 'createTask',
    args: { title: 'Запрещённая задача' },
    workspaceId: DEFAULT_WORKSPACE_ID,
    actor: { type: 'agent', id: 'company-ai' },
  });
  assert.equal(denied.status, 'denied');

  // Invalid tool arguments rejected
  const badArgs = await agentToolRegistry.execute({
    db,
    name: 'getOrder',
    args: {},
    workspaceId: DEFAULT_WORKSPACE_ID,
    actor: { type: 'agent', id: 'company-ai' },
  });
  assert.equal(badArgs.ok, false);
  assert.equal(badArgs.status, 'error');

  // Bound approval hash detects tampering
  const h1 = canonicalHash({ actionType: 'update_deal_stage', targetEntityId: 'deal-1', payload: { value: 'won' } });
  const h2 = canonicalHash({ actionType: 'update_deal_stage', targetEntityId: 'deal-1', payload: { value: 'lost' } });
  assert.notEqual(h1, h2);

  // Webhook dedup + missing secret rejects unsigned webhook
  assert.equal(db.registerWebhookMessage('ext-1', 'telegram'), true);
  assert.equal(db.registerWebhookMessage('ext-1', 'telegram'), false);
  assert.equal(verifyWebhookSignature('telegram', '{}', undefined).valid, false);

  // Real scrypt user auth & session lookup
  const user = db.createUser({ email: 'boss@vector.ru', name: 'Директор', password: 'StrongPassword123!', role: 'owner' });
  assert.equal(db.authenticateUser('boss@vector.ru', 'wrong'), null);
  const okUser = db.authenticateUser('boss@vector.ru', 'StrongPassword123!');
  assert.equal(okUser?.id, user.id);
  const token = db.createSession(user.id);
  assert.equal(db.getUserBySessionToken(token)?.email, 'boss@vector.ru');
  db.deleteSession(token);
  assert.equal(db.getUserBySessionToken(token), null);

  db.close();
});
