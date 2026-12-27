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

test('Scenario P0.3.A: Independent field edits on the same record merge cleanly without conflict and without timestamp bias', () => {
  const base = createSeedWorkspace();
  const local = structuredClone(base);
  const server = structuredClone(base);

  const targetId = base.tasks[0].id;
  // Local modifies only description
  local.tasks[0].description = 'Local specific notes';
  // Server modifies only status
  server.tasks[0].status = 'done';

  const { merged, hasHardConflict, conflicts } = mergeWorkspaceStates(base, local, server);
  assert.equal(hasHardConflict, false, 'Independent field changes must merge cleanly');
  assert.equal(conflicts.length, 0);

  const mergedTask = merged.tasks.find((t) => t.id === targetId);
  assert.ok(mergedTask);
  assert.equal(mergedTask.description, 'Local specific notes', 'Must preserve local description edit');
  assert.equal(mergedTask.status, 'done', 'Must preserve server status edit');
});

test('Scenario P0.3.B: Delete vs Update produces DELETE_VS_UPDATE hard conflict and preserves data', () => {
  const base = createSeedWorkspace();
  const local = structuredClone(base);
  const server = structuredClone(base);

  const targetId = base.tasks[0].id;
  // Local deletes the task
  local.tasks = local.tasks.filter((t) => t.id !== targetId);
  // Server updates the task title concurrently
  server.tasks[0].title = 'Server Updated Title';

  const { merged, hasHardConflict, conflicts } = mergeWorkspaceStates(base, local, server);
  assert.equal(hasHardConflict, true, 'Delete vs Update must trigger hard conflict');

  const conf = conflicts.find((c) => c.id === targetId);
  assert.ok(conf);
  assert.equal(conf.conflictType, 'DELETE_VS_UPDATE');
  assert.equal(conf.collection, 'tasks');
  assert.ok(conf.baseVersion);
  assert.equal(conf.localVersion, null);
  assert.ok(conf.serverVersion);

  // Server data must be preserved so information is not silently deleted
  assert.ok(merged.tasks.some((t) => t.id === targetId && t.title === 'Server Updated Title'));
});

test('Scenario P0.3.C: Update vs Delete produces UPDATE_VS_DELETE hard conflict and preserves data', () => {
  const base = createSeedWorkspace();
  const local = structuredClone(base);
  const server = structuredClone(base);

  const targetId = base.tasks[0].id;
  // Local updates the task title concurrently
  local.tasks[0].title = 'Local Updated Title';
  // Server deletes the task
  server.tasks = server.tasks.filter((t) => t.id !== targetId);

  const { merged, hasHardConflict, conflicts } = mergeWorkspaceStates(base, local, server);
  assert.equal(hasHardConflict, true, 'Update vs Delete must trigger hard conflict');

  const conf = conflicts.find((c) => c.id === targetId);
  assert.ok(conf);
  assert.equal(conf.conflictType, 'UPDATE_VS_DELETE');
  assert.equal(conf.collection, 'tasks');
  assert.ok(conf.baseVersion);
  assert.ok(conf.localVersion);
  assert.equal(conf.serverVersion, null);

  // Local data must be preserved so work is not silently lost
  assert.ok(merged.tasks.some((t) => t.id === targetId && t.title === 'Local Updated Title'));
});

test('Scenario P0.3.D: Conflicting edits to same field produces FIELD_VALUE_CONFLICT with detailed field list', () => {
  const base = createSeedWorkspace();
  const local = structuredClone(base);
  const server = structuredClone(base);

  const targetId = base.clients[0].id;
  local.clients[0].city = 'Санкт-Петербург';
  server.clients[0].city = 'Новосибирск';

  const { hasHardConflict, conflicts } = mergeWorkspaceStates(base, local, server);
  assert.equal(hasHardConflict, true);

  const conf = conflicts.find((c) => c.id === targetId);
  assert.ok(conf);
  assert.equal(conf.conflictType, 'FIELD_VALUE_CONFLICT');
  assert.deepEqual(conf.conflictingFields, ['city']);
  assert.ok(conf.baseVersion);
  assert.ok(conf.localVersion);
  assert.ok(conf.serverVersion);
});

test('Scenario P0.3.E: Concurrent addition with same ID produces DUPLICATE_ID_ADDITION', () => {
  const base = createSeedWorkspace();
  const local = structuredClone(base);
  const server = structuredClone(base);

  const newDealId = 'deal-concurrent-1';
  local.deals.push({
    ...base.deals[0],
    id: newDealId,
    title: 'Локальная сделка',
    amount: 100000,
  });
  server.deals.push({
    ...base.deals[0],
    id: newDealId,
    title: 'Серверная сделка',
    amount: 250000,
  });

  const { hasHardConflict, conflicts } = mergeWorkspaceStates(base, local, server);
  assert.equal(hasHardConflict, true);

  const conf = conflicts.find((c) => c.id === newDealId);
  assert.ok(conf);
  assert.equal(conf.conflictType, 'DUPLICATE_ID_ADDITION');
  assert.equal(conf.baseVersion, null);
  assert.equal(conf.localVersion?.title, 'Локальная сделка');
  assert.equal(conf.serverVersion?.title, 'Серверная сделка');
});

test('Scenario P0.3.F: Clean delete without concurrent edits is cleanly removed', () => {
  const base = createSeedWorkspace();
  const local = structuredClone(base);
  const server = structuredClone(base);

  const deletedLocallyId = base.tasks[0].id;
  const deletedOnServerId = base.tasks[1].id;

  // Local cleanly deletes task 0
  local.tasks = local.tasks.filter((t) => t.id !== deletedLocallyId);
  // Server cleanly deletes task 1
  server.tasks = server.tasks.filter((t) => t.id !== deletedOnServerId);

  const { merged, hasHardConflict, conflicts } = mergeWorkspaceStates(base, local, server);
  assert.equal(hasHardConflict, false);
  assert.equal(conflicts.length, 0);
  assert.ok(!merged.tasks.some((t) => t.id === deletedLocallyId), 'Locally deleted task must be absent');
  assert.ok(!merged.tasks.some((t) => t.id === deletedOnServerId), 'Server deleted task must be absent');
});

