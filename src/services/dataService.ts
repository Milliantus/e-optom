import { WorkspaceState } from '../types/business';

export type StorageProviderKind = 'localStorage' | 'server_sqlite' | 'firestore';

export interface DataServiceInfo {
  provider: StorageProviderKind;
  label: string;
  description: string;
  isRemoteConnected: boolean;
  storageKey?: string;
}

/**
 * Абстракция слоя хранения данных.
 * Позволяет заменить LocalStorageDataService на FirestoreDataService
 * без переписывания UI-компонентов и бизнес-логики.
 */
export interface DataService {
  readonly info: DataServiceInfo;
  loadWorkspace(): Promise<WorkspaceState>;
  saveWorkspace(state: WorkspaceState): Promise<void>;
  resetToDemo(): Promise<WorkspaceState>;
  exportJson(state: WorkspaceState): string;
  importJson(rawJson: string): Promise<WorkspaceState>;
}
