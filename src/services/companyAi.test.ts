import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedWorkspace } from '../data/seedData';
import {
  buildAgentWorkspaceContext,
  detectCompanyAlerts,
} from './agentContextService';
import { companyEventBus, createCompanyEvent } from './eventBus';
import { checkPermission, requiresHumanApproval } from './permissionService';
import { processCompanyEvent, runLiveEventScan } from './workflowEngine';

test('permissionService never allows auto-approval for sensitive actions', () => {
  const state = createSeedWorkspace();
  const unsafePolicy = {
    ...state.ai.permissions,
    sensitive: 'auto' as const,
  };
  assert.equal(checkPermission(unsafePolicy, 'sensitive'), 'approval');
  assert.equal(requiresHumanApproval(unsafePolicy, 'sensitive'), true);
  assert.equal(checkPermission(state.ai.permissions, 'read'), 'auto');
  assert.equal(requiresHumanApproval(state.ai.permissions, 'read'), false);
  assert.equal(checkPermission(state.ai.permissions, 'external_message'), 'approval');
});

test('eventBus delivers specific and wildcard events and supports unsubscribe', () => {
  const received: string[] = [];
  const unsubSpecific = companyEventBus.subscribe('new_lead', (evt) => {
    received.push(`lead:${evt.id}`);
  });
  const unsubAll = companyEventBus.subscribe('*', (evt) => {
    received.push(`all:${evt.type}`);
  });

  const event = createCompanyEvent({
    type: 'new_lead',
    title: 'Новый лид',
    description: 'Заявка с сайта',
    severity: 'info',
    moduleId: 'sales',
    source: 'user_action',
  });

  companyEventBus.emit(event);
  assert.deepEqual(received, [`lead:${event.id}`, `all:new_lead`]);

  unsubSpecific();
  unsubAll();
  companyEventBus.emit(event);
  assert.equal(received.length, 2);
});

test('detectCompanyAlerts identifies vacation production risk, unanswered comms, and idle deals', () => {
  const state = createSeedWorkspace();
  const alerts = detectCompanyAlerts(state, '2026-12-26T12:00:00Z');

  assert.ok(
    alerts.some((a) => a.entityId === 'prdjob-2' && a.severity === 'critical'),
    'expected critical alert for production job assigned to employee on vacation',
  );
  assert.ok(
    alerts.some((a) => a.category === 'comms' && a.entityId === 'cli-4'),
    'expected unanswered customer message alert for cli-4',
  );
  assert.ok(
    alerts.some((a) => a.category === 'sales' && a.entityId === 'deal-5'),
    'expected inactive deal alert for deal-5',
  );
  assert.ok(
    alerts.some((a) => a.category === 'finance'),
    'expected planned payment alert',
  );
});

test('detectCompanyAlerts flags negative net profit KPI deviation', () => {
  const state = createSeedWorkspace();
  state.transactions.push({
    id: 'tx-huge-loss',
    date: '2026-12-24',
    type: 'expense',
    category: 'Сырьё',
    description: 'Экстренная закупка',
    amount: 20_000_000,
    status: 'completed',
    createdAt: '2026-12-24T10:00:00Z',
    updatedAt: '2026-12-24T10:00:00Z',
  });

  const alerts = detectCompanyAlerts(state, '2026-12-26T12:00:00Z');
  assert.equal(alerts[0]?.id, 'al-kpi-loss');
  assert.equal(alerts[0]?.severity, 'critical');
});

test('buildAgentWorkspaceContext returns grounded IDs and honest channel flags', () => {
  const state = createSeedWorkspace();
  const context = buildAgentWorkspaceContext(state);

  assert.equal(context.connectedChannels.email, false);
  assert.equal(context.connectedChannels.telegram, false);
  assert.equal(context.connectedChannels.whatsapp, false);
  assert.ok(context.orders.some((o) => o.id === 'ord-1'));
  assert.ok(context.productionJobs.some((j) => j.id === 'prdjob-2'));
  assert.ok(context.pendingApprovals.length >= 2);
});

test('processCompanyEvent queues approval under approval policy', () => {
  const state = createSeedWorkspace();
  const event = createCompanyEvent({
    type: 'production_delay',
    title: 'Задержка покраски ПР-401',
    description: 'Не хватает порошковой краски.',
    severity: 'critical',
    moduleId: 'production',
    entityId: 'prdjob-1',
    responsibleEmployeeId: 'emp-3',
    source: 'user_action',
  });

  const result = processCompanyEvent(state, event);
  assert.equal(result.newEvents.length, 1);
  assert.equal(result.newEvents[0].processed, true);
  assert.equal(result.createdTasks.length, 0);
  assert.equal(result.newApprovals.length, 1);
  assert.equal(result.newApprovals[0].status, 'pending');
  assert.equal(result.newAuditEntries[0].approvalStatus, 'pending');
});

test('processCompanyEvent auto-creates task when policy is auto and rule allows low-risk auto-run', () => {
  const state = createSeedWorkspace();
  state.ai.permissions.write = 'auto';
  const prodRule = state.ai.workflowRules.find((r) => r.id === 'wf-prod-delay');
  assert.ok(prodRule);
  prodRule.autoRunLowRisk = true;

  const event = createCompanyEvent({
    type: 'production_delay',
    title: 'Простой линии',
    description: 'Плановая замена ножа гильотины.',
    severity: 'warning',
    moduleId: 'production',
    entityId: 'prdjob-3',
    responsibleEmployeeId: 'emp-3',
    source: 'system_scan',
  });

  const result = processCompanyEvent(state, event);
  assert.equal(result.createdTasks.length, 1);
  assert.equal(result.newApprovals.length, 0);
  assert.equal(result.newAuditEntries[0].approvalStatus, 'auto_executed');
});

test('processCompanyEvent blocks action and logs rejection when permission is denied', () => {
  const state = createSeedWorkspace();
  state.ai.permissions.write = 'denied';

  const event = createCompanyEvent({
    type: 'deal_inactivity',
    title: 'Сделка без ответа',
    description: 'Нет касаний 7 дней.',
    severity: 'warning',
    moduleId: 'sales',
    entityId: 'deal-5',
    source: 'system_scan',
  });

  const result = processCompanyEvent(state, event);
  assert.equal(result.createdTasks.length, 0);
  assert.equal(result.newApprovals.length, 0);
  assert.equal(result.newAuditEntries[0].approvalStatus, 'rejected');
});

test('runLiveEventScan deduplicates already pending approvals for the same entity', () => {
  const state = createSeedWorkspace();
  // apr-1 already targets ord-2; add a pending approval explicitly targeting prdjob-2
  state.ai.approvals.push({
    id: 'apr-existing',
    createdAt: '2026-12-26T00:00:00Z',
    updatedAt: '2026-12-26T00:00:00Z',
    source: 'workflow',
    trigger: 'production_delay',
    actionType: 'create_task',
    permissionLevel: 'write',
    title: 'Уже в очереди',
    description: 'Дубликат не должен создаваться',
    reasoning: 'Проверка дедупликации',
    moduleId: 'production',
    targetEntityId: 'prdjob-2',
    status: 'pending',
  });

  const scan = runLiveEventScan(state, '2026-12-26T12:00:00Z');
  assert.ok(
    !scan.newApprovals.some((a) => a.targetEntityId === 'prdjob-2'),
    'expected scan not to duplicate pending approval for prdjob-2',
  );
  assert.ok(scan.newEvents.length > 0, 'expected scan to detect other live alerts');
});
