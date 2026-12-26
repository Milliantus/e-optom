import {
  AuditEntry,
  DealStage,
  ModuleEdgeDefinition,
  ModuleId,
  ModuleKpiSummary,
  OrderLineItem,
  ProductionStage,
  RelationLink,
  WorkspaceState,
} from '../types/business';
import { formatCompactCurrency, formatNumber, formatPercent, pluralRu } from './formatters';
import { DEAL_STAGE_LABELS, ORDER_STATUS_LABELS, PRODUCTION_STAGE_LABELS } from './moduleMeta';

export interface FinanceSummary {
  completedIncome: number;
  completedExpense: number;
  netProfit: number;
  marginPercent: number;
  plannedIncome: number;
  plannedExpense: number;
}

export function calculateFinanceSummary(state: WorkspaceState): FinanceSummary {
  let completedIncome = 0;
  let completedExpense = 0;
  let plannedIncome = 0;
  let plannedExpense = 0;

  for (const tx of state.transactions) {
    if (tx.status === 'completed') {
      if (tx.type === 'income') completedIncome += tx.amount;
      else completedExpense += tx.amount;
    } else {
      if (tx.type === 'income') plannedIncome += tx.amount;
      else plannedExpense += tx.amount;
    }
  }

  const netProfit = completedIncome - completedExpense;
  const marginPercent = completedIncome > 0 ? (netProfit / completedIncome) * 100 : 0;

  return {
    completedIncome,
    completedExpense,
    netProfit,
    marginPercent,
    plannedIncome,
    plannedExpense,
  };
}

export interface SalesSummary {
  pipelineAmount: number;
  weightedForecast: number;
  wonAmount: number;
  activeDealsCount: number;
  wonDealsCount: number;
  conversionRate: number;
}

export function calculateSalesSummary(state: WorkspaceState): SalesSummary {
  let pipelineAmount = 0;
  let weightedForecast = 0;
  let wonAmount = 0;
  let activeDealsCount = 0;
  let wonDealsCount = 0;
  let closedCount = 0;

  for (const deal of state.deals) {
    if (deal.stage === 'won') {
      wonAmount += deal.amount;
      wonDealsCount += 1;
      closedCount += 1;
    } else if (deal.stage === 'lost') {
      closedCount += 1;
    } else {
      pipelineAmount += deal.amount;
      weightedForecast += deal.amount * (deal.probability / 100);
      activeDealsCount += 1;
    }
  }

  const denominator = state.deals.length > 0 ? state.deals.length : 1;
  const conversionRate = state.deals.length > 0 ? (wonDealsCount / denominator) * 100 : 0;

  return {
    pipelineAmount,
    weightedForecast,
    wonAmount,
    activeDealsCount,
    wonDealsCount,
    conversionRate: closedCount > 0 || state.deals.length > 0 ? conversionRate : 0,
  };
}

export interface MarketingSummary {
  totalBudget: number;
  totalLeads: number;
  totalConverted: number;
  conversionRate: number;
  costPerLead: number;
  activeChannels: number;
}

export function calculateMarketingSummary(state: WorkspaceState): MarketingSummary {
  let totalBudget = 0;
  let totalLeads = 0;
  let totalConverted = 0;
  let activeChannels = 0;

  for (const ch of state.marketingChannels) {
    totalBudget += ch.budget;
    totalLeads += ch.leadsCount;
    totalConverted += ch.convertedCount;
    if (ch.status === 'active') activeChannels += 1;
  }

  return {
    totalBudget,
    totalLeads,
    totalConverted,
    conversionRate: totalLeads > 0 ? (totalConverted / totalLeads) * 100 : 0,
    costPerLead: totalLeads > 0 ? totalBudget / totalLeads : 0,
    activeChannels,
  };
}

export function calculateOrderTotal(items: OrderLineItem[]): number {
  return items.reduce((sum, item) => sum + Math.max(0, item.quantity) * Math.max(0, item.unitPrice), 0);
}

