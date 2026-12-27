import type { WorkspaceState } from '../types/business';
import type { SyncStatus } from '../types/ai';
import type { DataService, DataServiceInfo } from './dataService';
import { authFetch } from './authClient';

export interface SyncStateSnapshot {
  status: SyncStatus;
  version: number | undefined;
  lastSavedAt: string | null;
  pendingCount: number;
  lastError: string | null;
  conflictServerState?: WorkspaceState;
  conflictServerVersion?: number;
}

const PENDING_QUEUE_KEY = 'company-os:pending-sync:v2';

const MERGEABLE_ARRAY_KEYS: Array<keyof WorkspaceState> = [
  'deals',
  'clients',
  'marketingChannels',
  'products',
  'orders',
  'productionJobs',
  'transactions',
  'employees',
  'tasks',
  'documents',
  'customItems',
  'modules',
  'edges',
];

export type MergeConflictType =
  | 'FIELD_VALUE_CONFLICT'
  | 'DELETE_VS_UPDATE'
  | 'UPDATE_VS_DELETE'
  | 'DUPLICATE_ID_ADDITION';

export interface DetailedConflictRecord {
  collection: string;
  id: string;
  conflictType: MergeConflictType;
  conflictingFields?: string[];
  baseVersion?: Record<string, unknown> | null;
  localVersion?: Record<string, unknown> | null;
  serverVersion?: Record<string, unknown> | null;
  resolvedWith: 'server' | 'local' | 'merged';
}

function timestampOf(rec: Record<string, unknown>): number {
  const raw = rec.updatedAt || rec.timestamp || rec.createdAt || rec.date;
  if (typeof raw !== 'string') return 0;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : 0;
}

function mergeRecordThreeWay<T extends Record<string, unknown>>(
  b: T | undefined,
  l: T,
  s: T,
  collectionName: string,
  conflictedCollections: string[],
  conflicts: DetailedConflictRecord[],
): T {
  const merged = { ...s } as T;
  const id = String((s as Record<string, unknown>).id || (l as Record<string, unknown>).id || (b as Record<string, unknown> | undefined)?.id || 'unknown');

  if (!b) {
    // Concurrent addition with same ID
    const conflictingFields = Object.keys({ ...l, ...s }).filter(
      (k) => JSON.stringify(l[k]) !== JSON.stringify(s[k]),
    );
    if (conflictingFields.length > 0) {
      conflicts.push({
        collection: collectionName,
        id,
        conflictType: 'DUPLICATE_ID_ADDITION',
        conflictingFields,
        baseVersion: null,
        localVersion: l,
        serverVersion: s,
        resolvedWith: 'server',
      });
      conflictedCollections.push(collectionName);
    }
    return s;
  }

  const allKeys = Array.from(new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(s)]));
  const conflictingFields: string[] = [];

  for (const k of allKeys) {
    const bVal = b[k];
    const lVal = l[k];
    const sVal = s[k];

    const lChanged = JSON.stringify(lVal) !== JSON.stringify(bVal);
    const sChanged = JSON.stringify(sVal) !== JSON.stringify(bVal);

    if (!lChanged && !sChanged) {
      // Neither modified this field
      (merged as Record<string, unknown>)[k] = sVal !== undefined ? sVal : bVal;
    } else if (lChanged && !sChanged) {
      // Only local modified this field -> accept local modification
      (merged as Record<string, unknown>)[k] = lVal;
    } else if (!lChanged && sChanged) {
      // Only server modified this field -> accept server modification
      (merged as Record<string, unknown>)[k] = sVal;
    } else {
      // Both modified this field
      if (JSON.stringify(lVal) === JSON.stringify(sVal)) {
        // Both changed to the identical value -> clean!
        (merged as Record<string, unknown>)[k] = sVal;
      } else {
        // Conflicting edits on the same field
        conflictingFields.push(k);
        (merged as Record<string, unknown>)[k] = sVal; // server authoritative fallback
      }
    }
  }

  if (conflictingFields.length > 0) {
    conflicts.push({
      collection: collectionName,
      id,
      conflictType: 'FIELD_VALUE_CONFLICT',
      conflictingFields,
      baseVersion: b,
      localVersion: l,
      serverVersion: s,
      resolvedWith: 'server',
    });
    conflictedCollections.push(collectionName);
  }

  return merged;
}

