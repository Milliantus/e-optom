import React, { useState } from 'react';
import {
  ArrowUpRight,
  Clock,
  Link2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  Client,
  ClientInteraction,
  ModuleId,
  WorkspaceState,
} from '../../types/business';
import { getEntityRelations } from '../../utils/calculations';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatPercent,
  generateId,
} from '../../utils/formatters';
import {
  CHANNEL_STATUS_LABELS,
  CLIENT_STATUS_LABELS,
  CUSTOM_STATUS_LABELS,
  DEAL_STAGE_LABELS,
  DOC_CATEGORY_LABELS,
  DOC_STATUS_LABELS,
  EMPLOYEE_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  PRODUCTION_STAGE_LABELS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
} from '../../utils/moduleMeta';

interface EntityDrawerProps {
  state: WorkspaceState;
  moduleId: ModuleId;
  entityId: string | null;
  onClose: () => void;
  onEdit: (entityId: string) => void;
  onDelete: (entityId: string, title: string) => void;
  onNavigateEntity: (targetModuleId: ModuleId, targetEntityId: string) => void;
  onAddClientInteraction?: (clientId: string, interaction: ClientInteraction) => void;
}

interface FieldRow {
  label: string;
  value: string;
  mono?: boolean;
}

function getEntityDetails(
  state: WorkspaceState,
  moduleId: ModuleId,
  entityId: string,
): { title: string; subtitle: string; fields: FieldRow[]; notes: string; client?: Client } | null {
  const empName = (id?: string) => state.employees.find((e) => e.id === id)?.name ?? 'Не назначен';
  const cliName = (id?: string) => state.clients.find((c) => c.id === id)?.name ?? '—';
  const ordNum = (id?: string) => state.orders.find((o) => o.id === id)?.number ?? '—';
  const chName = (id?: string) => state.marketingChannels.find((c) => c.id === id)?.name ?? '—';

  switch (moduleId) {
    case 'sales': {
      const d = state.deals.find((x) => x.id === entityId);
      if (!d) return null;
      return {
        title: d.title,
        subtitle: `Сделка · ${DEAL_STAGE_LABELS[d.stage]}`,
        notes: d.notes,
        fields: [
          { label: 'Клиент', value: cliName(d.clientId) },
          { label: 'Сумма сделки', value: formatCurrency(d.amount), mono: true },
          { label: 'Этап', value: DEAL_STAGE_LABELS[d.stage] },
          { label: 'Вероятность', value: formatPercent(d.probability), mono: true },
          { label: 'Ответственный', value: empName(d.ownerId) },
          { label: 'Источник лида', value: d.channelId ? chName(d.channelId) : 'Прямой запрос' },
          { label: 'План закрытия', value: formatDate(d.expectedCloseDate), mono: true },
          { label: 'Обновлено', value: formatDateTime(d.updatedAt), mono: true },
        ],
      };
    }
    case 'clients': {
      const c = state.clients.find((x) => x.id === entityId);
      if (!c) return null;
      return {
        title: c.name,
        subtitle: `Клиент · ${CLIENT_STATUS_LABELS[c.status]}`,
        notes: c.notes,
        client: c,
        fields: [
          { label: 'Контактное лицо', value: c.contactPerson },
          { label: 'Сегмент', value: c.segment },
          { label: 'Телефон', value: c.phone || '—', mono: true },
          { label: 'Email', value: c.email || '—' },
          { label: 'Город', value: c.city || '—' },
          { label: 'Ответственный', value: empName(c.ownerId) },
        ],
      };
    }
    case 'marketing': {
      const ch = state.marketingChannels.find((x) => x.id === entityId);
      if (!ch) return null;
      const conv = ch.leadsCount > 0 ? (ch.convertedCount / ch.leadsCount) * 100 : 0;
      const cpl = ch.leadsCount > 0 ? ch.budget / ch.leadsCount : 0;
      return {
        title: ch.name,
        subtitle: `Канал · ${CHANNEL_STATUS_LABELS[ch.status]}`,
        notes: ch.notes,
        fields: [
          { label: 'Тип канала', value: ch.type },
          { label: 'Бюджет', value: formatCurrency(ch.budget), mono: true },
          { label: 'Заявки (лиды)', value: String(ch.leadsCount), mono: true },
          { label: 'Сконвертировано', value: String(ch.convertedCount), mono: true },
          { label: 'Конверсия', value: formatPercent(conv), mono: true },
          { label: 'Стоимость лида (CPL)', value: formatCurrency(cpl), mono: true },
          { label: 'Ответственный', value: empName(ch.ownerId) },
        ],
      };
    }
    case 'products': {
      const p = state.products.find((x) => x.id === entityId);
      if (!p) return null;
      const margin = p.price > 0 ? ((p.price - p.cost) / p.price) * 100 : 0;
      return {
        title: p.name,
        subtitle: `${p.sku} · ${p.active ? 'Активен в каталоге' : 'Снят с продажи'}`,
        notes: p.description,
        fields: [
          { label: 'Артикул', value: p.sku, mono: true },
          { label: 'Категория', value: p.category },
          { label: 'Цена продажи', value: formatCurrency(p.price), mono: true },
          { label: 'Себестоимость', value: formatCurrency(p.cost), mono: true },
          { label: 'Маржинальность', value: formatPercent(margin), mono: true },
          { label: 'Единица измерения', value: p.unit },
        ],
      };
    }
    case 'orders': {
      const o = state.orders.find((x) => x.id === entityId);
      if (!o) return null;
      const itemsText = o.items
        .map((it) => {
          const prod = state.products.find((p) => p.id === it.productId);
          return `${prod?.name ?? 'Позиция'} × ${it.quantity}`;
        })
        .join(', ');
      return {
        title: o.number,
        subtitle: `Заказ · ${ORDER_STATUS_LABELS[o.status]}`,
        notes: o.notes,
        fields: [
          { label: 'Клиент', value: cliName(o.clientId) },
          { label: 'Итоговая сумма', value: formatCurrency(o.totalAmount), mono: true },
          { label: 'Состав заказа', value: itemsText || 'Не заполнен' },
          { label: 'Срок отгрузки', value: formatDate(o.dueDate), mono: true },
          { label: 'Ответственный', value: empName(o.ownerId) },
          { label: 'Создан', value: formatDate(o.createdAt), mono: true },
        ],
      };
    }
    case 'production': {
      const j = state.productionJobs.find((x) => x.id === entityId);
      if (!j) return null;
      return {
        title: `${j.code} · ${j.title}`,
        subtitle: `Производство · ${PRODUCTION_STAGE_LABELS[j.stage]}`,
        notes: j.notes,
        fields: [
          { label: 'Код задания', value: j.code, mono: true },
          { label: 'Связанный заказ', value: ordNum(j.orderId) },
          { label: 'Этап', value: PRODUCTION_STAGE_LABELS[j.stage] },
          { label: 'Готовность', value: `${j.progress}%`, mono: true },
          { label: 'Срок сдачи', value: formatDate(j.dueDate), mono: true },
          { label: 'Ответственный', value: empName(j.assigneeId) },
        ],
      };
    }
    case 'finance': {
      const t = state.transactions.find((x) => x.id === entityId);
      if (!t) return null;
      return {
        title: t.description,
        subtitle: `${t.type === 'income' ? 'Доход' : 'Расход'} · ${t.status === 'completed' ? 'Проведена' : 'Запланирована'}`,
        notes: '',
        fields: [
          { label: 'Тип операции', value: t.type === 'income' ? 'Поступление' : 'Списание' },
          { label: 'Сумма', value: formatCurrency(t.amount), mono: true },
          { label: 'Категория', value: t.category },
          { label: 'Дата операции', value: formatDate(t.date), mono: true },
          { label: 'Статус', value: t.status === 'completed' ? 'Факт' : 'План' },
          { label: 'Заказ', value: t.orderId ? ordNum(t.orderId) : '—' },
          { label: 'Контрагент', value: t.clientId ? cliName(t.clientId) : '—' },
        ],
      };
    }
    case 'employees': {
      const e = state.employees.find((x) => x.id === entityId);
      if (!e) return null;
      return {
        title: e.name,
        subtitle: `${e.role} · ${EMPLOYEE_STATUS_LABELS[e.status]}`,
        notes: e.notes,
        fields: [
          { label: 'Подразделение', value: e.department },
          { label: 'Должность', value: e.role },
          { label: 'Email', value: e.email || '—' },
          { label: 'Телефон', value: e.phone || '—', mono: true },
          { label: 'Статус', value: EMPLOYEE_STATUS_LABELS[e.status] },
        ],
      };
    }
    case 'tasks': {
      const t = state.tasks.find((x) => x.id === entityId);
      if (!t) return null;
      const mod = state.modules.find((m) => m.id === t.moduleId);
      return {
        title: t.title,
        subtitle: `Задача · ${TASK_STATUS_LABELS[t.status]}`,
        notes: t.description,
        fields: [
          { label: 'Модуль', value: mod?.shortName ?? t.moduleId },
          { label: 'Исполнитель', value: empName(t.assigneeId) },
          { label: 'Приоритет', value: TASK_PRIORITY_LABELS[t.priority] },
          { label: 'Срок', value: formatDate(t.dueDate), mono: true },
          { label: 'Заказ', value: t.relatedOrderId ? ordNum(t.relatedOrderId) : '—' },
          { label: 'Клиент', value: t.relatedClientId ? cliName(t.relatedClientId) : '—' },
        ],
      };
    }
    case 'documents': {
      const d = state.documents.find((x) => x.id === entityId);
      if (!d) return null;
      return {
        title: d.title,
        subtitle: `${d.number} · ${DOC_STATUS_LABELS[d.status]}`,
        notes: d.summary,
        fields: [
          { label: 'Номер', value: d.number, mono: true },
          { label: 'Категория', value: DOC_CATEGORY_LABELS[d.category] },
          { label: 'Статус', value: DOC_STATUS_LABELS[d.status] },
          { label: 'Клиент', value: d.clientId ? cliName(d.clientId) : '—' },
          { label: 'Заказ', value: d.orderId ? ordNum(d.orderId) : '—' },
          { label: 'Ответственный', value: empName(d.ownerId) },
          { label: 'Обновлён', value: formatDateTime(d.updatedAt), mono: true },
        ],
      };
    }
    default: {
      const item = state.customItems.find((x) => x.id === entityId);
      if (!item) return null;
      return {
        title: item.title,
        subtitle: `Объект · ${CUSTOM_STATUS_LABELS[item.status]}`,
        notes: item.notes,
        fields: [
          { label: 'Статус', value: CUSTOM_STATUS_LABELS[item.status] },
          { label: 'Значение / сумма', value: formatCurrency(item.value), mono: true },
          { label: 'Ответственный', value: item.assigneeId ? empName(item.assigneeId) : 'Не назначен' },
          { label: 'Клиент', value: item.relatedClientId ? cliName(item.relatedClientId) : '—' },
          { label: 'Заказ', value: item.relatedOrderId ? ordNum(item.relatedOrderId) : '—' },
          { label: 'Обновлено', value: formatDateTime(item.updatedAt), mono: true },
        ],
      };
    }
  }
}

