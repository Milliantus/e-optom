import {
  AiChatMessage,
  AiEntityReference,
  AiProposedActionDto,
  BackupEntryDto,
  ChannelBindingDto,
  CompanyEventType,
  CompanyMemoryRecordDto,
  ImmutableAuditDto,
  IntegrationHealthResponse,
  MemoryKindDto,
  MemoryVerificationDto,
  MessageDeliveryDto,
  PersistentEventDto,
  WorkflowRunDto,
} from '../types/ai';
import { ModuleId, WorkspaceState } from '../types/business';
import { authFetch } from './authClient';

export interface AiChatResponsePayload {
  model: string;
  answer: string;
  reasoning: string;
  executedTools?: Array<{
    callId?: string;
    name: string;
    status: string;
    summary: string;
    approvalId?: string;
  }>;
  insights: Array<{
    severity: 'critical' | 'warning' | 'info';
    title: string;
    detail: string;
    moduleId: string;
    entityId?: string;
  }>;
  references: AiEntityReference[];
  proposedActions: AiProposedActionDto[];
}

export interface DraftReplyResponsePayload {
  model: string;
  intent: string;
  sentiment: 'positive' | 'neutral' | 'negative' | 'urgent';
  urgency: 'low' | 'medium' | 'high';
  draftReply: string;
  reasoning: string;
  shouldEscalate: boolean;
  escalationReason: string;
  suggestedFollowUpTask: string;
}

export async function fetchIntegrationHealth(): Promise<IntegrationHealthResponse> {
  const res = await authFetch('/api/integrations/health');
  if (!res.ok) {
    throw new Error('Не удалось получить статус интеграций.');
  }
  return res.json();
}

export async function askCompanyAi(
  _state: WorkspaceState,
  question: string,
  history: AiChatMessage[],
): Promise<AiChatResponsePayload> {
  const res = await authFetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question,
      history: history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Ошибка API (${res.status}).`);
  }
  return data as AiChatResponsePayload;
}

export async function generateCustomerDraft(params: {
  state: WorkspaceState;
  clientId: string;
  incomingMessage: string;
  recentHistory: Array<{ direction: string; text: string; timestamp: string }>;
}): Promise<DraftReplyResponsePayload> {
  const { clientId, incomingMessage, recentHistory } = params;

  const res = await authFetch('/api/ai/draft-reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId,
      message: incomingMessage,
      recentHistory,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Ошибка API (${res.status}).`);
  }
  return data as DraftReplyResponsePayload;
}

// ===== Company Memory API =====
export async function fetchCompanyMemory(params?: {
  kind?: MemoryKindDto;
  query?: string;
}): Promise<CompanyMemoryRecordDto[]> {
  const qs = new URLSearchParams();
  if (params?.kind) qs.set('kind', params.kind);
  if (params?.query) qs.set('query', params.query);
  const res = await authFetch(`/api/memory${qs.toString() ? `?${qs.toString()}` : ''}`);
  if (!res.ok) throw new Error('Не удалось загрузить память компании.');
  const data = (await res.json()) as { records: CompanyMemoryRecordDto[] };
  return data.records;
}

export async function createCompanyMemory(input: {
  kind: MemoryKindDto;
  category: string;
  title: string;
  content: string;
  verification: MemoryVerificationDto;
  moduleId?: ModuleId;
}): Promise<CompanyMemoryRecordDto> {
  const res = await authFetch('/api/memory', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : 'Ошибка создания записи памяти.');
  }
  return data.record as CompanyMemoryRecordDto;
}

export async function updateCompanyMemory(
  id: string,
  patch: Partial<{ title: string; content: string; category: string; verification: MemoryVerificationDto }>,
): Promise<CompanyMemoryRecordDto> {
  const res = await authFetch(`/api/memory/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : 'Ошибка обновления записи памяти.');
  }
  return data.record as CompanyMemoryRecordDto;
}

export async function deleteCompanyMemory(id: string): Promise<void> {
  const res = await authFetch(`/api/memory/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Не удалось удалить запись памяти.');
}

// ===== Events, Workflows, Audit & Backups =====
export async function fetchServerEvents(): Promise<{ events: PersistentEventDto[] }> {
  const res = await authFetch('/api/events');
  if (!res.ok) throw new Error('Не удалось загрузить события.');
  return res.json();
}

export async function ingestServerEvent(event: {
  type: CompanyEventType;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  description: string;
  moduleId: string;
  entityId?: string;
  responsibleEmployeeId?: string;
  idempotencyKey?: string;
  processNow?: boolean;
}): Promise<void> {
  await authFetch('/api/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
  });
}

