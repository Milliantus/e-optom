import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Check,
  Database,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import {
  ApprovalStatus,
  AuthUserDto,
  BackupEntryDto,
  CommunicationMode,
  CompanyMemoryRecordDto,
  CustomerConversation,
  ImmutableAuditDto,
  IntegrationHealthResponse,
  MemoryKindDto,
  MemoryVerificationDto,
  PermissionDecision,
  PermissionLevel,
  WorkflowRunDto,
} from '../../types/ai';
import { ModuleId, WorkspaceState } from '../../types/business';
import { detectCompanyAlerts } from '../../services/agentContextService';
import { PERMISSION_LABELS } from '../../services/permissionService';
import { formatDateTime } from '../../utils/formatters';
import { UsersAndChannelsPanel } from './UsersAndChannelsPanel';

export type AiCenterTab = 'overview' | 'comms' | 'automations' | 'approvals' | 'permissions';

interface AiCenterViewProps {
  state: WorkspaceState;
  health: IntegrationHealthResponse | null;
  memoryRecords: CompanyMemoryRecordDto[];
  workflowRuns: WorkflowRunDto[];
  immutableAudit: ImmutableAuditDto[];
  backups: BackupEntryDto[];
  initialTab?: AiCenterTab;
  draftingConversationId: string | null;
  onOpenAiDrawer: () => void;
  onOpenStorageModal: () => void;
  onNavigateEntity: (moduleId: ModuleId, entityId?: string) => void;
  onRunEventScan: () => void;
  onToggleRule: (ruleId: string, field: 'enabled' | 'autoRunLowRisk', value: boolean) => void;
  onApproveAction: (approvalId: string) => void;
  onRejectAction: (approvalId: string) => void;
  onUpdatePermission: (level: PermissionLevel, decision: PermissionDecision) => void;
  onUpdateCommMode: (mode: CommunicationMode) => void;
  onGenerateDraft: (conversationId: string) => Promise<void>;
  onAddIncomingMessage: (conversationId: string, text: string) => void;
  onApproveDraftLocal: (conversationId: string, createFollowUp: boolean) => void;
  onCreateMemory: (input: {
    kind: MemoryKindDto;
    category: string;
    title: string;
    content: string;
    verification: MemoryVerificationDto;
  }) => Promise<void>;
  onUpdateMemoryVerification: (id: string, verification: MemoryVerificationDto) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onCreateBackup: () => Promise<void>;
  onRefreshOps: () => Promise<void>;
  currentUser: AuthUserDto;
  onRecoverApproval: (approvalId: string, resolution: 'completed' | 'rejected', note: string) => Promise<void>;
  onNotify: (message: string) => void;
}

const COMM_MODE_META: Record<CommunicationMode, { label: string; desc: string }> = {
  draft_only: {
    label: 'Черновики',
    desc: 'AI готовит тексты ответов; ничего не добавляется в очередь отправки.',
  },
  approval_required: {
    label: 'С одобрением',
    desc: 'Рекомендуемый режим: каждый ответ проверяется сотрудником.',
  },
  auto_low_risk: {
    label: 'Авто (простые)',
    desc: 'Сейчас внешние каналы не подключены — ответы сохраняются локально.',
  },
};

const APPROVAL_STATUS_META: Record<ApprovalStatus, { label: string; className: string }> = {
  pending: { label: 'Ожидает', className: 'text-amber-400' },
  approved: { label: 'Одобрено', className: 'text-emerald-400' },
  executing: { label: 'Выполняется', className: 'text-sky-400' },
  completed: { label: 'Выполнено', className: 'text-emerald-400' },
  rejected: { label: 'Отклонено', className: 'text-rose-400' },
  expired: { label: 'Истекло', className: 'text-[#8E98AC]' },
  auto_executed: { label: 'Авто', className: 'text-sky-400' },
  failed: { label: 'Ошибка', className: 'text-rose-400' },
  requires_manual_recovery: { label: 'Требует восстановления', className: 'text-orange-400' },
};

const SEVERITY_META = {
  critical: { label: 'Критично', className: 'text-rose-400' },
  warning: { label: 'Внимание', className: 'text-amber-400' },
  info: { label: 'Инфо', className: 'text-sky-400' },
};

