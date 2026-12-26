import { AiInsightAlert } from '../types/ai';
import { WorkspaceState } from '../types/business';
import {
  calculateFinanceSummary,
  calculateMarketingSummary,
  calculateSalesSummary,
} from '../utils/calculations';
import { formatCompactCurrency, formatPercent, pluralRu } from '../utils/formatters';

function daysSince(isoOrDate: string, referenceMs: number): number {
  const t = new Date(isoOrDate).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.floor((referenceMs - t) / (1000 * 60 * 60 * 24));
}

function daysUntil(isoOrDate: string, referenceMs: number): number {
  const t = new Date(isoOrDate).getTime();
  if (Number.isNaN(t)) return 999;
  return Math.ceil((t - referenceMs) / (1000 * 60 * 60 * 24));
}

/**
 * Чистый детерминированный анализатор данных компании.
 * Выявляет реальные риски, узкие места и неотвеченные сообщения строго из WorkspaceState.
 */
export function detectCompanyAlerts(
  state: WorkspaceState,
  referenceDateIso?: string,
): AiInsightAlert[] {
  const refMs = referenceDateIso ? new Date(referenceDateIso).getTime() : Date.now();
  const alerts: AiInsightAlert[] = [];

  // 1. Задачи, которые просрочены или блокируют производство
  for (const task of state.tasks) {
    if (task.status === 'done') continue;
    const dueIn = daysUntil(task.dueDate, refMs);
    if (dueIn < 0 || (task.moduleId === 'production' && task.priority === 'high')) {
      const order = task.relatedOrderId
        ? state.orders.find((o) => o.id === task.relatedOrderId)
        : undefined;
      const assignee = state.employees.find((e) => e.id === task.assigneeId);
      alerts.push({
        id: `al-tsk-${task.id}`,
        severity: dueIn < 0 ? 'critical' : 'warning',
        category: task.moduleId === 'production' ? 'production' : 'tasks',
        title:
          dueIn < 0
            ? `Просрочена задача: ${task.title}`
            : `Критический блокер производства: ${task.title}`,
        detail: `${assignee ? assignee.name : 'Исполнитель не назначен'} · срок ${task.dueDate}${order ? ` · заказ ${order.number}` : ''}.`,
        recommendation:
          dueIn < 0
            ? 'Проверить статус выполнения или переназначить задачу.'
            : 'Подтвердить готовность этапа перед передачей в покраску/ОТК.',
        moduleId: 'tasks',
        entityId: task.id,
        relatedSummary: order ? `${order.number} (${formatCompactCurrency(order.totalAmount)})` : undefined,
      });
    }
  }

  // 2. Производственные задания с риском задержки (например, ответственный в отпуске или низкая готовность близко к сроку)
  for (const job of state.productionJobs) {
    if (job.stage === 'done') continue;
    const dueIn = daysUntil(job.dueDate, refMs);
    const assignee = state.employees.find((e) => e.id === job.assigneeId);
    const order = state.orders.find((o) => o.id === job.orderId);
    const client = order ? state.clients.find((c) => c.id === order.clientId) : undefined;

    if (assignee?.status === 'vacation') {
      alerts.push({
        id: `al-job-vac-${job.id}`,
        severity: 'critical',
        category: 'production',
        title: `Ответственный в отпуске: ${job.code}`,
        detail: `${assignee.name} закреплён за заданием «${job.title}» (${job.progress}%). Срок: ${job.dueDate}.`,
        recommendation: 'Назначить дублёра для завершения этапа ОТК и недопущения задержки отгрузки.',
        moduleId: 'production',
        entityId: job.id,
        relatedSummary: `${order?.number ?? '—'}${client ? ` · ${client.name}` : ''}`,
      });
    } else if (dueIn <= 10 && job.progress < 70) {
      alerts.push({
        id: `al-job-due-${job.id}`,
        severity: dueIn < 0 ? 'critical' : 'warning',
        category: 'production',
        title: `Риск срока производства: ${job.code}`,
        detail: `Готовность ${job.progress}% при сроке ${job.dueDate} (${dueIn < 0 ? `просрочка ${Math.abs(dueIn)} дн.` : `осталось ${dueIn} дн.`}).`,
        recommendation: 'Сверить обеспеченность материалами и усилить смену.',
        moduleId: 'production',
        entityId: job.id,
        relatedSummary: `${order?.number ?? '—'}${client ? ` · ${client.name}` : ''}`,
      });
    }
  }

  // 3. Неотвеченные сообщения клиентов
  for (const conv of state.ai.conversations) {
    const lastInbound = [...conv.messages].reverse().find((m) => m.direction === 'inbound');
    const hasApprovedReply = conv.messages.some((m) => m.direction === 'outbound_local');
    if (lastInbound && !hasApprovedReply && conv.status !== 'resolved') {
      const client = state.clients.find((c) => c.id === conv.clientId);
      const isDraftReady = conv.messages.some((m) => m.direction === 'outbound_draft');
      alerts.push({
        id: `al-conv-${conv.id}`,
        severity: conv.status === 'escalated' ? 'critical' : isDraftReady ? 'info' : 'warning',
        category: 'comms',
        title: isDraftReady
          ? `Черновик ждёт одобрения: ${client?.name ?? conv.subject}`
          : `Неотвеченное сообщение: ${client?.name ?? conv.subject}`,
        detail: `Канал: ${conv.channel.toUpperCase()} · «${lastInbound.text.slice(0, 90)}${lastInbound.text.length > 90 ? '…' : ''}»`,
        recommendation: isDraftReady
          ? 'Проверьте и утвердите подготовленный черновик в очереди одобрений.'
          : 'Откройте диалог в AI-центре и сформируйте контекстный ответ.',
        moduleId: 'clients',
        entityId: conv.clientId,
      });
    }
  }

  // 4. Зависшие или давно не обновлявшиеся сделки
  for (const deal of state.deals) {
    if (deal.stage === 'won' || deal.stage === 'lost') continue;
    const idleDays = daysSince(deal.updatedAt, refMs);
    if (idleDays >= 5) {
      const client = state.clients.find((c) => c.id === deal.clientId);
      const owner = state.employees.find((e) => e.id === deal.ownerId);
      alerts.push({
        id: `al-deal-${deal.id}`,
        severity: deal.amount >= 1_500_000 ? 'warning' : 'info',
        category: 'sales',
        title: `Сделка без движения (${idleDays} дн.): ${deal.title}`,
        detail: `${client?.name ?? 'Клиент'} · ${formatCompactCurrency(deal.amount)} · ${owner?.name ?? 'Без ответственного'}.`,
        recommendation: 'Запланировать повторный контакт и уточнить дату следующего шага.',
        moduleId: 'sales',
        entityId: deal.id,
      });
    }
  }

  // 5. Плановые / ожидаемые платежи по подтверждённым заказам
  for (const tx of state.transactions) {
    if (tx.status !== 'planned' || tx.type !== 'income') continue;
    const dueIn = daysUntil(tx.date, refMs);
    if (dueIn <= 7) {
      const order = tx.orderId ? state.orders.find((o) => o.id === tx.orderId) : undefined;
      alerts.push({
        id: `al-tx-${tx.id}`,
        severity: dueIn < 0 ? 'critical' : 'warning',
        category: 'finance',
        title:
          dueIn < 0
            ? `Просрочено поступление: ${formatCompactCurrency(tx.amount)}`
            : `Ожидаемый платёж до ${tx.date}: ${formatCompactCurrency(tx.amount)}`,
        detail: `${tx.description}${order ? ` · заказ ${order.number}` : ''}.`,
        recommendation: 'Проверить статус оплаты у клиента и не закупать сырьё до подтверждения аванса.',
        moduleId: 'finance',
        entityId: tx.id,
      });
    }
  }

  // 6. Общая проверка маржинальности (KPI deviation)
  const fin = calculateFinanceSummary(state);
  if (fin.netProfit < 0) {
    alerts.unshift({
      id: 'al-kpi-loss',
      severity: 'critical',
      category: 'kpi',
      title: `Отрицательная чистая прибыль: ${formatCompactCurrency(fin.netProfit)}`,
      detail: `Расходы превышают проведённую выручку (${formatCompactCurrency(fin.completedExpense)} vs ${formatCompactCurrency(fin.completedIncome)}).`,
      recommendation: 'Провести срочный разбор себестоимости и плановых списаний в модуле «Финансы».',
      moduleId: 'finance',
    });
  }

  return alerts;
}

