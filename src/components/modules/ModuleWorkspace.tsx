import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { ModuleId, WorkspaceState } from '../../types/business';
import {
  calculateFinanceSummary,
  calculateMarketingSummary,
  calculateSalesSummary,
  getEntityRelations,
  getModuleKpi,
} from '../../utils/calculations';
import {
  formatCompactCurrency,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  pluralRu,
} from '../../utils/formatters';
import {
  CHANNEL_STATUS_LABELS,
  CLIENT_STATUS_LABELS,
  CUSTOM_STATUS_LABELS,
  DEAL_STAGE_LABELS,
  DOC_CATEGORY_LABELS,
  DOC_STATUS_LABELS,
  EMPLOYEE_STATUS_LABELS,
  getModuleIcon,
  ORDER_STATUS_LABELS,
  PRODUCTION_STAGE_LABELS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
} from '../../utils/moduleMeta';

interface ModuleWorkspaceProps {
  state: WorkspaceState;
  activeModuleId: ModuleId;
  onSelectModule: (id: ModuleId) => void;
  onBackToMap: () => void;
  onCreate: (moduleId: ModuleId) => void;
  onEdit: (moduleId: ModuleId, entityId: string) => void;
  onInspect: (moduleId: ModuleId, entityId: string) => void;
  onRequestDelete: (moduleId: ModuleId, entityId: string, title: string) => void;
  onOpenAddModule: () => void;
  onOpenAnalytics: () => void;
}

interface TableRowModel {
  id: string;
  title: string;
  filterKey: string;
  searchText: string;
  cells: Array<{ text: string; secondary?: string; align?: 'left' | 'right'; mono?: boolean; tone?: string }>;
}

const FILTER_OPTIONS: Record<string, Array<{ value: string; label: string }>> = {
  sales: [
    { value: 'all', label: 'Все' },
    { value: 'lead', label: 'Лиды' },
    { value: 'proposal', label: 'КП' },
    { value: 'negotiation', label: 'Переговоры' },
    { value: 'won', label: 'Выиграны' },
  ],
  clients: [
    { value: 'all', label: 'Все' },
    { value: 'active', label: 'Активные' },
    { value: 'prospect', label: 'Потенциальные' },
    { value: 'paused', label: 'На паузе' },
  ],
  marketing: [
    { value: 'all', label: 'Все' },
    { value: 'active', label: 'Активные' },
    { value: 'testing', label: 'Тест' },
    { value: 'paused', label: 'Пауза' },
  ],
  products: [
    { value: 'all', label: 'Все' },
    { value: 'active', label: 'В продаже' },
    { value: 'inactive', label: 'Архив' },
  ],
  orders: [
    { value: 'all', label: 'Все' },
    { value: 'confirmed', label: 'Подтверждён' },
    { value: 'in_production', label: 'В цехе' },
    { value: 'ready', label: 'Готов' },
    { value: 'shipped', label: 'Отгружен' },
  ],
  production: [
    { value: 'all', label: 'Все' },
    { value: 'materials', label: 'Материалы' },
    { value: 'assembly', label: 'Сборка' },
    { value: 'qc', label: 'ОТК' },
    { value: 'done', label: 'Выпущено' },
  ],
  finance: [
    { value: 'all', label: 'Все' },
    { value: 'income', label: 'Доходы' },
    { value: 'expense', label: 'Расходы' },
    { value: 'planned', label: 'План' },
  ],
  employees: [
    { value: 'all', label: 'Все' },
    { value: 'active', label: 'В штате' },
    { value: 'vacation', label: 'В отпуске' },
  ],
  tasks: [
    { value: 'all', label: 'Все' },
    { value: 'todo', label: 'К выполнению' },
    { value: 'in_progress', label: 'В работе' },
    { value: 'review', label: 'Проверка' },
    { value: 'done', label: 'Готово' },
  ],
  documents: [
    { value: 'all', label: 'Все' },
    { value: 'signed', label: 'Подписаны' },
    { value: 'review', label: 'Согласование' },
    { value: 'draft', label: 'Черновики' },
  ],
  custom: [
    { value: 'all', label: 'Все' },
    { value: 'active', label: 'Активно' },
    { value: 'in_progress', label: 'В работе' },
    { value: 'done', label: 'Завершено' },
  ],
};

