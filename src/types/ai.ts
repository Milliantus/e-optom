import { ModuleId } from './business';

export type PermissionLevel =
  | 'read'
  | 'analyze'
  | 'draft'
  | 'write'
  | 'workflow'
  | 'external_message'
  | 'sensitive';

export type PermissionDecision = 'auto' | 'approval' | 'denied';

export type PermissionPolicy = Record<PermissionLevel, PermissionDecision>;

export type CommunicationMode = 'draft_only' | 'approval_required' | 'auto_low_risk';

export type CompanyEventType =
  | 'new_message'
  | 'new_lead'
  | 'deal_status_change'
  | 'deal_inactivity'
  | 'new_order'
  | 'payment_received'
  | 'payment_overdue'
  | 'production_delay'
  | 'task_overdue'
  | 'customer_complaint'
  | 'kpi_deviation';

export interface CompanyEvent {
  id: string;
  type: CompanyEventType;
  timestamp: string;
  title: string;
  description: string;
  severity: 'critical' | 'warning' | 'info';
  moduleId: ModuleId;
  entityId?: string;
  responsibleEmployeeId?: string;
  processed: boolean;
  source: 'user_action' | 'system_scan' | 'demo_event';
}

export type WorkflowActionType =
  | 'create_task'
  | 'draft_reply'
  | 'update_deal_stage'
  | 'update_order_status'
  | 'flag_risk';

export interface WorkflowRule {
  id: string;
  name: string;
  description: string;
  trigger: CompanyEventType;
  enabled: boolean;
  permissionLevel: PermissionLevel;
  actionType: WorkflowActionType;
  actionSummary: string;
  autoRunLowRisk: boolean;
  executionCount: number;
  lastTriggeredAt?: string;
}

export type ApprovalStatus =
  | 'pending'
  | 'approved'
  | 'executing'
  | 'completed'
  | 'rejected'
  | 'expired'
  | 'auto_executed'
  | 'failed'
  | 'requires_manual_recovery';

export type SyncStatus = 'saved' | 'saving' | 'conflict' | 'failed' | 'offline';

export type UserRoleDto = 'owner' | 'admin' | 'manager' | 'employee';

export interface AuthUserDto {
  id: string;
  email: string;
  name: string;
  role: UserRoleDto;
  workspaceId: string;
  createdAt: string;
}