export async function triggerServerScan(): Promise<{
  enqueued: number;
  alertsCount: number;
  processed: number;
}> {
  const res = await authFetch('/api/events/scan', { method: 'POST' });
  if (!res.ok) throw new Error('Не удалось запустить проверку событий на сервере.');
  return res.json();
}

export async function fetchWorkflowRuns(): Promise<WorkflowRunDto[]> {
  const res = await authFetch('/api/workflows/runs');
  if (!res.ok) throw new Error('Не удалось загрузить историю запусков автоматизаций.');
  const data = (await res.json()) as { runs: WorkflowRunDto[] };
  return data.runs;
}

export async function fetchServerAudit(limit = 100): Promise<ImmutableAuditDto[]> {
  const res = await authFetch(`/api/audit?limit=${encodeURIComponent(String(limit))}`);
  if (!res.ok) throw new Error('Не удалось загрузить серверный журнал аудита.');
  const data = (await res.json()) as { entries: ImmutableAuditDto[] };
  return data.entries;
}

export async function fetchWorkspaceBackups(): Promise<BackupEntryDto[]> {
  const res = await authFetch('/api/workspace/backups');
  if (!res.ok) throw new Error('Не удалось загрузить список резервных копий.');
  const data = (await res.json()) as { backups: BackupEntryDto[] };
  return data.backups;
}

export async function createWorkspaceBackup(reason?: string): Promise<BackupEntryDto> {
  const res = await authFetch('/api/workspace/backups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: reason || 'Ручная резервная копия из AI-центра' }),
  });
  if (!res.ok) throw new Error('Не удалось создать резервную копию.');
  return res.json();
}

export async function createServerApproval(input: {
  source?: 'chat' | 'workflow' | 'communication' | 'tool';
  trigger?: string;
  actionType: string;
  permissionLevel: string;
  title: string;
  description: string;
  reasoning: string;
  moduleId: ModuleId;
  targetEntityId?: string;
  payload: Record<string, unknown>;
}): Promise<{ id: string }> {
  const res = await authFetch('/api/approvals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Ошибка создания запроса одобрения (${res.status}).`);
  }
  return (data.approval ?? data.rawApproval) as { id: string };
}

export async function decideServerApproval(
  approvalId: string,
  decision: 'approve' | 'reject',
): Promise<{
  ok: boolean;
  status: string;
  result?: Record<string, unknown>;
  workspace?: { version: number; state: WorkspaceState };
}> {
  const res = await authFetch(`/api/approvals/${encodeURIComponent(approvalId)}/decide`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Ошибка одобрения (${res.status}).`);
  }
  return data;
}

export async function recoverServerApproval(
  approvalId: string,
  resolution: 'completed' | 'rejected',
  note: string,
): Promise<{ ok: boolean }> {
  const res = await authFetch(`/api/approvals/${encodeURIComponent(approvalId)}/recover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resolution, note }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Ошибка восстановления (${res.status}).`);
  }
  return data;
}

export async function fetchChannelDeliveries(): Promise<MessageDeliveryDto[]> {
  const res = await authFetch('/api/channels/deliveries');
  if (!res.ok) return [];
  const data = (await res.json()) as { deliveries: MessageDeliveryDto[] };
  return data.deliveries ?? [];
}

export async function fetchChannelBindings(): Promise<ChannelBindingDto[]> {
  const res = await authFetch('/api/channels/bindings');
  if (!res.ok) return [];
  const data = (await res.json()) as { bindings: ChannelBindingDto[] };
  return data.bindings ?? [];
}

export async function bindChannelClient(params: {
  channel: 'email' | 'telegram' | 'whatsapp' | 'crm_webhook';
  externalId: string;
  clientId: string;
}): Promise<ChannelBindingDto[]> {
  const res = await authFetch('/api/channels/bindings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Ошибка привязки канала.');
  return data.bindings as ChannelBindingDto[];
}

export async function verifySmtpChannel(): Promise<{ ok: boolean; state: string; detail: string }> {
  const res = await authFetch('/api/channels/verify-smtp', { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  return {
    ok: Boolean(data.ok),
    state: String(data.state || (res.ok ? 'connected' : 'error')),
    detail: String(data.detail || data.error || 'Не удалось проверить SMTP.'),
  };
}

export async function verifyAllChannels(channel?: 'email' | 'telegram' | 'whatsapp' | 'crm_webhook'): Promise<{
  checkedAt: string;
  results: Record<string, { ok: boolean; state: string; detail: string }>;
}> {
  const res = await authFetch('/api/channels/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(channel ? { channel } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : 'Ошибка проверки каналов.');
  }
  return data;
}