export function EntityDrawer({
  state,
  moduleId,
  entityId,
  onClose,
  onEdit,
  onDelete,
  onNavigateEntity,
  onAddClientInteraction,
}: EntityDrawerProps) {
  const [interactionType, setInteractionType] = useState<ClientInteraction['type']>('call');
  const [interactionText, setInteractionText] = useState('');

  if (!entityId) return null;

  const details = getEntityDetails(state, moduleId, entityId);
  if (!details) return null;

  const relations = getEntityRelations(state, moduleId, entityId);
  const history = state.auditLog.filter((entry) => entry.entityId === entityId);

  const handleAddInteraction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!details.client || !onAddClientInteraction || !interactionText.trim()) return;
    onAddClientInteraction(details.client.id, {
      id: generateId('int'),
      date: new Date().toISOString().slice(0, 10),
      type: interactionType,
      summary: interactionText.trim(),
    });
    setInteractionText('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Карточка: ${details.title}`}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[460px] flex-col border-l border-[#2B3445] bg-[#12151B] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#252B37] px-6 py-5">
          <div className="min-w-0">
            <div className="text-xs text-[#8E98AC]">{details.subtitle}</div>
            <h2 className="mt-1 text-lg font-semibold leading-snug text-[#F1F5F9]">
              {details.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть карточку объекта"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#8590A5] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 border-b border-[#252B37] px-6 py-3">
          <button
            type="button"
            onClick={() => onEdit(entityId)}
            className="flex items-center gap-1.5 rounded-lg border border-[#2B3445] bg-[#171B23] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:bg-[#1E2430]"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Редактировать</span>
          </button>
          <button
            type="button"
            onClick={() => onDelete(entityId, details.title)}
            className="flex items-center gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Удалить</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Fields */}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
            {details.fields.map((field) => (
              <div key={field.label}>
                <dt className="text-[11px] text-[#7D879C]">{field.label}</dt>
                <dd
                  className={`mt-1 text-sm text-[#E6E9EF] ${
                    field.mono ? 'font-mono tabular-nums text-[13px]' : ''
                  }`}
                >
                  {field.value}
                </dd>
              </div>
            ))}
          </dl>

          {details.notes && (
            <div className="border-t border-[#252B37] pt-4">
              <h3 className="text-xs font-semibold text-[#C5CDDC]">Комментарий / описание</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#A3AEBF]">{details.notes}</p>
            </div>
          )}

          {/* Client Interactions */}
          {details.client && onAddClientInteraction && (
            <div className="border-t border-[#252B37] pt-4">
              <h3 className="text-xs font-semibold text-[#C5CDDC]">
                История взаимодействий ({details.client.interactions.length})
              </h3>
              <form onSubmit={handleAddInteraction} className="mt-3 flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <select
                    value={interactionType}
                    onChange={(e) => setInteractionType(e.target.value as ClientInteraction['type'])}
                    aria-label="Тип взаимодействия"
                    className="h-8 rounded-lg border border-[#2B3445] bg-[#0B0D11] px-2 text-xs text-[#E6E9EF]"
                  >
                    <option value="call">Звонок</option>
                    <option value="meeting">Встреча</option>
                    <option value="email">Письмо</option>
                    <option value="note">Заметка</option>
                  </select>
                  <input
                    type="text"
                    value={interactionText}
                    onChange={(e) => setInteractionText(e.target.value)}
                    placeholder="Краткий итог контакта..."
                    aria-label="Итог взаимодействия"
                    className="h-8 flex-1 rounded-lg border border-[#2B3445] bg-[#0B0D11] px-3 text-xs text-[#E6E9EF] placeholder:text-[#667085]"
                  />
                  <button
                    type="submit"
                    aria-label="Добавить взаимодействие"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white hover:bg-blue-500"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </form>
              <div className="mt-3 space-y-2">
                {details.client.interactions.length === 0 ? (
                  <p className="text-xs text-[#7D879C]">Пока нет зафиксированных контактов.</p>
                ) : (
                  details.client.interactions.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg border border-[#232938] bg-[#161A23] px-3 py-2.5"
                    >
                      <div className="flex items-center gap-2 text-[11px] text-[#7D879C]">
                        <span className="font-mono tabular-nums">{formatDate(item.date)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {item.type === 'call'
                            ? 'Звонок'
                            : item.type === 'meeting'
                              ? 'Встреча'
                              : item.type === 'email'
                                ? 'Письмо'
                                : 'Заметка'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#D2D9E5]">{item.summary}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Cross-Module Relations */}
          <div className="border-t border-[#252B37] pt-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#C5CDDC]">
              <Link2 className="h-3.5 w-3.5 text-blue-400" />
              <span>Связанные объекты ({relations.length})</span>
            </div>
            {relations.length === 0 ? (
              <p className="mt-2 text-xs text-[#7D879C]">
                Связанные записи пока отсутствуют. Привязки добавляются при создании или редактировании объектов.
              </p>
            ) : (
              <div className="mt-3 space-y-1.5">
                {relations.map((rel, idx) => {
                  const targetMod = state.modules.find((m) => m.id === rel.targetModuleId);
                  return (
                    <button
                      key={`${rel.targetModuleId}-${rel.targetEntityId}-${idx}`}
                      type="button"
                      onClick={() => onNavigateEntity(rel.targetModuleId, rel.targetEntityId)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#232938] bg-[#161A23] px-3 py-2.5 text-left transition-colors hover:border-[#39455B] hover:bg-[#1B202C]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] text-[#8E98AC]">
                          <span>{rel.relationLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>{targetMod?.shortName ?? rel.targetModuleId}</span>
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium text-[#E6E9EF]">
                          {rel.targetTitle}
                        </div>
                        {rel.meta && (
                          <div className="mt-0.5 text-[11px] text-[#7D879C]">{rel.meta}</div>
                        )}
                      </div>
                      <ArrowUpRight className="h-4 w-4 shrink-0 text-[#7A859A]" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Audit History */}
          <div className="border-t border-[#252B37] pt-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#C5CDDC]">
              <Clock className="h-3.5 w-3.5 text-[#8E98AC]" />
              <span>История изменений ({history.length})</span>
            </div>
            {history.length === 0 ? (
              <p className="mt-2 text-xs text-[#7D879C]">
                Изменения по этому объекту будут фиксироваться здесь.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {history.map((entry) => (
                  <div key={entry.id} className="border-b border-[#202634] pb-2 last:border-b-0">
                    <div className="flex items-center gap-2 text-[11px] text-[#7D879C]">
                      <span className="font-mono tabular-nums">{formatDateTime(entry.timestamp)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {entry.action === 'create'
                          ? 'Создание'
                          : entry.action === 'update'
                            ? 'Изменение'
                            : 'Удаление'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#C5CDDC]">{entry.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