export interface InvitationDto {
  workspaceId: string;
  email: string;
  role: Exclude<UserRoleDto, 'owner'>;
  createdBy: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface MessageDeliveryDto {
  id: string;
  workspaceId: string;
  channel: string;
  conversationId: string | null;
  recipient: string;
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'local_only';
  externalMessageId: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelBindingDto {
  id: string;
  channel: string;
  externalId: string;
  clientId: string;
  createdAt: string;
}

export interface AgentActionRequest {
  id: string;
  createdAt: string;
  updatedAt: string;
  source: 'chat' | 'workflow' | 'communication';
  trigger: string;
  actionType: WorkflowActionType;
  permissionLevel: PermissionLevel;
  title: string;
  description: string;
  reasoning: string;
  moduleId: ModuleId;
  targetEntityId?: string;
  payload?: {
    title?: string;
    priority?: 'low' | 'medium' | 'high';
    value?: string;
    assigneeId?: string;
    conversationId?: string;
    draftReply?: string;
  };
  status: ApprovalStatus;
  resultMessage?: string;
  payloadHash?: string;
  expiresAt?: string;
  decidedBy?: string;
}

export interface AgentAuditEntry {
  id: string;
  timestamp: string;
  trigger: string;
  contextSummary: string;
  reasoningSummary: string;
  actionPerformed: string;
  executionResult: string;
  approvalStatus: ApprovalStatus;
  permissionLevel: PermissionLevel;
  moduleId: ModuleId;
  entityId?: string;
}

export interface CustomerMessage {
  id: string;
  direction: 'inbound' | 'outbound_draft' | 'outbound_local';
  channel: 'email' | 'telegram' | 'whatsapp' | 'portal';
  text: string;
  timestamp: string;
  authorName: string;
  aiIntent?: string;
  aiUrgency?: 'low' | 'medium' | 'high';
  aiSentiment?: 'positive' | 'neutral' | 'negative' | 'urgent';
  aiReasoning?: string;
  escalated?: boolean;
  escalationReason?: string;
  status: 'unanswered' | 'draft_ready' | 'approved_local' | 'escalated';
}

export interface CustomerConversation {
  id: string;
  clientId: string;
  channel: 'email' | 'telegram' | 'whatsapp' | 'portal';
  subject: string;
  isDemoData: boolean;
  status: 'open' | 'waiting_approval' | 'escalated' | 'resolved';
  assignedEmployeeId?: string;
  messages: CustomerMessage[];
  updatedAt: string;
}

export interface AiInsightAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: 'sales' | 'orders' | 'production' | 'finance' | 'tasks' | 'comms' | 'kpi';
  title: string;
  detail: string;
  recommendation: string;
  moduleId: ModuleId;
  entityId?: string;
  relatedSummary?: string;
}

export interface AiEntityReference {
  moduleId: ModuleId;
  entityId: string;
  label: string;
  meta?: string;
}

export interface AiProposedActionDto {
  actionType: WorkflowActionType;
  permissionLevel: PermissionLevel;
  title: string;
  description: string;
  reasoning: string;
  moduleId: ModuleId;
  targetEntityId?: string;
  payloadTitle?: string;
  payloadPriority?: 'low' | 'medium' | 'high';
  payloadValue?: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  reasoning?: string;
  insights?: Array<{
    severity: 'critical' | 'warning' | 'info';
    title: string;
    detail: string;
    moduleId: ModuleId;
    entityId?: string;
  }>;
  references?: AiEntityReference[];
  proposedActions?: AiProposedActionDto[];
  executedTools?: Array<{
    name: string;
    status: string;
    summary: string;
  }>;
  error?: boolean;
}

export interface AiSystemState {
  communicationMode: CommunicationMode;
  permissions: PermissionPolicy;
  workflowRules: WorkflowRule[];
  events: CompanyEvent[];
  approvals: AgentActionRequest[];
  agentAuditLog: AgentAuditEntry[];
  conversations: CustomerConversation[];
  chatHistory: AiChatMessage[];
}

export type MemoryKindDto = 'knowledge' | 'operational' | 'conversation';
export type MemoryVerificationDto = 'confirmed' | 'inferred' | 'recommendation';

export interface CompanyMemoryRecordDto {
  id: string;
  workspaceId: string;
  kind: MemoryKindDto;
  category: string;
  title: string;
  content: string;
  verification: MemoryVerificationDto;
  source: string;
  moduleId: string | null;
  entityId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowStepLogDto {
  step: string;
  status: 'ok' | 'skipped' | 'failed' | 'awaiting_approval';
  detail: string;
  timestamp: string;
}

export interface WorkflowRunDto {
  id: string;
  workspaceId: string;
  eventId: string;
  ruleId: string;
  ruleName: string;
  status: 'completed' | 'awaiting_approval' | 'failed' | 'skipped';
  steps: WorkflowStepLogDto[];
  error: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface ImmutableAuditDto {
  id: string;
  workspaceId: string;
  timestamp: string;
  actorType: 'user' | 'agent' | 'worker';
  actorId: string;
  initiatingEvent: string;
  targetModule: string;
  targetEntityId: string | null;
  operation: string;
  permissionLevel: string;
  permissionDecision: string;
  approvalId: string | null;
  payloadHash: string | null;
  status: 'ok' | 'pending' | 'denied' | 'failed';
  resultSummary: string;
  errorMessage: string | null;
}

export interface BackupEntryDto {
  id: string;
  workspaceId: string;
  version: number;
  reason: string;
  createdAt: string;
}

export interface PersistentEventDto {
  id: string;
  workspaceId: string;
  idempotencyKey: string;
  type: CompanyEventType;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  description: string;
  moduleId: string;
  entityId: string | null;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'dead_letter';
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  createdAt: string;
  processedAt: string | null;
}

export interface IntegrationHealthResponse {
  ai: {
    configured: boolean;
    provider: string;
    model: string;
    status: 'connected' | 'not_configured';
  };
  database?: {
    ok: boolean;
    provider: string;
    path: string;
    version: number;
    backupsCount: number;
    error?: string;
  };
  worker?: {
    running: boolean;
    pollIntervalMs: number;
    scanIntervalMs: number;
    lastTickAt: string | null;
    lastScanAt: string | null;
    processedThisBoot: number;
    failedThisBoot: number;
    queue: {
      pending: number;
      processing: number;
      completed: number;
      deadLetter: number;
      lastProcessedAt: string | null;
    };
    failedWorkflows: number;
    pendingApprovals: number;
    toolsCount: number;
  };
  storage?: {
    mode: 'production_postgres' | 'development_sqlite';
    durableProductionReady: boolean;
    providerLabel: string;
    warning?: string;
  };
  executionEngine?: {
    mode: 'local_in_process_worker' | 'external_queue_configured' | 'cloud_tasks' | 'pubsub';
    durableExternalQueue: boolean;
    providerLabel: string;
    state?: 'connected' | 'configured' | 'disconnected' | 'error';
    reachable?: boolean;
    details?: string;
    warning?: string;
  };
  channels: Array<{
    id: string;
    name: string;
    configured: boolean;
    state?: 'connected' | 'configured' | 'disconnected' | 'error';
    details?: string;
    lastError?: string;
  }>;
  serverTime: string;
}
