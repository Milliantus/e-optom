import {
  canonicalHash,
  genId,
  type ServerApprovalRecord,
  type UserRole,
} from './db.ts';
import type { CompanyStorage } from './database/storage.ts';
import { hasCapability, type RoleCapability } from './auth.ts';
import { sendExternalMessage, type ChannelId } from './channels.ts';
import { findPrototypePollutionKey, scrubSensitiveConnectionInfo } from './database/protectedTables.ts';
import type { PermissionLevel, WorkflowActionType } from '../src/types/ai.ts';
import type { DealStage, ModuleId, OrderStatus, TaskPriority, TaskStatus } from '../src/types/business.ts';

export interface ToolActor {
  type: 'user' | 'agent' | 'worker';
  id: string;
  role?: UserRole;
  bypassApproval?: boolean;
  approvalId?: string;
}

export interface ToolDefinition {
  name: string;
  category: 'read' | 'action' | 'communication' | 'automation';
  description: string;
  permissionLevel: PermissionLevel;
  requiredCapability?: RoleCapability;
  parameters: {
    type: 'object';
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
  };
  execute: (
    db: CompanyStorage,
    args: Record<string, unknown>,
    actor: ToolActor,
    workspaceId: string,
  ) => Promise<Record<string, unknown>> | Record<string, unknown>;
}

const VALID_DEAL_STAGES: DealStage[] = ['lead', 'qualification', 'proposal', 'negotiation', 'won', 'lost'];
const VALID_ORDER_STATUSES: OrderStatus[] = ['new', 'confirmed', 'in_production', 'ready', 'shipped', 'cancelled'];
const VALID_TASK_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'review', 'done'];
const VALID_TASK_PRIORITIES: TaskPriority[] = ['low', 'medium', 'high'];

function str(val: unknown, max = 500): string {
  return typeof val === 'string' ? val.trim().slice(0, max) : '';
}

function classifyTextDeterministic(text: string): {
  intent: string;
  urgency: 'low' | 'medium' | 'high';
  sentiment: 'positive' | 'neutral' | 'negative' | 'urgent';
  shouldEscalate: boolean;
  escalationReason: string;
} {
  const lower = text.toLowerCase();
  if (/жалоб|брак|претенз|суд|юрист|возврат|вернит|некачеств/.test(lower)) {
    return {
      intent: 'Жалоба / претензия',
      urgency: 'high',
      sentiment: 'negative',
      shouldEscalate: true,
      escalationReason: 'Обнаружены признаки претензии, спора или возврата — требуется участие руководителя.',
    };
  }
  if (/срочно|горит|просроч|когда.*отгруз|задерж|авари/.test(lower)) {
    return {
      intent: 'Срочный вопрос по срокам',
      urgency: 'high',
      sentiment: 'urgent',
      shouldEscalate: true,
      escalationReason: 'Клиент сигнализирует о критичности сроков или задержке.',
    };
  }
  if (/счёт|счет|аванс|оплат|рассроч|скидк|цен|стоимост/.test(lower)) {
    return {
      intent: 'Коммерческий / финансовый вопрос',
      urgency: 'medium',
      sentiment: 'neutral',
      shouldEscalate: /скидк|рассроч|разбит/.test(lower),
      escalationReason: /скидк|рассроч|разбит/.test(lower)
        ? 'Запрошены нестандартные финансовые условия — требуется согласование.'
        : '',
    };
  }
  if (/статус|этап|готовност|где.*заказ/.test(lower)) {
    return {
      intent: 'Запрос статуса заказа',
      urgency: 'medium',
      sentiment: 'neutral',
      shouldEscalate: false,
      escalationReason: '',
    };
  }
  return {
    intent: 'Общее обращение',
    urgency: 'low',
    sentiment: 'neutral',
    shouldEscalate: false,
    escalationReason: '',
  };
}

