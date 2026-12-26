import { createSeedAiState } from '../data/aiSeedData';
import { createSeedWorkspace } from '../data/seedData';
import { WorkspaceState } from '../types/business';
import { DataService, DataServiceInfo } from './dataService';

const STORAGE_KEY = 'business-os:company-map:v1';

const REQUIRED_ARRAY_KEYS: Array<keyof WorkspaceState> = [
  'modules',
  'edges',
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
  'auditLog',
];

function isValidWorkspace(candidate: unknown): candidate is WorkspaceState {
  if (!candidate || typeof candidate !== 'object') {
    return false;
  }
  const obj = candidate as Record<string, unknown>;
  if (!obj.company || typeof obj.company !== 'object') {
    return false;
  }
  for (const key of REQUIRED_ARRAY_KEYS) {
    if (!Array.isArray(obj[key])) {
      return false;
    }
  }
  return true;
}

function hydrateWorkspace(ws: WorkspaceState): WorkspaceState {
  if (!ws.ai || typeof ws.ai !== 'object') {
    return {
      ...ws,
      ai: createSeedAiState(),
    };
  }
  const defaults = createSeedAiState();
  return {
    ...ws,
    ai: {
      communicationMode: ws.ai.communicationMode ?? defaults.communicationMode,
      permissions: { ...defaults.permissions, ...(ws.ai.permissions ?? {}) },
      workflowRules: Array.isArray(ws.ai.workflowRules) ? ws.ai.workflowRules : defaults.workflowRules,
      events: Array.isArray(ws.ai.events) ? ws.ai.events : defaults.events,
      approvals: Array.isArray(ws.ai.approvals) ? ws.ai.approvals : defaults.approvals,
      agentAuditLog: Array.isArray(ws.ai.agentAuditLog) ? ws.ai.agentAuditLog : defaults.agentAuditLog,
      conversations: Array.isArray(ws.ai.conversations) ? ws.ai.conversations : defaults.conversations,
      chatHistory: Array.isArray(ws.ai.chatHistory) ? ws.ai.chatHistory : [],
    },
  };
}

export class LocalStorageDataService implements DataService {
  readonly info: DataServiceInfo = {
    provider: 'localStorage',
    label: 'Локальное хранилище браузера',
    description:
      'Данные сохраняются между перезагрузками на этом устройстве. Серверная база данных (Firebase / Firestore) пока не подключена.',
    isRemoteConnected: false,
    storageKey: STORAGE_KEY,
  };

  async loadWorkspace(): Promise<WorkspaceState> {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createSeedWorkspace();
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = createSeedWorkspace();
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
        return seed;
      }
      const parsed: unknown = JSON.parse(raw);
      if (!isValidWorkspace(parsed)) {
        const seed = createSeedWorkspace();
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
        return seed;
      }
      return hydrateWorkspace(parsed);
    } catch {
      const seed = createSeedWorkspace();
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      } catch {
        // Ignore storage quota errors in restricted browsing modes
      }
      return seed;
    }
  }

  async saveWorkspace(state: WorkspaceState): Promise<void> {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    const payload: WorkspaceState = {
      ...state,
      lastUpdatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }

  async resetToDemo(): Promise<WorkspaceState> {
    const seed = createSeedWorkspace();
    await this.saveWorkspace(seed);
    return seed;
  }

  exportJson(state: WorkspaceState): string {
    return JSON.stringify(state, null, 2);
  }

  async importJson(rawJson: string): Promise<WorkspaceState> {
    const parsed: unknown = JSON.parse(rawJson);
    if (!isValidWorkspace(parsed)) {
      throw new Error('Файл не соответствует формату рабочей области Карта компании.');
    }
    const next: WorkspaceState = {
      ...parsed,
      lastUpdatedAt: new Date().toISOString(),
    };
    await this.saveWorkspace(next);
    return next;
  }
}

export const defaultDataService: DataService = new LocalStorageDataService();