const CREATE_LABELS: Record<string, string> = {
  sales: 'Добавить сделку',
  clients: 'Добавить клиента',
  marketing: 'Добавить канал',
  products: 'Добавить позицию',
  orders: 'Новый заказ',
  production: 'Новое задание',
  finance: 'Новая операция',
  employees: 'Добавить сотрудника',
  tasks: 'Новая задача',
  documents: 'Новый документ',
};

export function ModuleWorkspace({
  state,
  activeModuleId,
  onSelectModule,
  onBackToMap,
  onCreate,
  onEdit,
  onInspect,
  onRequestDelete,
  onOpenAddModule,
  onOpenAnalytics,
}: ModuleWorkspaceProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterValue, setFilterValue] = useState('all');
  const [viewTab, setViewTab] = useState<'records' | 'history'>('records');

  const moduleDef = state.modules.find((m) => m.id === activeModuleId) ?? state.modules[1];
  const Icon = getModuleIcon(moduleDef.icon);

  const empName = (id?: string) => state.employees.find((e) => e.id === id)?.name ?? '—';
  const cliName = (id?: string) => state.clients.find((c) => c.id === id)?.name ?? '—';
  const ordNum = (id?: string) => state.orders.find((o) => o.id === id)?.number ?? '—';

  const kpiCards = useMemo(() => {
    const base = getModuleKpi(state, moduleDef.id);
    if (moduleDef.id === 'sales') {
      const s = calculateSalesSummary(state);
      return [
        { label: 'Активная воронка', value: formatCompactCurrency(s.pipelineAmount), sub: `${s.activeDealsCount} в работе` },
        { label: 'Взвешенный прогноз', value: formatCompactCurrency(s.weightedForecast), sub: 'по вероятности' },
        { label: 'Выиграно', value: formatCompactCurrency(s.wonAmount), sub: pluralRu(s.wonDealsCount, 'сделка', 'сделки', 'сделок') },
        { label: 'Конверсия сделок', value: formatPercent(s.conversionRate), sub: `всего ${state.deals.length}` },
      ];
    }
    if (moduleDef.id === 'finance') {
      const f = calculateFinanceSummary(state);
      return [
        { label: 'Доходы (факт)', value: formatCompactCurrency(f.completedIncome), sub: `план ${formatCompactCurrency(f.plannedIncome)}` },
        { label: 'Расходы (факт)', value: formatCompactCurrency(f.completedExpense), sub: `план ${formatCompactCurrency(f.plannedExpense)}` },
        { label: 'Чистая прибыль', value: formatCompactCurrency(f.netProfit), sub: f.netProfit >= 0 ? 'положительный результат' : 'дефицит' },
        { label: 'Рентабельность', value: formatPercent(f.marginPercent), sub: pluralRu(state.transactions.length, 'операция', 'операции', 'операций') },
      ];
    }
    if (moduleDef.id === 'marketing') {
      const m = calculateMarketingSummary(state);
      return [
        { label: 'Бюджет каналов', value: formatCompactCurrency(m.totalBudget), sub: `${m.activeChannels} активных` },
        { label: 'Заявки (лиды)', value: formatNumber(m.totalLeads), sub: `${m.totalConverted} в сделки` },
        { label: 'Средняя конверсия', value: formatPercent(m.conversionRate), sub: 'лид → сделка' },
        { label: 'Средняя цена лида', value: formatCurrency(m.costPerLead), sub: 'CPL' },
      ];
    }
    if (moduleDef.id === 'orders') {
      const total = state.orders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.totalAmount, 0);
      const inProd = state.orders.filter((o) => o.status === 'in_production').length;
      const ready = state.orders.filter((o) => o.status === 'ready').length;
      const shipped = state.orders.filter((o) => o.status === 'shipped').length;
      return [
        { label: 'Общая сумма', value: formatCompactCurrency(total), sub: pluralRu(state.orders.length, 'заказ', 'заказа', 'заказов') },
        { label: 'В производстве', value: String(inProd), sub: 'в работе цеха' },
        { label: 'Готовы к отгрузке', value: String(ready), sub: 'прошли сборку' },
        { label: 'Отгружено', value: String(shipped), sub: 'завершено' },
      ];
    }
    return [
      { label: base.primaryLabel, value: base.primaryValue, sub: base.statusLabel },
      { label: base.secondaryLabel, value: base.secondaryValue, sub: 'расчёт по данным' },
      { label: 'Активные записи', value: String(base.activeCount), sub: 'требуют контроля' },
      { label: 'Всего объектов', value: String(base.totalCount), sub: 'в этом модуле' },
    ];
  }, [state, moduleDef.id]);

  const { columns, rows, filterGroup } = useMemo((): {
    columns: Array<{ label: string; align?: 'left' | 'right' }>;
    rows: TableRowModel[];
    filterGroup: string;
  } => {
    switch (moduleDef.id) {
      case 'sales':
        return {
          filterGroup: 'sales',
          columns: [
            { label: 'Сделка' },
            { label: 'Клиент' },
            { label: 'Этап' },
            { label: 'Ответственный' },
            { label: 'Сумма', align: 'right' },
            { label: 'Срок', align: 'right' },
          ],
          rows: state.deals.map((d) => ({
            id: d.id,
            title: d.title,
            filterKey: d.stage,
            searchText: `${d.title} ${cliName(d.clientId)} ${empName(d.ownerId)} ${DEAL_STAGE_LABELS[d.stage]}`,
            cells: [
              { text: d.title, secondary: pluralRu(getEntityRelations(state, 'sales', d.id).length, 'связь', 'связи', 'связей') },
              { text: cliName(d.clientId) },
              { text: DEAL_STAGE_LABELS[d.stage], secondary: `${d.probability}%`, tone: d.stage === 'won' ? 'text-emerald-400' : d.stage === 'lost' ? 'text-rose-400' : 'text-[#CBD5E1]' },
              { text: empName(d.ownerId) },
              { text: formatCurrency(d.amount), align: 'right', mono: true },
              { text: formatDate(d.expectedCloseDate), align: 'right', mono: true },
            ],
          })),
        };
      case 'clients':
        return {
          filterGroup: 'clients',
          columns: [
            { label: 'Компания' },
            { label: 'Контакт' },
            { label: 'Сегмент' },
            { label: 'Статус' },
            { label: 'Город' },
            { label: 'Связи', align: 'right' },
          ],
          rows: state.clients.map((c) => {
            const rels = getEntityRelations(state, 'clients', c.id).length;
            return {
              id: c.id,
              title: c.name,
              filterKey: c.status,
              searchText: `${c.name} ${c.contactPerson} ${c.city} ${c.email}`,
              cells: [
                { text: c.name, secondary: c.email || c.phone },
                { text: c.contactPerson },
                { text: c.segment },
                { text: CLIENT_STATUS_LABELS[c.status], tone: c.status === 'active' ? 'text-emerald-400' : c.status === 'prospect' ? 'text-amber-400' : 'text-[#94A3B8]' },
                { text: c.city || '—' },
                { text: `${rels}`, align: 'right', mono: true },
              ],
            };
          }),
        };
      case 'marketing':
        return {
          filterGroup: 'marketing',
          columns: [
            { label: 'Канал' },
            { label: 'Тип' },
            { label: 'Статус' },
            { label: 'Бюджет', align: 'right' },
            { label: 'Лиды', align: 'right' },
            { label: 'Конверсия', align: 'right' },
          ],
          rows: state.marketingChannels.map((m) => {
            const conv = m.leadsCount > 0 ? (m.convertedCount / m.leadsCount) * 100 : 0;
            return {
              id: m.id,
              title: m.name,
              filterKey: m.status,
              searchText: `${m.name} ${m.type} ${empName(m.ownerId)}`,
              cells: [
                { text: m.name, secondary: empName(m.ownerId) },
                { text: m.type },
                { text: CHANNEL_STATUS_LABELS[m.status], tone: m.status === 'active' ? 'text-emerald-400' : 'text-amber-400' },
                { text: formatCurrency(m.budget), align: 'right', mono: true },
                { text: `${m.leadsCount} (${m.convertedCount})`, align: 'right', mono: true },
                { text: formatPercent(conv), align: 'right', mono: true },
              ],
            };
          }),
        };
      case 'products':
        return {
          filterGroup: 'products',
          columns: [
            { label: 'Наименование' },
            { label: 'Артикул' },
            { label: 'Категория' },
            { label: 'Цена', align: 'right' },
            { label: 'Себестоимость', align: 'right' },
            { label: 'Маржа', align: 'right' },
          ],
          rows: state.products.map((p) => {
            const margin = p.price > 0 ? ((p.price - p.cost) / p.price) * 100 : 0;
            return {
              id: p.id,
              title: p.name,
              filterKey: p.active ? 'active' : 'inactive',
              searchText: `${p.name} ${p.sku} ${p.category}`,
              cells: [
                { text: p.name, secondary: p.active ? 'Активен' : 'Снят с продажи' },
                { text: p.sku, mono: true },
                { text: p.category },
                { text: formatCurrency(p.price), align: 'right', mono: true },
                { text: formatCurrency(p.cost), align: 'right', mono: true },
                { text: formatPercent(margin), align: 'right', mono: true, tone: 'text-emerald-400' },
              ],
            };
          }),
        };
      case 'orders':
        return {
          filterGroup: 'orders',
          columns: [
            { label: 'Заказ' },
            { label: 'Клиент' },
            { label: 'Статус' },
            { label: 'Позиций', align: 'right' },
            { label: 'Сумма', align: 'right' },
            { label: 'Срок', align: 'right' },
          ],
          rows: state.orders.map((o) => ({
            id: o.id,
            title: o.number,
            filterKey: o.status,
            searchText: `${o.number} ${cliName(o.clientId)} ${ORDER_STATUS_LABELS[o.status]}`,
            cells: [
              { text: o.number, mono: true, secondary: empName(o.ownerId) },
              { text: cliName(o.clientId) },
              {
                text: ORDER_STATUS_LABELS[o.status],
                tone:
                  o.status === 'shipped' || o.status === 'ready'
                    ? 'text-emerald-400'
                    : o.status === 'in_production'
                      ? 'text-amber-400'
                      : o.status === 'cancelled'
                        ? 'text-rose-400'
                        : 'text-[#CBD5E1]',
              },
              { text: String(o.items.length), align: 'right', mono: true },
              { text: formatCurrency(o.totalAmount), align: 'right', mono: true },
              { text: formatDate(o.dueDate), align: 'right', mono: true },
            ],
          })),
        };
      case 'production':
        return {
          filterGroup: 'production',
          columns: [
            { label: 'Задание' },
            { label: 'Заказ' },
            { label: 'Этап' },
            { label: 'Ответственный' },
            { label: 'Готовность', align: 'right' },
            { label: 'Срок', align: 'right' },
          ],
          rows: state.productionJobs.map((j) => ({
            id: j.id,
            title: `${j.code} · ${j.title}`,
            filterKey: j.stage,
            searchText: `${j.code} ${j.title} ${ordNum(j.orderId)} ${empName(j.assigneeId)}`,
            cells: [
              { text: j.title, secondary: j.code },
              { text: ordNum(j.orderId), mono: true },
              { text: PRODUCTION_STAGE_LABELS[j.stage], tone: j.stage === 'done' ? 'text-emerald-400' : j.stage === 'qc' ? 'text-amber-400' : 'text-[#CBD5E1]' },
              { text: empName(j.assigneeId) },
              { text: `${j.progress}%`, align: 'right', mono: true },
              { text: formatDate(j.dueDate), align: 'right', mono: true },
            ],
          })),
        };
      case 'finance':
        return {
          filterGroup: 'finance',
          columns: [
            { label: 'Операция' },
            { label: 'Категория' },
            { label: 'Статус' },
            { label: 'Заказ / Клиент' },
            { label: 'Дата', align: 'right' },
            { label: 'Сумма', align: 'right' },
          ],
          rows: state.transactions.map((t) => ({
            id: t.id,
            title: t.description,
            filterKey: filterValue === 'planned' ? (t.status === 'planned' ? 'planned' : '') : t.type,
            searchText: `${t.description} ${t.category} ${ordNum(t.orderId)} ${cliName(t.clientId)}`,
            cells: [
              { text: t.description },
              { text: t.category },
              { text: t.status === 'completed' ? 'Факт' : 'План', tone: t.status === 'completed' ? 'text-[#CBD5E1]' : 'text-amber-400' },
              { text: t.orderId ? ordNum(t.orderId) : t.clientId ? cliName(t.clientId) : '—' },
              { text: formatDate(t.date), align: 'right', mono: true },
              {
                text: `${t.type === 'income' ? '+' : '−'}${formatCurrency(t.amount)}`,
                align: 'right',
                mono: true,
                tone: t.type === 'income' ? 'text-emerald-400' : 'text-rose-400',
              },
            ],
          })),
        };
      case 'employees':
        return {
          filterGroup: 'employees',
          columns: [
            { label: 'Сотрудник' },
            { label: 'Должность' },
            { label: 'Подразделение' },
            { label: 'Статус' },
            { label: 'Открытые задачи', align: 'right' },
          ],
          rows: state.employees.map((e) => {
            const taskCount = state.tasks.filter((t) => t.assigneeId === e.id && t.status !== 'done').length;
            return {
              id: e.id,
              title: e.name,
              filterKey: e.status,
              searchText: `${e.name} ${e.role} ${e.department} ${e.email}`,
              cells: [
                { text: e.name, secondary: e.email },
                { text: e.role },
                { text: e.department },
                { text: EMPLOYEE_STATUS_LABELS[e.status], tone: e.status === 'active' ? 'text-emerald-400' : 'text-amber-400' },
                { text: String(taskCount), align: 'right', mono: true },
              ],
            };
          }),
        };
      case 'tasks':
        return {
          filterGroup: 'tasks',
          columns: [
            { label: 'Задача' },
            { label: 'Исполнитель' },
            { label: 'Статус' },
            { label: 'Приоритет' },
            { label: 'Срок', align: 'right' },
          ],
          rows: state.tasks.map((t) => {
            const mod = state.modules.find((m) => m.id === t.moduleId);
            return {
              id: t.id,
              title: t.title,
              filterKey: t.status,
              searchText: `${t.title} ${empName(t.assigneeId)} ${mod?.shortName ?? ''}`,
              cells: [
                { text: t.title, secondary: mod?.shortName ?? t.moduleId },
                { text: empName(t.assigneeId) },
                { text: TASK_STATUS_LABELS[t.status], tone: t.status === 'done' ? 'text-emerald-400' : t.status === 'in_progress' ? 'text-blue-400' : 'text-[#CBD5E1]' },
                {
                  text: TASK_PRIORITY_LABELS[t.priority],
                  tone: t.priority === 'high' ? 'text-rose-400' : t.priority === 'medium' ? 'text-amber-400' : 'text-[#94A3B8]',
                },
                { text: formatDate(t.dueDate), align: 'right', mono: true },
              ],
            };
          }),
        };
      case 'documents':
        return {
          filterGroup: 'documents',
          columns: [
            { label: 'Документ' },
            { label: 'Категория' },
            { label: 'Статус' },
            { label: 'Привязка' },
            { label: 'Обновлён', align: 'right' },
          ],
          rows: state.documents.map((d) => ({
            id: d.id,
            title: d.title,
            filterKey: d.status,
            searchText: `${d.number} ${d.title} ${DOC_CATEGORY_LABELS[d.category]} ${cliName(d.clientId)}`,
            cells: [
              { text: d.title, secondary: d.number },
              { text: DOC_CATEGORY_LABELS[d.category] },
              { text: DOC_STATUS_LABELS[d.status], tone: d.status === 'signed' ? 'text-emerald-400' : d.status === 'review' ? 'text-amber-400' : 'text-[#94A3B8]' },
              { text: d.orderId ? ordNum(d.orderId) : d.clientId ? cliName(d.clientId) : 'Внутренний' },
              { text: formatDate(d.updatedAt), align: 'right', mono: true },
            ],
          })),
        };
      default:
        return {
          filterGroup: 'custom',
          columns: [
            { label: 'Объект' },
            { label: 'Статус' },
            { label: 'Ответственный' },
            { label: 'Клиент' },
            { label: 'Сумма / оценка', align: 'right' },
          ],
          rows: state.customItems
            .filter((i) => i.moduleId === moduleDef.id)
            .map((i) => ({
              id: i.id,
              title: i.title,
              filterKey: i.status,
              searchText: `${i.title} ${i.notes} ${empName(i.assigneeId)}`,
              cells: [
                { text: i.title, secondary: i.notes.slice(0, 60) || undefined },
                { text: CUSTOM_STATUS_LABELS[i.status] },
                { text: i.assigneeId ? empName(i.assigneeId) : '—' },
                { text: i.relatedClientId ? cliName(i.relatedClientId) : '—' },
                { text: formatCurrency(i.value), align: 'right', mono: true },
              ],
            })),
        };
    }
  }, [state, moduleDef.id, filterValue]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (filterValue !== 'all' && row.filterKey !== filterValue) return false;
      if (q && !row.searchText.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, filterValue, searchQuery]);

  const moduleHistory = useMemo(
    () => state.auditLog.filter((entry) => entry.moduleId === moduleDef.id),
    [state.auditLog, moduleDef.id],
  );

  const filters = FILTER_OPTIONS[filterGroup] ?? FILTER_OPTIONS.custom;

  const handleModuleSwitch = (id: ModuleId) => {
    if (id === 'analytics') {
      onOpenAnalytics();
      return;
    }
    setSearchQuery('');
    setFilterValue('all');
    setViewTab('records');
    onSelectModule(id);
  };

  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* Left Sidebar Module Navigation */}
      <aside className="hidden w-[240px] shrink-0 flex-col border-r border-[#252B37] bg-[#101319] md:flex">
        <div className="border-b border-[#252B37] p-3">
          <button
            type="button"
            onClick={onBackToMap}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[#A7B1C4] transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Назад к карте</span>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-2.5 space-y-0.5" aria-label="Список модулей">
          {state.modules
            .filter((m) => m.id !== 'company')
            .map((mod) => {
              const ModIcon = getModuleIcon(mod.icon);
              const kpi = getModuleKpi(state, mod.id);
              const isActive = mod.id === moduleDef.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => handleModuleSwitch(mod.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                    isActive
                      ? 'bg-[#1A202D] font-semibold text-white'
                      : 'text-[#9AA5B9] hover:bg-white/[0.04] hover:text-[#E2E8F0]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <ModIcon
                      className="h-4 w-4 shrink-0"
                      style={{ color: isActive ? mod.accent : undefined }}
                    />
                    <span className="truncate">{mod.shortName}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[#727D94]">
                    {kpi.totalCount}
                  </span>
                </button>
              );
            })}
        </nav>

        <div className="border-t border-[#252B37] p-3">
          <button
            type="button"
            onClick={onOpenAddModule}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#2B3445] bg-[#161A23] px-3 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E2430] hover:text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Добавить модуль</span>
          </button>
        </div>
      </aside>

      {/* Main Module Workspace */}
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-[#0B0D11]">
        {/* Mobile module picker */}
        <div className="flex items-center gap-2 border-b border-[#252B37] bg-[#101319] px-4 py-2.5 md:hidden">
          <button
            type="button"
            onClick={onBackToMap}
            aria-label="Вернуться к карте компании"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#252B37] text-[#A7B1C4]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <select
            aria-label="Выбор модуля"
            value={moduleDef.id}
            onChange={(e) => handleModuleSwitch(e.target.value)}
            className="h-8 flex-1 rounded-lg border border-[#252B37] bg-[#0B0D11] px-2.5 text-xs text-[#E6E9EF]"
          >
            {state.modules
              .filter((m) => m.id !== 'company')
              .map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
          </select>
        </div>

        <div className="mx-auto w-full max-w-[1200px] px-5 py-6 sm:px-8 sm:py-7 space-y-6">
          {/* Header */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3.5 min-w-0">
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#141923]"
                style={{ color: moduleDef.accent }}
              >
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold tracking-tight text-[#F1F5F9]">
                  {moduleDef.name}
                </h1>
                <p className="mt-1 max-w-2xl text-sm text-[#8E98AC]">
                  {moduleDef.description}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onCreate(moduleDef.id)}
              className="flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
            >
              <Plus className="h-4 w-4" />
              <span>{CREATE_LABELS[moduleDef.id] ?? 'Добавить запись'}</span>
            </button>
          </div>

          {/* Live Calculated KPI Strip */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#252B37] bg-[#252B37] lg:grid-cols-4">
            {kpiCards.map((card) => (
              <div key={card.label} className="bg-[#12151B] px-5 py-4">
                <div className="text-xs text-[#8590A5]">{card.label}</div>
                <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#F1F5F9]">
                  {card.value}
                </div>
                <div className="mt-1 text-[11px] text-[#707B92]">{card.sub}</div>
              </div>
            ))}
          </div>

          {/* Toolbar: Search, Segmented Filters, History Toggle */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center rounded-lg border border-[#252B37] bg-[#12151B] p-0.5">
                <button
                  type="button"
                  onClick={() => setViewTab('records')}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    viewTab === 'records'
                      ? 'bg-[#202736] text-white'
                      : 'text-[#8590A5] hover:text-[#E2E8F0]'
                  }`}
                >
                  Объекты ({rows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setViewTab('history')}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    viewTab === 'history'
                      ? 'bg-[#202736] text-white'
                      : 'text-[#8590A5] hover:text-[#E2E8F0]'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>История ({moduleHistory.length})</span>
                </button>
              </div>

              {viewTab === 'records' && (
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#12151B] p-0.5 border border-[#252B37]">
                  {filters.map((f) => (
                    <button
                      key={f.value}
                      type="button"
                      onClick={() => setFilterValue(f.value)}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        filterValue === f.value
                          ? 'bg-[#202736] text-white'
                          : 'text-[#8590A5] hover:text-[#E2E8F0]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {viewTab === 'records' && (
              <label className="relative flex items-center">
                <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#707B92]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Поиск по записям..."
                  aria-label="Поиск записей в модуле"
                  className="h-9 w-full rounded-lg border border-[#252B37] bg-[#12151B] pl-9 pr-3 text-xs text-[#E6E9EF] placeholder:text-[#667085] focus:border-blue-500 focus:outline-none sm:w-64"
                />
              </label>
            )}
          </div>

          {/* Records Table or History */}
          {viewTab === 'records' ? (
            <div className="overflow-hidden rounded-xl border border-[#252B37] bg-[#12151B]">
              {filteredRows.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <p className="text-sm font-medium text-[#CBD5E1]">
                    {rows.length === 0 ? 'В этом модуле пока нет записей' : 'По текущему фильтру ничего не найдено'}
                  </p>
                  <p className="mt-1 text-xs text-[#7D879C]">
                    {rows.length === 0
                      ? 'Создайте первую запись, чтобы показатели и связи на карте обновились.'
                      : 'Попробуйте изменить поисковый запрос или сбросить фильтр.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (rows.length === 0) onCreate(moduleDef.id);
                      else {
                        setSearchQuery('');
                        setFilterValue('all');
                      }
                    }}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                  >
                    {rows.length === 0 ? (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        <span>{CREATE_LABELS[moduleDef.id] ?? 'Добавить запись'}</span>
                      </>
                    ) : (
                      <span>Сбросить фильтры</span>
                    )}
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[#252B37] bg-[#0F1218] text-[11px] font-medium text-[#8590A5]">
                        {columns.map((col) => (
                          <th
                            key={col.label}
                            className={`whitespace-nowrap px-4 py-3 ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                          >
                            {col.label}
                          </th>
                        ))}
                        <th className="w-[88px] whitespace-nowrap px-4 py-3 text-right">Действия</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2430]">
                      {filteredRows.map((row) => (
                        <tr
                          key={row.id}
                          className="group transition-colors hover:bg-[#171C26]"
                        >
                          {row.cells.map((cell, idx) => (
                            <td
                              key={`${row.id}-${idx}`}
                              className={`px-4 py-3 text-[13px] ${
                                cell.align === 'right' ? 'text-right whitespace-nowrap' : ''
                              }`}
                            >
                              {idx === 0 ? (
                                <button
                                  type="button"
                                  onClick={() => onInspect(moduleDef.id, row.id)}
                                  className="text-left focus-visible:outline-2 focus-visible:outline-blue-500 rounded"
                                >
                                  <div className={`font-medium text-[#EDF0F6] group-hover:text-blue-300 transition-colors ${cell.mono ? 'font-mono tabular-nums' : ''}`}>
                                    {cell.text}
                                  </div>
                                  {cell.secondary && (
                                    <div className="mt-0.5 text-[11px] text-[#7D879C]">
                                      {cell.secondary}
                                    </div>
                                  )}
                                </button>
                              ) : (
                                <div className={cell.mono ? `font-mono text-xs tabular-nums ${cell.tone ?? 'text-[#CBD5E1]'}` : cell.tone ?? 'text-[#CBD5E1]'}>
                                  <span>{cell.text}</span>
                                  {cell.secondary && (
                                    <span className="ml-1.5 text-[11px] text-[#7D879C]">
                                      · {cell.secondary}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                          ))}
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onEdit(moduleDef.id, row.id)}
                                aria-label={`Редактировать «${row.title}»`}
                                title="Редактировать"
                                className="flex h-7 w-7 items-center justify-center rounded-md text-[#8590A5] hover:bg-white/10 hover:text-white"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onRequestDelete(moduleDef.id, row.id, row.title)}
                                aria-label={`Удалить «${row.title}»`}
                                title="Удалить"
                                className="flex h-7 w-7 items-center justify-center rounded-md text-[#8590A5] hover:bg-rose-500/15 hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-5">
              {moduleHistory.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#7D879C]">
                  История изменений по этому модулю пока пуста. Любое создание, изменение или удаление запишется сюда.
                </p>
              ) : (
                <div className="divide-y divide-[#1E2430]">
                  {moduleHistory.map((entry) => (
                    <div key={entry.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="text-sm font-medium text-[#E2E8F0]">{entry.entityTitle}</div>
                        <div className="text-xs text-[#94A3B8]">{entry.summary}</div>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-[#7D879C] whitespace-nowrap">
                        <span>
                          {entry.action === 'create'
                            ? 'Создание'
                            : entry.action === 'update'
                              ? 'Изменение'
                              : 'Удаление'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatDateTime(entry.timestamp)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
