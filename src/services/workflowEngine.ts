import {
  AgentActionRequest,
  AgentAuditEntry,
  CompanyEvent,
  WorkflowRule,
} from '../types/ai';
import { WorkspaceState } from '../types/business';
import { generateId } from '../utils/formatters';
import { detectCompanyAlerts } from './agentContextService';
import { createCompanyEvent } from './eventBus';
import { checkPermission } from './permissionService';

export interface WorkflowEvaluationResult {
  newEvents: CompanyEvent[];
  newApprovals: AgentActionRequest[];
  newAuditEntries: AgentAuditEntry[];
  updatedRules: WorkflowRule[];
  createdTasks: WorkspaceState['tasks'];
}

/**
 * 8-шаговый обработчик событий автоматизации:
 * 1. Обнаружение события
 * 2. Сбор контекста по связанным модулям
 * 3. Проверка включённых правил (WorkflowRule)
 * 4. Формирование пояснения / оценки риска
 * 5. Выбор разрешённого действия по PermissionPolicy
 * 6. Автовыполнение разрешённых действий ИЛИ постановка в очередь одобрений
 * 7. Запись в AgentAuditLog
 * 8. Привязка ответственного сотрудника
 */
export function processCompanyEvent(
  state: WorkspaceState,
  event: CompanyEvent,
): WorkflowEvaluationResult {
  const matchedRules = state.ai.workflowRules.filter(
    (rule) => rule.enabled && rule.trigger === event.type,
  );
  const newApprovals: AgentActionRequest[] = [];
  const newAuditEntries: AgentAuditEntry[] = [];
  const createdTasks: WorkspaceState['tasks'] = [];
  const updatedRules = state.ai.workflowRules.map((r) => ({ ...r }));
  const now = new Date().toISOString();

  for (const rule of matchedRules) {
    const decision = checkPermission(state.ai.permissions, rule.permissionLevel);
    const ruleRef = updatedRules.find((r) => r.id === rule.id);
    if (ruleRef) {
      ruleRef.executionCount += 1;
      ruleRef.lastTriggeredAt = now;
    }

    if (decision === 'denied') {
      newAuditEntries.push({
        id: generateId('a-aud'),
        timestamp: now,
        trigger: `${event.type} · ${event.title}`,
        contextSummary: event.description,
        reasoningSummary: `Правило «${rule.name}» остановлено политикой прав (${rule.permissionLevel}: запрещено).`,
        actionPerformed: rule.actionSummary,
        executionResult: 'Отклонено политикой прав',
        approvalStatus: 'rejected',
        permissionLevel: rule.permissionLevel,
        moduleId: event.moduleId,
        entityId: event.entityId,
      });
      continue;
    }

    const canAutoExecute =
      decision === 'auto' &&
      rule.autoRunLowRisk &&
      rule.actionType === 'create_task';

    if (canAutoExecute) {
      const taskId = generateId('tsk');
      const assigneeId = event.responsibleEmployeeId ?? state.employees[0]?.id ?? '';
      createdTasks.push({
        id: taskId,
        title: `[AI] ${event.title}`,
        moduleId: event.moduleId,
        assigneeId,
        status: 'todo',
        priority: event.severity === 'critical' ? 'high' : 'medium',
        dueDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        relatedOrderId: event.moduleId === 'orders' ? event.entityId : undefined,
        relatedClientId: event.moduleId === 'clients' ? event.entityId : undefined,
        description: `Создано правилом «${rule.name}». Контекст: ${event.description}`,
        createdAt: now,
        updatedAt: now,
      });
      newAuditEntries.push({
        id: generateId('a-aud'),
        timestamp: now,
        trigger: `${event.type} · ${event.title}`,
        contextSummary: event.description,
        reasoningSummary: `Политика разрешает автовыполнение (${rule.permissionLevel}: авто).`,
        actionPerformed: `Создана задача «[AI] ${event.title}»`,
        executionResult: 'Выполнено автоматически',
        approvalStatus: 'auto_executed',
        permissionLevel: rule.permissionLevel,
        moduleId: 'tasks',
        entityId: taskId,
      });
    } else {
      const approvalId = generateId('apr');
      newApprovals.push({
        id: approvalId,
        createdAt: now,
        updatedAt: now,
        source: 'workflow',
        trigger: `${event.type} · ${rule.name}`,
        actionType: rule.actionType,
        permissionLevel: rule.permissionLevel,
        title: `${rule.name}: ${event.title}`,
        description: event.description,
        reasoning: `Сработало правило «${rule.name}». Согласно политике прав (${rule.permissionLevel}: требуется одобрение), действие передано на подтверждение человека.`,
        moduleId: event.moduleId,
        targetEntityId: event.entityId,
        payload: {
          title: `Проверить: ${event.title}`,
          priority: event.severity === 'critical' ? 'high' : 'medium',
          assigneeId: event.responsibleEmployeeId ?? state.employees[0]?.id,
        },
        status: 'pending',
      });
      newAuditEntries.push({
        id: generateId('a-aud'),
        timestamp: now,
        trigger: `${event.type} · ${event.title}`,
        contextSummary: event.description,
        reasoningSummary: `Требуется одобрение руководителя перед выполнением (${rule.permissionLevel}).`,
        actionPerformed: `Запрос одобрения: ${rule.actionSummary}`,
        executionResult: 'Ожидает подтверждения',
        approvalStatus: 'pending',
        permissionLevel: rule.permissionLevel,
        moduleId: event.moduleId,
        entityId: event.entityId,
      });
    }
  }

  return {
    newEvents: [{ ...event, processed: true }],
    newApprovals,
    newAuditEntries,
    updatedRules,
    createdTasks,
  };
}

