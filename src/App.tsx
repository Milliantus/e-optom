import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bot, FolderUp, LogOut, RefreshCw } from 'lucide-react';
import { AiCenterTab, AiCenterView } from './components/ai/AiCenterView';
import { CompanyAiDrawer } from './components/ai/CompanyAiDrawer';
import { AuthGate } from './components/auth/AuthGate';
import { AnalyticsView } from './components/analytics/AnalyticsView';
import { ConfirmDialog } from './components/common/ConfirmDialog';
import { DataStorageModal } from './components/common/DataStorageModal';
import { CompanyMap } from './components/map/CompanyMap';
import { AddModuleModal } from './components/modules/AddModuleModal';
import { EntityDrawer } from './components/modules/EntityDrawer';
import { EntityFormModal, EntityPayload } from './components/modules/EntityFormModal';
import { ModuleWorkspace } from './components/modules/ModuleWorkspace';
import { RelationsView } from './components/relations/RelationsView';
import { DEFAULT_MODULES } from './data/seedData';
import {
  askCompanyAi,
  createCompanyMemory,
  createServerApproval,
  createWorkspaceBackup,
  decideServerApproval,
  deleteCompanyMemory,
  fetchCompanyMemory,
  fetchIntegrationHealth,
  fetchServerAudit,
  fetchWorkflowRuns,
  fetchWorkspaceBackups,
  generateCustomerDraft,
  ingestServerEvent,
  recoverServerApproval,
  triggerServerScan,
  updateCompanyMemory,
} from './services/aiAgentService';
import {
  fetchAuthStatus,
  logout as authLogout,
  setUnauthorizedHandler,
} from './services/authClient';
import { companyEventBus, createCompanyEvent } from './services/eventBus';
import { serverDataService, type SyncStateSnapshot } from './services/serverDataService';
import { checkPermission } from './services/permissionService';
import { processCompanyEvent, runLiveEventScan } from './services/workflowEngine';
import {
  AiChatMessage,
  AiProposedActionDto,
  AuthUserDto,
  BackupEntryDto,
  CommunicationMode,
  CompanyEvent,
  CompanyMemoryRecordDto,
  ImmutableAuditDto,
  IntegrationHealthResponse,
  MemoryKindDto,
  MemoryVerificationDto,
  PermissionDecision,
  PermissionLevel,
  WorkflowRunDto,
} from './types/ai';
import {
  ClientInteraction,
  DealStage,
  ModuleId,
  ModuleNodeDefinition,
  OrderStatus,
  WorkspaceState,
} from './types/business';
import { appendAudit } from './utils/calculations';
import { generateId } from './utils/formatters';

type AppRoute = 'map' | 'modules' | 'ai' | 'analytics' | 'relations';

interface PendingDelete {
  moduleId: ModuleId;
  entityId: string;
  title: string;
}

const VALID_DEAL_STAGES: DealStage[] = [
  'lead',
  'qualification',
  'proposal',
  'negotiation',
  'won',
  'lost',
];
const VALID_ORDER_STATUSES: OrderStatus[] = [
  'new',
  'confirmed',
  'in_production',
  'ready',
  'shipped',
  'cancelled',
];

function mergeWorkflowResult(prev: WorkspaceState, result: ReturnType<typeof processCompanyEvent>): WorkspaceState {
  return {
    ...prev,
    tasks: result.createdTasks.length > 0 ? [...result.createdTasks, ...prev.tasks] : prev.tasks,
    ai: {
      ...prev.ai,
      workflowRules: result.updatedRules,
      events: [...result.newEvents, ...prev.ai.events].slice(0, 100),
      approvals: [...result.newApprovals, ...prev.ai.approvals],
      agentAuditLog: [...result.newAuditEntries, ...prev.ai.agentAuditLog].slice(0, 200),
    },
  };
}