export function calculateMonthlyFinance(
  state: WorkspaceState,
): Array<{ month: string; income: number; expense: number; profit: number }> {
  const buckets = new Map<string, { income: number; expense: number }>();

  for (const tx of state.transactions) {
    if (tx.status !== 'completed') continue;
    const month = tx.date.slice(0, 7);
    if (!month) continue;
    const current = buckets.get(month) ?? { income: 0, expense: 0 };
    if (tx.type === 'income') current.income += tx.amount;
    else current.expense += tx.amount;
    buckets.set(month, current);
  }

  return Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, val]) => ({
      month,
      income: val.income,
      expense: val.expense,
      profit: val.income - val.expense,
    }));
}

export function calculateSalesFunnel(
  state: WorkspaceState,
): Array<{ stage: DealStage; label: string; count: number; amount: number }> {
  const orderedStages: DealStage[] = ['lead', 'qualification', 'proposal', 'negotiation', 'won'];
  return orderedStages.map((stage) => {
    const matches = state.deals.filter((d) => d.stage === stage);
    return {
      stage,
      label: DEAL_STAGE_LABELS[stage],
      count: matches.length,
      amount: matches.reduce((sum, d) => sum + d.amount, 0),
    };
  });
}

export function calculateProductionBreakdown(
  state: WorkspaceState,
): Array<{ stage: ProductionStage; label: string; count: number; avgProgress: number }> {
  const stages: ProductionStage[] = ['queue', 'materials', 'assembly', 'qc', 'done'];
  return stages.map((stage) => {
    const matches = state.productionJobs.filter((j) => j.stage === stage);
    const avgProgress =
      matches.length > 0
        ? Math.round(matches.reduce((sum, j) => sum + j.progress, 0) / matches.length)
        : 0;
    return {
      stage,
      label: PRODUCTION_STAGE_LABELS[stage],
      count: matches.length,
      avgProgress,
    };
  });
}

