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