export function AiCenterView({
  state,
  health,
  memoryRecords,
  workflowRuns,
  immutableAudit,
  backups,
  initialTab = 'overview',
  draftingConversationId,
  onOpenAiDrawer,
  onOpenStorageModal,
  onNavigateEntity,
  onRunEventScan,
  onToggleRule,
  onApproveAction,
  onRejectAction,
  onUpdatePermission,
  onUpdateCommMode,
  onGenerateDraft,
  onAddIncomingMessage,
  onApproveDraftLocal,
  onCreateMemory,
  onUpdateMemoryVerification,
  onDeleteMemory,
  onCreateBackup,
  onRefreshOps,
  currentUser,
  onRecoverApproval,
  onNotify,
}: AiCenterViewProps) {
  const [tab, setTab] = useState<AiCenterTab>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [approvalFilter, setApprovalFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [selectedConvId, setSelectedConvId] = useState<string>(state.ai.conversations[0]?.id ?? '');
  const [incomingText, setIncomingText] = useState('');
  const [auditQuery, setAuditQuery] = useState('');
  const [createFollowUp, setCreateFollowUp] = useState(true);
  const [memoryKindFilter, setMemoryKindFilter] = useState<'all' | MemoryKindDto>('all');
  const [memoryQuery, setMemoryQuery] = useState('');
  const [newMemTitle, setNewMemTitle] = useState('');
  const [newMemContent, setNewMemContent] = useState('');
  const [newMemKind, setNewMemKind] = useState<MemoryKindDto>('knowledge');
  const [newMemCategory, setNewMemCategory] = useState('Регламент');
  const [newMemVerification, setNewMemVerification] = useState<MemoryVerificationDto>('confirmed');
  const [savingMemory, setSavingMemory] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [refreshingOps, setRefreshingOps] = useState(false);

  const alerts = useMemo(() => detectCompanyAlerts(state), [state]);
  const pendingApprovals = useMemo(
    () => state.ai.approvals.filter((a) => a.status === 'pending'),
    [state.ai.approvals],
  );
  const unansweredCount = useMemo(
    () =>
      state.ai.conversations.filter(
        (c) =>
          c.status !== 'resolved' &&
          !c.messages.some((m) => m.direction === 'outbound_local'),
      ).length,
    [state.ai.conversations],
  );
  const activeRulesCount = state.ai.workflowRules.filter((r) => r.enabled).length;

  const moduleNameMap = useMemo(
    () => new Map(state.modules.map((m) => [m.id, m.name])),
    [state.modules],
  );

  const selectedConv: CustomerConversation | undefined =
    state.ai.conversations.find((c) => c.id === selectedConvId) ?? state.ai.conversations[0];

  const selectedClient = selectedConv
    ? state.clients.find((c) => c.id === selectedConv.clientId)
    : undefined;

  const hasDraftReady = Boolean(
    selectedConv?.messages.some((m) => m.direction === 'outbound_draft'),
  );

  const filteredApprovals = useMemo(() => {
    if (approvalFilter === 'all') return state.ai.approvals;
    return state.ai.approvals.filter((a) => a.status === approvalFilter);
  }, [approvalFilter, state.ai.approvals]);

  const filteredAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return state.ai.agentAuditLog;
    return state.ai.agentAuditLog.filter(
      (entry) =>
        entry.trigger.toLowerCase().includes(q) ||
        entry.actionPerformed.toLowerCase().includes(q) ||
        entry.reasoningSummary.toLowerCase().includes(q),
    );
  }, [auditQuery, state.ai.agentAuditLog]);

  const filteredMemory = useMemo(() => {
    const q = memoryQuery.trim().toLowerCase();
    return memoryRecords.filter((rec) => {
      if (memoryKindFilter !== 'all' && rec.kind !== memoryKindFilter) return false;
      if (!q) return true;
      return (
        rec.title.toLowerCase().includes(q) ||
        rec.content.toLowerCase().includes(q) ||
        rec.category.toLowerCase().includes(q)
      );
    });
  }, [memoryKindFilter, memoryQuery, memoryRecords]);

  const filteredServerAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return immutableAudit;
    return immutableAudit.filter(
      (entry) =>
        entry.operation.toLowerCase().includes(q) ||
        entry.actorId.toLowerCase().includes(q) ||
        entry.resultSummary.toLowerCase().includes(q) ||
        entry.initiatingEvent.toLowerCase().includes(q),
    );
  }, [auditQuery, immutableAudit]);

  const handleLogIncoming = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConv || !incomingText.trim()) return;
    onAddIncomingMessage(selectedConv.id, incomingText.trim());
    setIncomingText('');
  };

  const handleAddMemorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemTitle.trim() || !newMemContent.trim()) return;
    setSavingMemory(true);
    try {
      await onCreateMemory({
        kind: newMemKind,
        category: newMemCategory.trim() || 'База знаний',
        title: newMemTitle.trim(),
        content: newMemContent.trim(),
        verification: newMemVerification,
      });
      setNewMemTitle('');
      setNewMemContent('');
    } finally {
      setSavingMemory(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#0B0D11]">
      {/* Sub-header */}
      <div className="shrink-0 border-b border-[#252B37] bg-[#0F1218] px-5 pt-4 sm:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#F1F5F9]">AI-центр управления</h1>
            <p className="mt-0.5 text-xs text-[#8E98AC]">
              Центральный интеллект Company AI, события, коммуникации с клиентами и контроль прав доступа.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRunEventScan}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#2C3546] bg-[#151A24] px-3 py-2 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#3E4B63] hover:text-white"
            >
              <Play className="h-3.5 w-3.5 text-emerald-400" />
              Проверить события
            </button>
            <button
              type="button"
              onClick={onOpenAiDrawer}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
            >
              <Bot className="h-3.5 w-3.5" />
              Спросить Company AI
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-4 flex items-center gap-6 overflow-x-auto text-xs font-medium">
          {(
            [
              { key: 'overview', label: 'Обзор и сигналы' },
              { key: 'comms', label: `Коммуникации (${unansweredCount})` },
              { key: 'automations', label: `Автоматизации (${activeRulesCount})` },
              { key: 'approvals', label: `Одобрения (${pendingApprovals.length})` },
              { key: 'permissions', label: 'Права и аудит' },
            ] as const
          ).map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`relative whitespace-nowrap shrink-0 pb-3 transition-colors ${
                  active ? 'text-white' : 'text-[#8E98AC] hover:text-[#CBD5E1]'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-blue-500" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">
        <div className="mx-auto max-w-6xl space-y-6">
          {tab === 'overview' && (
            <>
              {/* Compact KPI Row */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-4">
                  <p className="text-[11px] font-medium text-[#8E98AC]">Сигналы и риски</p>
                  <p className="mt-1.5 tabular-nums text-2xl font-bold text-[#F1F5F9]">
                    {alerts.length}
                  </p>
                  <p className="mt-1 text-[11px] text-rose-400">
                    {alerts.filter((a) => a.severity === 'critical').length} критичных
                  </p>
                </div>
                <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-4">
                  <p className="text-[11px] font-medium text-[#8E98AC]">Ожидают одобрения</p>
                  <p className="mt-1.5 tabular-nums text-2xl font-bold text-[#F1F5F9]">
                    {pendingApprovals.length}
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('approvals')}
                    className="mt-1 text-[11px] text-blue-400 hover:text-blue-300"
                  >
                    Перейти к очереди
                  </button>
                </div>
                <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-4">
                  <p className="text-[11px] font-medium text-[#8E98AC]">Диалоги без ответа</p>
                  <p className="mt-1.5 tabular-nums text-2xl font-bold text-[#F1F5F9]">
                    {unansweredCount}
                  </p>
                  <p className="mt-1 text-[11px] text-[#7D879B]">Демо-переписки CRM</p>
                </div>
                <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-4">
                  <p className="text-[11px] font-medium text-[#8E98AC]">Активные правила</p>
                  <p className="mt-1.5 tabular-nums text-2xl font-bold text-[#F1F5F9]">
                    {activeRulesCount} / {state.ai.workflowRules.length}
                  </p>
                  <p className="mt-1 text-[11px] text-[#7D879B]">
                    {health?.ai.configured ? 'Gemini API готов' : 'Ключ AI не задан'}
                  </p>
                </div>
              </div>

              {/* Honest Operational Status Strip */}
              <section className="rounded-xl border border-[#252B37] bg-[#12151B] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2430] pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#F1F5F9]">Операционный статус платформы</h2>
                    <p className="text-[11px] text-[#7D879B]">
                      Реальные метрики серверного хранилища, фонового воркера событий и реестра инструментов AI.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={refreshingOps}
                    onClick={async () => {
                      setRefreshingOps(true);
                      try {
                        await onRefreshOps();
                      } finally {
                        setRefreshingOps(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3546] bg-[#151A24] px-2.5 py-1.5 text-[11px] font-medium text-[#CBD5E1] hover:text-white disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${refreshingOps ? 'animate-spin' : ''}`} />
                    Обновить
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
                  <div>
                    <p className="text-[10px] text-[#7D879B]">База данных</p>
                    <p className={`mt-0.5 font-semibold ${health?.database?.ok ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {health?.database?.ok
                        ? `${health?.storage?.mode === 'production_postgres' ? 'PostgreSQL' : 'SQLite'} v${health.database.version}`
                        : 'Недоступна'}
                    </p>
                    <p className="text-[10px] text-[#687387]">
                      Копий: {health?.database?.backupsCount ?? backups.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#7D879B]">Event Worker</p>
                    <p className={`mt-0.5 font-semibold ${health?.worker?.running ? 'text-emerald-400' : 'text-[#8E98AC]'}`}>
                      {health?.worker?.running ? 'Активен' : 'Остановлен'}
                    </p>
                    <p className="text-[10px] text-[#687387]">
                      Цикл: {health?.worker ? Math.round(health.worker.pollIntervalMs / 1000) : 0}с
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#7D879B]">Очередь / Dead-letter</p>
                    <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#E6E9EF]">
                      {health?.worker?.queue.pending ?? 0} / {health?.worker?.queue.deadLetter ?? 0}
                    </p>
                    <p className="text-[10px] text-[#687387]">
                      Обработано: {health?.worker?.queue.completed ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#7D879B]">Инструменты AI</p>
                    <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#E6E9EF]">
                      {health?.worker?.toolsCount ?? 0}
                    </p>
                    <p className="text-[10px] text-[#687387]">Валидировано сервером</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#7D879B]">Сбои процессов</p>
                    <p className={`mt-0.5 font-mono font-semibold tabular-nums ${(health?.worker?.failedWorkflows ?? 0) > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                      {health?.worker?.failedWorkflows ?? 0}
                    </p>
                    <p className="text-[10px] text-[#687387]">Запусков: {workflowRuns.length}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#7D879B]">Внешние каналы</p>
                    <p className="mt-0.5 font-semibold text-[#E6E9EF]">
                      {(health?.channels ?? []).filter((c) => c.configured).length} / {(health?.channels ?? []).length || 5}
                    </p>
                    <p className="text-[10px] text-[#687387]">
                      {health?.worker?.queue.lastProcessedAt
                        ? formatDateTime(health.worker.queue.lastProcessedAt)
                        : 'Ожидает событий'}
                    </p>
                  </div>
                </div>
              </section>

              <div className="grid gap-5 lg:grid-cols-3">
                {/* Detected Alerts */}
                <section className="space-y-3 lg:col-span-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#F1F5F9]">Обнаруженные узкие места и риски</h2>
                    <span className="text-[11px] text-[#7D879B]">Расчёт по актуальным данным</span>
                  </div>
                  <div className="space-y-2.5">
                    {alerts.map((alert) => {
                      const sev = SEVERITY_META[alert.severity];
                      return (
                        <div
                          key={alert.id}
                          className="rounded-xl border border-[#252B37] bg-[#12151B] p-4 transition-colors hover:border-[#354055]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className={`inline-flex items-center gap-1.5 font-semibold ${sev.className}`}>
                              {alert.severity === 'critical' ? (
                                <ShieldAlert className="h-3.5 w-3.5" />
                              ) : (
                                <AlertTriangle className="h-3.5 w-3.5" />
                              )}
                              {sev.label}
                            </span>
                            <span className="text-[#7D879B]">
                              {moduleNameMap.get(alert.moduleId) ?? alert.moduleId}
                              {alert.relatedSummary ? ` · ${alert.relatedSummary}` : ''}
                            </span>
                          </div>
                          <h3 className="mt-1.5 text-sm font-semibold text-[#E6E9EF]">{alert.title}</h3>
                          <p className="mt-1 text-xs leading-relaxed text-[#9AA4B8]">{alert.detail}</p>
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#1F2530] pt-2.5">
                            <p className="text-[11px] text-[#7D879B]">
                              Рекомендация: {alert.recommendation}
                            </p>
                            <button
                              type="button"
                              onClick={() => onNavigateEntity(alert.moduleId, alert.entityId)}
                              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-xs font-medium text-blue-400 hover:text-blue-300"
                            >
                              Перейти к записи
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Live Event Feed */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#F1F5F9]">Лента событий</h2>
                    <span className="tabular-nums text-[11px] text-[#7D879B]">
                      {state.ai.events.length} записей
                    </span>
                  </div>
                  <div className="space-y-2 rounded-xl border border-[#252B37] bg-[#12151B] p-3">
                    {state.ai.events.slice(0, 8).map((evt) => {
                      const sev = SEVERITY_META[evt.severity];
                      return (
                        <div
                          key={evt.id}
                          className="border-b border-[#1E2430] pb-2.5 last:border-b-0 last:pb-0"
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className={`font-semibold uppercase tracking-wide ${sev.className}`}>
                              {evt.type.replace(/_/g, ' ')}
                            </span>
                            <span className="text-[#6E788B]">{formatDateTime(evt.timestamp)}</span>
                          </div>
                          <p className="mt-1 text-xs font-medium text-[#E6E9EF]">{evt.title}</p>
                          <p className="mt-0.5 text-[11px] leading-snug text-[#8E98AC]">
                            {evt.description}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* Recent Server Workflow Runs */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#F1F5F9]">Последние запуски серверных процессов (Workflow Runs)</h2>
                  <span className="tabular-nums text-[11px] text-[#7D879B]">{workflowRuns.length} записей</span>
                </div>
                {workflowRuns.length === 0 ? (
                  <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-4 text-xs text-[#8E98AC]">
                    Запусков фонового обработчика пока нет. Нажмите «Проверить события» выше, чтобы поставить актуальные сигналы в очередь.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#252B37] bg-[#12151B]">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="border-b border-[#252B37] bg-[#0F1218] text-[11px] text-[#7D879B]">
                        <tr>
                          <th className="px-4 py-2 font-medium">Время</th>
                          <th className="px-4 py-2 font-medium">Правило</th>
                          <th className="px-4 py-2 font-medium">Шаги</th>
                          <th className="px-4 py-2 font-medium">Статус</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2430]">
                        {workflowRuns.slice(0, 8).map((run) => (
                          <tr key={run.id} className="align-top">
                            <td className="whitespace-nowrap px-4 py-2.5 text-[11px] text-[#7D879B]">
                              {formatDateTime(run.startedAt)}
                            </td>
                            <td className="px-4 py-2.5">
                              <p className="font-medium text-[#E6E9EF]">{run.ruleName}</p>
                              <p className="font-mono text-[10px] text-[#687387]">{run.eventId}</p>
                            </td>
                            <td className="px-4 py-2.5 text-[11px] text-[#9AA4B8]">
                              {run.steps.map((s) => `${s.step}: ${s.detail}`).join(' → ')}
                              {run.error && <p className="mt-1 text-rose-400">{run.error}</p>}
                            </td>
                            <td
                              className={`whitespace-nowrap px-4 py-2.5 font-medium ${
                                run.status === 'completed'
                                  ? 'text-emerald-400'
                                  : run.status === 'awaiting_approval'
                                    ? 'text-amber-400'
                                    : run.status === 'failed'
                                      ? 'text-rose-400'
                                      : 'text-[#8E98AC]'
                              }`}
                            >
                              {run.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'comms' && (
            <div className="space-y-4">
              {/* Honest Channel Notice + Mode Switcher */}
              <div className="flex flex-col gap-3 rounded-xl border border-[#252B37] bg-[#12151B] p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-[#F1F5F9]">
                    Демо-сообщения клиентов · внешние каналы не подключены
                  </p>
                  <p className="text-[11px] text-[#8E98AC]">
                    Email, Telegram и WhatsApp не настроены — ответы проверяются и сохраняются локально в истории CRM.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['draft_only', 'approval_required', 'auto_low_risk'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onUpdateCommMode(mode)}
                      className={`whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                        state.ai.communicationMode === mode
                          ? 'border-blue-500/50 bg-blue-500/15 text-blue-300'
                          : 'border-[#252B37] bg-[#171B23] text-[#9AA4B8] hover:text-white'
                      }`}
                      title={COMM_MODE_META[mode].desc}
                    >
                      {COMM_MODE_META[mode].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                {/* Conversation List */}
                <div className="space-y-2 rounded-xl border border-[#252B37] bg-[#12151B] p-3">
                  {state.ai.conversations.map((conv) => {
                    const client = state.clients.find((c) => c.id === conv.clientId);
                    const active = conv.id === selectedConv?.id;
                    const answered = conv.messages.some((m) => m.direction === 'outbound_local');
                    const draftReady = conv.messages.some((m) => m.direction === 'outbound_draft');
                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => setSelectedConvId(conv.id)}
                        className={`w-full rounded-lg border p-3 text-left transition-colors ${
                          active
                            ? 'border-blue-500/50 bg-[#182030]'
                            : 'border-[#1F2531] bg-[#151922] hover:border-[#303A4D]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] text-[#7D879B]">
                          <span className="uppercase">{conv.channel} · демо</span>
                          <span
                            className={
                              answered
                                ? 'text-emerald-400'
                                : draftReady
                                  ? 'text-sky-400'
                                  : 'text-amber-400'
                            }
                          >
                            {answered ? 'Сохранено' : draftReady ? 'Черновик' : 'Ждёт ответа'}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs font-semibold text-[#F1F5F9]">
                          {client?.name ?? 'Клиент'}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[#8E98AC]">{conv.subject}</p>
                      </button>
                    );
                  })}
                </div>

                {/* Conversation Thread */}
                <div className="flex flex-col rounded-xl border border-[#252B37] bg-[#12151B] lg:col-span-2">
                  {selectedConv ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252B37] px-4 py-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-semibold text-[#F1F5F9]">
                              {selectedClient?.name ?? 'Клиент'}
                            </h3>
                            <span className="text-[11px] text-[#7D879B]">
                              {selectedConv.channel.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#8E98AC]">{selectedConv.subject}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onNavigateEntity('clients', selectedConv.clientId)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#252B37] px-2.5 py-1.5 text-[11px] font-medium text-[#CBD5E1] hover:border-[#3A4559] hover:text-white"
                          >
                            Карточка клиента
                            <ArrowUpRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={draftingConversationId === selectedConv.id}
                            onClick={() => void onGenerateDraft(selectedConv.id)}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                          >
                            {draftingConversationId === selectedConv.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5" />
                            )}
                            Подготовить ответ (AI)
                          </button>
                        </div>
                      </div>

                      <div className="flex-1 space-y-3 p-4">
                        {selectedConv.messages.map((msg) => {
                          const isInbound = msg.direction === 'inbound';
                          const isDraft = msg.direction === 'outbound_draft';
                          return (
                            <div
                              key={msg.id}
                              className={`rounded-xl border p-3 text-xs ${
                                isInbound
                                  ? 'border-[#252B37] bg-[#161B24]'
                                  : isDraft
                                    ? 'border-blue-500/30 bg-blue-500/5'
                                    : 'border-emerald-500/30 bg-emerald-500/5'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <span className="font-semibold text-[#E6E9EF]">
                                  {msg.authorName}
                                  {isDraft && ' · не отправлено'}
                                  {msg.direction === 'outbound_local' && ' · сохранено в CRM (локально)'}
                                </span>
                                <span className="text-[#7D879B]">{formatDateTime(msg.timestamp)}</span>
                              </div>
                              <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[#CBD5E1]">
                                {msg.text}
                              </p>
                              {(msg.aiIntent || msg.aiUrgency || msg.aiReasoning || msg.escalated) && (
                                <div className="mt-2 space-y-1 border-t border-[#252B37] pt-2 text-[11px] text-[#8E98AC]">
                                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                                    {msg.aiIntent && <span>Намерение: {msg.aiIntent}</span>}
                                    {msg.aiUrgency && <span>Срочность: {msg.aiUrgency}</span>}
                                    {msg.aiSentiment && <span>Тональность: {msg.aiSentiment}</span>}
                                    {msg.escalated && (
                                      <span className="font-semibold text-rose-400">
                                        Требуется эскалация: {msg.escalationReason || 'высокий риск'}
                                      </span>
                                    )}
                                  </div>
                                  {msg.aiReasoning && <p>Обоснование: {msg.aiReasoning}</p>}
                                </div>
                              )}
                            </div>
                          );
                        })}

                        {hasDraftReady && (
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-[#101916] px-3.5 py-2.5 text-xs">
                            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#CBD5E1]">
                              <input
                                type="checkbox"
                                checked={createFollowUp}
                                onChange={(e) => setCreateFollowUp(e.target.checked)}
                                className="rounded border-[#344156] bg-[#141821]"
                              />
                              Создать задачу контроля ответа после утверждения
                            </label>
                            <button
                              type="button"
                              onClick={() => onApproveDraftLocal(selectedConv.id, createFollowUp)}
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Утвердить и сохранить в CRM
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Log incoming test message */}
                      <form
                        onSubmit={handleLogIncoming}
                        className="flex flex-col gap-2 border-t border-[#252B37] bg-[#0E1117] p-3.5 sm:flex-row"
                      >
                        <input
                          type="text"
                          value={incomingText}
                          onChange={(e) => setIncomingText(e.target.value)}
                          placeholder="Добавить тестовое входящее сообщение клиента (запустит событие new_message)…"
                          className="flex-1 rounded-lg border border-[#252B37] bg-[#141821] px-3 py-2 text-xs text-[#E6E9EF] placeholder-[#687387] focus:border-blue-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!incomingText.trim()}
                          className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#2C3546] bg-[#18202E] px-3 py-2 text-xs font-medium text-[#E2E8F0] hover:border-blue-500/40 hover:text-white disabled:opacity-40"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          Зафиксировать
                        </button>
                      </form>
                    </>
                  ) : (
                    <div className="p-6 text-xs text-[#8E98AC]">Выберите диалог слева.</div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'automations' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#F1F5F9]">Правила событийной автоматизации</h2>
                  <p className="mt-0.5 text-xs text-[#8E98AC]">
                    Каждое событие проходит проверку прав, формирует пояснение и записывается в журнал аудита.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRunEventScan}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#2C3546] bg-[#151A24] px-3 py-2 text-xs font-medium text-[#E2E8F0] hover:border-[#3E4B63]"
                >
                  <Play className="h-3.5 w-3.5 text-emerald-400" />
                  Проверить события сейчас
                </button>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                {state.ai.workflowRules.map((rule) => {
                  const lockAuto =
                    rule.permissionLevel === 'sensitive' ||
                    rule.permissionLevel === 'external_message';
                  return (
                    <div
                      key={rule.id}
                      className="flex flex-col justify-between rounded-xl border border-[#252B37] bg-[#12151B] p-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <Workflow className="h-4 w-4 shrink-0 text-blue-400" />
                            <h3 className="text-sm font-semibold text-[#F1F5F9]">{rule.name}</h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => onToggleRule(rule.id, 'enabled', !rule.enabled)}
                            className={`whitespace-nowrap shrink-0 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                              rule.enabled
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                                : 'border-[#2D3545] bg-[#171B23] text-[#7D879B]'
                            }`}
                          >
                            {rule.enabled ? 'Включено' : 'Пауза'}
                          </button>
                        </div>
                        <p className="text-xs leading-relaxed text-[#9AA4B8]">{rule.description}</p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#7D879B]">
                          <span>
                            Триггер: <code className="font-mono text-[#CBD5E1]">{rule.trigger}</code>
                          </span>
                          <span>
                            Право:{' '}
                            <code className="font-mono text-[#CBD5E1]">{rule.permissionLevel}</code>
                          </span>
                          <span className="tabular-nums">Срабатываний: {rule.executionCount}</span>
                        </div>
                        <p className="text-[11px] text-[#8E98AC]">Действие: {rule.actionSummary}</p>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#1E2430] pt-3 text-[11px]">
                        <label
                          className={`flex items-center gap-2 ${
                            lockAuto ? 'cursor-not-allowed text-[#5F697B]' : 'cursor-pointer text-[#CBD5E1]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={lockAuto}
                            checked={!lockAuto && rule.autoRunLowRisk}
                            onChange={(e) =>
                              onToggleRule(rule.id, 'autoRunLowRisk', e.target.checked)
                            }
                            className="rounded border-[#344156] bg-[#141821]"
                          />
                          Автозапуск низкого риска
                        </label>
                        {rule.lastTriggeredAt && (
                          <span className="text-[#6E788B]">
                            {formatDateTime(rule.lastTriggeredAt)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'approvals' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-[#F1F5F9]">Очередь одобрений</h2>
                <div className="flex items-center gap-1.5 text-xs">
                  {(
                    [
                      { key: 'pending', label: 'Ожидают' },
                      { key: 'approved', label: 'Одобрено' },
                      { key: 'rejected', label: 'Отклонено' },
                      { key: 'all', label: 'Все' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setApprovalFilter(f.key)}
                      className={`whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                        approvalFilter === f.key
                          ? 'border-blue-500/40 bg-blue-500/15 text-blue-300'
                          : 'border-[#252B37] bg-[#12151B] text-[#8E98AC] hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredApprovals.length === 0 ? (
                <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-6 text-center text-xs text-[#8E98AC]">
                  В выбранном фильтре нет запросов.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredApprovals.map((apr) => {
                    const st = APPROVAL_STATUS_META[apr.status];
                    return (
                      <div
                        key={apr.id}
                        className="rounded-xl border border-[#252B37] bg-[#12151B] p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className={`font-semibold ${st.className}`}>{st.label}</span>
                            <span className="font-mono text-[#7D879B]">{apr.trigger}</span>
                            <span className="font-mono text-[#8E98AC]">{apr.permissionLevel}</span>
                          </div>
                          <span className="text-[#6E788B]">{formatDateTime(apr.createdAt)}</span>
                        </div>
                        <h3 className="mt-1.5 text-sm font-semibold text-[#F1F5F9]">{apr.title}</h3>
                        <p className="mt-1 text-xs leading-relaxed text-[#9AA4B8]">{apr.description}</p>
                        <p className="mt-2 rounded-lg bg-[#0D1016] px-3 py-2 text-[11px] text-[#8E98AC]">
                          Обоснование: {apr.reasoning}
                        </p>
                        {apr.resultMessage && (
                          <p className="mt-2 text-[11px] text-emerald-400">Результат: {apr.resultMessage}</p>
                        )}
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onNavigateEntity(apr.moduleId, apr.targetEntityId)}
                            className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
                          >
                            Открыть связанный модуль ({moduleNameMap.get(apr.moduleId) ?? apr.moduleId})
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                          {apr.status === 'pending' && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onRejectAction(apr.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#2F394D] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:bg-[#1B2230]"
                              >
                                <X className="h-3.5 w-3.5" />
                                Отклонить
                              </button>
                              <button
                                type="button"
                                onClick={() => onApproveAction(apr.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                              >
                                <Check className="h-3.5 w-3.5" />
                                Одобрить и выполнить
                              </button>
                            </div>
                          )}
                          {(apr.status === 'failed' || apr.status === 'requires_manual_recovery') &&
                            (currentUser.role === 'owner' || currentUser.role === 'admin') && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onRecoverApproval(apr.id, 'rejected', 'Закрыто администратором как невыполненное')
                                  }
                                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
                                >
                                  Закрыть с отказом
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onRecoverApproval(apr.id, 'completed', 'Подтверждено вручную администратором')
                                  }
                                  className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                                >
                                  Отметить выполненным
                                </button>
                              </div>
                            )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'permissions' && (
            <div className="space-y-6">
              {/* Permission Matrix */}
              <section className="space-y-3">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-blue-400" />
                  <h2 className="text-sm font-semibold text-[#F1F5F9]">Политика прав Company AI</h2>
                </div>
                <div className="overflow-hidden rounded-xl border border-[#252B37] bg-[#12151B]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#252B37] bg-[#0F1218] text-[11px] text-[#7D879B]">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Уровень доступа</th>
                        <th className="hidden px-4 py-2.5 font-medium md:table-cell">Описание</th>
                        <th className="px-4 py-2.5 text-right font-medium">Режим</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2430]">
                      {(Object.keys(PERMISSION_LABELS) as PermissionLevel[]).map((level) => {
                        const meta = PERMISSION_LABELS[level];
                        const current = state.ai.permissions[level];
                        const sensitiveLock = level === 'sensitive';
                        return (
                          <tr key={level}>
                            <td className="px-4 py-3">
                              <p className="font-medium text-[#E6E9EF]">{meta.title}</p>
                              <p className="font-mono text-[10px] text-[#6E788B]">{level}</p>
                            </td>
                            <td className="hidden px-4 py-3 text-[11px] text-[#8E98AC] md:table-cell">
                              {meta.description}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex justify-end gap-1">
                                {(
                                  [
                                    { key: 'auto', label: 'Авто' },
                                    { key: 'approval', label: 'Одобрение' },
                                    { key: 'denied', label: 'Запрет' },
                                  ] as const
                                ).map((opt) => {
                                  const disabled = sensitiveLock && opt.key === 'auto';
                                  const active = current === opt.key;
                                  return (
                                    <button
                                      key={opt.key}
                                      type="button"
                                      disabled={disabled}
                                      onClick={() => onUpdatePermission(level, opt.key)}
                                      className={`whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                                        active
                                          ? opt.key === 'denied'
                                            ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                                            : opt.key === 'auto'
                                              ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                                              : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                                          : 'border-[#252B37] bg-[#161A23] text-[#7D879B] hover:text-white'
                                      } disabled:cursor-not-allowed disabled:opacity-35`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Honest Integrations Panel */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Database className="h-4 w-4 text-emerald-400" />
                    <h2 className="text-sm font-semibold text-[#F1F5F9]">Статус интеграций и хранилища</h2>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenStorageModal}
                    className="text-xs font-medium text-blue-400 hover:text-blue-300"
                  >
                    Управление хранилищем
                  </button>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#E6E9EF]">Gemini API (сервер)</span>
                      <span className={health?.ai.configured ? 'text-emerald-400' : 'text-amber-400'}>
                        {health === null
                          ? 'Проверка…'
                          : health.ai.configured
                            ? 'Подключено'
                            : 'Не настроено'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#7D879B]">
                      {health?.ai.configured
                        ? `Модель ${health.ai.model}, ключ хранится только на сервере.`
                        : 'Добавьте GEMINI_API_KEY в переменные окружения сервера.'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#E6E9EF]">
                        {health?.storage?.mode === 'production_postgres' ? 'Cloud SQL PostgreSQL' : 'Серверный SQLite (WAL)'}
                      </span>
                      <span className={health?.database?.ok ? 'text-emerald-400' : 'text-amber-400'}>
                        {health?.database?.ok ? `v${health.database.version}` : 'Офлайн'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#7D879B]">
                      Резервных копий: {health?.database?.backupsCount ?? backups.length}.
                    </p>
                    <button
                      type="button"
                      disabled={creatingBackup}
                      onClick={async () => {
                        setCreatingBackup(true);
                        try {
                          await onCreateBackup();
                        } finally {
                          setCreatingBackup(false);
                        }
                      }}
                      className="mt-2 inline-flex items-center gap-1 rounded-md border border-[#2C3546] bg-[#161B24] px-2 py-1 text-[11px] font-medium text-[#CBD5E1] hover:text-white disabled:opacity-50"
                    >
                      {creatingBackup ? 'Сохранение…' : 'Создать бэкап'}
                    </button>
                  </div>
                  <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#E6E9EF]">Режим хранилища БД</span>
                      <span
                        className={
                          health?.storage?.mode === 'production_postgres'
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }
                      >
                        {health?.storage?.mode === 'production_postgres' ? 'PostgreSQL' : 'SQLite dev/demo'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#7D879B]">
                      {health?.storage?.warning ||
                        health?.storage?.providerLabel ||
                        `Резервных копий: ${health?.database?.backupsCount ?? backups.length}.`}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#E6E9EF]">Движок фоновых задач</span>
                      <span
                        className={
                          health?.executionEngine?.state === 'error'
                            ? 'text-rose-400'
                            : health?.executionEngine?.durableExternalQueue
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                        }
                      >
                        {health?.executionEngine?.state === 'error'
                          ? 'Ошибка очереди'
                          : health?.executionEngine?.durableExternalQueue
                            ? 'Внешняя очередь'
                            : 'Локальный воркер'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#7D879B]">
                      {health?.executionEngine?.warning ||
                        health?.executionEngine?.details ||
                        health?.executionEngine?.providerLabel ||
                        'Локальная lease-очередь (встроенный воркер).'}
                    </p>
                  </div>
                  {(health?.channels ?? []).map((ch) => (
                    <div
                      key={ch.id}
                      className="rounded-xl border border-[#252B37] bg-[#12151B] p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#E6E9EF]">{ch.name}</span>
                        <span
                          className={
                            ch.state === 'connected'
                              ? 'text-emerald-400'
                              : ch.state === 'configured'
                                ? 'text-sky-400'
                                : ch.state === 'error'
                                  ? 'text-rose-400'
                                  : 'text-[#7D879B]'
                          }
                        >
                          {ch.state === 'connected'
                            ? 'Подключено'
                            : ch.state === 'configured'
                              ? 'Настроено'
                              : ch.state === 'error'
                                ? 'Ошибка'
                                : ch.configured
                                  ? 'Настроено'
                                  : 'Отключено'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#7D879B]">
                        {ch.details ||
                          (ch.configured
                            ? 'Интеграция обнаружена на сервере.'
                            : 'Внешняя отправка и синхронизация отключены.')}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              <UsersAndChannelsPanel currentUser={currentUser} onNotify={onNotify} />

              {/* Long-Term Company Memory & Knowledge Base */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#F1F5F9]">Долгосрочная память и база знаний компании</h2>
                    <p className="mt-0.5 text-[11px] text-[#8E98AC]">
                      Подтверждённые факты, операционные заметки и выводы AI хранятся на сервере и подаются в контекст точечно по запросу.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {(['all', 'knowledge', 'operational', 'conversation'] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setMemoryKindFilter(k)}
                        className={`rounded-md border px-2 py-1 font-medium transition-colors ${
                          memoryKindFilter === k
                            ? 'border-blue-500/40 bg-blue-500/15 text-blue-300'
                            : 'border-[#252B37] bg-[#12151B] text-[#8E98AC] hover:text-white'
                        }`}
                      >
                        {k === 'all' ? 'Все' : k === 'knowledge' ? 'Знания' : k === 'operational' ? 'Операции' : 'Диалоги'}
                      </button>
                    ))}
                    <input
                      type="search"
                      value={memoryQuery}
                      onChange={(e) => setMemoryQuery(e.target.value)}
                      placeholder="Поиск в памяти…"
                      className="rounded-lg border border-[#252B37] bg-[#12151B] px-2.5 py-1 text-xs text-[#E6E9EF] placeholder-[#687387] focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                <form
                  onSubmit={handleAddMemorySubmit}
                  className="grid gap-2 rounded-xl border border-[#252B37] bg-[#12151B] p-3.5 text-xs md:grid-cols-12"
                >
                  <input
                    type="text"
                    value={newMemTitle}
                    onChange={(e) => setNewMemTitle(e.target.value)}
                    placeholder="Заголовок факта / регламента…"
                    className="rounded-lg border border-[#252B37] bg-[#0F1218] px-3 py-1.5 text-[#E6E9EF] placeholder-[#687387] focus:border-blue-500 focus:outline-none md:col-span-4"
                  />
                  <select
                    value={newMemKind}
                    onChange={(e) => setNewMemKind(e.target.value as MemoryKindDto)}
                    className="rounded-lg border border-[#252B37] bg-[#0F1218] px-2.5 py-1.5 text-[#E6E9EF] focus:border-blue-500 focus:outline-none md:col-span-2"
                  >
                    <option value="knowledge">База знаний</option>
                    <option value="operational">Операционная</option>
                    <option value="conversation">Контекст</option>
                  </select>
                  <input
                    type="text"
                    value={newMemCategory}
                    onChange={(e) => setNewMemCategory(e.target.value)}
                    placeholder="Категория"
                    className="rounded-lg border border-[#252B37] bg-[#0F1218] px-3 py-1.5 text-[#E6E9EF] placeholder-[#687387] focus:border-blue-500 focus:outline-none md:col-span-2"
                  />
                  <select
                    value={newMemVerification}
                    onChange={(e) => setNewMemVerification(e.target.value as MemoryVerificationDto)}
                    className="rounded-lg border border-[#252B37] bg-[#0F1218] px-2.5 py-1.5 text-[#E6E9EF] focus:border-blue-500 focus:outline-none md:col-span-2"
                  >
                    <option value="confirmed">Подтверждённый факт</option>
                    <option value="inferred">Вывод AI</option>
                    <option value="recommendation">Рекомендация</option>
                  </select>
                  <button
                    type="submit"
                    disabled={savingMemory || !newMemTitle.trim() || !newMemContent.trim()}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-500 disabled:opacity-40 md:col-span-2"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Добавить
                  </button>
                  <textarea
                    rows={2}
                    value={newMemContent}
                    onChange={(e) => setNewMemContent(e.target.value)}
                    placeholder="Содержание правила, предпочтения клиента, лимита скидки или операционного вывода…"
                    className="rounded-lg border border-[#252B37] bg-[#0F1218] px-3 py-1.5 text-[#E6E9EF] placeholder-[#687387] focus:border-blue-500 focus:outline-none md:col-span-12"
                  />
                </form>

                <div className="grid gap-2.5 md:grid-cols-2">
                  {filteredMemory.length === 0 ? (
                    <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-4 text-xs text-[#8E98AC] md:col-span-2">
                      Записи памяти не найдены.
                    </div>
                  ) : (
                    filteredMemory.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex flex-col justify-between rounded-xl border border-[#252B37] bg-[#12151B] p-3.5 text-xs"
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[#8E98AC]">{rec.kind}</span>
                              <span className="text-[#687387]">· {rec.category}</span>
                            </div>
                            <span
                              className={
                                rec.verification === 'confirmed'
                                  ? 'font-semibold text-emerald-400'
                                  : rec.verification === 'inferred'
                                    ? 'font-semibold text-sky-400'
                                    : 'font-semibold text-amber-400'
                              }
                            >
                              {rec.verification === 'confirmed'
                                ? 'Факт'
                                : rec.verification === 'inferred'
                                  ? 'Вывод'
                                  : 'Рекомендация'}
                            </span>
                          </div>
                          <p className="mt-1.5 font-semibold text-[#F1F5F9]">{rec.title}</p>
                          <p className="mt-1 text-[11px] leading-relaxed text-[#9AA4B8]">{rec.content}</p>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#1E2430] pt-2 text-[10px] text-[#687387]">
                          <span>{rec.source}</span>
                          <div className="flex items-center gap-2">
                            {rec.verification !== 'confirmed' && (
                              <button
                                type="button"
                                onClick={() => void onUpdateMemoryVerification(rec.id, 'confirmed')}
                                className="text-emerald-400 hover:text-emerald-300"
                              >
                                Подтвердить
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void onDeleteMemory(rec.id)}
                              aria-label="Удалить запись памяти"
                              className="text-[#7D879B] hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* Agent Audit Trail */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold text-[#F1F5F9]">Журнал аудита решений AI</h2>
                  <input
                    type="search"
                    value={auditQuery}
                    onChange={(e) => setAuditQuery(e.target.value)}
                    placeholder="Поиск по триггеру или действию…"
                    className="w-full rounded-lg border border-[#252B37] bg-[#12151B] px-3 py-1.5 text-xs text-[#E6E9EF] placeholder-[#687387] focus:border-blue-500 focus:outline-none sm:w-64"
                  />
                </div>
                <div className="overflow-x-auto rounded-xl border border-[#252B37] bg-[#12151B]">
                  <table className="w-full min-w-[760px] text-left text-xs">
                    <thead className="border-b border-[#252B37] bg-[#0F1218] text-[11px] text-[#7D879B]">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Время</th>
                        <th className="px-4 py-2.5 font-medium">Триггер</th>
                        <th className="px-4 py-2.5 font-medium">Обоснование</th>
                        <th className="px-4 py-2.5 font-medium">Действие</th>
                        <th className="px-4 py-2.5 font-medium">Статус</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2430]">
                      {filteredAudit.map((entry) => {
                        const st = APPROVAL_STATUS_META[entry.approvalStatus];
                        return (
                          <tr key={entry.id} className="align-top">
                            <td className="whitespace-nowrap px-4 py-3 text-[11px] text-[#7D879B]">
                              {formatDateTime(entry.timestamp)}
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-[#E6E9EF]">{entry.trigger}</p>
                              <p className="font-mono text-[10px] text-[#6E788B]">
                                {entry.permissionLevel}
                              </p>
                            </td>
                            <td className="max-w-xs px-4 py-3 text-[11px] leading-relaxed text-[#9AA4B8]">
                              {entry.reasoningSummary}
                            </td>
                            <td className="px-4 py-3">
                              <p className="text-[#E6E9EF]">{entry.actionPerformed}</p>
                              <p className="mt-0.5 text-[11px] text-[#7D879B]">
                                {entry.executionResult}
                              </p>
                            </td>
                            <td className={`whitespace-nowrap px-4 py-3 font-medium ${st.className}`}>
                              {st.label}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Immutable Server-Side Audit Trail */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[#F1F5F9]">Неизменяемый серверный аудит (SQLite Append-Only)</h2>
                    <p className="mt-0.5 text-[11px] text-[#8E98AC]">
                      Защищено триггерами SQLite: обновление и удаление записей журнала заблокированы на уровне БД.
                    </p>
                  </div>
                  <span className="tabular-nums text-[11px] text-[#7D879B]">{filteredServerAudit.length} записей</span>
                </div>
                <div className="overflow-x-auto rounded-xl border border-[#252B37] bg-[#12151B]">
                  <table className="w-full min-w-[820px] text-left text-xs">
                    <thead className="border-b border-[#252B37] bg-[#0F1218] text-[11px] text-[#7D879B]">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Время</th>
                        <th className="px-4 py-2.5 font-medium">Актор</th>
                        <th className="px-4 py-2.5 font-medium">Операция / Модуль</th>
                        <th className="px-4 py-2.5 font-medium">Хэш / Решение</th>
                        <th className="px-4 py-2.5 font-medium">Результат</th>
                        <th className="px-4 py-2.5 font-medium">Статус</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2430]">
                      {filteredServerAudit.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-4 text-center text-[#7D879B]">
                            Серверные записи аудита пока отсутствуют.
                          </td>
                        </tr>
                      ) : (
                        filteredServerAudit.slice(0, 40).map((entry) => (
                          <tr key={entry.id} className="align-top">
                            <td className="whitespace-nowrap px-4 py-2.5 text-[11px] text-[#7D879B]">
                              {formatDateTime(entry.timestamp)}
                            </td>
                            <td className="px-4 py-2.5">
                              <p className="font-mono text-[11px] text-[#CBD5E1]">{entry.actorType}</p>
                              <p className="text-[10px] text-[#687387]">{entry.actorId}</p>
                            </td>
                            <td className="px-4 py-2.5">
                              <p className="font-mono text-[11px] text-[#E6E9EF]">{entry.operation}</p>
                              <p className="text-[10px] text-[#687387]">
                                {entry.targetModule} · {entry.permissionLevel}
                              </p>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[10px] text-[#7D879B]">
                              <p>{entry.permissionDecision}</p>
                              {entry.payloadHash && <p>{entry.payloadHash.slice(0, 12)}…</p>}
                            </td>
                            <td className="max-w-xs px-4 py-2.5 text-[11px] text-[#9AA4B8]">
                              {entry.resultSummary}
                              {entry.errorMessage && <p className="mt-0.5 text-rose-400">{entry.errorMessage}</p>}
                            </td>
                            <td
                              className={`whitespace-nowrap px-4 py-2.5 font-medium ${
                                entry.status === 'ok'
                                  ? 'text-emerald-400'
                                  : entry.status === 'pending'
                                    ? 'text-amber-400'
                                    : 'text-rose-400'
                              }`}
                            >
                              {entry.status}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
