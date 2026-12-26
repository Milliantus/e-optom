import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedWorkspace } from '../data/seedData.ts';
import { mergeWorkspaceStates } from './serverDataService.ts';

test('Scenario H: 3-way merge preserves non-conflicting additions from both local and server', () => {
  const base = createSeedWorkspace();
  const local = structuredClone(base);
  const server = structuredClone(base);

  local.tasks.push({
    id: 'tsk-local-only',
    title: 'Local task',
    moduleId: 'tasks',
    assigneeId: '',
    status: 'todo',
    priority: 'medium',
    dueDate: '2026-12-30',
    description: '',
    createdAt: '2026-12-26T10:00:00Z',
    updatedAt: '2026-12-26T10:00:00Z',
  });
  server.tasks.push({
    id: 'tsk-server-only',
    title: 'Server task',
    moduleId: 'tasks',
    assigneeId: '',
    status: 'todo',
    priority: 'high',
    dueDate: '2026-12-31',
    description: '',
    createdAt: '2026-12-26T10:01:00Z',
    updatedAt: '2026-12-26T10:01:00Z',
  });

  const { merged, hasHardConflict } = mergeWorkspaceStates(base, local, server);
  assert.equal(hasHardConflict, false);
  assert.equal(merged.tasks.some((t) => t.id === 'tsk-local-only'), true);
  assert.equal(merged.tasks.some((t) => t.id === 'tsk-server-only'), true);
});

test('Scenario H: 3-way merge flags hard conflict on concurrent edit of same record and preserves server approvals', () => {
  const base = createSeedWorkspace();
  const local = structuredClone(base);
  const server = structuredClone(base);

  const taskId = base.tasks[0].id;
  local.tasks[0].title = 'Local Edit';
  local.tasks[0].updatedAt = '2026-12-26T12:00:00Z';
  server.tasks[0].title = 'Server Edit';
  server.tasks[0].updatedAt = '2026-12-26T12:05:00Z';
  server.ai.approvals = [
    {
      ...server.ai.approvals[0],
      id: 'apr-server-auth',
      status: 'completed',
    },
  ];

  const { merged, hasHardConflict, conflictedCollections } = mergeWorkspaceStates(base, local, server);
  assert.equal(hasHardConflict, true);
  assert.equal(conflictedCollections.includes('tasks'), true);
  assert.equal(merged.tasks.find((t) => t.id === taskId)?.title, 'Server Edit');
  assert.equal(merged.ai.approvals[0].id, 'apr-server-auth');
});