/**
 * Компактный, строго достоверный снимок всей компании и связей для передачи на серверный Gemini API.
 */
export function buildAgentWorkspaceContext(state: WorkspaceState) {
  const fin = calculateFinanceSummary(state);
  const sales = calculateSalesSummary(state);
  const mkt = calculateMarketingSummary(state);
  const alerts = detectCompanyAlerts(state);

  return {
    company: {
      name: state.company.name,
      industry: state.company.industry,
      city: state.company.city,
      isDemoData: state.company.isDemoData,
    },
    kpiSummary: {
      netProfit: fin.netProfit,
      completedIncome: fin.completedIncome,
      completedExpense: fin.completedExpense,
      marginPercent: Number(fin.marginPercent.toFixed(1)),
      plannedIncome: fin.plannedIncome,
      activePipeline: sales.pipelineAmount,
      wonDealsAmount: sales.wonAmount,
      salesConversionPercent: Number(sales.conversionRate.toFixed(1)),
      marketingLeads: mkt.totalLeads,
      marketingConversionPercent: Number(mkt.conversionRate.toFixed(1)),
      alertsCount: alerts.length,
    },
    connectedChannels: {
      email: false,
      telegram: false,
      whatsapp: false,
      note: 'Внешние каналы не подключены — ответы сохраняются только как локальные черновики.',
    },
    modules: state.modules.map((m) => ({ id: m.id, name: m.name, isCustom: Boolean(m.isCustom) })),
    deals: state.deals.map((d) => ({
      id: d.id,
      title: d.title,
      clientId: d.clientId,
      channelId: d.channelId,
      ownerId: d.ownerId,
      amount: d.amount,
      stage: d.stage,
      probability: d.probability,
      expectedCloseDate: d.expectedCloseDate,
      updatedAt: d.updatedAt,
      notes: d.notes,
    })),
    clients: state.clients.map((c) => ({
      id: c.id,
      name: c.name,
      contactPerson: c.contactPerson,
      status: c.status,
      segment: c.segment,
      city: c.city,
      ownerId: c.ownerId,
      recentInteractions: c.interactions.slice(0, 3),
    })),
    marketingChannels: state.marketingChannels.map((m) => ({
      id: m.id,
      name: m.name,
      type: m.type,
      budget: m.budget,
      leadsCount: m.leadsCount,
      convertedCount: m.convertedCount,
      status: m.status,
    })),
    products: state.products.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      price: p.price,
      cost: p.cost,
      active: p.active,
    })),
    orders: state.orders.map((o) => ({
      id: o.id,
      number: o.number,
      clientId: o.clientId,
      dealId: o.dealId,
      totalAmount: o.totalAmount,
      status: o.status,
      dueDate: o.dueDate,
      ownerId: o.ownerId,
      notes: o.notes,
    })),
    productionJobs: state.productionJobs.map((j) => ({
      id: j.id,
      code: j.code,
      title: j.title,
      orderId: j.orderId,
      stage: j.stage,
      progress: j.progress,
      dueDate: j.dueDate,
      assigneeId: j.assigneeId,
      notes: j.notes,
    })),
    transactions: state.transactions.map((t) => ({
      id: t.id,
      date: t.date,
      type: t.type,
      category: t.category,
      description: t.description,
      amount: t.amount,
      status: t.status,
      orderId: t.orderId,
      clientId: t.clientId,
    })),
    employees: state.employees.map((e) => ({
      id: e.id,
      name: e.name,
      role: e.role,
      department: e.department,
      status: e.status,
    })),
    tasks: state.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      moduleId: t.moduleId,
      assigneeId: t.assigneeId,
      status: t.status,
      priority: t.priority,
      dueDate: t.dueDate,
      relatedOrderId: t.relatedOrderId,
    })),
    documents: state.documents.map((d) => ({
      id: d.id,
      number: d.number,
      title: d.title,
      category: d.category,
      status: d.status,
      clientId: d.clientId,
      orderId: d.orderId,
      summary: d.summary,
    })),
    conversations: state.ai.conversations.map((c) => ({
      id: c.id,
      clientId: c.clientId,
      channel: c.channel,
      subject: c.subject,
      status: c.status,
      messages: c.messages.slice(-4),
    })),
    pendingApprovals: state.ai.approvals
      .filter((a) => a.status === 'pending')
      .map((a) => ({ id: a.id, title: a.title, permissionLevel: a.permissionLevel, trigger: a.trigger })),
    detectedAlerts: alerts.map((a) => ({
      severity: a.severity,
      title: a.title,
      detail: a.detail,
      moduleId: a.moduleId,
      entityId: a.entityId,
    })),
    summaryLine: `${pluralRu(state.deals.length, 'сделка', 'сделки', 'сделок')}, ${pluralRu(state.orders.length, 'заказ', 'заказа', 'заказов')}, рентабельность ${formatPercent(fin.marginPercent)}`,
  };
}
