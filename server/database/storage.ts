import type {
  CompanyEventType,
  PermissionDecision,
  PermissionLevel,
  WorkflowActionType,
} from '../../src/types/ai.ts';
import type { ModuleId, WorkspaceState } from '../../src/types/business.ts';
import type {
  CompanyMemoryRecord,
  DbUser,
  ImmutableAuditRecord,
  InvitationRecord,
  MemoryKind,
  MemoryVerification,
  MessageDeliveryRecord,
  PersistentEventRecord,
  QueueEventStatus,
  ServerApprovalRecord,
  ServerApprovalStatus,
  UserRole,
  WebhookQuarantineRecord,
  WorkflowRunRecord,
  WorkspaceSnapshot,
} from '../db.ts';

export type MaybePromise<T> = T | Promise<T>;

export interface RuntimeRoleSecurityReport {
  roleName: string;
  verified: boolean;
  isSuperuser: boolean;
  hasBypassRls: boolean;
  ownsProtectedTables: boolean;
  ownedProtectedTables: string[];
  checkedTablesCount: number;
  inheritsPrivilegedRole: boolean;
  privilegedMemberships: string[];
  unprotectedTables: string[];
  issueCodes: string[];
  enforced: boolean;
  warning?: string;
}

export interface StorageHealthReport {
  ok: boolean;
  provider: string;
  path: string;
  version: number;
  backupsCount: number;
  rlsSecurity?: RuntimeRoleSecurityReport;
  error?: string;
}

export interface BackupMetadata {
  id: string;
  workspaceId: string;
  version: number;
  reason: string;
  createdAt: string;
}

/**
 * Unified storage contract implemented by both SQLiteCompanyStorage (dev/test)
 * and PostgresCompanyStorage (Cloud SQL PostgreSQL production adapter).
 */
export interface CompanyStorage {
  readonly providerName: string;

  init?(): Promise<void>;
  close(): MaybePromise<void>;
  checkHealth(): MaybePromise<StorageHealthReport>;

  // Workspaces & Backups
  workspaceExists(workspaceId: string): MaybePromise<boolean>;
  listActiveWorkspaceIds(): MaybePromise<string[]>;
  ensureWorkspace(workspaceId: string, name?: string, useEmptySeed?: boolean): MaybePromise<void | WorkspaceSnapshot>;
  getWorkspace(workspaceId?: string): MaybePromise<WorkspaceSnapshot>;
  saveWorkspace(
    state: WorkspaceState,
    expectedVersion?: number,
    workspaceId?: string,
  ): MaybePromise<WorkspaceSnapshot>;
  createBackup(reason: string, workspaceId?: string): MaybePromise<BackupMetadata>;
  listBackups(workspaceId?: string, limit?: number): MaybePromise<BackupMetadata[]>;
  importWorkspaceWithBackup(
    incomingState: WorkspaceState,
    actorId: string,
    workspaceId?: string,
  ): MaybePromise<WorkspaceSnapshot>;
  resetWorkspaceWithBackup(
    actorId: string,
    workspaceId?: string,
  ): MaybePromise<WorkspaceSnapshot>;

  // Company Memory
  listMemory(params: {
    workspaceId?: string;
    kind?: MemoryKind;
    moduleId?: string;
    query?: string;
    limit?: number;
  }): MaybePromise<CompanyMemoryRecord[]>;
  retrieveRelevantMemory(
    queryText: string,
    workspaceId?: string,
    limit?: number,
  ): MaybePromise<CompanyMemoryRecord[]>;
  createMemory(input: {
    workspaceId?: string;
    kind: MemoryKind;
    category: string;
    title: string;
    content: string;
    verification: MemoryVerification;
    source: string;
    moduleId?: string | null;
    entityId?: string | null;
  }): MaybePromise<CompanyMemoryRecord>;
  updateMemory(
    id: string,
    patch: Partial<Pick<CompanyMemoryRecord, 'title' | 'content' | 'category' | 'verification'>>,
    workspaceId?: string,
  ): MaybePromise<CompanyMemoryRecord | null>;
  deleteMemory(id: string, workspaceId?: string): MaybePromise<boolean>;