/**
 * Реальная проверка текущего состояния компании на новые события и отклонения.
 * Не дублирует уже существующие активные запросы одобрений по той же записи.
 */
export function runLiveEventScan(
  state: WorkspaceState,
  referenceDateIso?: string,
): WorkflowEvaluationResult {
  const alerts = detectCompanyAlerts(state, referenceDateIso);
  const existingKeys = new Set(
    state.ai.approvals
      .filter((a) => a.status === 'pending')
      .map((a) => `${a.moduleId}:${a.targetEntityId ?? ''}:${a.title}`),
  );

  const combined: WorkflowEvaluationResult = {
    newEvents: [],
    newApprovals: [],
    newAuditEntries: [],
    updatedRules: state.ai.workflowRules.map((r) => ({ ...r })),
    createdTasks: [],
  };

  for (const alert of alerts) {
    let eventType: CompanyEvent['type'] | null = null;
    if (alert.category === 'production') eventType = 'production_delay';
    else if (alert.category === 'sales') eventType = 'deal_inactivity';
    else if (alert.category === 'finance') eventType = 'payment_overdue';
    else if (alert.category === 'tasks') eventType = 'task_overdue';
    else if (alert.category === 'kpi') eventType = 'kpi_deviation';

    if (!eventType) continue;

    // Avoid duplicating pending approval for same entity
    const alreadyExists = state.ai.approvals.some(
      (a) =>
        a.status === 'pending' &&
        a.targetEntityId &&
        alert.entityId &&
        a.targetEntityId === alert.entityId,
    );
    if (alreadyExists) continue;

    const event = createCompanyEvent({
      type: eventType,
      title: alert.title,
      description: `${alert.detail} Рекомендация: ${alert.recommendation}`,
      severity: alert.severity,
      moduleId: alert.moduleId,
      entityId: alert.entityId,
      responsibleEmployeeId: state.employees[0]?.id,
      source: 'system_scan',
    });

    const partial = processCompanyEvent(
      {
        ...state,
        ai: {
          ...state.ai,
          workflowRules: combined.updatedRules,
        },
      },
      event,
    );

    combined.newEvents.push(...partial.newEvents);
    for (const apr of partial.newApprovals) {
      const k = `${apr.moduleId}:${apr.targetEntityId ?? ''}:${apr.title}`;
      if (!existingKeys.has(k)) {
        existingKeys.add(k);
        combined.newApprovals.push(apr);
      }
    }
    combined.newAuditEntries.push(...partial.newAuditEntries);
    combined.updatedRules = partial.updatedRules;
    combined.createdTasks.push(...partial.createdTasks);
  }

  return combined;
}