export class AgentToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();

  constructor() {
    this.registerDefaults();
  }

  register(def: ToolDefinition): void {
    this.tools.set(def.name, def);
  }

  list(): Array<Pick<ToolDefinition, 'name' | 'category' | 'description' | 'permissionLevel' | 'parameters'>> {
    return Array.from(this.tools.values()).map(({ name, category, description, permissionLevel, parameters }) => ({
      name,
      category,
      description,
      permissionLevel,
      parameters,
    }));
  }

  getGeminiFunctionDeclarations(): Array<{
    type: 'function';
    name: string;
    description: string;
    parameters: ToolDefinition['parameters'];
  }> {
    return Array.from(this.tools.values()).map((t) => ({
      type: 'function' as const,
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));
  }

  async execute(params: {
    db: CompanyStorage;
    name: string;
    args: Record<string, unknown>;
    actor: ToolActor;
    idempotencyKey?: string;
    workspaceId?: string;
  }): Promise<{
    ok: boolean;
    status: 'executed' | 'approval_required' | 'denied' | 'error';
    result: Record<string, unknown>;
    approval?: ServerApprovalRecord;
  }> {
    const wsId = typeof params.workspaceId === 'string' ? params.workspaceId.trim() : '';
    if (!wsId) {
      return {
        ok: false,
        status: 'denied',
        result: {
          error: 'Выполнение AI-инструмента заблокировано: отсутствует обязательный tenant-контекст (workspaceId).',
        },
      };
    }

    const argWs =
      (typeof params.args?.workspaceId === 'string' && params.args.workspaceId.trim()) ||
      (typeof params.args?.workspace_id === 'string' && params.args.workspace_id.trim()) ||
      '';
    if (argWs && argWs !== wsId) {
      await params.db.appendAudit({
        workspaceId: wsId,
        actorType: params.actor.type,
        actorId: params.actor.id,
        initiatingEvent: `tool:${params.name}`,
        targetModule: 'security',
        targetEntityId: null,
        operation: params.name,
        permissionLevel: 'sensitive',
        permissionDecision: 'denied_tenant_spoofing',
        approvalId: null,
        payloadHash: canonicalHash({ tool: params.name, args: params.args }),
        status: 'denied',
        resultSummary: `Попытка подмены workspaceId в аргументах AI-инструмента ${params.name} (${argWs} != ${wsId}).`,
        errorMessage: null,
      });
      return {
        ok: false,
        status: 'denied',
        result: {
          error: `Отклонено: попытка подмены workspaceId в аргументах инструмента ${params.name}.`,
        },
      };
    }

    const tool = this.tools.get(params.name);
    if (!tool) {
      return {
        ok: false,
        status: 'error',
        result: { error: `Инструмент «${params.name}» не зарегистрирован в AgentToolRegistry.` },
      };
    }

    const pollutedKey = findPrototypePollutionKey(params.args);
    if (pollutedKey) {
      return {
        ok: false,
        status: 'denied',
        result: { error: `Отклонено: запрещённый ключ "${pollutedKey}" в аргументах инструмента ${tool.name}.` },
      };
    }

    // Scope idempotency keys strictly by workspaceId to prevent cross-tenant collisions
    const scopedIdemKey = params.idempotencyKey ? `${wsId}:${params.idempotencyKey}` : undefined;
    if (scopedIdemKey) {
      const cached = await params.db.getIdempotencyResult(scopedIdemKey, wsId);
      if (cached) {
        return {
          ok: Boolean(cached.ok ?? true),
          status: (cached.status as 'executed' | 'approval_required' | 'denied' | 'error') ?? 'executed',
          result: { ...((cached.result as Record<string, unknown>) ?? {}), deduplicated: true },
        };
      }
    }

    // Enforce RBAC capability when actor.role is provided
    const requiredCap: RoleCapability =
      tool.requiredCapability ??
      (tool.permissionLevel === 'read' || tool.permissionLevel === 'analyze'
        ? 'read_data'
        : tool.category === 'automation'
          ? 'manage_automations'
          : tool.permissionLevel === 'sensitive'
            ? 'execute_sensitive'
            : 'write_records');

    if (params.actor.role && !hasCapability(params.actor.role, requiredCap)) {
      await params.db.appendAudit({
        workspaceId: wsId,
        actorType: params.actor.type,
        actorId: params.actor.id,
        initiatingEvent: `tool:${tool.name}`,
        targetModule: str(params.args.moduleId) || tool.category,
        targetEntityId: str(params.args.targetEntityId || params.args.id || params.args.orderId || params.args.dealId) || null,
        operation: tool.name,
        permissionLevel: tool.permissionLevel,
        permissionDecision: 'denied_rbac',
        approvalId: null,
        payloadHash: canonicalHash({ tool: tool.name, args: params.args }),
        status: 'denied',
        resultSummary: `Недостаточно прав роли ${params.actor.role} для ${tool.name} (${requiredCap}).`,
        errorMessage: null,
      });
      return {
        ok: false,
        status: 'denied',
        result: { error: `Недостаточно прав роли ${params.actor.role} для выполнения ${tool.name} (требуется ${requiredCap}).` },
      };
    }

    // Validate required parameters
    for (const reqKey of tool.parameters.required ?? []) {
      const v = params.args?.[reqKey];
      if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
        return {
          ok: false,
          status: 'error',
          result: { error: `Отсутствует обязательный параметр «${reqKey}» для инструмента ${tool.name}.` },
        };
      }
    }

    // Server-side permission check (never bypassed by AI agent)
    const isWriteTool = tool.category !== 'read';
    const decision = await params.db.checkPolicy(tool.permissionLevel, wsId);
    const pHash = canonicalHash({ tool: tool.name, args: params.args });

    if (decision === 'denied' && (params.actor.type === 'agent' || params.actor.type === 'worker')) {
      await params.db.appendAudit({
        workspaceId: wsId,
        actorType: params.actor.type,
        actorId: params.actor.id,
        initiatingEvent: `tool:${tool.name}`,
        targetModule: str(params.args.moduleId) || tool.category,
        targetEntityId: str(params.args.targetEntityId || params.args.id || params.args.orderId || params.args.dealId) || null,
        operation: tool.name,
        permissionLevel: tool.permissionLevel,
        permissionDecision: 'denied',
        approvalId: null,
        payloadHash: pHash,
        status: 'denied',
        resultSummary: `Выполнение ${tool.name} запрещено политикой прав (${tool.permissionLevel}: denied).`,
        errorMessage: null,
      });
      return {
        ok: false,
        status: 'denied',
        result: { error: `Действие ${tool.name} запрещено политикой прав (${tool.permissionLevel}).` },
      };
    }

    // Verify bound single-use approval record in DB whenever approvalId is supplied with bypassApproval
    if (params.actor.bypassApproval && params.actor.approvalId) {
      const bound = await params.db.getApproval(params.actor.approvalId, wsId);
      const validStatus = bound && (bound.status === 'executing' || bound.status === 'approved') && bound.executedOnce;
      const expectedHash = bound
        ? canonicalHash({
            actionType: bound.actionType,
            targetEntityId: bound.targetEntityId,
            payload: bound.payload,
          })
        : '';
      if (!bound || !validStatus || expectedHash !== bound.payloadHash) {
        await params.db.appendAudit({
          workspaceId: wsId,
          actorType: params.actor.type,
          actorId: params.actor.id,
          initiatingEvent: `approval:${params.actor.approvalId}`,
          targetModule: 'security',
          targetEntityId: params.actor.approvalId,
          operation: tool.name,
          permissionLevel: tool.permissionLevel,
          permissionDecision: 'denied_invalid_approval',
          approvalId: params.actor.approvalId,
          payloadHash: pHash,
          status: 'denied',
          resultSummary: `Отклонено выполнение ${tool.name}: одобрение ${params.actor.approvalId} недействительно или не привязано к этой рабочей области.`,
          errorMessage: null,
        });
        return {
          ok: false,
          status: 'denied',
          result: { error: 'Запрос одобрения недействителен, уже использован или не соответствует параметрам действия.' },
        };
      }
      if (typeof bound.payload.toolName === 'string' && bound.payload.toolName !== tool.name) {
        return {
          ok: false,
          status: 'denied',
          result: { error: `Одобрение привязано к инструменту ${bound.payload.toolName}, а не к ${tool.name}.` },
        };
      }
    }

    // Force human approval when policy requires approval and actor lacks bound approval
    if (isWriteTool && decision === 'approval' && !params.actor.bypassApproval && tool.name !== 'createApprovalRequest') {
      const approval = await params.db.createApproval({
        workspaceId: wsId,
        source: 'tool',
        trigger: `tool:${tool.name}`,
        actionType: tool.name as WorkflowActionType,
        permissionLevel: tool.permissionLevel,
        title: str(params.args.title) || `Запрос действия: ${tool.name}`,
        description: tool.description,
        reasoning:
          str(params.args.reasoning) ||
          `Политика прав (${tool.permissionLevel}) требует подтверждения человека перед выполнением ${tool.name}.`,
        moduleId: (str(params.args.moduleId) ||
          (tool.category === 'communication' ? 'clients' : tool.category === 'automation' ? 'tasks' : 'sales')) as ModuleId,
        targetEntityId:
          str(params.args.targetEntityId || params.args.dealId || params.args.orderId || params.args.clientId || params.args.taskId) ||
          null,
        payload: { toolName: tool.name, args: params.args },
      });

      await params.db.appendAudit({
        workspaceId: wsId,
        actorType: params.actor.type,
        actorId: params.actor.id,
        initiatingEvent: `tool:${tool.name}`,
        targetModule: approval.moduleId,
        targetEntityId: approval.targetEntityId,
        operation: tool.name,
        permissionLevel: tool.permissionLevel,
        permissionDecision: 'approval_required',
        approvalId: approval.id,
        payloadHash: approval.payloadHash,
        status: 'pending',
        resultSummary: `Создан запрос одобрения ${approval.id} для ${tool.name}.`,
        errorMessage: null,
      });

      const outcome = {
        ok: true,
        status: 'approval_required' as const,
        result: {
          message: `Действие ${tool.name} передано в очередь одобрений (${approval.id}). Оно не выполнено до подтверждения человеком.`,
          approvalId: approval.id,
          permissionLevel: tool.permissionLevel,
        },
        approval,
      };
      if (scopedIdemKey) {
        await params.db.storeIdempotencyResult(scopedIdemKey, wsId, { ok: true, status: outcome.status, result: outcome.result });
      }
      return outcome;
    }

    try {
      const result = await tool.execute(params.db, params.args, params.actor, wsId);
      await params.db.appendAudit({
        workspaceId: wsId,
        actorType: params.actor.type,
        actorId: params.actor.id,
        initiatingEvent: params.actor.approvalId ? `approval:${params.actor.approvalId}` : `tool:${tool.name}`,
        targetModule: str(params.args.moduleId) || tool.category,
        targetEntityId:
          str(result.entityId || params.args.targetEntityId || params.args.dealId || params.args.orderId || params.args.clientId || params.args.taskId) ||
          null,
        operation: tool.name,
        permissionLevel: tool.permissionLevel,
        permissionDecision: params.actor.bypassApproval ? 'approved' : decision,
        approvalId: params.actor.approvalId ?? null,
        payloadHash: pHash,
        status: 'ok',
        resultSummary: str(result.summary || result.message) || `Инструмент ${tool.name} выполнен успешно.`,
        errorMessage: null,
      });
      if (scopedIdemKey) {
        await params.db.storeIdempotencyResult(scopedIdemKey, wsId, { ok: true, status: 'executed', result });
      }
      return { ok: true, status: 'executed', result };
    } catch (err) {
      const message = scrubSensitiveConnectionInfo(
        err instanceof Error ? err.message : 'Ошибка выполнения инструмента.',
      ).slice(0, 400);
      await params.db.appendAudit({
        workspaceId: wsId,
        actorType: params.actor.type,
        actorId: params.actor.id,
        initiatingEvent: params.actor.approvalId ? `approval:${params.actor.approvalId}` : `tool:${tool.name}`,
        targetModule: str(params.args.moduleId) || tool.category,
        targetEntityId: str(params.args.targetEntityId || params.args.id) || null,
        operation: tool.name,
        permissionLevel: tool.permissionLevel,
        permissionDecision: params.actor.bypassApproval ? 'approved' : decision,
        approvalId: params.actor.approvalId ?? null,
        payloadHash: pHash,
        status: 'failed',
        resultSummary: `Ошибка выполнения ${tool.name}.`,
        errorMessage: message,
      });
      return { ok: false, status: 'error', result: { error: message } };
    }
  }

  private registerDefaults(): void {
    // ===== DATA READING TOOLS =====
    this.register({
      name: 'searchCustomers',
      category: 'read',
      permissionLevel: 'read',
      description: 'Поиск клиентов компании по названию, контактному лицу, городу или статусу.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Поисковая строка (название, контакт, город).' },
          status: { type: 'string', enum: ['active', 'prospect', 'paused'] },
        },
      },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const q = str(args.query).toLowerCase();
        const st = str(args.status);
        const matches = ws.clients.filter((c) => {
          if (st && c.status !== st) return false;
          if (!q) return true;
          return `${c.name} ${c.contactPerson} ${c.city} ${c.email}`.toLowerCase().includes(q);
        });
        return {
          count: matches.length,
          customers: matches.map((c) => ({
            id: c.id,
            name: c.name,
            contactPerson: c.contactPerson,
            status: c.status,
            segment: c.segment,
            city: c.city,
            ownerId: c.ownerId,
          })),
        };
      },
    });

    this.register({
      name: 'getCustomer',
      category: 'read',
      permissionLevel: 'read',
      description: 'Получить полную карточку клиента по ID.',
      parameters: { type: 'object', properties: { clientId: { type: 'string' } }, required: ['clientId'] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const client = ws.clients.find((c) => c.id === str(args.clientId));
        if (!client) throw new Error(`Клиент ${str(args.clientId)} не найден.`);
        return { customer: client, entityId: client.id };
      },
    });

    this.register({
      name: 'getCustomerHistory',
      category: 'read',
      permissionLevel: 'read',
      description: 'Сквозная история клиента: сделки, заказы, производство, платежи, документы, переписки и заметки.',
      parameters: { type: 'object', properties: { clientId: { type: 'string' } }, required: ['clientId'] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const cid = str(args.clientId);
        const client = ws.clients.find((c) => c.id === cid);
        if (!client) throw new Error(`Клиент ${cid} не найден.`);
        const orders = ws.orders.filter((o) => o.clientId === cid);
        const orderIds = new Set(orders.map((o) => o.id));
        return {
          entityId: cid,
          client: { id: client.id, name: client.name, status: client.status, interactions: client.interactions },
          deals: ws.deals.filter((d) => d.clientId === cid),
          orders,
          productionJobs: ws.productionJobs.filter((j) => orderIds.has(j.orderId)),
          payments: ws.transactions.filter((t) => t.clientId === cid || (t.orderId && orderIds.has(t.orderId))),
          documents: ws.documents.filter((d) => d.clientId === cid || (d.orderId && orderIds.has(d.orderId))),
          conversations: ws.ai.conversations.filter((c) => c.clientId === cid),
        };
      },
    });

    this.register({
      name: 'searchDeals',
      category: 'read',
      permissionLevel: 'read',
      description: 'Поиск сделок по этапу, тексту или ID клиента.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          stage: { type: 'string', enum: VALID_DEAL_STAGES },
          clientId: { type: 'string' },
        },
      },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const q = str(args.query).toLowerCase();
        const stage = str(args.stage);
        const cid = str(args.clientId);
        const deals = ws.deals.filter((d) => {
          if (stage && d.stage !== stage) return false;
          if (cid && d.clientId !== cid) return false;
          if (!q) return true;
          return `${d.title} ${d.notes}`.toLowerCase().includes(q);
        });
        return { count: deals.length, deals };
      },
    });

    this.register({
      name: 'getDeal',
      category: 'read',
      permissionLevel: 'read',
      description: 'Получить карточку сделки и связанного клиента/ответственного.',
      parameters: { type: 'object', properties: { dealId: { type: 'string' } }, required: ['dealId'] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const deal = ws.deals.find((d) => d.id === str(args.dealId));
        if (!deal) throw new Error(`Сделка ${str(args.dealId)} не найдена.`);
        return {
          entityId: deal.id,
          deal,
          client: ws.clients.find((c) => c.id === deal.clientId) ?? null,
          owner: ws.employees.find((e) => e.id === deal.ownerId) ?? null,
        };
      },
    });

    this.register({
      name: 'getOrder',
      category: 'read',
      permissionLevel: 'read',
      description: 'Получить заказ по ID или номеру.',
      parameters: { type: 'object', properties: { orderIdOrNumber: { type: 'string' } }, required: ['orderIdOrNumber'] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const key = str(args.orderIdOrNumber);
        const order = ws.orders.find((o) => o.id === key || o.number.toLowerCase() === key.toLowerCase());
        if (!order) throw new Error(`Заказ ${key} не найден.`);
        return { entityId: order.id, order };
      },
    });

    this.register({
      name: 'getOrderDetails',
      category: 'read',
      permissionLevel: 'read',
      description: 'Полный срез заказа: клиент, сделка, производство, ответственные, оплаты и документы.',
      parameters: { type: 'object', properties: { orderId: { type: 'string' } }, required: ['orderId'] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const oid = str(args.orderId);
        const order = ws.orders.find((o) => o.id === oid || o.number === oid);
        if (!order) throw new Error(`Заказ ${oid} не найден.`);
        const jobs = ws.productionJobs.filter((j) => j.orderId === order.id);
        return {
          entityId: order.id,
          order,
          client: ws.clients.find((c) => c.id === order.clientId) ?? null,
          owner: ws.employees.find((e) => e.id === order.ownerId) ?? null,
          productionJobs: jobs.map((j) => ({
            ...j,
            assignee: ws.employees.find((e) => e.id === j.assigneeId) ?? null,
          })),
          payments: ws.transactions.filter((t) => t.orderId === order.id),
          documents: ws.documents.filter((d) => d.orderId === order.id),
          tasks: ws.tasks.filter((t) => t.relatedOrderId === order.id),
        };
      },
    });

    this.register({
      name: 'getProductionStatus',
      category: 'read',
      permissionLevel: 'read',
      description: 'Список производственных заданий, готовность, сроки и статус ответственных инженеров.',
      parameters: { type: 'object', properties: { stage: { type: 'string' } } },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const stage = str(args.stage);
        const jobs = ws.productionJobs.filter((j) => (!stage ? true : j.stage === stage));
        return {
          count: jobs.length,
          jobs: jobs.map((j) => ({
            ...j,
            orderNumber: ws.orders.find((o) => o.id === j.orderId)?.number ?? null,
            assignee: ws.employees.find((e) => e.id === j.assigneeId) ?? null,
          })),
        };
      },
    });

    this.register({
      name: 'getEmployeeWorkload',
      category: 'read',
      permissionLevel: 'read',
      description: 'Загрузка сотрудников: статус (в штате/в отпуске), открытые задачи, активные сделки и производственные задания.',
      parameters: { type: 'object', properties: { employeeId: { type: 'string' } } },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const eid = str(args.employeeId);
        const list = ws.employees.filter((e) => (!eid ? true : e.id === eid));
        return {
          employees: list.map((e) => ({
            id: e.id,
            name: e.name,
            role: e.role,
            department: e.department,
            status: e.status,
            openTasksCount: ws.tasks.filter((t) => t.assigneeId === e.id && t.status !== 'done').length,
            activeDealsCount: ws.deals.filter((d) => d.ownerId === e.id && d.stage !== 'won' && d.stage !== 'lost').length,
            activeProductionJobs: ws.productionJobs.filter((j) => j.assigneeId === e.id && j.stage !== 'done').length,
          })),
        };
      },
    });

    this.register({
      name: 'getTasks',
      category: 'read',
      permissionLevel: 'read',
      description: 'Получить задачи компании с фильтром по статусу, приоритету или модулю.',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: VALID_TASK_STATUSES },
          priority: { type: 'string', enum: VALID_TASK_PRIORITIES },
          moduleId: { type: 'string' },
        },
      },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const st = str(args.status);
        const pr = str(args.priority);
        const mod = str(args.moduleId);
        const tasks = ws.tasks.filter((t) => {
          if (st && t.status !== st) return false;
          if (pr && t.priority !== pr) return false;
          if (mod && t.moduleId !== mod) return false;
          return true;
        });
        return { count: tasks.length, tasks };
      },
    });

    this.register({
      name: 'getFinanceSummary',
      category: 'read',
      permissionLevel: 'read',
      description: 'Сводка финансов: выручка, расходы, чистая прибыль, плановые поступления и рентабельность.',
      parameters: { type: 'object', properties: {} },
      execute: async (db, _args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const completedIncome = ws.transactions.filter((t) => t.type === 'income' && t.status === 'completed').reduce((s, t) => s + t.amount, 0);
        const completedExpense = ws.transactions.filter((t) => t.type === 'expense' && t.status === 'completed').reduce((s, t) => s + t.amount, 0);
        const plannedIncome = ws.transactions.filter((t) => t.type === 'income' && t.status === 'planned').reduce((s, t) => s + t.amount, 0);
        const plannedExpense = ws.transactions.filter((t) => t.type === 'expense' && t.status === 'planned').reduce((s, t) => s + t.amount, 0);
        const netProfit = completedIncome - completedExpense;
        const marginPercent = completedIncome > 0 ? Number(((netProfit / completedIncome) * 100).toFixed(1)) : 0;
        return {
          completedIncome,
          completedExpense,
          netProfit,
          marginPercent,
          plannedIncome,
          plannedExpense,
          plannedReceivables: ws.transactions.filter((t) => t.type === 'income' && t.status === 'planned'),
        };
      },
    });

    this.register({
      name: 'getCompanyMetrics',
      category: 'read',
      permissionLevel: 'read',
      description: 'Общие ключевые метрики компании по продажам, заказам, производству, финансам, задачам и очереди одобрений.',
      parameters: { type: 'object', properties: {} },
      execute: async (db, _args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const completedIncome = ws.transactions.filter((t) => t.type === 'income' && t.status === 'completed').reduce((s, t) => s + t.amount, 0);
        const completedExpense = ws.transactions.filter((t) => t.type === 'expense' && t.status === 'completed').reduce((s, t) => s + t.amount, 0);
        return {
          company: ws.company,
          pipelineAmount: ws.deals.filter((d) => d.stage !== 'won' && d.stage !== 'lost').reduce((s, d) => s + d.amount, 0),
          activeOrdersCount: ws.orders.filter((o) => o.status !== 'shipped' && o.status !== 'cancelled').length,
          activeProductionJobsCount: ws.productionJobs.filter((j) => j.stage !== 'done').length,
          openTasksCount: ws.tasks.filter((t) => t.status !== 'done').length,
          netProfit: completedIncome - completedExpense,
          pendingApprovalsCount: (await db.listApprovals(wsId, 'pending')).length,
          queueStats: await db.getQueueStats(wsId),
        };
      },
    });

    this.register({
      name: 'searchCompanyDocuments',
      category: 'read',
      permissionLevel: 'read',
      description: 'Поиск внутренних документов, договоров, счетов и спецификаций.',
      parameters: { type: 'object', properties: { query: { type: 'string' }, category: { type: 'string' } } },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const q = str(args.query).toLowerCase();
        const cat = str(args.category);
        const docs = ws.documents.filter((d) => {
          if (cat && d.category !== cat) return false;
          if (!q) return true;
          return `${d.number} ${d.title} ${d.summary}`.toLowerCase().includes(q);
        });
        return { count: docs.length, documents: docs };
      },
    });

    this.register({
      name: 'searchCompanyKnowledge',
      category: 'read',
      permissionLevel: 'read',
      description: 'Поиск подтверждённых знаний компании и операционной памяти Company AI.',
      parameters: { type: 'object', properties: { query: { type: 'string' }, kind: { type: 'string', enum: ['knowledge', 'operational', 'conversation'] } } },
      execute: async (db, args, _actor, wsId) => {
        const records = await db.listMemory({
          workspaceId: wsId,
          query: str(args.query) || undefined,
          kind: (str(args.kind) as 'knowledge' | 'operational' | 'conversation') || undefined,
          limit: 12,
        });
        return { count: records.length, records };
      },
    });

    // ===== BUSINESS ACTION TOOLS =====
    this.register({
      name: 'createTask',
      category: 'action',
      permissionLevel: 'write',
      description: 'Создать новую рабочую задачу в модуле Задачи и процессы.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          moduleId: { type: 'string' },
          assigneeId: { type: 'string' },
          priority: { type: 'string', enum: VALID_TASK_PRIORITIES },
          dueDate: { type: 'string', description: 'YYYY-MM-DD' },
          description: { type: 'string' },
          relatedOrderId: { type: 'string' },
          relatedClientId: { type: 'string' },
          reasoning: { type: 'string' },
        },
        required: ['title'],
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const now = new Date().toISOString();
        const taskId = genId('tsk');
        const requestedOrderId = str(args.relatedOrderId);
        if (requestedOrderId && !ws.orders.some((o) => o.id === requestedOrderId)) {
          throw new Error(`Связанный заказ ${requestedOrderId} не найден в текущей рабочей области.`);
        }
        const requestedClientId = str(args.relatedClientId);
        if (requestedClientId && !ws.clients.some((c) => c.id === requestedClientId)) {
          throw new Error(`Связанный клиент ${requestedClientId} не найден в текущей рабочей области.`);
        }
        const requestedAssigneeId = str(args.assigneeId);
        const assigneeId = requestedAssigneeId && ws.employees.some((e) => e.id === requestedAssigneeId)
          ? requestedAssigneeId
          : ws.employees.find((e) => e.status === 'active')?.id || '';
        const newTask = {
          id: taskId,
          title: str(args.title, 200),
          moduleId: (str(args.moduleId) || 'tasks') as ModuleId,
          assigneeId,
          status: 'todo' as TaskStatus,
          priority: (VALID_TASK_PRIORITIES.includes(str(args.priority) as TaskPriority) ? str(args.priority) : 'medium') as TaskPriority,
          dueDate: str(args.dueDate) || new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
          relatedOrderId: requestedOrderId || undefined,
          relatedClientId: requestedClientId || undefined,
          description: str(args.description, 1500) || `Создано Company AI. ${str(args.reasoning)}`.trim(),
          createdAt: now,
          updatedAt: now,
        };
        ws.tasks = [newTask, ...ws.tasks];
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: taskId, task: newTask, summary: `Создана задача «${newTask.title}».` };
      },
    });

    this.register({
      name: 'updateTask',
      category: 'action',
      permissionLevel: 'write',
      description: 'Обновить статус, приоритет или описание существующей задачи.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          status: { type: 'string', enum: VALID_TASK_STATUSES },
          priority: { type: 'string', enum: VALID_TASK_PRIORITIES },
          description: { type: 'string' },
          reasoning: { type: 'string' },
        },
        required: ['taskId'],
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const tid = str(args.taskId);
        const task = ws.tasks.find((t) => t.id === tid);
        if (!task) throw new Error(`Задача ${tid} не найдена.`);
        if (str(args.status) && VALID_TASK_STATUSES.includes(str(args.status) as TaskStatus)) {
          task.status = str(args.status) as TaskStatus;
        }
        if (str(args.priority) && VALID_TASK_PRIORITIES.includes(str(args.priority) as TaskPriority)) {
          task.priority = str(args.priority) as TaskPriority;
        }
        if (str(args.description)) task.description = str(args.description, 1500);
        task.updatedAt = new Date().toISOString();
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: tid, task, summary: `Задача «${task.title}» обновлена.` };
      },
    });

    this.register({
      name: 'assignTask',
      category: 'action',
      permissionLevel: 'write',
      description: 'Назначить или переназначить исполнителя задачи.',
      parameters: {
        type: 'object',
        properties: { taskId: { type: 'string' }, assigneeId: { type: 'string' }, reasoning: { type: 'string' } },
        required: ['taskId', 'assigneeId'],
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const task = ws.tasks.find((t) => t.id === str(args.taskId));
        if (!task) throw new Error(`Задача ${str(args.taskId)} не найдена.`);
        const emp = ws.employees.find((e) => e.id === str(args.assigneeId));
        if (!emp) throw new Error(`Сотрудник ${str(args.assigneeId)} не найден.`);
        task.assigneeId = emp.id;
        task.updatedAt = new Date().toISOString();
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: task.id, summary: `Задача «${task.title}» назначена сотруднику ${emp.name}.` };
      },
    });

    this.register({
      name: 'addCustomerNote',
      category: 'action',
      permissionLevel: 'write',
      description: 'Добавить заметку/взаимодействие в историю клиента.',
      parameters: {
        type: 'object',
        properties: { clientId: { type: 'string' }, summary: { type: 'string' }, type: { type: 'string', enum: ['call', 'meeting', 'email', 'note'] } },
        required: ['clientId', 'summary'],
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const client = ws.clients.find((c) => c.id === str(args.clientId));
        if (!client) throw new Error(`Клиент ${str(args.clientId)} не найден.`);
        const now = new Date().toISOString();
        client.interactions = [
          {
            id: genId('int'),
            date: now.slice(0, 10),
            type: (['call', 'meeting', 'email', 'note'].includes(str(args.type)) ? str(args.type) : 'note') as 'call' | 'meeting' | 'email' | 'note',
            summary: str(args.summary, 600),
          },
          ...client.interactions,
        ];
        client.updatedAt = now;
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: client.id, summary: `В карточку «${client.name}» добавлена заметка.` };
      },
    });

    this.register({
      name: 'createFollowUp',
      category: 'action',
      permissionLevel: 'write',
      description: 'Создать задачу последующего контакта (follow-up) по клиенту или сделке.',
      parameters: {
        type: 'object',
        properties: { clientId: { type: 'string' }, title: { type: 'string' }, dueDate: { type: 'string' }, reasoning: { type: 'string' } },
        required: ['clientId', 'title'],
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const client = ws.clients.find((c) => c.id === str(args.clientId));
        if (!client) throw new Error(`Клиент ${str(args.clientId)} не найден.`);
        const now = new Date().toISOString();
        const taskId = genId('tsk');
        const task = {
          id: taskId,
          title: str(args.title, 200),
          moduleId: 'clients' as ModuleId,
          assigneeId: client.ownerId || ws.employees.find((e) => e.status === 'active')?.id || '',
          status: 'todo' as TaskStatus,
          priority: 'medium' as TaskPriority,
          dueDate: str(args.dueDate) || new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
          relatedClientId: client.id,
          description: str(args.reasoning, 1000) || `Follow-up по клиенту ${client.name}.`,
          createdAt: now,
          updatedAt: now,
        };
        ws.tasks = [task, ...ws.tasks];
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: taskId, task, summary: `Создан follow-up «${task.title}» для ${client.name}.` };
      },
    });

    this.register({
      name: 'updateDealStage',
      category: 'action',
      permissionLevel: 'write',
      description: 'Изменить этап сделки в воронке продаж.',
      parameters: {
        type: 'object',
        properties: { dealId: { type: 'string' }, stage: { type: 'string', enum: VALID_DEAL_STAGES }, reasoning: { type: 'string' } },
        required: ['dealId', 'stage'],
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const deal = ws.deals.find((d) => d.id === str(args.dealId));
        if (!deal) throw new Error(`Сделка ${str(args.dealId)} не найдена.`);
        const stage = str(args.stage) as DealStage;
        if (!VALID_DEAL_STAGES.includes(stage)) throw new Error(`Некорректный этап сделки: ${stage}.`);
        const prevStage = deal.stage;
        deal.stage = stage;
        deal.updatedAt = new Date().toISOString();
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: deal.id, summary: `Этап сделки «${deal.title}» изменён: ${prevStage} → ${stage}.` };
      },
    });

    this.register({
      name: 'updateOrderStatus',
      category: 'action',
      permissionLevel: 'write',
      description: 'Обновить статус заказа.',
      parameters: {
        type: 'object',
        properties: { orderId: { type: 'string' }, status: { type: 'string', enum: VALID_ORDER_STATUSES }, reasoning: { type: 'string' } },
        required: ['orderId', 'status'],
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const order = ws.orders.find((o) => o.id === str(args.orderId));
        if (!order) throw new Error(`Заказ ${str(args.orderId)} не найден.`);
        const status = str(args.status) as OrderStatus;
        if (!VALID_ORDER_STATUSES.includes(status)) throw new Error(`Некорректный статус заказа: ${status}.`);
        const prev = order.status;
        order.status = status;
        order.updatedAt = new Date().toISOString();
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: order.id, summary: `Статус заказа ${order.number} изменён: ${prev} → ${status}.` };
      },
    });

    this.register({
      name: 'flagBusinessRisk',
      category: 'action',
      permissionLevel: 'sensitive',
      requiredCapability: 'execute_sensitive',
      description: 'Зафиксировать выявленный бизнес-риск в операционной памяти и создать высокоприоритетную задачу разбора.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          moduleId: { type: 'string' },
          targetEntityId: { type: 'string' },
          reasoning: { type: 'string' },
        },
        required: ['title', 'moduleId', 'reasoning'],
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const now = new Date().toISOString();
        const taskId = genId('tsk');
        const mem = await db.createMemory({
          workspaceId: wsId,
          kind: 'operational',
          category: 'Выявленный риск',
          title: str(args.title, 180),
          content: str(args.reasoning, 1500),
          verification: 'inferred',
          source: 'agent:flagBusinessRisk',
          moduleId: str(args.moduleId),
          entityId: str(args.targetEntityId) || null,
        });
        ws.tasks = [
          {
            id: taskId,
            title: `[РИСК] ${str(args.title, 160)}`,
            moduleId: str(args.moduleId) as ModuleId,
            assigneeId: ws.employees.find((e) => e.status === 'active')?.id || '',
            status: 'todo',
            priority: 'high',
            dueDate: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
            relatedOrderId: str(args.moduleId) === 'orders' ? str(args.targetEntityId) || undefined : undefined,
            description: str(args.reasoning, 1200),
            createdAt: now,
            updatedAt: now,
          },
          ...ws.tasks,
        ];
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: taskId, memoryId: mem.id, summary: `Риск «${str(args.title)}» зафиксирован и передан в работу.` };
      },
    });

    this.register({
      name: 'createApprovalRequest',
      category: 'action',
      permissionLevel: 'draft',
      description: 'Создать явный запрос на одобрение руководителя для чувствительного или рискованного действия.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          reasoning: { type: 'string' },
          moduleId: { type: 'string' },
          targetEntityId: { type: 'string' },
          permissionLevel: { type: 'string', enum: ['write', 'workflow', 'external_message', 'sensitive'] },
        },
        required: ['title', 'description', 'reasoning', 'moduleId'],
      },
      execute: async (db, args, _actor, wsId) => {
        const apr = await db.createApproval({
          workspaceId: wsId,
          source: 'chat',
          trigger: 'Company AI',
          actionType: 'flag_risk',
          permissionLevel: (str(args.permissionLevel) || 'write') as PermissionLevel,
          title: str(args.title, 200),
          description: str(args.description, 1200),
          reasoning: str(args.reasoning, 1200),
          moduleId: str(args.moduleId) as ModuleId,
          targetEntityId: str(args.targetEntityId) || null,
          payload: { title: str(args.title, 200), priority: 'high' },
        });
        return { entityId: apr.id, approvalId: apr.id, summary: `Запрос одобрения ${apr.id} создан.` };
      },
    });

    // ===== COMMUNICATION TOOLS =====
    this.register({
      name: 'getConversation',
      category: 'communication',
      permissionLevel: 'read',
      description: 'Получить переписку с клиентом по ID диалога.',
      parameters: { type: 'object', properties: { conversationId: { type: 'string' } }, required: ['conversationId'] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const conv = ws.ai.conversations.find((c) => c.id === str(args.conversationId));
        if (!conv) throw new Error(`Диалог ${str(args.conversationId)} не найден.`);
        return { entityId: conv.id, conversation: conv };
      },
    });

    this.register({
      name: 'searchConversations',
      category: 'communication',
      permissionLevel: 'read',
      description: 'Поиск диалогов с клиентами по статусу или тексту.',
      parameters: { type: 'object', properties: { status: { type: 'string' }, query: { type: 'string' } } },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const st = str(args.status);
        const q = str(args.query).toLowerCase();
        const items = ws.ai.conversations.filter((c) => {
          if (st && c.status !== st) return false;
          if (!q) return true;
          return `${c.subject} ${c.messages.map((m) => m.text).join(' ')}`.toLowerCase().includes(q);
        });
        return { count: items.length, conversations: items };
      },
    });

    this.register({
      name: 'classifyIncomingMessage',
      category: 'communication',
      permissionLevel: 'analyze',
      description: 'Детерминированная классификация намерения, срочности, тональности и необходимости эскалации входящего сообщения.',
      parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
      execute: (_db, args) => {
        return classifyTextDeterministic(str(args.text, 2000));
      },
    });

    this.register({
      name: 'draftCustomerReply',
      category: 'communication',
      permissionLevel: 'draft',
      description: 'Сохранить локальный черновик ответа в диалоге клиента (без внешней отправки).',
      parameters: {
        type: 'object',
        properties: {
          conversationId: { type: 'string' },
          draftText: { type: 'string' },
          reasoning: { type: 'string' },
        },
        required: ['conversationId', 'draftText'],
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const conv = ws.ai.conversations.find((c) => c.id === str(args.conversationId));
        if (!conv) throw new Error(`Диалог ${str(args.conversationId)} не найден.`);
        const now = new Date().toISOString();
        conv.messages.push({
          id: genId('msg'),
          direction: 'outbound_draft',
          channel: conv.channel,
          authorName: 'Company AI (черновик)',
          text: str(args.draftText, 3000),
          timestamp: now,
          aiReasoning: str(args.reasoning, 800),
          status: 'draft_ready',
        });
        conv.status = 'waiting_approval';
        conv.updatedAt = now;
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: conv.id, summary: `Черновик ответа сохранён в диалоге ${conv.id} (внешняя отправка не выполнялась).` };
      },
    });

    this.register({
      name: 'sendCustomerMessage',
      category: 'communication',
      permissionLevel: 'external_message',
      requiredCapability: 'approve_actions',
      description: 'Отправить сообщение клиенту через подключённый внешний канал (если канал не подключён — честно сохраняет только локально в CRM).',
      parameters: {
        type: 'object',
        properties: {
          conversationId: { type: 'string' },
          recipient: { type: 'string' },
          subject: { type: 'string' },
          text: { type: 'string' },
        },
        required: ['conversationId', 'text'],
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const conv = ws.ai.conversations.find((c) => c.id === str(args.conversationId));
        if (!conv) throw new Error(`Диалог ${str(args.conversationId)} не найден.`);
        const channelId: ChannelId = conv.channel === 'portal' ? 'crm_webhook' : (conv.channel as ChannelId);
        const client = ws.clients.find((c) => c.id === conv.clientId);
        const bindings = await db.listChannelBindings(wsId);
        const boundExternalId = bindings.find((b) => b.channel === channelId && b.clientId === conv.clientId)?.externalId;
        const verifiedDefaultRecipient =
          channelId === 'email'
            ? client?.email || ''
            : channelId === 'telegram' || channelId === 'whatsapp'
              ? boundExternalId || (channelId === 'whatsapp' ? client?.phone?.replace(/[^\d]/g, '') || '' : '')
              : conv.clientId;
        const requestedRecipient = str(args.recipient, 200);
        // Prevent prompt-injection recipient hijacking: override must match verified client binding
        let recipient = verifiedDefaultRecipient;
        if (requestedRecipient) {
          const allowedRecipients = new Set<string>(
            [
              client?.email?.trim().toLowerCase(),
              boundExternalId?.trim(),
              channelId === 'whatsapp' ? client?.phone?.replace(/[^\d]/g, '') : undefined,
              conv.clientId,
            ].filter((v): v is string => Boolean(v)),
          );
          const normReq = channelId === 'email' ? requestedRecipient.toLowerCase() : requestedRecipient;
          if (!allowedRecipients.has(normReq)) {
            throw new Error(
              'Отклонено: получатель сообщения не совпадает с привязанным контактом клиента (защита от подмены получателя).',
            );
          }
          recipient = requestedRecipient;
        }

        const delivery = await sendExternalMessage({
          channel: channelId,
          recipient,
          subject: str(args.subject) || conv.subject,
          text: str(args.text, 3000),
        });

        await db.recordMessageDelivery({
          workspaceId: wsId,
          channel: channelId,
          conversationId: conv.id,
          recipient: recipient || 'unknown',
          status: delivery.deliveryStatus,
          externalMessageId: delivery.externalMessageId ?? null,
          error: delivery.error ?? null,
        });

        const now = new Date().toISOString();
        conv.messages.push({
          id: genId('msg'),
          direction: 'outbound_local',
          channel: conv.channel,
          authorName: delivery.delivered
            ? `Отправлено (${conv.channel.toUpperCase()})`
            : delivery.deliveryStatus === 'failed'
              ? `Ошибка доставки (${conv.channel.toUpperCase()})`
              : 'Утверждённый ответ (локально, канал не подключён)',
          text: str(args.text, 3000),
          timestamp: now,
          status: 'approved_local',
        });
        conv.status = delivery.deliveryStatus === 'failed' ? 'waiting_approval' : 'resolved';
        conv.updatedAt = now;
        await db.saveWorkspace(ws, snap.version, wsId);

        if (delivery.deliveryStatus === 'failed') {
          throw new Error(delivery.error || delivery.note);
        }

        return {
          entityId: conv.id,
          deliveredExternally: delivery.delivered,
          providerConfigured: delivery.providerConfigured,
          deliveryStatus: delivery.deliveryStatus,
          externalMessageId: delivery.externalMessageId ?? null,
          summary: delivery.note,
        };
      },
    });

    // ===== AUTOMATION TOOLS =====
    this.register({
      name: 'createAutomation',
      category: 'automation',
      permissionLevel: 'workflow',
      requiredCapability: 'manage_automations',
      description: 'Создать новое правило событийной автоматизации.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          trigger: { type: 'string' },
          actionSummary: { type: 'string' },
          permissionLevel: { type: 'string', enum: ['write', 'workflow', 'external_message', 'sensitive'] },
        },
        required: ['name', 'trigger', 'actionSummary'],
      },
      execute: async (db, args, _actor, wsId) => {
        const VALID_TRIGGERS = new Set([
          'new_message',
          'new_lead',
          'deal_status_change',
          'deal_inactivity',
          'new_order',
          'payment_received',
          'payment_overdue',
          'production_delay',
          'task_overdue',
          'customer_complaint',
          'kpi_deviation',
        ]);
        const trigger = str(args.trigger);
        if (!VALID_TRIGGERS.has(trigger)) {
          throw new Error(`Неизвестный триггер автоматизации: ${trigger}.`);
        }
        const permLevel = str(args.permissionLevel) || 'write';
        if (!['write', 'workflow', 'external_message', 'sensitive'].includes(permLevel)) {
          throw new Error(`Недопустимый уровень прав для автоматизации: ${permLevel}.`);
        }
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const rule = {
          id: genId('wf'),
          name: str(args.name, 140),
          description: str(args.description, 500) || str(args.actionSummary, 500),
          trigger: trigger as typeof ws.ai.workflowRules[number]['trigger'],
          enabled: true,
          permissionLevel: permLevel as PermissionLevel,
          actionType: 'create_task' as WorkflowActionType,
          actionSummary: str(args.actionSummary, 300),
          autoRunLowRisk: false,
          executionCount: 0,
        };
        ws.ai.workflowRules.push(rule);
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: rule.id, rule, summary: `Создано правило автоматизации «${rule.name}».` };
      },
    });

    this.register({
      name: 'enableAutomation',
      category: 'automation',
      permissionLevel: 'workflow',
      requiredCapability: 'manage_automations',
      description: 'Включить правило автоматизации.',
      parameters: { type: 'object', properties: { ruleId: { type: 'string' } }, required: ['ruleId'] },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const rule = snap.state.ai.workflowRules.find((r) => r.id === str(args.ruleId));
        if (!rule) throw new Error(`Правило ${str(args.ruleId)} не найдено.`);
        rule.enabled = true;
        await db.saveWorkspace(snap.state, snap.version, wsId);
        return { entityId: rule.id, summary: `Правило «${rule.name}» включено.` };
      },
    });

    this.register({
      name: 'disableAutomation',
      category: 'automation',
      permissionLevel: 'workflow',
      requiredCapability: 'manage_automations',
      description: 'Отключить (поставить на паузу) правило автоматизации.',
      parameters: { type: 'object', properties: { ruleId: { type: 'string' } }, required: ['ruleId'] },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const rule = snap.state.ai.workflowRules.find((r) => r.id === str(args.ruleId));
        if (!rule) throw new Error(`Правило ${str(args.ruleId)} не найдено.`);
        rule.enabled = false;
        await db.saveWorkspace(snap.state, snap.version, wsId);
        return { entityId: rule.id, summary: `Правило «${rule.name}» поставлено на паузу.` };
      },
    });

    this.register({
      name: 'getAutomationHistory',
      category: 'automation',
      permissionLevel: 'read',
      requiredCapability: 'read_data',
      description: 'Получить журнал запусков автоматизаций и шагов выполнения.',
      parameters: { type: 'object', properties: { limit: { type: 'number' } } },
      execute: async (db, args, _actor, wsId) => {
        const limit = typeof args.limit === 'number' ? args.limit : 25;
        return { runs: await db.listWorkflowRuns(wsId, limit) };
      },
    });
  }
}

export const agentToolRegistry = new AgentToolRegistry();
export { classifyTextDeterministic };
