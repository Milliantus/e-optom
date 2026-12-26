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
];

function timestampOf(rec: Record<string, unknown>): number {
  const raw = rec.updatedAt || rec.createdAt || rec.date;
  if (typeof raw !== 'string') return 0;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : 0;
}

/**
 * Pure 3-way-style collection merge keyed by record `id`.
 * Keeps non-conflicting additions/edits from both sides and detects genuine same-record conflicts.
 */
export function mergeWorkspaceStates(
  base: WorkspaceState | null,
  local: WorkspaceState,
  server: WorkspaceState,
): { merged: WorkspaceState; hasHardConflict: boolean; conflictedCollections: string[] } {
  const merged: WorkspaceState = {
    ...server,
    lastUpdatedAt: new Date().toISOString(),
  };
  const conflictedCollections: string[] = [];

  for (const key of MERGEABLE_ARRAY_KEYS) {
    const baseArr = base ? (base[key] as unknown as Array<Record<string, unknown>>) : [];
    const localArr = local[key] as unknown as Array<Record<string, unknown>>;
    const serverArr = server[key] as unknown as Array<Record<string, unknown>>;

    const baseMap = new Map(baseArr.map((r) => [String(r.id), JSON.stringify(r)]));
    const localMap = new Map(localArr.map((r) => [String(r.id), r]));
    const serverMap = new Map(serverArr.map((r) => [String(r.id), r]));
    const allIds = new Set<string>([...localMap.keys(), ...serverMap.keys()]);

    const nextList: Array<Record<string, unknown>> = [];
    for (const id of allIds) {
      const bStr = baseMap.get(id);
      const l = localMap.get(id);
      const s = serverMap.get(id);
      const lStr = l ? JSON.stringify(l) : undefined;
      const sStr = s ? JSON.stringify(s) : undefined;

      if (lStr === sStr) {
        if (s) nextList.push(s);
      } else if (base && lStr === bStr) {
        if (s) nextList.push(s);
      } else if (base && sStr === bStr) {
        if (l) nextList.push(l);
      } else if (!s && l && !baseMap.has(id)) {
        nextList.push(l);
      } else if (!l && s && !baseMap.has(id)) {
        nextList.push(s);
      } else {
        // Genuine concurrent edit on same record — pick newer timestamp but flag conflict
        if (l && s) {
          conflictedCollections.push(String(key));
          nextList.push(timestampOf(l) >= timestampOf(s) ? l : s);
        } else if (s) {
          nextList.push(s);
        } else if (l) {
          nextList.push(l);
        }
      }
    }
    (merged as unknown as Record<string, unknown>)[key] = nextList;
  }

  // Always preserve server-authoritative approvals
  merged.ai = {
    ...local.ai,
    approvals: server.ai.approvals,
    workflowRules:
      JSON.stringify(local.ai.workflowRules) === JSON.stringify(base?.ai.workflowRules)
        ? server.ai.workflowRules
        : local.ai.workflowRules,
  };

  return {
    merged,
    hasHardConflict: conflictedCollections.length > 0,
    conflictedCollections: Array.from(new Set(conflictedCollections)),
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
    try {
      const res = await authFetch('/api/workspace', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state, expectedVersion: this.version }),
      });

      if (res.status === 409) {
        const conflict = (await res.json().catch(() => ({}))) as {
          currentVersion?: number;
          latest?: { version: number; state: WorkspaceState };
        };
        if (conflict.latest && allowAutoMerge) {
          const { merged, hasHardConflict } = mergeWorkspaceStates(
            this.lastConfirmedState,
            state,
            conflict.latest.state,
          );
          this.version = conflict.latest.version;
          this.lastConfirmedState = conflict.latest.state;

          if (!hasHardConflict) {
            await this.performSave(merged, false);
            return;
          }
          // Genuine concurrent edit on same record — surface conflict explicitly
          writePendingQueue([{ state, expectedVersion: this.version, queuedAt: new Date().toISOString() }]);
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
        writePendingQueue([{ state, expectedVersion: this.version, queuedAt: new Date().toISOString() }]);
        this.emitSync({
          status: 'failed',
          lastError: err.error || `Сервер отклонил сохранение (HTTP ${res.status}).`,
        });
        return;
      }

      const saved = (await res.json()) as { version: number; state?: WorkspaceState; updatedAt?: string };
      this.version = saved.version;
      this.lastConfirmedState = saved.state ?? state;
      writePendingQueue([]);
      this.emitSync({
        status: 'saved',
        lastSavedAt: saved.updatedAt ?? new Date().toISOString(),
        lastError: null,
        conflictServerState: undefined,
        conflictServerVersion: undefined,
      });
    } catch (err) {
      writePendingQueue([{ state, expectedVersion: this.version, queuedAt: new Date().toISOString() }]);
      this.emitSync({
        status: 'offline',
        lastError: err instanceof Error ? err.message : 'Нет связи с сервером — изменение в очереди.',
      });
    }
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