export function getModuleKpi(state: WorkspaceState, moduleId: ModuleId): ModuleKpiSummary {
  switch (moduleId) {
    case 'company': {
      const fin = calculateFinanceSummary(state);
      const activeModules = state.modules.filter((m) => m.id !== 'company').length;
      return {
        primaryLabel: 'Чистая прибыль',
        primaryValue: formatCompactCurrency(fin.netProfit),
        secondaryLabel: 'Рентабельность',
        secondaryValue: formatPercent(fin.marginPercent),
        activeCount: activeModules,
        totalCount: activeModules,
        status: fin.netProfit >= 0 ? 'active' : 'risk',
        statusLabel: fin.netProfit >= 0 ? 'Устойчиво' : 'Убыток',
      };
    }
    case 'sales': {
      const sales = calculateSalesSummary(state);
      return {
        primaryLabel: 'Воронка',
        primaryValue: formatCompactCurrency(sales.pipelineAmount),
        secondaryLabel: 'Конверсия сделок',
        secondaryValue: formatPercent(sales.conversionRate),
        activeCount: sales.activeDealsCount,
        totalCount: state.deals.length,
        status: sales.activeDealsCount > 0 ? 'active' : 'attention',
        statusLabel: sales.activeDealsCount > 0 ? 'В работе' : 'Нет активных',
      };
    }
    case 'clients': {
      const active = state.clients.filter((c) => c.status === 'active').length;
      const prospects = state.clients.filter((c) => c.status === 'prospect').length;
      return {
        primaryLabel: 'Активные клиенты',
        primaryValue: `${formatNumber(active)}`,
        secondaryLabel: 'Потенциальные',
        secondaryValue: `${formatNumber(prospects)}`,
        activeCount: active,
        totalCount: state.clients.length,
        status: active > 0 ? 'active' : 'attention',
        statusLabel: active > 0 ? 'Активен' : 'Требует внимания',
      };
    }
    case 'marketing': {
      const mkt = calculateMarketingSummary(state);
      return {
        primaryLabel: 'Лиды за период',
        primaryValue: formatNumber(mkt.totalLeads),
        secondaryLabel: 'Конверсия',
        secondaryValue: formatPercent(mkt.conversionRate),
        activeCount: mkt.activeChannels,
        totalCount: state.marketingChannels.length,
        status: mkt.activeChannels > 0 ? 'active' : 'attention',
        statusLabel: mkt.activeChannels > 0 ? 'Активен' : 'На паузе',
      };
    }
    case 'products': {
      const active = state.products.filter((p) => p.active);
      const avgMargin =
        active.length > 0
          ? active.reduce((sum, p) => sum + (p.price > 0 ? ((p.price - p.cost) / p.price) * 100 : 0), 0) /
            active.length
          : 0;
      return {
        primaryLabel: 'Позиций в продаже',
        primaryValue: formatNumber(active.length),
        secondaryLabel: 'Ср. маржа',
        secondaryValue: formatPercent(avgMargin),
        activeCount: active.length,
        totalCount: state.products.length,
        status: active.length > 0 ? 'active' : 'attention',
        statusLabel: active.length > 0 ? 'Актуально' : 'Каталог пуст',
      };
    }
    case 'orders': {
      const activeOrders = state.orders.filter(
        (o) => o.status !== 'shipped' && o.status !== 'cancelled',
      );
      const totalSum = state.orders
        .filter((o) => o.status !== 'cancelled')
        .reduce((sum, o) => sum + o.totalAmount, 0);
      return {
        primaryLabel: 'Объём заказов',
        primaryValue: formatCompactCurrency(totalSum),
        secondaryLabel: 'В исполнении',
        secondaryValue: formatNumber(activeOrders.length),
        activeCount: activeOrders.length,
        totalCount: state.orders.length,
        status: activeOrders.length > 0 ? 'active' : 'attention',
        statusLabel: activeOrders.length > 0 ? 'В потоке' : 'Нет открытых',
      };
    }
    case 'production': {
      const activeJobs = state.productionJobs.filter((j) => j.stage !== 'done');
      const avgProgress =
        activeJobs.length > 0
          ? Math.round(activeJobs.reduce((sum, j) => sum + j.progress, 0) / activeJobs.length)
          : 100;
      const status = activeJobs.some((j) => j.stage === 'qc') ? 'attention' : 'active';
      return {
        primaryLabel: 'В цехе сейчас',
        primaryValue: `${formatNumber(activeJobs.length)} зад.`,
        secondaryLabel: 'Ср. готовность',
        secondaryValue: `${avgProgress}%`,
        activeCount: activeJobs.length,
        totalCount: state.productionJobs.length,
        status,
        statusLabel: status === 'attention' ? 'На проверке ОТК' : 'По графику',
      };
    }
    case 'finance': {
      const fin = calculateFinanceSummary(state);
      return {
        primaryLabel: 'Чистая прибыль',
        primaryValue: formatCompactCurrency(fin.netProfit),
        secondaryLabel: 'Выручка',
        secondaryValue: formatCompactCurrency(fin.completedIncome),
        activeCount: state.transactions.filter((t) => t.status === 'planned').length,
        totalCount: state.transactions.length,
        status: fin.netProfit >= 0 ? 'active' : 'risk',
        statusLabel: fin.netProfit >= 0 ? 'В плюсе' : 'Кассовый риск',
      };
    }
    case 'employees': {
      const active = state.employees.filter((e) => e.status === 'active').length;
      const openTasks = state.tasks.filter((t) => t.status !== 'done').length;
      return {
        primaryLabel: 'В штате',
        primaryValue: formatNumber(active),
        secondaryLabel: 'Открытых задач',
        secondaryValue: formatNumber(openTasks),
        activeCount: active,
        totalCount: state.employees.length,
        status: 'active',
        statusLabel: 'Укомплектовано',
      };
    }
    case 'tasks': {
      const open = state.tasks.filter((t) => t.status !== 'done');
      const high = open.filter((t) => t.priority === 'high').length;
      return {
        primaryLabel: 'Открытых задач',
        primaryValue: formatNumber(open.length),
        secondaryLabel: 'Высокий приоритет',
        secondaryValue: formatNumber(high),
        activeCount: open.length,
        totalCount: state.tasks.length,
        status: high >= 3 ? 'risk' : high > 0 ? 'attention' : 'active',
        statusLabel: high >= 3 ? 'Перегрузка' : high > 0 ? 'В фокусе' : 'По плану',
      };
    }
    case 'documents': {
      const pending = state.documents.filter((d) => d.status === 'review' || d.status === 'draft').length;
      const signed = state.documents.filter((d) => d.status === 'signed').length;
      return {
        primaryLabel: 'Подписано',
        primaryValue: formatNumber(signed),
        secondaryLabel: 'На согласовании',
        secondaryValue: formatNumber(pending),
        activeCount: pending,
        totalCount: state.documents.length,
        status: pending > 0 ? 'attention' : 'active',
        statusLabel: pending > 0 ? 'Есть черновики' : 'Актуально',
      };
    }
    case 'analytics': {
      const fin = calculateFinanceSummary(state);
      const totalRecords =
        state.deals.length +
        state.clients.length +
        state.orders.length +
        state.productionJobs.length +
        state.transactions.length +
        state.tasks.length;
      return {
        primaryLabel: 'Рентабельность',
        primaryValue: formatPercent(fin.marginPercent),
        secondaryLabel: 'Записей в базе',
        secondaryValue: formatNumber(totalRecords),
        activeCount: state.edges.filter((e) => e.kind !== 'hub').length,
        totalCount: totalRecords,
        status: 'active',
        statusLabel: 'Синхронно',
      };
    }
    default: {
      const items = state.customItems.filter((item) => item.moduleId === moduleId);
      const active = items.filter((i) => i.status === 'active' || i.status === 'in_progress');
      const totalValue = items.reduce((sum, i) => sum + i.value, 0);
      return {
        primaryLabel: 'Сумма объектов',
        primaryValue: formatCompactCurrency(totalValue),
        secondaryLabel: 'Активных',
        secondaryValue: formatNumber(active.length),
        activeCount: active.length,
        totalCount: items.length,
        status: items.length > 0 ? 'active' : 'attention',
        statusLabel: items.length > 0 ? 'Активен' : 'Пустой модуль',
      };
    }
  }
}