function mergeArrayById<T extends Record<string, unknown>>(
  baseArr: T[],
  localArr: T[],
  serverArr: T[],
  collectionName: string,
  conflictedCollections: string[],
  conflicts: DetailedConflictRecord[],
): T[] {
  const baseMap = new Map(baseArr.map((r) => [String(r.id), r]));
  const localMap = new Map(localArr.map((r) => [String(r.id), r]));
  const serverMap = new Map(serverArr.map((r) => [String(r.id), r]));
  const allIds = new Set<string>([...baseMap.keys(), ...localMap.keys(), ...serverMap.keys()]);

  const nextList: T[] = [];
  for (const id of allIds) {
    const b = baseMap.get(id);
    const l = localMap.get(id);
    const s = serverMap.get(id);

    // Case 1: Exists in both local and server
    if (l && s) {
      if (!b) {
        // Concurrent add of same ID
        if (JSON.stringify(l) === JSON.stringify(s)) {
          nextList.push(s);
        } else {
          conflicts.push({
            collection: collectionName,
            id,
            conflictType: 'DUPLICATE_ID_ADDITION',
            baseVersion: null,
            localVersion: l,
            serverVersion: s,
            resolvedWith: 'server',
          });
          conflictedCollections.push(collectionName);
          nextList.push(s);
        }
      } else {
        // Exists in base, local, and server -> field-level 3-way merge!
        const mergedRecord = mergeRecordThreeWay(
          b,
          l,
          s,
          collectionName,
          conflictedCollections,
          conflicts,
        );
        nextList.push(mergedRecord);
      }
      continue;
    }

    // Case 2: In local only
    if (l && !s) {
      if (!b) {
        // Clean local addition
        nextList.push(l);
      } else {
        // Deleted on server! Did local update it?
        const localUpdated = JSON.stringify(l) !== JSON.stringify(b);
        if (localUpdated) {
          // UPDATE_VS_DELETE conflict! Preserve local record so work is not lost silently
          conflicts.push({
            collection: collectionName,
            id,
            conflictType: 'UPDATE_VS_DELETE',
            baseVersion: b,
            localVersion: l,
            serverVersion: null,
            resolvedWith: 'local',
          });
          conflictedCollections.push(collectionName);
          nextList.push(l);
        } else {
          // Clean server delete (local did not touch it) -> delete accepted
        }
      }
      continue;
    }

    // Case 3: In server only
    if (!l && s) {
      if (!b) {
        // Clean server addition
        nextList.push(s);
      } else {
        // Deleted locally! Did server update it?
        const serverUpdated = JSON.stringify(s) !== JSON.stringify(b);
        if (serverUpdated) {
          // DELETE_VS_UPDATE conflict! Preserve server record so work is not lost silently
          conflicts.push({
            collection: collectionName,
            id,
            conflictType: 'DELETE_VS_UPDATE',
            baseVersion: b,
            localVersion: null,
            serverVersion: s,
            resolvedWith: 'server',
          });
          conflictedCollections.push(collectionName);
          nextList.push(s);
        } else {
          // Clean local delete (server did not touch it) -> delete accepted
        }
      }
      continue;
    }
  }
  return nextList;
}

function mergeAppendOnlyById<T extends { id: string }>(
  primary: T[],
  secondary: T[],
  sortOrder: 'asc' | 'desc',
  limit: number,
): T[] {
  const map = new Map<string, T>();
  for (const item of secondary) {
    map.set(item.id, item);
  }
  for (const item of primary) {
    map.set(item.id, item);
  }
  const combined = Array.from(map.values()).sort((a, b) => {
    const ta = timestampOf(a as unknown as Record<string, unknown>);
    const tb = timestampOf(b as unknown as Record<string, unknown>);
    return sortOrder === 'desc' ? tb - ta : ta - tb;
  });
  return sortOrder === 'desc' ? combined.slice(0, limit) : combined.slice(-limit);
}