export default function App() {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [route, setRoute] = useState<AppRoute>('map');
  const [activeModuleId, setActiveModuleId] = useState<ModuleId>('sales');
  const [inspectEntityId, setInspectEntityId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingEntityId, setEditingEntityId] = useState<string | null>(null);
  const [addModuleOpen, setAddModuleOpen] = useState(false);
  const [storageModalOpen, setStorageModalOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Authentication state (token lives strictly in JS memory inside authClient)
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUserDto | null>(null);
  const [hasOwner, setHasOwner] = useState(true);
  const [requiresSetupToken, setRequiresSetupToken] = useState(false);
  const [syncSnap, setSyncSnap] = useState<SyncStateSnapshot>(serverDataService.getSyncSnapshot());

  // Company AI state
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiCenterTab, setAiCenterTab] = useState<AiCenterTab>('overview');
  const [health, setHealth] = useState<IntegrationHealthResponse | null>(null);
  const [memoryRecords, setMemoryRecords] = useState<CompanyMemoryRecordDto[]>([]);
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRunDto[]>([]);
  const [immutableAudit, setImmutableAudit] = useState<ImmutableAuditDto[]>([]);
  const [backups, setBackups] = useState<BackupEntryDto[]>([]);
  const [askingAi, setAskingAi] = useState(false);
  const [draftingConversationId, setDraftingConversationId] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  const refreshOps = useCallback(async () => {
    try {
      const [h, mem, runs, aud, bks] = await Promise.all([
        fetchIntegrationHealth(),
        fetchCompanyMemory().catch(() => []),
        fetchWorkflowRuns().catch(() => []),
        fetchServerAudit(100).catch(() => []),
        fetchWorkspaceBackups().catch(() => []),
      ]);
      setHealth(h);
      setMemoryRecords(mem);
      setWorkflowRuns(runs);
      setImmutableAudit(aud);
      setBackups(bks);
    } catch {
      // Keep last known status
    }
  }, []);

  useEffect(() => {
    const unsubSync = serverDataService.subscribeSync(setSyncSnap);
    setUnauthorizedHandler(() => {
      setAuthUser(null);
      setState(null);
      showToast('Сессия истекла. Выполните вход снова.');
    });
    fetchAuthStatus()
      .then((s) => {
        setHasOwner(s.hasOwner);
        setRequiresSetupToken(s.requiresSetupToken);
      })
      .catch(() => {
        setHasOwner(true);
      })
      .finally(() => {
        setAuthReady(true);
      });
    return () => {
      unsubSync();
      setUnauthorizedHandler(null);
    };
  }, [showToast]);

  useEffect(() => {
    if (!authUser) return;
    let active = true;
    serverDataService
      .loadWorkspace()
      .then((loaded) => {
        if (active) setState(loaded);
      })
      .catch((err) => {
        if (active) showToast(err instanceof Error ? err.message : 'Ошибка загрузки данных.');
      });
    void refreshOps();
    return () => {
      active = false;
    };
  }, [authUser, refreshOps, showToast]);

  const handleAuthenticated = useCallback((user: AuthUserDto) => {
    setHasOwner(true);
    setAuthUser(user);
  }, []);

  const handleLogout = useCallback(async () => {
    await authLogout();
    setAuthUser(null);
    setState(null);
    setHealth(null);
    setMemoryRecords([]);
    setWorkflowRuns([]);
    setImmutableAudit([]);
    setBackups([]);
  }, []);

  const commitState = useCallback((updater: (prev: WorkspaceState) => WorkspaceState) => {
    setState((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      void serverDataService.saveWorkspace(next);
      return next;
    });
  }, []);

  // Central event-bus subscription: route events to server persistent queue when remote-connected, avoiding privileged client mutations
  useEffect(() => {
    return companyEventBus.subscribe('*', (event: CompanyEvent) => {
      if (serverDataService.info.isRemoteConnected) {
        void ingestServerEvent({
          type: event.type,
          severity: event.severity,
          title: event.title,
          description: event.description,
          moduleId: event.moduleId,
          entityId: event.entityId,
          responsibleEmployeeId: event.responsibleEmployeeId,
          idempotencyKey: `ui-evt:${event.id}`,
          processNow: true,
        })
          .then(async () => {
            const reloaded = await serverDataService.loadWorkspace().catch(() => null);
            if (reloaded) setState(reloaded);
            await refreshOps();
          })
          .catch(() => {
            // Non-admin roles or offline: keep UI operational without mutating restricted workspace fields
          });
        return;
      }
      commitState((prev) => mergeWorkflowResult(prev, processCompanyEvent(prev, event)));
    });
  }, [commitState, refreshOps]);

  const handleOpenModule = useCallback((moduleId: ModuleId) => {
    if (moduleId === 'company') {
      setRoute('map');
      return;
    }
    if (moduleId === 'analytics') {
      setRoute('analytics');
      return;
    }
    setActiveModuleId(moduleId);
    setInspectEntityId(null);
    setRoute('modules');
  }, []);

  const handleNavigateEntity = useCallback((targetModuleId: ModuleId, targetEntityId?: string) => {
    if (targetModuleId === 'analytics') {
      setRoute('analytics');
      return;
    }
    if (targetModuleId === 'company') {
      setRoute('map');
      return;
    }
    setActiveModuleId(targetModuleId);
    setRoute('modules');
    setInspectEntityId(targetEntityId ?? null);
  }, []);

  const handleOpenAiCenter = useCallback((tab: AiCenterTab = 'overview') => {
    setAiCenterTab(tab);
    setRoute('ai');
  }, []);

  const handleMoveNode = useCallback(
    (nodeId: ModuleId, x: number, y: number) => {
      if (!state) return;
      const nextModules = state.modules.map((m) => (m.id === nodeId ? { ...m, x, y } : m));
      setState((prev) => (prev ? { ...prev, modules: nextModules } : prev));
      if (serverDataService.info.isRemoteConnected) {
        void serverDataService
          .saveSystemConfig({ modules: nextModules })
          .then((saved) => setState(saved))
          .catch((err) => {
            showToast(err instanceof Error ? err.message : 'Нет прав на изменение конфигурации карты.');
          });
      } else {
        commitState((prev) => ({ ...prev, modules: nextModules }));
      }
    },
    [state, commitState, showToast],
  );

  const handleResetLayout = useCallback(() => {
    if (!state) return;
    const defaultPos = new Map(DEFAULT_MODULES.map((m) => [m.id, { x: m.x, y: m.y }]));
    const nextModules = state.modules.map((m) => {
      const pos = defaultPos.get(m.id);
      return pos ? { ...m, x: pos.x, y: pos.y } : m;
    });
    if (serverDataService.info.isRemoteConnected) {
      void serverDataService
        .saveSystemConfig({ modules: nextModules })
        .then((saved) => {
          setState(saved);
          showToast('Расположение узлов сброшено.');
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : 'Нет прав на сброс расположения модулей.');
        });
      return;
    }
    commitState((prev) => ({ ...prev, modules: nextModules }));
    showToast('Расположение узлов сброшено.');
  }, [state, commitState, showToast]);

  const handleCreateModule = useCallback(
    (node: ModuleNodeDefinition, connectToId: ModuleId, edgeLabel: string) => {
      if (!state) return;
      const nextModules = [...state.modules, node];
      const nextEdges = [
        ...state.edges,
        {
          id: generateId('edge'),
          from: connectToId,
          to: node.id,
          label: edgeLabel,
          kind: 'process' as const,
        },
        {
          id: generateId('hub'),
          from: 'company' as ModuleId,
          to: node.id,
          label: node.shortName,
          kind: 'hub' as const,
        },
      ];
      if (serverDataService.info.isRemoteConnected) {
        void serverDataService
          .saveSystemConfig({ modules: nextModules, edges: nextEdges })
          .then((saved) => {
            setState(saved);
            void refreshOps();
            showToast(`Модуль «${node.name}» добавлен на карту.`);
          })
          .catch((err) => {
            showToast(err instanceof Error ? err.message : 'Нет прав на добавление модуля.');
          });
        return;
      }
      commitState((prev) => ({
        ...prev,
        modules: nextModules,
        edges: nextEdges,
        auditLog: appendAudit(prev, {
          moduleId: node.id,
          entityId: node.id,
          entityTitle: node.name,
          action: 'create',
          summary: `Добавлен новый модуль «${node.name}».`,
        }),
      }));
      showToast(`Модуль «${node.name}» добавлен на карту.`);
    },
    [state, commitState, refreshOps, showToast],
  );

  const handleEntitySubmit = useCallback(
    (payload: EntityPayload, isEdit: boolean) => {
      let eventToEmit: CompanyEvent | null = null;

      commitState((prev) => {
        const action = isEdit ? 'update' : 'create';
        switch (payload.kind) {
          case 'sales': {
            const oldDeal = isEdit ? prev.deals.find((d) => d.id === payload.data.id) : undefined;
            const list = isEdit
              ? prev.deals.map((d) => (d.id === payload.data.id ? payload.data : d))
              : [payload.data, ...prev.deals];
            if (!isEdit) {
              eventToEmit = createCompanyEvent({
                type: 'new_lead',
                title: `Новая сделка: ${payload.data.title}`,
                description: `Создана сделка на сумму ${payload.data.amount.toLocaleString('ru-RU')} ₽.`,
                severity: 'info',
                moduleId: 'sales',
                entityId: payload.data.id,
                responsibleEmployeeId: payload.data.ownerId,
                source: 'user_action',
              });
            } else if (oldDeal && oldDeal.stage !== payload.data.stage) {
              eventToEmit = createCompanyEvent({
                type: 'deal_status_change',
                title: `Изменён этап сделки: ${payload.data.title}`,
                description: `Этап: ${oldDeal.stage} → ${payload.data.stage}.`,
                severity: payload.data.stage === 'lost' ? 'warning' : 'info',
                moduleId: 'sales',
                entityId: payload.data.id,
                responsibleEmployeeId: payload.data.ownerId,
                source: 'user_action',
              });
            }
            return {
              ...prev,
              deals: list,
              auditLog: appendAudit(prev, {
                moduleId: 'sales',
                entityId: payload.data.id,
                entityTitle: payload.data.title,
                action,
                summary: isEdit ? 'Параметры сделки обновлены.' : `Создана сделка «${payload.data.title}».`,
              }),
            };
          }
          case 'clients': {
            const list = isEdit
              ? prev.clients.map((c) => (c.id === payload.data.id ? payload.data : c))
              : [payload.data, ...prev.clients];
            return {
              ...prev,
              clients: list,
              auditLog: appendAudit(prev, {
                moduleId: 'clients',
                entityId: payload.data.id,
                entityTitle: payload.data.name,
                action,
                summary: isEdit ? 'Карточка клиента обновлена.' : `Добавлен клиент «${payload.data.name}».`,
              }),
            };
          }
          case 'marketing': {
            const list = isEdit
              ? prev.marketingChannels.map((m) => (m.id === payload.data.id ? payload.data : m))
              : [payload.data, ...prev.marketingChannels];
            return {
              ...prev,
              marketingChannels: list,
              auditLog: appendAudit(prev, {
                moduleId: 'marketing',
                entityId: payload.data.id,
                entityTitle: payload.data.name,
                action,
                summary: isEdit ? 'Показатели канала обновлены.' : `Добавлен канал «${payload.data.name}».`,
              }),
            };
          }
          case 'products': {
            const list = isEdit
              ? prev.products.map((p) => (p.id === payload.data.id ? payload.data : p))
              : [payload.data, ...prev.products];
            return {
              ...prev,
              products: list,
              auditLog: appendAudit(prev, {
                moduleId: 'products',
                entityId: payload.data.id,
                entityTitle: payload.data.name,
                action,
                summary: isEdit ? 'Позиция каталога обновлена.' : `Добавлена позиция «${payload.data.name}».`,
              }),
            };
          }
          case 'orders': {
            const list = isEdit
              ? prev.orders.map((o) => (o.id === payload.data.id ? payload.data : o))
              : [payload.data, ...prev.orders];
            if (!isEdit) {
              eventToEmit = createCompanyEvent({
                type: 'new_order',
                title: `Новый заказ ${payload.data.number}`,
                description: `Оформлен заказ на сумму ${payload.data.totalAmount.toLocaleString('ru-RU')} ₽ со сроком ${payload.data.dueDate}.`,
                severity: 'info',
                moduleId: 'orders',
                entityId: payload.data.id,
                responsibleEmployeeId: payload.data.ownerId,
                source: 'user_action',
              });
            }
            return {
              ...prev,
              orders: list,
              auditLog: appendAudit(prev, {
                moduleId: 'orders',
                entityId: payload.data.id,
                entityTitle: payload.data.number,
                action,
                summary: isEdit ? 'Состав или статус заказа обновлён.' : `Оформлен заказ ${payload.data.number}.`,
              }),
            };
          }
          case 'production': {
            const list = isEdit
              ? prev.productionJobs.map((j) => (j.id === payload.data.id ? payload.data : j))
              : [payload.data, ...prev.productionJobs];
            const assignee = prev.employees.find((e) => e.id === payload.data.assigneeId);
            if (payload.data.stage !== 'done' && assignee?.status === 'vacation') {
              eventToEmit = createCompanyEvent({
                type: 'production_delay',
                title: `Риск задержки ${payload.data.code}`,
                description: `Ответственный ${assignee.name} в отпуске при готовности ${payload.data.progress}%.`,
                severity: 'critical',
                moduleId: 'production',
                entityId: payload.data.id,
                responsibleEmployeeId: prev.employees.find((e) => e.status === 'active')?.id,
                source: 'user_action',
              });
            }
            return {
              ...prev,
              productionJobs: list,
              auditLog: appendAudit(prev, {
                moduleId: 'production',
                entityId: payload.data.id,
                entityTitle: payload.data.code,
                action,
                summary: isEdit ? 'Этап или готовность обновлены.' : `Создано задание ${payload.data.code}.`,
              }),
            };
          }
          case 'finance': {
            const list = isEdit
              ? prev.transactions.map((t) => (t.id === payload.data.id ? payload.data : t))
              : [payload.data, ...prev.transactions];
            if (payload.data.type === 'income' && payload.data.status === 'completed') {
              eventToEmit = createCompanyEvent({
                type: 'payment_received',
                title: `Поступление ${payload.data.amount.toLocaleString('ru-RU')} ₽`,
                description: payload.data.description,
                severity: 'info',
                moduleId: 'finance',
                entityId: payload.data.id,
                source: 'user_action',
              });
            }
            return {
              ...prev,
              transactions: list,
              auditLog: appendAudit(prev, {
                moduleId: 'finance',
                entityId: payload.data.id,
                entityTitle: payload.data.description,
                action,
                summary: isEdit ? 'Операция скорректирована.' : 'Зафиксирована финансовая операция.',
              }),
            };
          }
          case 'employees': {
            const list = isEdit
              ? prev.employees.map((e) => (e.id === payload.data.id ? payload.data : e))
              : [payload.data, ...prev.employees];
            return {
              ...prev,
              employees: list,
              auditLog: appendAudit(prev, {
                moduleId: 'employees',
                entityId: payload.data.id,
                entityTitle: payload.data.name,
                action,
                summary: isEdit ? 'Профиль сотрудника обновлён.' : `Добавлен сотрудник ${payload.data.name}.`,
              }),
            };
          }
          case 'tasks': {
            const list = isEdit
              ? prev.tasks.map((t) => (t.id === payload.data.id ? payload.data : t))
              : [payload.data, ...prev.tasks];
            return {
              ...prev,
              tasks: list,
              auditLog: appendAudit(prev, {
                moduleId: 'tasks',
                entityId: payload.data.id,
                entityTitle: payload.data.title,
                action,
                summary: isEdit ? 'Задача обновлена.' : `Создана задача «${payload.data.title}».`,
              }),
            };
          }
          case 'documents': {
            const list = isEdit
              ? prev.documents.map((d) => (d.id === payload.data.id ? payload.data : d))
              : [payload.data, ...prev.documents];
            return {
              ...prev,
              documents: list,
              auditLog: appendAudit(prev, {
                moduleId: 'documents',
                entityId: payload.data.id,
                entityTitle: payload.data.title,
                action,
                summary: isEdit ? 'Документ обновлён.' : `Добавлен документ ${payload.data.number}.`,
              }),
            };
          }
          case 'custom': {
            const list = isEdit
              ? prev.customItems.map((i) => (i.id === payload.data.id ? payload.data : i))
              : [payload.data, ...prev.customItems];
            return {
              ...prev,
              customItems: list,
              auditLog: appendAudit(prev, {
                moduleId: payload.data.moduleId,
                entityId: payload.data.id,
                entityTitle: payload.data.title,
                action,
                summary: isEdit ? 'Объект обновлён.' : `Создана запись «${payload.data.title}».`,
              }),
            };
          }
        }
      });

      if (eventToEmit) {
        companyEventBus.emit(eventToEmit);
      }

      setFormOpen(false);
      setEditingEntityId(null);
      showToast(isEdit ? 'Изменения сохранены.' : 'Запись добавлена.');
    },
    [commitState, showToast],
  );

  const handleConfirmDelete = useCallback(() => {
    if (!pendingDelete) return;
    const { moduleId, entityId, title } = pendingDelete;
    commitState((prev) => {
      const next: WorkspaceState = {
        ...prev,
        deals: moduleId === 'sales' ? prev.deals.filter((d) => d.id !== entityId) : prev.deals,
        clients: moduleId === 'clients' ? prev.clients.filter((c) => c.id !== entityId) : prev.clients,
        marketingChannels:
          moduleId === 'marketing'
            ? prev.marketingChannels.filter((m) => m.id !== entityId)
            : prev.marketingChannels,
        products: moduleId === 'products' ? prev.products.filter((p) => p.id !== entityId) : prev.products,
        orders: moduleId === 'orders' ? prev.orders.filter((o) => o.id !== entityId) : prev.orders,
        productionJobs:
          moduleId === 'production'
            ? prev.productionJobs.filter((j) => j.id !== entityId)
            : prev.productionJobs,
        transactions:
          moduleId === 'finance' ? prev.transactions.filter((t) => t.id !== entityId) : prev.transactions,
        employees: moduleId === 'employees' ? prev.employees.filter((e) => e.id !== entityId) : prev.employees,
        tasks: moduleId === 'tasks' ? prev.tasks.filter((t) => t.id !== entityId) : prev.tasks,
        documents: moduleId === 'documents' ? prev.documents.filter((d) => d.id !== entityId) : prev.documents,
        customItems: prev.customItems.filter((i) => i.id !== entityId),
      };
      next.auditLog = appendAudit(prev, {
        moduleId,
        entityId,
        entityTitle: title,
        action: 'delete',
        summary: `Удалена запись «${title}».`,
      });
      return next;
    });
    if (inspectEntityId === entityId) setInspectEntityId(null);
    setPendingDelete(null);
    showToast(`Удалено: «${title}».`);
  }, [pendingDelete, commitState, inspectEntityId, showToast]);

  const handleAddClientInteraction = useCallback(
    (clientId: string, interaction: ClientInteraction) => {
      commitState((prev) => ({
        ...prev,
        clients: prev.clients.map((c) =>
          c.id === clientId
            ? {
                ...c,
                interactions: [interaction, ...c.interactions],
                updatedAt: new Date().toISOString(),
              }
            : c,
        ),
        auditLog: appendAudit(prev, {
          moduleId: 'clients',
          entityId: clientId,
          entityTitle: prev.clients.find((c) => c.id === clientId)?.name ?? 'Клиент',
          action: 'update',
          summary: `Зафиксирован контакт: ${interaction.summary}`,
        }),
      }));
      showToast('Контакт добавлен в историю клиента.');
    },
    [commitState, showToast],
  );

  // --- Company AI Handlers ---

  const handleAskAi = useCallback(
    async (question: string) => {
      if (!state) return;
      const userMsg: AiChatMessage = {
        id: generateId('chat'),
        role: 'user',
        content: question,
        timestamp: new Date().toISOString(),
      };
      const historySnapshot = [...state.ai.chatHistory, userMsg];
      commitState((prev) => ({
        ...prev,
        ai: {
          ...prev.ai,
          chatHistory: [...prev.ai.chatHistory, userMsg].slice(-40),
        },
      }));
      setAskingAi(true);

      try {
        const res = await askCompanyAi(state, question, historySnapshot);
        const assistantMsg: AiChatMessage = {
          id: generateId('chat'),
          role: 'assistant',
          content: res.answer,
          timestamp: new Date().toISOString(),
          reasoning: res.reasoning,
          executedTools: res.executedTools,
          insights: res.insights.map((ins) => ({
            ...ins,
            moduleId: ins.moduleId as ModuleId,
          })),
          references: res.references,
          proposedActions: res.proposedActions,
        };
        commitState((prev) => ({
          ...prev,
          ai: {
            ...prev.ai,
            chatHistory: [...prev.ai.chatHistory, assistantMsg].slice(-40),
          },
        }));
        void refreshOps();
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Не удалось получить ответ от сервера AI.';
        const errMsg: AiChatMessage = {
          id: generateId('chat'),
          role: 'assistant',
          content: message,
          timestamp: new Date().toISOString(),
          error: true,
        };
        commitState((prev) => ({
          ...prev,
          ai: {
            ...prev.ai,
            chatHistory: [...prev.ai.chatHistory, errMsg].slice(-40),
          },
        }));
      } finally {
        setAskingAi(false);
      }
    },
    [state, commitState, refreshOps],
  );

  const handleQueueProposedAction = useCallback(
    (action: AiProposedActionDto) => {
      if (!state) return;
      const decision = checkPermission(state.ai.permissions, action.permissionLevel);
      if (decision === 'denied') {
        showToast(`Действие заблокировано политикой прав (${action.permissionLevel}).`);
        return;
      }

      if (serverDataService.info.isRemoteConnected) {
        void (async () => {
          try {
            await createServerApproval({
              source: 'chat',
              trigger: 'Предложение Company AI',
              actionType: action.actionType,
              permissionLevel: action.permissionLevel,
              title: action.title,
              description: action.description,
              reasoning: action.reasoning,
              moduleId: action.moduleId,
              targetEntityId: action.targetEntityId,
              payload: {
                title: action.payloadTitle ?? action.title,
                priority: action.payloadPriority ?? 'medium',
                value: action.payloadValue,
                assigneeId: state.employees.find((e) => e.status === 'active')?.id,
              },
            });
            const reloaded = await serverDataService.loadWorkspace();
            setState(reloaded);
            await refreshOps();
            showToast('Действие добавлено в серверную очередь одобрений.');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Не удалось создать запрос одобрения.');
          }
        })();
        return;
      }

      commitState((prev) => {
        const now = new Date().toISOString();
        const aprId = generateId('apr');
        showToast('Действие добавлено в очередь одобрений.');
        return {
          ...prev,
          ai: {
            ...prev.ai,
            approvals: [
              {
                id: aprId,
                createdAt: now,
                updatedAt: now,
                source: 'chat',
                trigger: 'Предложение Company AI',
                actionType: action.actionType,
                permissionLevel: action.permissionLevel,
                title: action.title,
                description: action.description,
                reasoning: action.reasoning,
                moduleId: action.moduleId,
                targetEntityId: action.targetEntityId,
                payload: {
                  title: action.payloadTitle ?? action.title,
                  priority: action.payloadPriority ?? 'medium',
                  value: action.payloadValue,
                  assigneeId: prev.employees.find((e) => e.status === 'active')?.id,
                },
                status: 'pending',
              },
              ...prev.ai.approvals,
            ],
            agentAuditLog: [
              {
                id: generateId('a-aud'),
                timestamp: now,
                trigger: 'Предложение Company AI',
                contextSummary: action.description,
                reasoningSummary: action.reasoning,
                actionPerformed: `Запрошено одобрение: ${action.title}`,
                executionResult: 'Ожидает подтверждения',
                approvalStatus: 'pending' as const,
                permissionLevel: action.permissionLevel,
                moduleId: action.moduleId,
                entityId: action.targetEntityId,
              },
              ...prev.ai.agentAuditLog,
            ].slice(0, 200),
          },
        };
      });
    },
    [state, commitState, refreshOps, showToast],
  );

  const handleApproveAction = useCallback(
    (approvalId: string) => {
      if (serverDataService.info.isRemoteConnected) {
        void (async () => {
          try {
            const resp = await decideServerApproval(approvalId, 'approve');
            if (resp.workspace?.state) {
              setState(resp.workspace.state);
            } else {
              const reloaded = await serverDataService.loadWorkspace();
              setState(reloaded);
            }
            await refreshOps();
            showToast(
              resp.ok
                ? String(resp.result?.summary || resp.result?.message || 'Одобрено и выполнено сервером.')
                : 'Не удалось выполнить одобренное действие.',
            );
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Ошибка выполнения одобрения.');
          }
        })();
        return;
      }
      let feedback = 'Действие выполнено.';
      commitState((prev) => {
        const apr = prev.ai.approvals.find((a) => a.id === approvalId);
        if (!apr || apr.status !== 'pending') return prev;
        const now = new Date().toISOString();
        let nextTasks = prev.tasks;
        let nextDeals = prev.deals;
        let nextOrders = prev.orders;
        let nextClients = prev.clients;
        let nextConversations = prev.ai.conversations;
        let resultMsg = 'Одобрено и зафиксировано в журнале.';

        if (apr.actionType === 'create_task' || apr.actionType === 'flag_risk') {
          const taskId = generateId('tsk');
          const taskTitle = apr.payload?.title ?? apr.title;
          nextTasks = [
            {
              id: taskId,
              title: taskTitle,
              moduleId: apr.moduleId === 'tasks' ? 'production' : apr.moduleId,
              assigneeId:
                apr.payload?.assigneeId ?? prev.employees.find((e) => e.status === 'active')?.id ?? '',
              status: 'todo',
              priority: apr.payload?.priority ?? 'high',
              dueDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
              relatedOrderId: apr.moduleId === 'orders' ? apr.targetEntityId : undefined,
              relatedClientId: apr.moduleId === 'clients' ? apr.targetEntityId : undefined,
              description: `${apr.description}\nОснование Company AI: ${apr.reasoning}`,
              createdAt: now,
              updatedAt: now,
            },
            ...prev.tasks,
          ];
          resultMsg = `Создана задача «${taskTitle}».`;
          feedback = resultMsg;
        } else if (apr.actionType === 'draft_reply' && apr.payload?.conversationId && apr.payload?.draftReply) {
          const convId = apr.payload.conversationId;
          const replyText = apr.payload.draftReply;
          nextConversations = prev.ai.conversations.map((c) => {
            if (c.id !== convId) return c;
            return {
              ...c,
              status: 'resolved',
              updatedAt: now,
              messages: [
                ...c.messages,
                {
                  id: generateId('msg'),
                  direction: 'outbound_local',
                  channel: c.channel,
                  authorName: 'Утверждённый ответ (локально)',
                  text: replyText,
                  timestamp: now,
                  status: 'approved_local',
                },
              ],
            };
          });
          const conv = prev.ai.conversations.find((c) => c.id === convId);
          if (conv) {
            nextClients = prev.clients.map((cl) =>
              cl.id === conv.clientId
                ? {
                    ...cl,
                    updatedAt: now,
                    interactions: [
                      {
                        id: generateId('int'),
                        date: now.slice(0, 10),
                        type: conv.channel === 'email' ? 'email' : 'note',
                        summary: `Утверждён ответ (${conv.channel.toUpperCase()}, без внешней отправки): ${replyText.slice(0, 120)}`,
                      },
                      ...cl.interactions,
                    ],
                  }
                : cl,
            );
          }
          resultMsg = 'Ответ сохранён в истории CRM (внешний канал не подключён).';
          feedback = resultMsg;
        } else if (
          apr.actionType === 'update_deal_stage' &&
          apr.targetEntityId &&
          apr.payload?.value &&
          VALID_DEAL_STAGES.includes(apr.payload.value as DealStage)
        ) {
          const stage = apr.payload.value as DealStage;
          nextDeals = prev.deals.map((d) =>
            d.id === apr.targetEntityId ? { ...d, stage, updatedAt: now } : d,
          );
          resultMsg = `Этап сделки изменён на «${stage}».`;
          feedback = resultMsg;
        } else if (
          apr.actionType === 'update_order_status' &&
          apr.targetEntityId &&
          apr.payload?.value &&
          VALID_ORDER_STATUSES.includes(apr.payload.value as OrderStatus)
        ) {
          const status = apr.payload.value as OrderStatus;
          nextOrders = prev.orders.map((o) =>
            o.id === apr.targetEntityId ? { ...o, status } : o,
          );
          resultMsg = `Статус заказа изменён на «${status}».`;
          feedback = resultMsg;
        }

        return {
          ...prev,
          tasks: nextTasks,
          deals: nextDeals,
          orders: nextOrders,
          clients: nextClients,
          auditLog: appendAudit(prev, {
            moduleId: apr.moduleId,
            entityId: apr.targetEntityId ?? apr.id,
            entityTitle: apr.title,
            action: 'update',
            summary: `[Company AI одобрено] ${resultMsg}`,
          }),
          ai: {
            ...prev.ai,
            conversations: nextConversations,
            approvals: prev.ai.approvals.map((a) =>
              a.id === approvalId
                ? { ...a, status: 'approved', updatedAt: now, resultMessage: resultMsg }
                : a,
            ),
            agentAuditLog: [
              {
                id: generateId('a-aud'),
                timestamp: now,
                trigger: apr.trigger,
                contextSummary: apr.description,
                reasoningSummary: apr.reasoning,
                actionPerformed: `Одобрено человеком: ${apr.title}`,
                executionResult: resultMsg,
                approvalStatus: 'approved' as const,
                permissionLevel: apr.permissionLevel,
                moduleId: apr.moduleId,
                entityId: apr.targetEntityId,
              },
              ...prev.ai.agentAuditLog,
            ].slice(0, 200),
          },
        };
      });
      showToast(feedback);
    },
    [commitState, refreshOps, showToast],
  );

  const handleRejectAction = useCallback(
    (approvalId: string) => {
      if (serverDataService.info.isRemoteConnected) {
        void (async () => {
          try {
            await decideServerApproval(approvalId, 'reject');
            const reloaded = await serverDataService.loadWorkspace();
            setState(reloaded);
            await refreshOps();
            showToast('Запрос отклонён и зафиксирован в неизменяемом аудите.');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Ошибка отклонения запроса.');
          }
        })();
        return;
      }
      commitState((prev) => {
        const apr = prev.ai.approvals.find((a) => a.id === approvalId);
        if (!apr || apr.status !== 'pending') return prev;
        const now = new Date().toISOString();
        return {
          ...prev,
          ai: {
            ...prev.ai,
            approvals: prev.ai.approvals.map((a) =>
              a.id === approvalId
                ? { ...a, status: 'rejected', updatedAt: now, resultMessage: 'Отклонено пользователем.' }
                : a,
            ),
            agentAuditLog: [
              {
                id: generateId('a-aud'),
                timestamp: now,
                trigger: apr.trigger,
                contextSummary: apr.description,
                reasoningSummary: apr.reasoning,
                actionPerformed: `Отклонено человеком: ${apr.title}`,
                executionResult: 'Действие не выполнялось',
                approvalStatus: 'rejected' as const,
                permissionLevel: apr.permissionLevel,
                moduleId: apr.moduleId,
                entityId: apr.targetEntityId,
              },
              ...prev.ai.agentAuditLog,
            ].slice(0, 200),
          },
        };
      });
      showToast('Запрос отклонён.');
    },
    [commitState, refreshOps, showToast],
  );

  const handleRunEventScan = useCallback(() => {
    let summary = 'Новых событий не обнаружено.';
    commitState((prev) => {
      const scan = runLiveEventScan(prev);
      summary = `Событий: ${scan.newEvents.length}, новых одобрений: ${scan.newApprovals.length}, автозадач: ${scan.createdTasks.length}.`;
      return mergeWorkflowResult(prev, scan);
    });
    if (serverDataService.info.isRemoteConnected) {
      void (async () => {
        try {
          const srv = await triggerServerScan();
          const reloaded = await serverDataService.loadWorkspace();
          setState(reloaded);
          await refreshOps();
          showToast(
            `Серверная проверка завершена. В очередь: ${srv.enqueued}, обработано: ${srv.processed}, сигналов: ${srv.alertsCount}.`,
          );
        } catch {
          showToast(`Проверка завершена локально. ${summary}`);
        }
      })();
      return;
    }
    showToast(`Проверка завершена. ${summary}`);
  }, [commitState, refreshOps, showToast]);

  const handleToggleRule = useCallback(
    (ruleId: string, field: 'enabled' | 'autoRunLowRisk', value: boolean) => {
      if (!state) return;
      const nextRules = state.ai.workflowRules.map((r) =>
        r.id === ruleId ? { ...r, [field]: value } : r,
      );
      if (serverDataService.info.isRemoteConnected) {
        void serverDataService
          .saveAutomations({ workflowRules: nextRules })
          .then((saved) => {
            setState(saved);
            void refreshOps();
            showToast('Настройка правила обновлена.');
          })
          .catch((err) => {
            showToast(err instanceof Error ? err.message : 'Нет прав на изменение правил автоматизации.');
          });
        return;
      }
      commitState((prev) => ({
        ...prev,
        ai: { ...prev.ai, workflowRules: nextRules },
      }));
      showToast('Настройка правила обновлена.');
    },
    [state, commitState, refreshOps, showToast],
  );

  const handleUpdatePermission = useCallback(
    (level: PermissionLevel, decision: PermissionDecision) => {
      if (!state) return;
      if (level === 'sensitive' && decision === 'auto') return;
      const nextPermissions = {
        ...state.ai.permissions,
        [level]: decision,
        sensitive: 'approval' as const,
      };
      if (serverDataService.info.isRemoteConnected) {
        void serverDataService
          .saveSystemConfig({ permissions: nextPermissions })
          .then((saved) => {
            setState(saved);
            void refreshOps();
            showToast(`Политика доступа обновлена: ${level} → ${decision}.`);
          })
          .catch((err) => {
            showToast(err instanceof Error ? err.message : 'Нет прав на изменение политики AI.');
          });
        return;
      }
      commitState((prev) => ({
        ...prev,
        ai: { ...prev.ai, permissions: nextPermissions },
      }));
      showToast(`Политика доступа обновлена: ${level} → ${decision}.`);
    },
    [state, commitState, refreshOps, showToast],
  );

  const handleUpdateCommMode = useCallback(
    (mode: CommunicationMode) => {
      if (serverDataService.info.isRemoteConnected) {
        void serverDataService
          .saveAutomations({ communicationMode: mode })
          .then((saved) => {
            setState(saved);
            void refreshOps();
            showToast('Режим AI-коммуникаций обновлён.');
          })
          .catch((err) => {
            showToast(err instanceof Error ? err.message : 'Нет прав на изменение режима коммуникаций.');
          });
        return;
      }
      commitState((prev) => ({
        ...prev,
        ai: { ...prev.ai, communicationMode: mode },
      }));
      showToast('Режим AI-коммуникаций обновлён.');
    },
    [commitState, refreshOps, showToast],
  );

  const handleGenerateDraft = useCallback(
    async (conversationId: string) => {
      if (!state) return;
      const conv = state.ai.conversations.find((c) => c.id === conversationId);
      const lastInbound = conv ? [...conv.messages].reverse().find((m) => m.direction === 'inbound') : undefined;
      if (!conv || !lastInbound) return;

      setDraftingConversationId(conversationId);
      try {
        const res = await generateCustomerDraft({
          state,
          clientId: conv.clientId,
          incomingMessage: lastInbound.text,
          recentHistory: conv.messages.slice(-5).map((m) => ({
            direction: m.direction,
            text: m.text,
            timestamp: m.timestamp,
          })),
        });
        const now = new Date().toISOString();
        const client = state.clients.find((c) => c.id === conv.clientId);

        if (serverDataService.info.isRemoteConnected) {
          const updatedConvs = state.ai.conversations.map((c) => {
            if (c.id !== conversationId) return c;
            return {
              ...c,
              status: res.shouldEscalate ? ('escalated' as const) : ('waiting_approval' as const),
              updatedAt: now,
              messages: [
                ...c.messages.map((m) =>
                  m.id === lastInbound.id
                    ? {
                        ...m,
                        aiIntent: res.intent,
                        aiUrgency: res.urgency,
                        aiSentiment: res.sentiment,
                        escalated: res.shouldEscalate,
                        escalationReason: res.escalationReason,
                        status: res.shouldEscalate ? ('escalated' as const) : ('draft_ready' as const),
                      }
                    : m,
                ),
                {
                  id: generateId('msg'),
                  direction: 'outbound_draft' as const,
                  channel: c.channel,
                  authorName: 'Company AI (черновик)',
                  text: res.draftReply,
                  timestamp: now,
                  aiReasoning: res.reasoning,
                  escalated: res.shouldEscalate,
                  escalationReason: res.escalationReason,
                  status: 'draft_ready' as const,
                },
              ],
            };
          });
          await serverDataService.saveWorkspace({
            ...state,
            ai: {
              ...state.ai,
              conversations: updatedConvs,
            },
          });
          await createServerApproval({
            source: 'communication',
            trigger: `new_message · ${client?.name ?? conv.subject}`,
            actionType: 'draft_reply',
            permissionLevel: 'external_message',
            title: `Согласовать ответ клиенту ${client?.name ?? ''}`.trim(),
            description: res.shouldEscalate
              ? `Эскалация: ${res.escalationReason}.`
              : 'Подготовлен черновик по реальным данным CRM.',
            reasoning: res.reasoning,
            moduleId: 'clients',
            targetEntityId: conv.clientId,
            payload: {
              conversationId,
              draftReply: res.draftReply,
            },
          });
          const reloaded = await serverDataService.loadWorkspace();
          setState(reloaded);
          await refreshOps();
          showToast('Черновик ответа подготовлен и передан в серверную очередь одобрений.');
          return;
        }

        commitState((prev) => ({
          ...prev,
          ai: {
            ...prev.ai,
            conversations: prev.ai.conversations.map((c) => {
              if (c.id !== conversationId) return c;
              return {
                ...c,
                status: res.shouldEscalate ? 'escalated' : 'waiting_approval',
                updatedAt: now,
                messages: [
                  ...c.messages.map((m) =>
                    m.id === lastInbound.id
                      ? {
                          ...m,
                          aiIntent: res.intent,
                          aiUrgency: res.urgency,
                          aiSentiment: res.sentiment,
                          escalated: res.shouldEscalate,
                          escalationReason: res.escalationReason,
                          status: res.shouldEscalate ? ('escalated' as const) : ('draft_ready' as const),
                        }
                      : m,
                  ),
                  {
                    id: generateId('msg'),
                    direction: 'outbound_draft' as const,
                    channel: c.channel,
                    authorName: 'Company AI (черновик)',
                    text: res.draftReply,
                    timestamp: now,
                    aiReasoning: res.reasoning,
                    escalated: res.shouldEscalate,
                    escalationReason: res.escalationReason,
                    status: 'draft_ready' as const,
                  },
                ],
              };
            }),
            approvals: [
              {
                id: generateId('apr'),
                createdAt: now,
                updatedAt: now,
                source: 'communication',
                trigger: `new_message · ${client?.name ?? conv.subject}`,
                actionType: 'draft_reply',
                permissionLevel: 'external_message',
                title: `Согласовать ответ клиенту ${client?.name ?? ''}`.trim(),
                description: res.shouldEscalate
                  ? `Эскалация: ${res.escalationReason}. Внешний канал не подключён — одобрение сохранит ответ в CRM.`
                  : 'Подготовлен черновик по реальным данным CRM. Одобрение сохранит ответ локально.',
                reasoning: res.reasoning,
                moduleId: 'clients',
                targetEntityId: conv.clientId,
                payload: {
                  conversationId,
                  draftReply: res.draftReply,
                },
                status: 'pending',
              },
              ...prev.ai.approvals,
            ],
            agentAuditLog: [
              {
                id: generateId('a-aud'),
                timestamp: now,
                trigger: `draft_reply · ${client?.name ?? conv.subject}`,
                contextSummary: lastInbound.text.slice(0, 120),
                reasoningSummary: res.reasoning,
                actionPerformed: 'Подготовлен черновик ответа (без внешней отправки)',
                executionResult: res.shouldEscalate ? 'Помечено к эскалации' : 'Добавлено в очередь одобрений',
                approvalStatus: 'pending' as const,
                permissionLevel: 'draft' as const,
                moduleId: 'clients',
                entityId: conv.clientId,
              },
              ...prev.ai.agentAuditLog,
            ].slice(0, 200),
          },
        }));
        showToast('Черновик ответа подготовлен и передан на одобрение.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка генерации черновика.');
      } finally {
        setDraftingConversationId(null);
      }
    },
    [state, commitState, refreshOps, showToast],
  );

  const handleAddIncomingMessage = useCallback(
    (conversationId: string, text: string) => {
      const conv = state?.ai.conversations.find((c) => c.id === conversationId);
      if (!conv) return;
      const client = state?.clients.find((c) => c.id === conv.clientId);
      const now = new Date().toISOString();
      const lower = text.toLowerCase();
      const isComplaint =
        lower.includes('жалоб') ||
        lower.includes('брак') ||
        lower.includes('претенз') ||
        lower.includes('просроч') ||
        lower.includes('верн');

      commitState((prev) => ({
        ...prev,
        ai: {
          ...prev.ai,
          conversations: prev.ai.conversations.map((c) =>
            c.id === conversationId
              ? {
                  ...c,
                  status: isComplaint ? 'escalated' : 'open',
                  updatedAt: now,
                  messages: [
                    ...c.messages,
                    {
                      id: generateId('msg'),
                      direction: 'inbound',
                      channel: c.channel,
                      authorName: client?.contactPerson
                        ? `${client.contactPerson} (${client.name})`
                        : client?.name ?? 'Клиент',
                      text,
                      timestamp: now,
                      status: isComplaint ? 'escalated' : 'unanswered',
                    },
                  ],
                }
              : c,
          ),
        },
      }));

      companyEventBus.emit(
        createCompanyEvent({
          type: isComplaint ? 'customer_complaint' : 'new_message',
          title: isComplaint
            ? `Жалоба/претензия от ${client?.name ?? 'клиента'}`
            : `Новое сообщение от ${client?.name ?? 'клиента'}`,
          description: text.slice(0, 140),
          severity: isComplaint ? 'critical' : 'info',
          moduleId: 'clients',
          entityId: conv.clientId,
          responsibleEmployeeId: conv.assignedEmployeeId,
          source: 'user_action',
        }),
      );
      showToast('Сообщение зафиксировано и передано в систему событий.');
    },
    [state, commitState, showToast],
  );

  const handleApproveDraftLocal = useCallback(
    (conversationId: string, createFollowUp: boolean) => {
      if (serverDataService.info.isRemoteConnected && state) {
        const pendingApr = state.ai.approvals.find(
          (a) => a.status === 'pending' && a.payload?.conversationId === conversationId,
        );
        if (pendingApr) {
          void (async () => {
            try {
              const resp = await decideServerApproval(pendingApr.id, 'approve');
              if (resp.workspace?.state) {
                setState(resp.workspace.state);
              } else {
                setState(await serverDataService.loadWorkspace());
              }
              await refreshOps();
              showToast(
                String(resp.result?.summary || resp.result?.message || 'Ответ утверждён через серверное одобрение.'),
              );
            } catch (err) {
              showToast(err instanceof Error ? err.message : 'Ошибка утверждения ответа.');
            }
          })();
          return;
        }
      }

      commitState((prev) => {
        const conv = prev.ai.conversations.find((c) => c.id === conversationId);
        const draft = conv ? [...conv.messages].reverse().find((m) => m.direction === 'outbound_draft') : undefined;
        if (!conv || !draft) return prev;
        const now = new Date().toISOString();
        const client = prev.clients.find((c) => c.id === conv.clientId);

        const nextTasks = createFollowUp
          ? [
              {
                id: generateId('tsk'),
                title: `Проконтролировать ответ клиенту ${client?.name ?? ''}`.trim(),
                moduleId: 'clients' as ModuleId,
                assigneeId: conv.assignedEmployeeId ?? prev.employees[0]?.id ?? '',
                status: 'todo' as const,
                priority: 'medium' as const,
                dueDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
                relatedClientId: conv.clientId,
                description: `После утверждения локального ответа в CRM: ${draft.text.slice(0, 160)}`,
                createdAt: now,
                updatedAt: now,
              },
              ...prev.tasks,
            ]
          : prev.tasks;

        return {
          ...prev,
          tasks: nextTasks,
          clients: prev.clients.map((cl) =>
            cl.id === conv.clientId
              ? {
                  ...cl,
                  updatedAt: now,
                  interactions: [
                    {
                      id: generateId('int'),
                      date: now.slice(0, 10),
                      type: conv.channel === 'email' ? 'email' : 'note',
                      summary: `Утверждён ответ (${conv.channel.toUpperCase()}, локально в CRM): ${draft.text.slice(0, 120)}`,
                    },
                    ...cl.interactions,
                  ],
                }
              : cl,
          ),
          ai: {
            ...prev.ai,
            conversations: prev.ai.conversations.map((c) =>
              c.id === conversationId
                ? {
                    ...c,
                    status: 'resolved',
                    updatedAt: now,
                    messages: [
                      ...c.messages,
                      {
                        id: generateId('msg'),
                        direction: 'outbound_local',
                        channel: c.channel,
                        authorName: 'Утверждённый ответ (локально)',
                        text: draft.text,
                        timestamp: now,
                        status: 'approved_local',
                      },
                    ],
                  }
                : c,
            ),
            agentAuditLog: [
              {
                id: generateId('a-aud'),
                timestamp: now,
                trigger: `approve_reply · ${client?.name ?? conv.subject}`,
                contextSummary: `Локальное утверждение ответа (${conv.channel}).`,
                reasoningSummary: 'Внешний канал не подключён — запись сохранена только в CRM.',
                actionPerformed: createFollowUp
                  ? 'Ответ сохранён в CRM + создана задача контроля'
                  : 'Ответ сохранён в CRM',
                executionResult: 'Выполнено локально',
                approvalStatus: 'approved' as const,
                permissionLevel: 'external_message' as const,
                moduleId: 'clients',
                entityId: conv.clientId,
              },
              ...prev.ai.agentAuditLog,
            ].slice(0, 200),
          },
        };
      });
      showToast('Ответ сохранён в истории CRM (внешняя отправка не выполнялась).');
    },
    [state, commitState, refreshOps, showToast],
  );

  const handleCreateMemory = useCallback(
    async (input: {
      kind: MemoryKindDto;
      category: string;
      title: string;
      content: string;
      verification: MemoryVerificationDto;
    }) => {
      try {
        await createCompanyMemory(input);
        await refreshOps();
        showToast('Запись сохранена в долгосрочной памяти компании.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка сохранения в память.');
      }
    },
    [refreshOps, showToast],
  );

  const handleUpdateMemoryVerification = useCallback(
    async (id: string, verification: MemoryVerificationDto) => {
      try {
        await updateCompanyMemory(id, { verification });
        await refreshOps();
        showToast('Статус достоверности записи обновлён.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка обновления памяти.');
      }
    },
    [refreshOps, showToast],
  );

  const handleDeleteMemory = useCallback(
    async (id: string) => {
      try {
        await deleteCompanyMemory(id);
        await refreshOps();
        showToast('Запись удалена из памяти компании.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка удаления памяти.');
      }
    },
    [refreshOps, showToast],
  );

  const handleCreateBackup = useCallback(async () => {
    try {
      const bk = await createWorkspaceBackup('Ручная резервная копия из AI-центра');
      await refreshOps();
      showToast(`Создана резервная копия версии v${bk.version}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка создания резервной копии.');
    }
  }, [refreshOps, showToast]);

  const handleExport = useCallback(() => {
    if (!state) return;
    const json = serverDataService.exportJson(state);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `karta-kompanii-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Экспорт JSON выполнен.');
  }, [state, showToast]);

  const handleImport = useCallback(
    async (rawJson: string) => {
      const next = await serverDataService.importJson(rawJson);
      setState(next);
      await refreshOps();
      showToast('Рабочая область импортирована (резервная копия создана автоматически).');
    },
    [refreshOps, showToast],
  );

  const handleResetDemo = useCallback(async () => {
    const seed = await serverDataService.resetToDemo();
    setState(seed);
    setInspectEntityId(null);
    await refreshOps();
    showToast('Тестовые данные восстановлены (прежнее состояние сохранено в бэкапе).');
  }, [refreshOps, showToast]);

  const handleRecoverApproval = useCallback(
    async (approvalId: string, resolution: 'completed' | 'rejected', note: string) => {
      try {
        await recoverServerApproval(approvalId, resolution, note);
        const reloaded = await serverDataService.loadWorkspace();
        setState(reloaded);
        await refreshOps();
        showToast('Статус одобрения восстановлен и записан в неизменяемый аудит.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка восстановления одобрения.');
      }
    },
    [refreshOps, showToast],
  );

  const pendingApprovalsCount = useMemo(
    () => (state ? state.ai.approvals.filter((a) => a.status === 'pending').length : 0),
    [state],
  );

  if (!authReady) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0B0D11] text-sm text-[#8E98AC]">
        Проверка состояния системы...
      </div>
    );
  }

  if (!authUser) {
    return (
      <AuthGate
        hasOwner={hasOwner}
        requiresSetupToken={requiresSetupToken}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (!state) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0B0D11] text-sm text-[#8E98AC]">
        Загрузка рабочей области компании...
      </div>
    );
  }

  const navItems: Array<{ key: AppRoute; label: string }> = [
    { key: 'map', label: 'Карта' },
    { key: 'modules', label: 'Модули' },
    { key: 'ai', label: 'AI-центр' },
    { key: 'analytics', label: 'Аналитика' },
    { key: 'relations', label: 'Связи' },
  ];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0B0D11] text-[#E6E9EF]">
      {/* Strict 3-Zone Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#252B37] bg-[#101319] px-5 sm:gap-8 sm:px-6">
        {/* Zone 1: Single text brand wordmark */}
        <button
          type="button"
          onClick={() => setRoute('map')}
          className="whitespace-nowrap shrink-0 text-[15px] font-bold tracking-tight text-[#F1F5F9] transition-colors hover:text-white"
        >
          Карта компании
        </button>

        {/* Zone 2: 5 concise single-line navigation links */}
        <nav aria-label="Основная навигация" className="hidden items-center gap-7 text-[13px] font-medium sm:flex">
          {navItems.map((item) => {
            const active = route === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setRoute(item.key)}
                className={`relative whitespace-nowrap shrink-0 py-4 transition-colors ${
                  active ? 'text-white' : 'text-[#8E98AC] hover:text-[#E2E8F0]'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-blue-500" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Sync status + Company AI trigger + Logout */}
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`hidden whitespace-nowrap text-[11px] font-medium lg:inline ${
              syncSnap.status === 'saved'
                ? 'text-emerald-400/90'
                : syncSnap.status === 'saving'
                  ? 'text-sky-300'
                  : syncSnap.status === 'conflict'
                    ? 'text-orange-400'
                    : 'text-rose-400'
            }`}
            title={syncSnap.lastError ?? undefined}
          >
            {syncSnap.status === 'saved'
              ? 'Сохранено'
              : syncSnap.status === 'saving'
                ? 'Сохранение…'
                : syncSnap.status === 'conflict'
                  ? 'Конфликт'
                  : syncSnap.status === 'offline'
                    ? 'Офлайн'
                    : 'Ошибка'}
          </span>
          <button
            type="button"
            onClick={() => setStorageModalOpen(true)}
            title="Экспорт, бэкапы и выгрузка в Google Drive"
            className="flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#252B37] bg-[#141821] px-2.5 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#323A4A] hover:text-white"
          >
            <FolderUp className="h-3.5 w-3.5 text-blue-400" />
            <span className="hidden md:inline">Google Drive</span>
          </button>
          <button
            type="button"
            onClick={() => setAiDrawerOpen(true)}
            className="flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
          >
            <Bot className="h-3.5 w-3.5" />
            <span>Company AI</span>
            {pendingApprovalsCount > 0 && (
              <span className="tabular-nums text-[11px] text-blue-100">
                ({pendingApprovalsCount})
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            title={`Выйти (${authUser.email} · ${authUser.role})`}
            aria-label="Выйти из системы"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#252B37] bg-[#141821] text-[#8E98AC] transition-colors hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {(syncSnap.status === 'conflict' || syncSnap.status === 'failed' || syncSnap.status === 'offline') && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-5 py-2 text-xs text-amber-200">
          <span>
            {syncSnap.status === 'conflict'
              ? 'Конфликт версий: '
              : syncSnap.status === 'offline'
                ? 'Нет связи с сервером (очередь изменений): '
                : 'Ошибка сохранения: '}
            {syncSnap.lastError}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void serverDataService.flushPendingQueue().then((r) => {
                  if (r.flushed && r.state) {
                    setState(r.state);
                    showToast('Изменения синхронизированы с сервером.');
                  }
                });
              }}
              className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-500/30"
            >
              <RefreshCw className="h-3 w-3" />
              Повторить синхронизацию
            </button>
            <button
              type="button"
              onClick={() => {
                void serverDataService.acceptServerStateAndDiscardQueue().then((s) => {
                  setState(s);
                  showToast('Загружена актуальная версия с сервера.');
                });
              }}
              className="rounded border border-amber-400/30 px-2.5 py-1 text-[11px] text-amber-100 hover:bg-amber-500/20"
            >
              Взять версию сервера
            </button>
          </div>
        </div>
      )}

      {/* Compact Mobile Navigation Strip */}
      <nav
        aria-label="Мобильная навигация"
        className="grid shrink-0 grid-cols-5 border-b border-[#252B37] bg-[#101319] sm:hidden"
      >
        {navItems.map((item) => {
          const active = route === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setRoute(item.key)}
              className={`relative whitespace-nowrap py-2.5 text-center text-[11px] font-medium transition-colors ${
                active ? 'text-white' : 'text-[#8E98AC]'
              }`}
            >
              {item.label}
              {active && (
                <span className="absolute right-1.5 bottom-0 left-1.5 h-[2px] rounded-full bg-blue-500" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Main Content Area */}
      <div className="relative flex-1 overflow-hidden">
        {route === 'map' && (
          <CompanyMap
            state={state}
            onMoveNode={handleMoveNode}
            onResetLayout={handleResetLayout}
            onOpenModule={handleOpenModule}
            onAddModule={() => setAddModuleOpen(true)}
            onOpenStorageModal={() => setStorageModalOpen(true)}
            onOpenAnalytics={() => setRoute('analytics')}
          />
        )}

        {route === 'modules' && (
          <ModuleWorkspace
            state={state}
            activeModuleId={activeModuleId}
            onSelectModule={(id) => {
              setActiveModuleId(id);
              setInspectEntityId(null);
            }}
            onBackToMap={() => setRoute('map')}
            onCreate={(moduleId) => {
              setActiveModuleId(moduleId);
              setEditingEntityId(null);
              setFormOpen(true);
            }}
            onEdit={(moduleId, entityId) => {
              setActiveModuleId(moduleId);
              setEditingEntityId(entityId);
              setFormOpen(true);
            }}
            onInspect={(moduleId, entityId) => {
              setActiveModuleId(moduleId);
              setInspectEntityId(entityId);
            }}
            onRequestDelete={(moduleId, entityId, title) =>
              setPendingDelete({ moduleId, entityId, title })
            }
            onOpenAddModule={() => setAddModuleOpen(true)}
            onOpenAnalytics={() => setRoute('analytics')}
          />
        )}

        {route === 'ai' && (
          <AiCenterView
            state={state}
            health={health}
            memoryRecords={memoryRecords}
            workflowRuns={workflowRuns}
            immutableAudit={immutableAudit}
            backups={backups}
            initialTab={aiCenterTab}
            draftingConversationId={draftingConversationId}
            onOpenAiDrawer={() => setAiDrawerOpen(true)}
            onOpenStorageModal={() => setStorageModalOpen(true)}
            onNavigateEntity={handleNavigateEntity}
            onRunEventScan={handleRunEventScan}
            onToggleRule={handleToggleRule}
            onApproveAction={handleApproveAction}
            onRejectAction={handleRejectAction}
            onUpdatePermission={handleUpdatePermission}
            onUpdateCommMode={handleUpdateCommMode}
            onGenerateDraft={handleGenerateDraft}
            onAddIncomingMessage={handleAddIncomingMessage}
            onApproveDraftLocal={handleApproveDraftLocal}
            onCreateMemory={handleCreateMemory}
            onUpdateMemoryVerification={handleUpdateMemoryVerification}
            onDeleteMemory={handleDeleteMemory}
            onCreateBackup={handleCreateBackup}
            onRefreshOps={refreshOps}
            currentUser={authUser}
            onRecoverApproval={handleRecoverApproval}
            onNotify={showToast}
          />
        )}

        {route === 'analytics' && (
          <AnalyticsView state={state} onOpenModule={handleOpenModule} />
        )}

        {route === 'relations' && (
          <RelationsView
            state={state}
            onNavigateEntity={handleNavigateEntity}
            onOpenModule={handleOpenModule}
          />
        )}
      </div>

      {/* Persistent Company AI Control Drawer */}
      <CompanyAiDrawer
        open={aiDrawerOpen}
        state={state}
        health={health}
        asking={askingAi}
        onClose={() => setAiDrawerOpen(false)}
        onAskAi={handleAskAi}
        onNavigateEntity={handleNavigateEntity}
        onQueueProposedAction={handleQueueProposedAction}
        onApproveAction={handleApproveAction}
        onRejectAction={handleRejectAction}
        onOpenAiCenter={handleOpenAiCenter}
      />

      {/* Drawers & Modals */}
      <EntityDrawer
        state={state}
        moduleId={activeModuleId}
        entityId={inspectEntityId}
        onClose={() => setInspectEntityId(null)}
        onEdit={(entityId) => {
          setEditingEntityId(entityId);
          setFormOpen(true);
        }}
        onDelete={(entityId, title) =>
          setPendingDelete({ moduleId: activeModuleId, entityId, title })
        }
        onNavigateEntity={handleNavigateEntity}
        onAddClientInteraction={handleAddClientInteraction}
      />

      <EntityFormModal
        open={formOpen}
        state={state}
        moduleId={activeModuleId}
        editingId={editingEntityId}
        onClose={() => {
          setFormOpen(false);
          setEditingEntityId(null);
        }}
        onSubmit={handleEntitySubmit}
      />

      <AddModuleModal
        open={addModuleOpen}
        existingModules={state.modules}
        onClose={() => setAddModuleOpen(false)}
        onCreate={handleCreateModule}
      />

      <DataStorageModal
        open={storageModalOpen}
        info={serverDataService.info}
        state={state}
        onClose={() => setStorageModalOpen(false)}
        onExport={handleExport}
        onImport={handleImport}
        onResetDemo={handleResetDemo}
        onNotify={showToast}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Подтвердите удаление"
        description={
          pendingDelete
            ? `Запись «${pendingDelete.title}» будет удалена из рабочей области. Это действие запишется в историю изменений.`
            : ''
        }
        confirmLabel="Удалить запись"
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-5 bottom-5 z-50 rounded-xl border border-[#2F394D] bg-[#161B25] px-4 py-2.5 text-xs font-medium text-[#E6E9EF] shadow-xl"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