export function getEdgeFlowSummary(state: WorkspaceState, edge: ModuleEdgeDefinition): {
  count: number;
  metric: string;
} {
  if (edge.kind === 'hub') {
    const toKpi = getModuleKpi(state, edge.to);
    return {
      count: toKpi.totalCount,
      metric: `${toKpi.primaryLabel}: ${toKpi.primaryValue} · ${pluralRu(toKpi.totalCount, 'запись', 'записи', 'записей')}`,
    };
  }
  const key = `${edge.from}->${edge.to}`;
  switch (key) {
    case 'marketing->sales': {
      const linked = state.deals.filter((d) => Boolean(d.channelId)).length;
      return { count: linked, metric: `${pluralRu(linked, 'сделка', 'сделки', 'сделок')} с каналом` };
    }
    case 'sales->clients': {
      const linked = state.deals.filter((d) => Boolean(d.clientId)).length;
      return { count: linked, metric: `${pluralRu(linked, 'привязка', 'привязки', 'привязок')} к клиентам` };
    }
    case 'clients->orders': {
      const active = state.orders.filter((o) => o.status !== 'cancelled').length;
      return { count: active, metric: pluralRu(active, 'заказ', 'заказа', 'заказов') };
    }
    case 'products->orders': {
      const lineItems = state.orders.reduce((sum, o) => sum + o.items.length, 0);
      return { count: lineItems, metric: `${pluralRu(lineItems, 'позиция', 'позиции', 'позиций')} в заказах` };
    }
    case 'orders->production': {
      const jobs = state.productionJobs.length;
      return { count: jobs, metric: pluralRu(jobs, 'задание', 'задания', 'заданий') };
    }
    case 'production->finance': {
      const costEntries = state.transactions.filter((t) => t.type === 'expense' && t.orderId).length;
      return { count: costEntries, metric: `${pluralRu(costEntries, 'расходная операция', 'расходные операции', 'расходных операций')}` };
    }
    case 'orders->finance': {
      const paid = state.transactions.filter((t) => t.type === 'income' && t.orderId);
      const sum = paid.reduce((acc, t) => acc + t.amount, 0);
      return { count: paid.length, metric: `${pluralRu(paid.length, 'платёж', 'платежа', 'платежей')} · ${formatCompactCurrency(sum)}` };
    }
    case 'clients->documents': {
      const docs = state.documents.filter((d) => Boolean(d.clientId)).length;
      return { count: docs, metric: `${pluralRu(docs, 'документ', 'документа', 'документов')} клиентов` };
    }
    case 'orders->documents': {
      const docs = state.documents.filter((d) => Boolean(d.orderId)).length;
      return { count: docs, metric: `${pluralRu(docs, 'документ', 'документа', 'документов')} по заказам` };
    }
    case 'employees->tasks': {
      const assigned = state.tasks.filter((t) => Boolean(t.assigneeId)).length;
      return { count: assigned, metric: pluralRu(assigned, 'назначенная задача', 'назначенные задачи', 'назначенных задач') };
    }
    case 'tasks->production': {
      const prodTasks = state.tasks.filter((t) => t.moduleId === 'production').length;
      return { count: prodTasks, metric: `${pluralRu(prodTasks, 'задача', 'задачи', 'задач')} цеха` };
    }
    case 'finance->analytics': {
      return { count: state.transactions.length, metric: `${pluralRu(state.transactions.length, 'операция', 'операции', 'операций')} в P&L` };
    }
    case 'sales->analytics': {
      return { count: state.deals.length, metric: `${pluralRu(state.deals.length, 'сделка', 'сделки', 'сделок')} в воронке` };
    }
    default: {
      const toKpi = getModuleKpi(state, edge.to);
      return {
        count: toKpi.totalCount,
        metric: `${toKpi.primaryValue} · ${pluralRu(toKpi.totalCount, 'запись', 'записи', 'записей')}`,
      };
    }
  }
}