function mergeValueThreeWay<T>(
  baseVal: T | undefined,
  localVal: T,
  serverVal: T,
  sectionName: string,
  conflictedCollections: string[],
  conflicts: DetailedConflictRecord[],
): T {
  const lStr = JSON.stringify(localVal);
  const sStr = JSON.stringify(serverVal);
  if (lStr === sStr) return serverVal;
  if (baseVal === undefined) {
    conflictedCollections.push(sectionName);
    conflicts.push({
      collection: sectionName,
      id: sectionName,
      conflictType: 'FIELD_VALUE_CONFLICT',
      baseVersion: null,
      localVersion: localVal as Record<string, unknown>,
      serverVersion: serverVal as Record<string, unknown>,
      resolvedWith: 'server',
    });
    return serverVal;
  }
  const bStr = JSON.stringify(baseVal);
  if (lStr === bStr) return serverVal;
  if (sStr === bStr) return localVal;
  conflictedCollections.push(sectionName);
  conflicts.push({
    collection: sectionName,
    id: sectionName,
    conflictType: 'FIELD_VALUE_CONFLICT',
    baseVersion: baseVal as Record<string, unknown>,
    localVersion: localVal as Record<string, unknown>,
    serverVersion: serverVal as Record<string, unknown>,
    resolvedWith: 'server',
  });
  return serverVal;
}

/**
 * Pure 3-way merge across the full WorkspaceState (CRM records, modules, edges,
 * company profile, AI permissions/workflowRules/conversations/logs).
 * Preserves non-conflicting additions/edits from both sides and flags genuine conflicts.
 */
export function mergeWorkspaceStates(
  base: WorkspaceState | null,
  local: WorkspaceState,
  server: WorkspaceState,
): {
  merged: WorkspaceState;
  hasHardConflict: boolean;
  conflictedCollections: string[];
  conflicts: DetailedConflictRecord[];
} {
  const merged: WorkspaceState = {
    ...server,
    lastUpdatedAt: new Date().toISOString(),
  };
  const conflictedCollections: string[] = [];
  const conflicts: DetailedConflictRecord[] = [];

  for (const key of MERGEABLE_ARRAY_KEYS) {
    const baseArr = base ? (base[key] as unknown as Array<Record<string, unknown>>) : [];
    const localArr = local[key] as unknown as Array<Record<string, unknown>>;
    const serverArr = server[key] as unknown as Array<Record<string, unknown>>;
    (merged as unknown as Record<string, unknown>)[key] = mergeArrayById(
      baseArr,
      localArr,
      serverArr,
      String(key),
      conflictedCollections,
      conflicts,
    );
  }

  merged.company = mergeValueThreeWay(
    base?.company,
    local.company,
    server.company,
    'company',
    conflictedCollections,
    conflicts,
  );

  merged.auditLog = mergeAppendOnlyById(server.auditLog, local.auditLog, 'desc', 200);

  const mergedPermissions = mergeValueThreeWay(
    base?.ai.permissions,
    local.ai.permissions,
    server.ai.permissions,
    'ai.permissions',
    conflictedCollections,
    conflicts,
  );
  const mergedCommMode = mergeValueThreeWay(
    base?.ai.communicationMode,
    local.ai.communicationMode,
    server.ai.communicationMode,
    'ai.communicationMode',
    conflictedCollections,
    conflicts,
  );
  const mergedRules = mergeArrayById(
    (base?.ai.workflowRules ?? []) as unknown as Array<Record<string, unknown>>,
    local.ai.workflowRules as unknown as Array<Record<string, unknown>>,
    server.ai.workflowRules as unknown as Array<Record<string, unknown>>,
    'ai.workflowRules',
    conflictedCollections,
    conflicts,
  ) as unknown as WorkspaceState['ai']['workflowRules'];

  // Deep merge conversations & message threads cleanly
  const convBaseMap = new Map((base?.ai.conversations ?? []).map((c) => [c.id, c]));
  const convLocalMap = new Map(local.ai.conversations.map((c) => [c.id, c]));
  const convServerMap = new Map(server.ai.conversations.map((c) => [c.id, c]));
  const convIds = new Set([...convLocalMap.keys(), ...convServerMap.keys()]);
  const mergedConversations: WorkspaceState['ai']['conversations'] = [];

  for (const cid of convIds) {
    const bConv = convBaseMap.get(cid);
    const lConv = convLocalMap.get(cid);
    const sConv = convServerMap.get(cid);
    if (lConv && !sConv) {
      if (!bConv) mergedConversations.push(lConv);
    } else if (!lConv && sConv) {
      if (!bConv) mergedConversations.push(sConv);
      else mergedConversations.push(sConv);
    } else if (lConv && sConv) {
      const mergedMessages = mergeAppendOnlyById(sConv.messages, lConv.messages, 'asc', 200);
      const { messages: _lMsgs, ...lConvFields } = lConv;
      const { messages: _sMsgs, ...sConvFields } = sConv;
      const { messages: _bMsgs, ...bConvFields } = (bConv ?? {}) as { messages?: unknown; [k: string]: unknown };
      const mergedConvFields = mergeRecordThreeWay(
        bConv ? (bConvFields as Record<string, unknown>) : undefined,
        lConvFields as Record<string, unknown>,
        sConvFields as Record<string, unknown>,
        'ai.conversations',
        conflictedCollections,
        conflicts,
      );
      mergedConversations.push({
        ...mergedConvFields,
        messages: mergedMessages,
      } as WorkspaceState['ai']['conversations'][number]);
    }
  }

  // Always preserve server-authoritative approvals and clamp sensitive policy
  merged.ai = {
    ...server.ai,
    permissions: {
      ...mergedPermissions,
      sensitive: 'approval',
    },
    communicationMode: mergedCommMode,
    workflowRules: mergedRules,
    conversations: mergedConversations,
    approvals: server.ai.approvals,
    events: mergeAppendOnlyById(server.ai.events, local.ai.events, 'desc', 100),
    agentAuditLog: mergeAppendOnlyById(server.ai.agentAuditLog, local.ai.agentAuditLog, 'desc', 200),
    chatHistory: mergeAppendOnlyById(server.ai.chatHistory, local.ai.chatHistory, 'asc', 40),
  };

  return {
    merged,
    hasHardConflict: conflictedCollections.length > 0 || conflicts.length > 0,
    conflictedCollections: Array.from(new Set(conflictedCollections)),
    conflicts,
  };
}