  // Persistent Events Queue
  enqueueEvent(input: {
    workspaceId?: string;
    idempotencyKey?: string;
    type: CompanyEventType;
    severity: 'critical' | 'warning' | 'info';
    title: string;
    description: string;
    moduleId: string;
    entityId?: string | null;
    responsibleEmployeeId?: string | null;
    payload?: Record<string, unknown>;
    maxAttempts?: number;
  }): MaybePromise<{ event: PersistentEventRecord; deduplicated: boolean }>;
  recoverStuckEvents(nowIso?: string): MaybePromise<number>;
  claimNextPendingEvent(
    nowIso?: string,
    leaseOwner?: string,
    leaseDurationMs?: number,
  ): MaybePromise<PersistentEventRecord | null>;
  completeEvent(id: string, workspaceId?: string): MaybePromise<void>;
  failEvent(id: string, errorMessage: string, workspaceId?: string): MaybePromise<QueueEventStatus>;
  listEvents(workspaceId?: string, limit?: number): MaybePromise<PersistentEventRecord[]>;
  getEventById?(id: string, workspaceId?: string): MaybePromise<PersistentEventRecord | null>;
  getQueueStats(workspaceId?: string): MaybePromise<{
    pending: number;
    processing: number;
    completed: number;
    deadLetter: number;
    lastProcessedAt: string | null;
  }>;

  // Workflow Runs
  recordWorkflowRun(run: Omit<WorkflowRunRecord, 'id'>): MaybePromise<WorkflowRunRecord>;
  listWorkflowRuns(workspaceId?: string, limit?: number): MaybePromise<WorkflowRunRecord[]>;

  // Approvals State Machine
  createApproval(input: {
    workspaceId?: string;
    source: 'chat' | 'workflow' | 'communication' | 'tool';
    trigger: string;
    actionType: WorkflowActionType | string;
    permissionLevel: PermissionLevel;
    title: string;
    description: string;
    reasoning: string;
    moduleId: ModuleId;
    targetEntityId?: string | null;
    payload: Record<string, unknown>;
    ttlHours?: number;
  }): MaybePromise<ServerApprovalRecord>;
  getApproval(id: string, workspaceId?: string): MaybePromise<ServerApprovalRecord | null>;
  listApprovals(workspaceId?: string, status?: string): MaybePromise<ServerApprovalRecord[]>;
  claimApprovalForExecution(id: string, workspaceId: string, decidedBy: string): MaybePromise<boolean>;
  finalizeApprovalExecution(params: {
    id: string;
    workspaceId: string;
    finalStatus: 'completed' | 'failed' | 'requires_manual_recovery';
    resultMessage: string;
  }): MaybePromise<boolean>;
  markApprovalStatus(params: {
    id: string;
    workspaceId: string;
    expectedStatus: ServerApprovalStatus | ServerApprovalStatus[];
    nextStatus: ServerApprovalStatus;
    resultMessage: string;
    decidedBy: string;
  }): MaybePromise<boolean>;
  resolveManualRecovery(params: {
    id: string;
    workspaceId: string;
    resolution: 'completed' | 'rejected';
    note: string;
    resolvedBy: string;
  }): MaybePromise<boolean>;
  recoverStuckExecutingApprovals(staleBeforeIso?: string, workspaceId?: string): MaybePromise<number>;

  // Immutable Audit
  appendAudit(entry: Omit<ImmutableAuditRecord, 'id' | 'timestamp'>): MaybePromise<ImmutableAuditRecord>;
  listAudit(workspaceId?: string, limit?: number): MaybePromise<ImmutableAuditRecord[]>;