export function getEntityRelations(
  state: WorkspaceState,
  moduleId: ModuleId,
  entityId: string,
): RelationLink[] {
  const links: RelationLink[] = [];

  if (moduleId === 'sales') {
    const deal = state.deals.find((d) => d.id === entityId);
    if (!deal) return links;
    const client = state.clients.find((c) => c.id === deal.clientId);
    if (client) {
      links.push({
        targetModuleId: 'clients',
        targetEntityId: client.id,
        targetTitle: client.name,
        relationLabel: 'Клиент',
        meta: client.city,
      });
    }
    const channel = state.marketingChannels.find((m) => m.id === deal.channelId);
    if (channel) {
      links.push({
        targetModuleId: 'marketing',
        targetEntityId: channel.id,
        targetTitle: channel.name,
        relationLabel: 'Источник лида',
        meta: channel.type,
      });
    }
    const owner = state.employees.find((e) => e.id === deal.ownerId);
    if (owner) {
      links.push({
        targetModuleId: 'employees',
        targetEntityId: owner.id,
        targetTitle: owner.name,
        relationLabel: 'Ответственный',
        meta: owner.role,
      });
    }
    state.orders
      .filter((o) => o.dealId === deal.id)
      .forEach((order) => {
        links.push({
          targetModuleId: 'orders',
          targetEntityId: order.id,
          targetTitle: order.number,
          relationLabel: 'Заказ',
          meta: `${ORDER_STATUS_LABELS[order.status]} · ${formatCompactCurrency(order.totalAmount)}`,
        });
      });
  } else if (moduleId === 'clients') {
    state.deals
      .filter((d) => d.clientId === entityId)
      .forEach((deal) => {
        links.push({
          targetModuleId: 'sales',
          targetEntityId: deal.id,
          targetTitle: deal.title,
          relationLabel: 'Сделка',
          meta: `${DEAL_STAGE_LABELS[deal.stage]} · ${formatCompactCurrency(deal.amount)}`,
        });
      });
    state.orders
      .filter((o) => o.clientId === entityId)
      .forEach((order) => {
        links.push({
          targetModuleId: 'orders',
          targetEntityId: order.id,
          targetTitle: order.number,
          relationLabel: 'Заказ',
          meta: `${ORDER_STATUS_LABELS[order.status]} · ${formatCompactCurrency(order.totalAmount)}`,
        });
      });
    state.documents
      .filter((doc) => doc.clientId === entityId)
      .forEach((doc) => {
        links.push({
          targetModuleId: 'documents',
          targetEntityId: doc.id,
          targetTitle: `${doc.number} · ${doc.title}`,
          relationLabel: 'Документ',
        });
      });
    state.transactions
      .filter((t) => t.clientId === entityId)
      .forEach((tx) => {
        links.push({
          targetModuleId: 'finance',
          targetEntityId: tx.id,
          targetTitle: tx.description,
          relationLabel: tx.type === 'income' ? 'Оплата' : 'Расход',
          meta: formatCompactCurrency(tx.amount),
        });
      });
  } else if (moduleId === 'marketing') {
    state.deals
      .filter((d) => d.channelId === entityId)
      .forEach((deal) => {
        links.push({
          targetModuleId: 'sales',
          targetEntityId: deal.id,
          targetTitle: deal.title,
          relationLabel: 'Привлечённая сделка',
          meta: formatCompactCurrency(deal.amount),
        });
      });
  } else if (moduleId === 'products') {
    state.orders
      .filter((o) => o.items.some((item) => item.productId === entityId))
      .forEach((order) => {
        links.push({
          targetModuleId: 'orders',
          targetEntityId: order.id,
          targetTitle: order.number,
          relationLabel: 'В заказе',
          meta: formatCompactCurrency(order.totalAmount),
        });
      });
  } else if (moduleId === 'orders') {
    const order = state.orders.find((o) => o.id === entityId);
    if (!order) return links;
    const client = state.clients.find((c) => c.id === order.clientId);
    if (client) {
      links.push({
        targetModuleId: 'clients',
        targetEntityId: client.id,
        targetTitle: client.name,
        relationLabel: 'Клиент',
      });
    }
    if (order.dealId) {
      const deal = state.deals.find((d) => d.id === order.dealId);
      if (deal) {
        links.push({
          targetModuleId: 'sales',
          targetEntityId: deal.id,
          targetTitle: deal.title,
          relationLabel: 'Основание (сделка)',
        });
      }
    }
    order.items.forEach((item) => {
      const product = state.products.find((p) => p.id === item.productId);
      if (product) {
        links.push({
          targetModuleId: 'products',
          targetEntityId: product.id,
          targetTitle: product.name,
          relationLabel: 'Позиция заказа',
          meta: `${item.quantity} ${product.unit}`,
        });
      }
    });
    state.productionJobs
      .filter((j) => j.orderId === order.id)
      .forEach((job) => {
        links.push({
          targetModuleId: 'production',
          targetEntityId: job.id,
          targetTitle: `${job.code} · ${job.title}`,
          relationLabel: 'Производство',
          meta: `${PRODUCTION_STAGE_LABELS[job.stage]} (${job.progress}%)`,
        });
      });
    state.transactions
      .filter((t) => t.orderId === order.id)
      .forEach((tx) => {
        links.push({
          targetModuleId: 'finance',
          targetEntityId: tx.id,
          targetTitle: tx.description,
          relationLabel: tx.type === 'income' ? 'Поступление' : 'Затраты',
          meta: formatCompactCurrency(tx.amount),
        });
      });
    state.documents
      .filter((d) => d.orderId === order.id)
      .forEach((doc) => {
        links.push({
          targetModuleId: 'documents',
          targetEntityId: doc.id,
          targetTitle: `${doc.number} · ${doc.title}`,
          relationLabel: 'Документ',
        });
      });
    state.tasks
      .filter((t) => t.relatedOrderId === order.id)
      .forEach((task) => {
        links.push({
          targetModuleId: 'tasks',
          targetEntityId: task.id,
          targetTitle: task.title,
          relationLabel: 'Задача',
        });
      });
  } else if (moduleId === 'production') {
    const job = state.productionJobs.find((j) => j.id === entityId);
    if (!job) return links;
    const order = state.orders.find((o) => o.id === job.orderId);
    if (order) {
      links.push({
        targetModuleId: 'orders',
        targetEntityId: order.id,
        targetTitle: order.number,
        relationLabel: 'Заказ',
        meta: formatCompactCurrency(order.totalAmount),
      });
    }
    const assignee = state.employees.find((e) => e.id === job.assigneeId);
    if (assignee) {
      links.push({
        targetModuleId: 'employees',
        targetEntityId: assignee.id,
        targetTitle: assignee.name,
        relationLabel: 'Ответственный',
        meta: assignee.role,
      });
    }
  } else if (moduleId === 'finance') {
    const tx = state.transactions.find((t) => t.id === entityId);
    if (!tx) return links;
    if (tx.orderId) {
      const order = state.orders.find((o) => o.id === tx.orderId);
      if (order) {
        links.push({
          targetModuleId: 'orders',
          targetEntityId: order.id,
          targetTitle: order.number,
          relationLabel: 'Заказ',
        });
      }
    }
    if (tx.clientId) {
      const client = state.clients.find((c) => c.id === tx.clientId);
      if (client) {
        links.push({
          targetModuleId: 'clients',
          targetEntityId: client.id,
          targetTitle: client.name,
          relationLabel: 'Контрагент',
        });
      }
    }
  } else if (moduleId === 'employees') {
    state.tasks
      .filter((t) => t.assigneeId === entityId)
      .forEach((task) => {
        links.push({
          targetModuleId: 'tasks',
          targetEntityId: task.id,
          targetTitle: task.title,
          relationLabel: 'Задача',
        });
      });
    state.deals
      .filter((d) => d.ownerId === entityId)
      .forEach((deal) => {
        links.push({
          targetModuleId: 'sales',
          targetEntityId: deal.id,
          targetTitle: deal.title,
          relationLabel: 'Сделка',
          meta: formatCompactCurrency(deal.amount),
        });
      });
    state.productionJobs
      .filter((j) => j.assigneeId === entityId)
      .forEach((job) => {
        links.push({
          targetModuleId: 'production',
          targetEntityId: job.id,
          targetTitle: `${job.code} · ${job.title}`,
          relationLabel: 'Производство',
        });
      });
  } else if (moduleId === 'tasks') {
    const task = state.tasks.find((t) => t.id === entityId);
    if (!task) return links;
    const assignee = state.employees.find((e) => e.id === task.assigneeId);
    if (assignee) {
      links.push({
        targetModuleId: 'employees',
        targetEntityId: assignee.id,
        targetTitle: assignee.name,
        relationLabel: 'Исполнитель',
      });
    }
    if (task.relatedOrderId) {
      const order = state.orders.find((o) => o.id === task.relatedOrderId);
      if (order) {
        links.push({
          targetModuleId: 'orders',
          targetEntityId: order.id,
          targetTitle: order.number,
          relationLabel: 'Связанный заказ',
        });
      }
    }
    if (task.relatedClientId) {
      const client = state.clients.find((c) => c.id === task.relatedClientId);
      if (client) {
        links.push({
          targetModuleId: 'clients',
          targetEntityId: client.id,
          targetTitle: client.name,
          relationLabel: 'Связанный клиент',
        });
      }
    }
  } else if (moduleId === 'documents') {
    const doc = state.documents.find((d) => d.id === entityId);
    if (!doc) return links;
    if (doc.clientId) {
      const client = state.clients.find((c) => c.id === doc.clientId);
      if (client) {
        links.push({
          targetModuleId: 'clients',
          targetEntityId: client.id,
          targetTitle: client.name,
          relationLabel: 'Клиент',
        });
      }
    }
    if (doc.orderId) {
      const order = state.orders.find((o) => o.id === doc.orderId);
      if (order) {
        links.push({
          targetModuleId: 'orders',
          targetEntityId: order.id,
          targetTitle: order.number,
          relationLabel: 'Заказ',
        });
      }
    }
  } else {
    const item = state.customItems.find((i) => i.id === entityId);
    if (!item) return links;
    if (item.relatedClientId) {
      const client = state.clients.find((c) => c.id === item.relatedClientId);
      if (client) {
        links.push({
          targetModuleId: 'clients',
          targetEntityId: client.id,
          targetTitle: client.name,
          relationLabel: 'Клиент',
        });
      }
    }
    if (item.relatedOrderId) {
      const order = state.orders.find((o) => o.id === item.relatedOrderId);
      if (order) {
        links.push({
          targetModuleId: 'orders',
          targetEntityId: order.id,
          targetTitle: order.number,
          relationLabel: 'Заказ',
        });
      }
    }
  }

  return links;
}

export function appendAudit(
  state: WorkspaceState,
  entry: Omit<AuditEntry, 'id' | 'timestamp'>,
): AuditEntry[] {
  const newEntry: AuditEntry = {
    id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  return [newEntry, ...state.auditLog].slice(0, 120);
}