function readPendingQueue(): Array<{ state: WorkspaceState; expectedVersion?: number; queuedAt: string }> {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(PENDING_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingQueue(
  queue: Array<{ state: WorkspaceState; expectedVersion?: number; queuedAt: string }>,
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (queue.length === 0) {
      localStorage.removeItem(PENDING_QUEUE_KEY);
    } else {
      // Keep only the latest snapshot to avoid unbounded storage growth
      localStorage.setItem(PENDING_QUEUE_KEY, JSON.stringify(queue.slice(-3)));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export class ServerDataService implements DataService {
  private version: number | undefined;
  private lastConfirmedState: WorkspaceState | null = null;
  private syncState: SyncStateSnapshot = {
    status: 'saved',
    version: undefined,
    lastSavedAt: null,
    pendingCount: 0,
    lastError: null,
  };
  private listeners = new Set<(snap: SyncStateSnapshot) => void>();
  private savingPromise: Promise<void> | null = null;
  private pendingRetryState: WorkspaceState | null = null;

  get info(): DataServiceInfo {
    const offline = this.syncState.status === 'offline';
    return {
      provider: offline ? 'localStorage' : 'server_sqlite',
      label: offline ? 'Нет связи с сервером (очередь изменений)' : 'Серверная БД SQLite (WAL · dev/demo)',
      description: offline
        ? 'Изменения поставлены в локальную очередь отправки и будут синхронизированы после восстановления связи.'
        : 'Авторизованное серверное хранилище с версионированием, слиянием конфликтов (HTTP 409) и неизменяемым аудитом. Cloud SQL PostgreSQL ещё не подключён.',
      isRemoteConnected: !offline,
    };
  }

  getSyncSnapshot(): SyncStateSnapshot {
    return this.syncState;
  }

  subscribeSync(listener: (snap: SyncStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.syncState);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitSync(patch: Partial<SyncStateSnapshot>): void {
    this.syncState = {
      ...this.syncState,
      ...patch,
      version: this.version,
      pendingCount: readPendingQueue().length,
    };
    for (const fn of this.listeners) {
      fn(this.syncState);
    }
  }

  getVersion(): number | undefined {
    return this.version;
  }

  async loadWorkspace(): Promise<WorkspaceState> {
    const res = await authFetch('/api/workspace');
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Ошибка загрузки рабочей области (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as { version: number; state: WorkspaceState; updatedAt?: string };
    this.version = data.version;
    this.lastConfirmedState = data.state;

    // Never silently overwrite newer server data with stale offline cache; keep pending queue visible
    const queued = readPendingQueue();
    this.emitSync({
      status: queued.length > 0 ? 'conflict' : 'saved',
      lastSavedAt: data.updatedAt ?? new Date().toISOString(),
      lastError: queued.length > 0 ? 'Обнаружены несинхронизированные локальные изменения.' : null,
      conflictServerState: queued.length > 0 ? data.state : undefined,
      conflictServerVersion: queued.length > 0 ? data.version : undefined,
    });
    return data.state;
  }

  async saveWorkspace(state: WorkspaceState): Promise<void> {
    this.emitSync({ status: 'saving', lastError: null });
    this.pendingRetryState = state;

    if (this.savingPromise) {
      await this.savingPromise;
      return;
    }

    this.savingPromise = (async () => {
      while (this.pendingRetryState) {
        const nextState = this.pendingRetryState;
        this.pendingRetryState = null;
        await this.performSave(nextState);
      }
    })();

    try {
      await this.savingPromise;
    } finally {
      this.savingPromise = null;
    }
  }

  private async performSave(state: WorkspaceState, allowAutoMerge = true): Promise<void> {
    const payloadState: WorkspaceState = this.lastConfirmedState
      ? {
          ...state,
          ai: {
            ...state.ai,
            approvals: this.lastConfirmedState.ai.approvals,
          },
        }
      : state;
    try {
      const res = await authFetch('/api/workspace', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: payloadState, expectedVersion: this.version }),
      });

      if (res.status === 409) {
        const conflict = (await res.json().catch(() => ({}))) as {
          currentVersion?: number;
          latest?: { version: number; state: WorkspaceState };
        };
        if (conflict.latest && allowAutoMerge) {
          const { merged, hasHardConflict } = mergeWorkspaceStates(
            this.lastConfirmedState,
            payloadState,
            conflict.latest.state,
          );
          this.version = conflict.latest.version;
          this.lastConfirmedState = conflict.latest.state;

          if (!hasHardConflict) {
            await this.performSave(merged, false);
            return;
          }
          // Genuine concurrent edit on same record — surface conflict explicitly
          writePendingQueue([{ state: payloadState, expectedVersion: this.version, queuedAt: new Date().toISOString() }]);
          this.emitSync({
            status: 'conflict',
            lastError: 'Обнаружен конфликт одновременного редактирования с сервером.',
            conflictServerState: conflict.latest.state,
            conflictServerVersion: conflict.latest.version,
          });
          return;
        }
        this.emitSync({
          status: 'conflict',
          lastError: 'Версия данных на сервере изменилась. Требуется слияние.',
          conflictServerState: conflict.latest?.state,
          conflictServerVersion: conflict.latest?.version,
        });
        return;
      }

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        writePendingQueue([{ state: payloadState, expectedVersion: this.version, queuedAt: new Date().toISOString() }]);
        this.emitSync({
          status: 'failed',
          lastError: err.error || `Сервер отклонил сохранение (HTTP ${res.status}).`,
        });
        return;
      }

      const saved = (await res.json()) as { version: number; state?: WorkspaceState; updatedAt?: string };
      this.version = saved.version;
      this.lastConfirmedState = saved.state ?? payloadState;
      writePendingQueue([]);
      this.emitSync({
        status: 'saved',
        lastSavedAt: saved.updatedAt ?? new Date().toISOString(),
        lastError: null,
        conflictServerState: undefined,
        conflictServerVersion: undefined,
      });
    } catch (err) {
      writePendingQueue([{ state: payloadState, expectedVersion: this.version, queuedAt: new Date().toISOString() }]);
      this.emitSync({
        status: 'offline',
        lastError: err instanceof Error ? err.message : 'Нет связи с сервером — изменение в очереди.',
      });
    }
  }

  async saveSystemConfig(patch: {
    company?: WorkspaceState['company'];
    modules?: WorkspaceState['modules'];
    edges?: WorkspaceState['edges'];
    permissions?: WorkspaceState['ai']['permissions'];
  }): Promise<WorkspaceState> {
    this.emitSync({ status: 'saving', lastError: null });
    const exec = async (allowRetry = true): Promise<WorkspaceState> => {
      const res = await authFetch('/api/workspace/system-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...patch, expectedVersion: this.version }),
      });
      if (res.status === 409) {
        const conflict = (await res.json().catch(() => ({}))) as {
          latest?: { version: number; state: WorkspaceState };
          error?: string;
        };
        if (conflict.latest && allowRetry) {
          this.version = conflict.latest.version;
          this.lastConfirmedState = conflict.latest.state;
          return exec(false);
        }
        throw new Error(conflict.error || 'Конфликт версий при обновлении конфигурации системы.');
      }
      const data = (await res.json().catch(() => ({}))) as {
        version?: number;
        state?: WorkspaceState;
        updatedAt?: string;
        error?: string;
      };
      if (!res.ok || !data.state) {
        const msg = data.error || `Сервер отклонил изменение конфигурации (HTTP ${res.status}).`;
        this.emitSync({ status: 'failed', lastError: msg });
        throw new Error(msg);
      }
      this.version = data.version ?? this.version;
      this.lastConfirmedState = data.state;
      this.emitSync({
        status: 'saved',
        lastSavedAt: data.updatedAt ?? new Date().toISOString(),
        lastError: null,
      });
      return data.state;
    };
    return exec(true);
  }

  async saveAutomations(patch: {
    workflowRules?: WorkspaceState['ai']['workflowRules'];
    communicationMode?: WorkspaceState['ai']['communicationMode'];
  }): Promise<WorkspaceState> {
    this.emitSync({ status: 'saving', lastError: null });
    const exec = async (allowRetry = true): Promise<WorkspaceState> => {
      const res = await authFetch('/api/workspace/automations', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...patch, expectedVersion: this.version }),
      });
      if (res.status === 409) {
        const conflict = (await res.json().catch(() => ({}))) as {
          latest?: { version: number; state: WorkspaceState };
          error?: string;
        };
        if (conflict.latest && allowRetry) {
          this.version = conflict.latest.version;
          this.lastConfirmedState = conflict.latest.state;
          return exec(false);
        }
        throw new Error(conflict.error || 'Конфликт версий при обновлении автоматизаций.');
      }
      const data = (await res.json().catch(() => ({}))) as {
        version?: number;
        state?: WorkspaceState;
        updatedAt?: string;
        error?: string;
      };
      if (!res.ok || !data.state) {
        const msg = data.error || `Сервер отклонил изменение автоматизаций (HTTP ${res.status}).`;
        this.emitSync({ status: 'failed', lastError: msg });
        throw new Error(msg);
      }
      this.version = data.version ?? this.version;
      this.lastConfirmedState = data.state;
      this.emitSync({
        status: 'saved',
        lastSavedAt: data.updatedAt ?? new Date().toISOString(),
        lastError: null,
      });
      return data.state;
    };
    return exec(true);
  }

  async flushPendingQueue(): Promise<{ flushed: boolean; state?: WorkspaceState }> {
    const queued = readPendingQueue();
    if (queued.length === 0) return { flushed: false };
    const latestQueued = queued[queued.length - 1];
    await this.performSave(latestQueued.state, true);
    if (this.syncState.status === 'saved') {
      return { flushed: true, state: this.lastConfirmedState ?? undefined };
    }
    return { flushed: false };
  }

  async acceptServerStateAndDiscardQueue(): Promise<WorkspaceState> {
    writePendingQueue([]);
    return this.loadWorkspace();
  }

  async resetToDemo(): Promise<WorkspaceState> {
    const res = await authFetch('/api/workspace/reset', { method: 'POST' });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `Ошибка сброса данных (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as { version: number; state: WorkspaceState; updatedAt?: string };
    this.version = data.version;
    this.lastConfirmedState = data.state;
    writePendingQueue([]);
    this.emitSync({
      status: 'saved',
      lastSavedAt: data.updatedAt ?? new Date().toISOString(),
      lastError: null,
      conflictServerState: undefined,
      conflictServerVersion: undefined,
    });
    return data.state;
  }

  exportJson(state: WorkspaceState): string {
    return JSON.stringify(state, null, 2);
  }

  async importJson(rawJson: string): Promise<WorkspaceState> {
    const parsed: unknown = JSON.parse(rawJson);
    const res = await authFetch('/api/workspace/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: parsed }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Ошибка импорта рабочей области.');
    }
    const data = (await res.json()) as { version: number; state: WorkspaceState; updatedAt?: string };
    this.version = data.version;
    this.lastConfirmedState = data.state;
    writePendingQueue([]);
    this.emitSync({
      status: 'saved',
      lastSavedAt: data.updatedAt ?? new Date().toISOString(),
      lastError: null,
      conflictServerState: undefined,
      conflictServerVersion: undefined,
    });
    return data.state;
  }

  setServerSnapshot(version: number, state: WorkspaceState): void {
    this.version = version;
    this.lastConfirmedState = state;
    this.emitSync({
      status: 'saved',
      lastSavedAt: new Date().toISOString(),
      lastError: null,
    });
  }
}

export const serverDataService = new ServerDataService();