test('Scenario H2 (P2): 3-way merge covers modules, edges, clients, orders, deals, workflowRules, conversations, logs and singletons', () => {
  const base = createSeedWorkspace();
  const local = structuredClone(base);
  const server = structuredClone(base);

  // Local adds a custom module, a client, and chat message
  local.modules.push({
    id: 'mod-local',
    name: 'Локальный модуль',
    shortName: 'Локал',
    description: 'Добавлен офлайн',
    icon: 'box',
    accent: '#3b82f6',
    x: 100,
    y: 100,
    isCore: false,
    isCustom: true,
    category: 'operations',
  });
  local.clients.push({
    id: 'cli-local',
    name: 'Локальный Клиент',
    segment: 'Enterprise',
    contactPerson: 'Анна',
    email: 'local@client.ru',
    phone: '+79990001122',
    status: 'active',
    ownerId: '',
    city: 'Москва',
    notes: '',
    interactions: [],
    createdAt: '2026-12-26T10:00:00Z',
    updatedAt: '2026-12-26T10:00:00Z',
  });
  local.ai.chatHistory.push({
    id: 'chat-local-1',
    role: 'user',
    content: 'Локальный вопрос',
    timestamp: '2026-12-26T10:05:00Z',
  });
  if (local.ai.conversations[0]) {
    local.ai.conversations[0].messages.push({
      id: 'msg-local-draft',
      direction: 'outbound_draft',
      channel: local.ai.conversations[0].channel,
      text: 'Черновик локально',
      timestamp: '2026-12-26T10:06:00Z',
      authorName: 'AI',
      status: 'draft_ready',
    });
  }

  // Server adds an edge, an order, toggles rule[0], appends auditLog, and receives inbound msg
  server.edges.push({
    id: 'edge-srv-1',
    from: 'sales',
    to: 'orders',
    label: 'Сделка→Заказ',
    kind: 'process',
  });
  server.orders.push({
    ...server.orders[0],
    id: 'ord-srv-1',
    number: 'ORD-SRV-999',
    updatedAt: '2026-12-26T10:07:00Z',
  });
  if (server.ai.workflowRules[0]) {
    server.ai.workflowRules[0].enabled = !base.ai.workflowRules[0].enabled;
  }
  server.auditLog.unshift({
    id: 'aud-srv-1',
    timestamp: '2026-12-26T10:08:00Z',
    moduleId: 'orders',
    entityId: 'ord-srv-1',
    entityTitle: 'ORD-SRV-999',
    action: 'create',
    summary: 'Серверный заказ',
  });
  if (server.ai.conversations[0]) {
    server.ai.conversations[0].messages.push({
      id: 'msg-srv-in',
      direction: 'inbound',
      channel: server.ai.conversations[0].channel,
      text: 'Входящее на сервере',
      timestamp: '2026-12-26T10:07:30Z',
      authorName: 'Клиент',
      status: 'unanswered',
    });
  }
  // Local edits rule[1] (non-conflicting with rule[0] on server)
  if (local.ai.workflowRules[1]) {
    local.ai.workflowRules[1].autoRunLowRisk = !base.ai.workflowRules[1].autoRunLowRisk;
  }

  const { merged, hasHardConflict, conflictedCollections } = mergeWorkspaceStates(base, local, server);
  assert.equal(hasHardConflict, false, `Unexpected conflict: ${conflictedCollections.join(',')}`);
  assert.equal(merged.modules.some((m) => m.id === 'mod-local'), true);
  assert.equal(merged.clients.some((c) => c.id === 'cli-local'), true);
  assert.equal(merged.edges.some((e) => e.id === 'edge-srv-1'), true);
  assert.equal(merged.orders.some((o) => o.id === 'ord-srv-1'), true);
  assert.equal(merged.ai.chatHistory.some((m) => m.id === 'chat-local-1'), true);
  assert.equal(merged.auditLog.some((a) => a.id === 'aud-srv-1'), true);
  if (merged.ai.conversations[0]) {
    assert.equal(merged.ai.conversations[0].messages.some((m) => m.id === 'msg-local-draft'), true);
    assert.equal(merged.ai.conversations[0].messages.some((m) => m.id === 'msg-srv-in'), true);
  }
  if (merged.ai.workflowRules.length >= 2) {
    assert.equal(merged.ai.workflowRules[0].enabled, server.ai.workflowRules[0].enabled);
    assert.equal(merged.ai.workflowRules[1].autoRunLowRisk, local.ai.workflowRules[1].autoRunLowRisk);
  }
});

test('Scenario H3 (P2): concurrent company/permissions/rule conflict flagged and sensitive clamped', () => {
  const base = createSeedWorkspace();
  const local = structuredClone(base);
  const server = structuredClone(base);

  local.company.name = 'Local Name';
  server.company.name = 'Server Name';
  local.ai.permissions.sensitive = 'auto'; // Attempted downgrade locally
  local.ai.permissions.write = 'auto';
  server.ai.permissions.write = 'denied';
  if (local.ai.workflowRules[0] && server.ai.workflowRules[0]) {
    local.ai.workflowRules[0].actionSummary = 'Local Rule Summary';
    server.ai.workflowRules[0].actionSummary = 'Server Rule Summary';
  }

  const { merged, hasHardConflict, conflictedCollections } = mergeWorkspaceStates(base, local, server);
  assert.equal(hasHardConflict, true);
  assert.equal(conflictedCollections.includes('company'), true);
  assert.equal(conflictedCollections.includes('ai.permissions'), true);
  assert.equal(conflictedCollections.includes('ai.workflowRules'), true);
  assert.equal(merged.ai.permissions.sensitive, 'approval');
});