  // Idempotency & Webhooks
  getIdempotencyResult(key: string, workspaceId?: string): MaybePromise<Record<string, unknown> | null>;
  storeIdempotencyResult(key: string, workspaceId: string, result: Record<string, unknown>): MaybePromise<void>;
  registerWebhookMessage(externalMessageId: string, channel: string, workspaceId?: string): MaybePromise<boolean>;
  quarantineWebhookMessage(input: {
    channel: string;
    externalMessageId: string;
    senderExternalId: string;
    reason: string;
    payload: Record<string, unknown>;
  }): MaybePromise<WebhookQuarantineRecord>;
  listWebhookQuarantine(limit?: number): MaybePromise<WebhookQuarantineRecord[]>;

  // Channels & Deliveries
  bindChannelClient(workspaceId: string, channel: string, externalId: string, clientId: string): MaybePromise<void>;
  findClientByChannelExternalId(
    channel: string,
    externalId: string,
    workspaceId?: string,
  ): MaybePromise<{ workspaceId: string; clientId: string } | null>;
  resolveWebhookTarget(params: {
    channel: string;
    senderExternalId: string;
    explicitWorkspaceId?: string;
    payloadClientId?: string;
  }): MaybePromise<
    | { resolved: true; workspaceId: string; clientId: string | null; matchedBinding: boolean }
    | { resolved: false; reason: 'unknown_workspace' | 'unbound_external_sender' | 'ambiguous_multi_tenant_sender' | 'client_mismatch' }
  >;
  listChannelBindings(
    workspaceId: string,
  ): MaybePromise<Array<{ id: string; channel: string; externalId: string; clientId: string; createdAt: string }>>;
  recordMessageDelivery(
    input: Omit<MessageDeliveryRecord, 'id' | 'createdAt' | 'updatedAt'>,
  ): MaybePromise<MessageDeliveryRecord>;
  updateDeliveryStatusByExternalId(params: {
    workspaceId?: string;
    channel: string;
    externalMessageId: string;
    status: MessageDeliveryRecord['status'];
    error?: string | null;
  }): MaybePromise<{ updated: boolean; workspaceId?: string; reason: 'updated' | 'not_found' | 'ambiguous_workspace' }>;
  listMessageDeliveries(workspaceId: string, limit?: number): MaybePromise<MessageDeliveryRecord[]>;

  // Auth, Users, Invitations, Sessions
  countUsers(): MaybePromise<number>;
  claimFirstOwner(input: {
    email: string;
    name: string;
    password: string;
    workspaceId?: string;
    companyName?: string;
  }): MaybePromise<{ user: DbUser; token: string }>;
  createUser(input: {
    email: string;
    name: string;
    password: string;
    role: UserRole;
    workspaceId?: string;
  }): MaybePromise<DbUser>;
  authenticateUser(email: string, password: string): MaybePromise<DbUser | null>;
  createSession(userId: string, workspaceId?: string): MaybePromise<string>;
  listUsersByWorkspace(workspaceId: string): MaybePromise<DbUser[]>;
  updateUserRole(userId: string, workspaceId: string, nextRole: UserRole): MaybePromise<DbUser | null>;
  createInvitation(input: {
    workspaceId: string;
    email: string;
    role: Exclude<UserRole, 'owner'>;
    createdBy: string;
    ttlHours?: number;
  }): MaybePromise<{ inviteToken: string; record: InvitationRecord }>;
  listInvitations(workspaceId: string): MaybePromise<Array<Omit<InvitationRecord, 'tokenHash'>>>;
  acceptInvitation(params: { inviteToken: string; name: string; password: string }): MaybePromise<DbUser>;
  getUserBySessionToken(token: string): MaybePromise<DbUser | null>;
  deleteSession(token: string, workspaceId?: string): MaybePromise<void>;
  revokeUserSessions(userId: string, workspaceId?: string): MaybePromise<number>;

  // Policy Check
  checkPolicy(level: PermissionLevel, workspaceId?: string): MaybePromise<PermissionDecision>;
}
