import React, { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import {
  BusinessDocument,
  Client,
  CustomItemStatus,
  CustomModuleItem,
  Deal,
  DealStage,
  DocumentCategory,
  Employee,
  FinanceTransaction,
  MarketingChannel,
  ModuleId,
  Order,
  OrderLineItem,
  OrderStatus,
  Product,
  ProductionJob,
  ProductionStage,
  TaskItem,
  TaskPriority,
  TaskStatus,
  WorkspaceState,
} from '../../types/business';
import { calculateOrderTotal } from '../../utils/calculations';
import { formatCurrency, generateId } from '../../utils/formatters';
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

export type EntityPayload =
  | { kind: 'sales'; data: Deal }
  | { kind: 'clients'; data: Client }
  | { kind: 'marketing'; data: MarketingChannel }
  | { kind: 'products'; data: Product }
  | { kind: 'orders'; data: Order }
  | { kind: 'production'; data: ProductionJob }
  | { kind: 'finance'; data: FinanceTransaction }
  | { kind: 'employees'; data: Employee }
  | { kind: 'tasks'; data: TaskItem }
  | { kind: 'documents'; data: BusinessDocument }
  | { kind: 'custom'; data: CustomModuleItem };

interface EntityFormModalProps {
  open: boolean;
  state: WorkspaceState;
  moduleId: ModuleId;
  editingId: string | null;
  onClose: () => void;
  onSubmit: (payload: EntityPayload, isEdit: boolean) => void;
}

const INPUT_CLASS =
  'h-9 w-full rounded-lg border border-[#2B3445] bg-[#0B0D11] px-3 text-sm text-[#E6E9EF] placeholder:text-[#667085] focus:border-blue-500 focus:outline-none';
const TEXTAREA_CLASS =
  'w-full rounded-lg border border-[#2B3445] bg-[#0B0D11] px-3 py-2 text-sm text-[#E6E9EF] placeholder:text-[#667085] focus:border-blue-500 focus:outline-none';
const LABEL_CLASS = 'block text-xs font-medium text-[#A7B1C4] mb-1.5';

export function EntityFormModal({
  open,
  state,
  moduleId,
  editingId,
  onClose,
  onSubmit,
}: EntityFormModalProps) {
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [orderItems, setOrderItems] = useState<OrderLineItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const defaultEmp = state.employees[0]?.id ?? '';
    const defaultCli = state.clients[0]?.id ?? '';
    const defaultOrd = state.orders[0]?.id ?? '';
    const defaultProd = state.products[0];

    if (moduleId === 'sales') {
      const existing = editingId ? state.deals.find((d) => d.id === editingId) : undefined;
      setForm(
        existing
          ? { ...existing }
          : {
              title: '',
              clientId: defaultCli,
              channelId: '',
              ownerId: defaultEmp,
              amount: '',
              stage: 'lead',
              probability: 20,
              expectedCloseDate: today,
              notes: '',
            },
      );
    } else if (moduleId === 'clients') {
      const existing = editingId ? state.clients.find((c) => c.id === editingId) : undefined;
      setForm(
        existing
          ? { ...existing }
          : {
              name: '',
              contactPerson: '',
              email: '',
              phone: '',
              segment: 'SMB',
              status: 'active',
              ownerId: defaultEmp,
              city: '',
              notes: '',
            },
      );
    } else if (moduleId === 'marketing') {
      const existing = editingId ? state.marketingChannels.find((m) => m.id === editingId) : undefined;
      setForm(
        existing
          ? { ...existing }
          : {
              name: '',
              type: 'PPC',
              budget: '',
              leadsCount: 0,
              convertedCount: 0,
              status: 'active',
              ownerId: defaultEmp,
              notes: '',
            },
      );
    } else if (moduleId === 'products') {
      const existing = editingId ? state.products.find((p) => p.id === editingId) : undefined;
      setForm(
        existing
          ? { ...existing }
          : {
              sku: `VG-${Math.floor(100 + Math.random() * 899)}`,
              name: '',
              category: 'Складские системы',
              price: '',
              cost: '',
              unit: 'шт.',
              active: true,
              description: '',
            },
      );
    } else if (moduleId === 'orders') {
      const existing = editingId ? state.orders.find((o) => o.id === editingId) : undefined;
      setForm(
        existing
          ? { ...existing }
          : {
              number: `ЗК-2026-${Math.floor(110 + Math.random() * 880)}`,
              clientId: defaultCli,
              dealId: '',
              status: 'new',
              dueDate: today,
              ownerId: defaultEmp,
              notes: '',
            },
      );
      setOrderItems(
        existing
          ? existing.items.map((it) => ({ ...it }))
          : defaultProd
            ? [{ productId: defaultProd.id, quantity: 1, unitPrice: defaultProd.price }]
            : [],
      );
    } else if (moduleId === 'production') {
      const existing = editingId ? state.productionJobs.find((j) => j.id === editingId) : undefined;
      setForm(
        existing
          ? { ...existing }
          : {
              code: `ПР-${Math.floor(410 + Math.random() * 580)}`,
              title: '',
              orderId: defaultOrd,
              stage: 'queue',
              dueDate: today,
              assigneeId: defaultEmp,
              progress: 10,
              notes: '',
            },
      );
    } else if (moduleId === 'finance') {
      const existing = editingId ? state.transactions.find((t) => t.id === editingId) : undefined;
      setForm(
        existing
          ? { ...existing }
          : {
              date: today,
              type: 'income',
              category: 'Оплата заказов',
              description: '',
              amount: '',
              status: 'completed',
              orderId: '',
              clientId: '',
            },
      );
    } else if (moduleId === 'employees') {
      const existing = editingId ? state.employees.find((e) => e.id === editingId) : undefined;
      setForm(
        existing
          ? { ...existing }
          : {
              name: '',
              role: '',
              department: 'Продажи',
              email: '',
              phone: '',
              status: 'active',
              notes: '',
            },
      );
    } else if (moduleId === 'tasks') {
      const existing = editingId ? state.tasks.find((t) => t.id === editingId) : undefined;
      setForm(
        existing
          ? { ...existing }
          : {
              title: '',
              moduleId: 'sales',
              assigneeId: defaultEmp,
              status: 'todo',
              priority: 'medium',
              dueDate: today,
              relatedOrderId: '',
              relatedClientId: '',
              description: '',
            },
      );
    } else if (moduleId === 'documents') {
      const existing = editingId ? state.documents.find((d) => d.id === editingId) : undefined;
      setForm(
        existing
          ? { ...existing }
          : {
              number: `ДОК-2026/${Math.floor(220 + Math.random() * 770)}`,
              title: '',
              category: 'contract',
              clientId: '',
              orderId: '',
              ownerId: defaultEmp,
              status: 'draft',
              summary: '',
            },
      );
    } else {
      const existing = editingId ? state.customItems.find((i) => i.id === editingId) : undefined;
      setForm(
        existing
          ? { ...existing }
          : {
              title: '',
              status: 'active',
              value: 0,
              assigneeId: '',
              relatedClientId: '',
              relatedOrderId: '',
              notes: '',
            },
      );
    }
  }, [open, editingId, moduleId, state, today]);

  if (!open) return null;

  const setField = (key: string, value: unknown) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const str = (key: string) => String(form[key] ?? '');
  const num = (key: string) => Number(form[key] ?? 0);

  const modDef = state.modules.find((m) => m.id === moduleId);
  const titleText = editingId
    ? `Редактировать запись · ${modDef?.shortName ?? ''}`
    : `Новая запись · ${modDef?.shortName ?? ''}`;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const now = new Date().toISOString();
    const isEdit = Boolean(editingId);

    if (moduleId === 'sales') {
      if (!str('title').trim()) return setError('Укажите название сделки.');
      if (!str('clientId')) return setError('Выберите клиента.');
      const amount = num('amount');
      if (!Number.isFinite(amount) || amount <= 0) return setError('Сумма сделки должна быть больше 0.');
      const existing = editingId ? state.deals.find((d) => d.id === editingId) : undefined;
      onSubmit(
        {
          kind: 'sales',
          data: {
            id: existing?.id ?? generateId('deal'),
            title: str('title').trim(),
            clientId: str('clientId'),
            channelId: str('channelId') || undefined,
            ownerId: str('ownerId'),
            amount,
            stage: str('stage') as DealStage,
            probability: Math.max(0, Math.min(100, num('probability'))),
            expectedCloseDate: str('expectedCloseDate') || today,
            notes: str('notes').trim(),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        },
        isEdit,
      );
    } else if (moduleId === 'clients') {
      if (!str('name').trim()) return setError('Укажите название компании-клиента.');
      if (!str('contactPerson').trim()) return setError('Укажите контактное лицо.');
      const existing = editingId ? state.clients.find((c) => c.id === editingId) : undefined;
      onSubmit(
        {
          kind: 'clients',
          data: {
            id: existing?.id ?? generateId('cli'),
            name: str('name').trim(),
            contactPerson: str('contactPerson').trim(),
            email: str('email').trim(),
            phone: str('phone').trim(),
            segment: (str('segment') || 'SMB') as Client['segment'],
            status: (str('status') || 'active') as Client['status'],
            ownerId: str('ownerId'),
            city: str('city').trim(),
            notes: str('notes').trim(),
            interactions: existing?.interactions ?? [],
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        },
        isEdit,
      );
    } else if (moduleId === 'marketing') {
      if (!str('name').trim()) return setError('Укажите название рекламного канала.');
      const existing = editingId ? state.marketingChannels.find((m) => m.id === editingId) : undefined;
      const leadsCount = Math.max(0, Math.round(num('leadsCount')));
      const convertedCount = Math.max(0, Math.min(leadsCount, Math.round(num('convertedCount'))));
      onSubmit(
        {
          kind: 'marketing',
          data: {
            id: existing?.id ?? generateId('mkt'),
            name: str('name').trim(),
            type: (str('type') || 'PPC') as MarketingChannel['type'],
            budget: Math.max(0, num('budget')),
            leadsCount,
            convertedCount,
            status: (str('status') || 'active') as MarketingChannel['status'],
            ownerId: str('ownerId'),
            notes: str('notes').trim(),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        },
        isEdit,
      );
    } else if (moduleId === 'products') {
      if (!str('name').trim()) return setError('Укажите наименование продукта или услуги.');
      const price = num('price');
      if (!Number.isFinite(price) || price <= 0) return setError('Цена должна быть больше 0.');
      const existing = editingId ? state.products.find((p) => p.id === editingId) : undefined;
      onSubmit(
        {
          kind: 'products',
          data: {
            id: existing?.id ?? generateId('prd'),
            sku: str('sku').trim() || `VG-${Date.now().toString().slice(-4)}`,
            name: str('name').trim(),
            category: str('category').trim() || 'Прочее',
            price,
            cost: Math.max(0, num('cost')),
            unit: str('unit').trim() || 'шт.',
            active: Boolean(form.active),
            description: str('description').trim(),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        },
        isEdit,
      );
    } else if (moduleId === 'orders') {
      if (!str('number').trim()) return setError('Укажите номер заказа.');
      if (!str('clientId')) return setError('Выберите клиента.');
      if (orderItems.length === 0) return setError('Добавьте хотя бы одну позицию в состав заказа.');
      const existing = editingId ? state.orders.find((o) => o.id === editingId) : undefined;
      const totalAmount = calculateOrderTotal(orderItems);
      onSubmit(
        {
          kind: 'orders',
          data: {
            id: existing?.id ?? generateId('ord'),
            number: str('number').trim(),
            clientId: str('clientId'),
            dealId: str('dealId') || undefined,
            items: orderItems,
            totalAmount,
            status: (str('status') || 'new') as OrderStatus,
            dueDate: str('dueDate') || today,
            ownerId: str('ownerId'),
            notes: str('notes').trim(),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        },
        isEdit,
      );
    } else if (moduleId === 'production') {
      if (!str('title').trim()) return setError('Укажите название производственного задания.');
      if (!str('orderId')) return setError('Привяжите задание к заказу.');
      const existing = editingId ? state.productionJobs.find((j) => j.id === editingId) : undefined;
      onSubmit(
        {
          kind: 'production',
          data: {
            id: existing?.id ?? generateId('prdjob'),
            code: str('code').trim() || `ПР-${Date.now().toString().slice(-3)}`,
            title: str('title').trim(),
            orderId: str('orderId'),
            stage: (str('stage') || 'queue') as ProductionStage,
            dueDate: str('dueDate') || today,
            assigneeId: str('assigneeId'),
            progress: Math.max(0, Math.min(100, Math.round(num('progress')))),
            notes: str('notes').trim(),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        },
        isEdit,
      );
    } else if (moduleId === 'finance') {
      if (!str('description').trim()) return setError('Укажите назначение финансовой операции.');
      const amount = num('amount');
      if (!Number.isFinite(amount) || amount <= 0) return setError('Сумма операции должна быть больше 0.');
      const existing = editingId ? state.transactions.find((t) => t.id === editingId) : undefined;
      onSubmit(
        {
          kind: 'finance',
          data: {
            id: existing?.id ?? generateId('fin'),
            date: str('date') || today,
            type: (str('type') || 'income') as FinanceTransaction['type'],
            category: str('category').trim() || 'Прочее',
            description: str('description').trim(),
            amount,
            status: (str('status') || 'completed') as FinanceTransaction['status'],
            orderId: str('orderId') || undefined,
            clientId: str('clientId') || undefined,
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        },
        isEdit,
      );
    } else if (moduleId === 'employees') {
      if (!str('name').trim()) return setError('Укажите имя и фамилию сотрудника.');
      if (!str('role').trim()) return setError('Укажите должность.');
      const existing = editingId ? state.employees.find((e) => e.id === editingId) : undefined;
      onSubmit(
        {
          kind: 'employees',
          data: {
            id: existing?.id ?? generateId('emp'),
            name: str('name').trim(),
            role: str('role').trim(),
            department: str('department').trim() || 'Общее',
            email: str('email').trim(),
            phone: str('phone').trim(),
            status: (str('status') || 'active') as Employee['status'],
            notes: str('notes').trim(),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        },
        isEdit,
      );
    } else if (moduleId === 'tasks') {
      if (!str('title').trim()) return setError('Укажите заголовок задачи.');
      const existing = editingId ? state.tasks.find((t) => t.id === editingId) : undefined;
      onSubmit(
        {
          kind: 'tasks',
          data: {
            id: existing?.id ?? generateId('tsk'),
            title: str('title').trim(),
            moduleId: str('moduleId') || 'sales',
            assigneeId: str('assigneeId'),
            status: (str('status') || 'todo') as TaskStatus,
            priority: (str('priority') || 'medium') as TaskPriority,
            dueDate: str('dueDate') || today,
            relatedOrderId: str('relatedOrderId') || undefined,
            relatedClientId: str('relatedClientId') || undefined,
            description: str('description').trim(),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        },
        isEdit,
      );
    } else if (moduleId === 'documents') {
      if (!str('title').trim()) return setError('Укажите название документа.');
      const existing = editingId ? state.documents.find((d) => d.id === editingId) : undefined;
      onSubmit(
        {
          kind: 'documents',
          data: {
            id: existing?.id ?? generateId('doc'),
            number: str('number').trim() || `ДОК-${Date.now().toString().slice(-4)}`,
            title: str('title').trim(),
            category: (str('category') || 'contract') as DocumentCategory,
            clientId: str('clientId') || undefined,
            orderId: str('orderId') || undefined,
            ownerId: str('ownerId'),
            status: (str('status') || 'draft') as BusinessDocument['status'],
            summary: str('summary').trim(),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        },
        isEdit,
      );
    } else {
      if (!str('title').trim()) return setError('Укажите название записи.');
      const existing = editingId ? state.customItems.find((i) => i.id === editingId) : undefined;
      onSubmit(
        {
          kind: 'custom',
          data: {
            id: existing?.id ?? generateId('citem'),
            moduleId,
            title: str('title').trim(),
            status: (str('status') || 'active') as CustomItemStatus,
            value: Math.max(0, num('value')),
            assigneeId: str('assigneeId') || undefined,
            relatedClientId: str('relatedClientId') || undefined,
            relatedOrderId: str('relatedOrderId') || undefined,
            notes: str('notes').trim(),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        },
        isEdit,
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="entity-form-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-2xl border border-[#2C3445] bg-[#141821] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#252B37] px-6 py-4">
          <h2 id="entity-form-title" className="text-base font-semibold text-[#F1F5F9]">
            {titleText}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть форму"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#8590A5] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          {moduleId === 'sales' && (
            <>
              <div>
                <label className={LABEL_CLASS} htmlFor="deal-title">Название сделки *</label>
                <input id="deal-title" className={INPUT_CLASS} value={str('title')} onChange={(e) => setField('title', e.target.value)} placeholder="Например: Поставка стеллажей для склада" />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="deal-client">Клиент *</label>
                  <select id="deal-client" className={INPUT_CLASS} value={str('clientId')} onChange={(e) => setField('clientId', e.target.value)}>
                    {state.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="deal-amount">Сумма (₽) *</label>
                  <input id="deal-amount" type="number" className={`${INPUT_CLASS} font-mono`} value={str('amount')} onChange={(e) => setField('amount', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="deal-stage">Этап</label>
                  <select id="deal-stage" className={INPUT_CLASS} value={str('stage')} onChange={(e) => setField('stage', e.target.value)}>
                    {Object.entries(DEAL_STAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="deal-prob">Вероятность (%)</label>
                  <input id="deal-prob" type="number" min={0} max={100} className={`${INPUT_CLASS} font-mono`} value={str('probability')} onChange={(e) => setField('probability', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="deal-owner">Ответственный</label>
                  <select id="deal-owner" className={INPUT_CLASS} value={str('ownerId')} onChange={(e) => setField('ownerId', e.target.value)}>
                    {state.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="deal-channel">Источник (маркетинг)</label>
                  <select id="deal-channel" className={INPUT_CLASS} value={str('channelId')} onChange={(e) => setField('channelId', e.target.value)}>
                    <option value="">Прямое обращение</option>
                    {state.marketingChannels.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="deal-date">Ожидаемое закрытие</label>
                  <input id="deal-date" type="date" className={`${INPUT_CLASS} font-mono`} value={str('expectedCloseDate')} onChange={(e) => setField('expectedCloseDate', e.target.value)} />
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="deal-notes">Заметки</label>
                <textarea id="deal-notes" rows={3} className={TEXTAREA_CLASS} value={str('notes')} onChange={(e) => setField('notes', e.target.value)} />
              </div>
            </>
          )}

          {moduleId === 'clients' && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="cli-name">Компания *</label>
                  <input id="cli-name" className={INPUT_CLASS} value={str('name')} onChange={(e) => setField('name', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="cli-person">Контактное лицо *</label>
                  <input id="cli-person" className={INPUT_CLASS} value={str('contactPerson')} onChange={(e) => setField('contactPerson', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="cli-phone">Телефон</label>
                  <input id="cli-phone" className={INPUT_CLASS} value={str('phone')} onChange={(e) => setField('phone', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="cli-email">Email</label>
                  <input id="cli-email" type="email" className={INPUT_CLASS} value={str('email')} onChange={(e) => setField('email', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="cli-segment">Сегмент</label>
                  <select id="cli-segment" className={INPUT_CLASS} value={str('segment')} onChange={(e) => setField('segment', e.target.value)}>
                    <option value="Enterprise">Enterprise</option>
                    <option value="SMB">SMB</option>
                    <option value="Retail">Retail</option>
                    <option value="Partner">Partner</option>
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="cli-status">Статус</label>
                  <select id="cli-status" className={INPUT_CLASS} value={str('status')} onChange={(e) => setField('status', e.target.value)}>
                    {Object.entries(CLIENT_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="cli-city">Город</label>
                  <input id="cli-city" className={INPUT_CLASS} value={str('city')} onChange={(e) => setField('city', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="cli-owner">Ответственный</label>
                  <select id="cli-owner" className={INPUT_CLASS} value={str('ownerId')} onChange={(e) => setField('ownerId', e.target.value)}>
                    {state.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="cli-notes">Примечания</label>
                <textarea id="cli-notes" rows={3} className={TEXTAREA_CLASS} value={str('notes')} onChange={(e) => setField('notes', e.target.value)} />
              </div>
            </>
          )}

          {moduleId === 'marketing' && (
            <>
              <div>
                <label className={LABEL_CLASS} htmlFor="mkt-name">Название канала *</label>
                <input id="mkt-name" className={INPUT_CLASS} value={str('name')} onChange={(e) => setField('name', e.target.value)} />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="mkt-type">Тип</label>
                  <select id="mkt-type" className={INPUT_CLASS} value={str('type')} onChange={(e) => setField('type', e.target.value)}>
                    <option value="PPC">PPC</option>
                    <option value="SEO">SEO</option>
                    <option value="Email">Email</option>
                    <option value="Partner">Partner</option>
                    <option value="Events">Events</option>
                    <option value="Social">Social</option>
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="mkt-status">Статус</label>
                  <select id="mkt-status" className={INPUT_CLASS} value={str('status')} onChange={(e) => setField('status', e.target.value)}>
                    {Object.entries(CHANNEL_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="mkt-budget">Бюджет (₽)</label>
                  <input id="mkt-budget" type="number" className={`${INPUT_CLASS} font-mono`} value={str('budget')} onChange={(e) => setField('budget', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="mkt-owner">Ответственный</label>
                  <select id="mkt-owner" className={INPUT_CLASS} value={str('ownerId')} onChange={(e) => setField('ownerId', e.target.value)}>
                    {state.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="mkt-leads">Заявки (лиды)</label>
                  <input id="mkt-leads" type="number" min={0} className={`${INPUT_CLASS} font-mono`} value={str('leadsCount')} onChange={(e) => setField('leadsCount', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="mkt-conv">Сконвертировано в сделки</label>
                  <input id="mkt-conv" type="number" min={0} className={`${INPUT_CLASS} font-mono`} value={str('convertedCount')} onChange={(e) => setField('convertedCount', e.target.value)} />
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="mkt-notes">Описание</label>
                <textarea id="mkt-notes" rows={3} className={TEXTAREA_CLASS} value={str('notes')} onChange={(e) => setField('notes', e.target.value)} />
              </div>
            </>
          )}

          {moduleId === 'products' && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="prd-name">Наименование *</label>
                  <input id="prd-name" className={INPUT_CLASS} value={str('name')} onChange={(e) => setField('name', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="prd-sku">Артикул</label>
                  <input id="prd-sku" className={`${INPUT_CLASS} font-mono`} value={str('sku')} onChange={(e) => setField('sku', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="prd-cat">Категория</label>
                  <input id="prd-cat" className={INPUT_CLASS} value={str('category')} onChange={(e) => setField('category', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="prd-unit">Единица измерения</label>
                  <input id="prd-unit" className={INPUT_CLASS} value={str('unit')} onChange={(e) => setField('unit', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="prd-price">Цена продажи (₽) *</label>
                  <input id="prd-price" type="number" className={`${INPUT_CLASS} font-mono`} value={str('price')} onChange={(e) => setField('price', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="prd-cost">Себестоимость (₽)</label>
                  <input id="prd-cost" type="number" className={`${INPUT_CLASS} font-mono`} value={str('cost')} onChange={(e) => setField('cost', e.target.value)} />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={Boolean(form.active)}
                  onChange={(e) => setField('active', e.target.checked)}
                  className="h-4 w-4 rounded border-[#3B4659] bg-[#0B0D11]"
                />
                <span>Активная позиция (доступна в новых заказах)</span>
              </label>
              <div>
                <label className={LABEL_CLASS} htmlFor="prd-desc">Описание</label>
                <textarea id="prd-desc" rows={3} className={TEXTAREA_CLASS} value={str('description')} onChange={(e) => setField('description', e.target.value)} />
              </div>
            </>
          )}

          {moduleId === 'orders' && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="ord-num">Номер заказа *</label>
                  <input id="ord-num" className={`${INPUT_CLASS} font-mono`} value={str('number')} onChange={(e) => setField('number', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="ord-client">Клиент *</label>
                  <select id="ord-client" className={INPUT_CLASS} value={str('clientId')} onChange={(e) => setField('clientId', e.target.value)}>
                    {state.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="ord-status">Статус</label>
                  <select id="ord-status" className={INPUT_CLASS} value={str('status')} onChange={(e) => setField('status', e.target.value)}>
                    {Object.entries(ORDER_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="ord-due">Срок отгрузки</label>
                  <input id="ord-due" type="date" className={`${INPUT_CLASS} font-mono`} value={str('dueDate')} onChange={(e) => setField('dueDate', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="ord-deal">Основание (сделка)</label>
                  <select id="ord-deal" className={INPUT_CLASS} value={str('dealId')} onChange={(e) => setField('dealId', e.target.value)}>
                    <option value="">Без привязки к сделке</option>
                    {state.deals.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="ord-owner">Ответственный</label>
                  <select id="ord-owner" className={INPUT_CLASS} value={str('ownerId')} onChange={(e) => setField('ownerId', e.target.value)}>
                    {state.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>
              </div>

              <div className="rounded-xl border border-[#252B37] bg-[#0F1218] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#CBD5E1]">Состав заказа</span>
                  <button
                    type="button"
                    onClick={() => {
                      const prod = state.products[0];
                      if (!prod) return;
                      setOrderItems((prev) => [...prev, { productId: prod.id, quantity: 1, unitPrice: prod.price }]);
                    }}
                    className="flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Добавить позицию</span>
                  </button>
                </div>

                {orderItems.map((it, idx) => (
                  <div key={`${it.productId}-${idx}`} className="grid grid-cols-[1fr_72px_100px_32px] items-center gap-2">
                    <select
                      aria-label="Продукт позиции заказа"
                      className="h-8 rounded-lg border border-[#2B3445] bg-[#0B0D11] px-2 text-xs text-[#E6E9EF]"
                      value={it.productId}
                      onChange={(e) => {
                        const prod = state.products.find((p) => p.id === e.target.value);
                        setOrderItems((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, productId: e.target.value, unitPrice: prod?.price ?? row.unitPrice }
                              : row,
                          ),
                        );
                      }}
                    >
                      {state.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <input
                      type="number"
                      min={1}
                      aria-label="Количество"
                      className="h-8 rounded-lg border border-[#2B3445] bg-[#0B0D11] px-2 font-mono text-xs text-[#E6E9EF]"
                      value={it.quantity}
                      onChange={(e) =>
                        setOrderItems((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, quantity: Math.max(1, Number(e.target.value)) } : row)),
                        )
                      }
                    />
                    <span className="text-right font-mono text-xs tabular-nums text-[#C5CDDC]">
                      {formatCurrency(it.quantity * it.unitPrice)}
                    </span>
                    <button
                      type="button"
                      aria-label="Удалить позицию заказа"
                      onClick={() => setOrderItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="flex h-8 w-8 items-center justify-center rounded-md text-[#7D879C] hover:bg-white/10 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}

                <div className="flex items-center justify-between border-t border-[#252B37] pt-2 text-xs">
                  <span className="text-[#8E98AC]">Итоговая сумма</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-[#F1F5F9]">
                    {formatCurrency(calculateOrderTotal(orderItems))}
                  </span>
                </div>
              </div>

              <div>
                <label className={LABEL_CLASS} htmlFor="ord-notes">Комментарий</label>
                <textarea id="ord-notes" rows={2} className={TEXTAREA_CLASS} value={str('notes')} onChange={(e) => setField('notes', e.target.value)} />
              </div>
            </>
          )}

          {moduleId === 'production' && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="pj-code">Код задания</label>
                  <input id="pj-code" className={`${INPUT_CLASS} font-mono`} value={str('code')} onChange={(e) => setField('code', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="pj-order">Связанный заказ *</label>
                  <select id="pj-order" className={INPUT_CLASS} value={str('orderId')} onChange={(e) => setField('orderId', e.target.value)}>
                    {state.orders.map((o) => <option key={o.id} value={o.id}>{o.number}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="pj-title">Название работ *</label>
                <input id="pj-title" className={INPUT_CLASS} value={str('title')} onChange={(e) => setField('title', e.target.value)} />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="pj-stage">Этап производства</label>
                  <select id="pj-stage" className={INPUT_CLASS} value={str('stage')} onChange={(e) => setField('stage', e.target.value)}>
                    {Object.entries(PRODUCTION_STAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="pj-prog">Готовность (%)</label>
                  <input id="pj-prog" type="number" min={0} max={100} className={`${INPUT_CLASS} font-mono`} value={str('progress')} onChange={(e) => setField('progress', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="pj-due">Срок сдачи</label>
                  <input id="pj-due" type="date" className={`${INPUT_CLASS} font-mono`} value={str('dueDate')} onChange={(e) => setField('dueDate', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="pj-emp">Ответственный</label>
                  <select id="pj-emp" className={INPUT_CLASS} value={str('assigneeId')} onChange={(e) => setField('assigneeId', e.target.value)}>
                    {state.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="pj-notes">Технические примечания</label>
                <textarea id="pj-notes" rows={3} className={TEXTAREA_CLASS} value={str('notes')} onChange={(e) => setField('notes', e.target.value)} />
              </div>
            </>
          )}

          {moduleId === 'finance' && (
            <>
              <div>
                <label className={LABEL_CLASS} htmlFor="fin-desc">Назначение операции *</label>
                <input id="fin-desc" className={INPUT_CLASS} value={str('description')} onChange={(e) => setField('description', e.target.value)} />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="fin-type">Тип операции</label>
                  <select id="fin-type" className={INPUT_CLASS} value={str('type')} onChange={(e) => setField('type', e.target.value)}>
                    <option value="income">Доход (поступление)</option>
                    <option value="expense">Расход (списание)</option>
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="fin-amount">Сумма (₽) *</label>
                  <input id="fin-amount" type="number" className={`${INPUT_CLASS} font-mono`} value={str('amount')} onChange={(e) => setField('amount', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="fin-cat">Категория</label>
                  <input id="fin-cat" className={INPUT_CLASS} value={str('category')} onChange={(e) => setField('category', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="fin-date">Дата</label>
                  <input id="fin-date" type="date" className={`${INPUT_CLASS} font-mono`} value={str('date')} onChange={(e) => setField('date', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="fin-status">Статус</label>
                  <select id="fin-status" className={INPUT_CLASS} value={str('status')} onChange={(e) => setField('status', e.target.value)}>
                    <option value="completed">Проведена (факт)</option>
                    <option value="planned">Запланирована (план)</option>
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="fin-order">Привязка к заказу</label>
                  <select id="fin-order" className={INPUT_CLASS} value={str('orderId')} onChange={(e) => setField('orderId', e.target.value)}>
                    <option value="">Без привязки</option>
                    {state.orders.map((o) => <option key={o.id} value={o.id}>{o.number}</option>)}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className={LABEL_CLASS} htmlFor="fin-client">Контрагент (клиент)</label>
                  <select id="fin-client" className={INPUT_CLASS} value={str('clientId')} onChange={(e) => setField('clientId', e.target.value)}>
                    <option value="">Без привязки</option>
                    {state.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
            </>
          )}

          {moduleId === 'employees' && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="emp-name">ФИО *</label>
                  <input id="emp-name" className={INPUT_CLASS} value={str('name')} onChange={(e) => setField('name', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="emp-role">Должность *</label>
                  <input id="emp-role" className={INPUT_CLASS} value={str('role')} onChange={(e) => setField('role', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="emp-dept">Подразделение</label>
                  <input id="emp-dept" className={INPUT_CLASS} value={str('department')} onChange={(e) => setField('department', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="emp-status">Статус</label>
                  <select id="emp-status" className={INPUT_CLASS} value={str('status')} onChange={(e) => setField('status', e.target.value)}>
                    {Object.entries(EMPLOYEE_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="emp-email">Email</label>
                  <input id="emp-email" type="email" className={INPUT_CLASS} value={str('email')} onChange={(e) => setField('email', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="emp-phone">Телефон</label>
                  <input id="emp-phone" className={INPUT_CLASS} value={str('phone')} onChange={(e) => setField('phone', e.target.value)} />
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="emp-notes">Зона ответственности</label>
                <textarea id="emp-notes" rows={3} className={TEXTAREA_CLASS} value={str('notes')} onChange={(e) => setField('notes', e.target.value)} />
              </div>
            </>
          )}

          {moduleId === 'tasks' && (
            <>
              <div>
                <label className={LABEL_CLASS} htmlFor="tsk-title">Название задачи *</label>
                <input id="tsk-title" className={INPUT_CLASS} value={str('title')} onChange={(e) => setField('title', e.target.value)} />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="tsk-mod">Модуль</label>
                  <select id="tsk-mod" className={INPUT_CLASS} value={str('moduleId')} onChange={(e) => setField('moduleId', e.target.value)}>
                    {state.modules.filter((m) => m.id !== 'company' && m.id !== 'analytics').map((m) => (
                      <option key={m.id} value={m.id}>{m.shortName}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="tsk-emp">Исполнитель</label>
                  <select id="tsk-emp" className={INPUT_CLASS} value={str('assigneeId')} onChange={(e) => setField('assigneeId', e.target.value)}>
                    {state.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="tsk-status">Статус</label>
                  <select id="tsk-status" className={INPUT_CLASS} value={str('status')} onChange={(e) => setField('status', e.target.value)}>
                    {Object.entries(TASK_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="tsk-prio">Приоритет</label>
                  <select id="tsk-prio" className={INPUT_CLASS} value={str('priority')} onChange={(e) => setField('priority', e.target.value)}>
                    {Object.entries(TASK_PRIORITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="tsk-due">Срок</label>
                  <input id="tsk-due" type="date" className={`${INPUT_CLASS} font-mono`} value={str('dueDate')} onChange={(e) => setField('dueDate', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="tsk-order">Связанный заказ</label>
                  <select id="tsk-order" className={INPUT_CLASS} value={str('relatedOrderId')} onChange={(e) => setField('relatedOrderId', e.target.value)}>
                    <option value="">Без привязки</option>
                    {state.orders.map((o) => <option key={o.id} value={o.id}>{o.number}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="tsk-desc">Описание</label>
                <textarea id="tsk-desc" rows={3} className={TEXTAREA_CLASS} value={str('description')} onChange={(e) => setField('description', e.target.value)} />
              </div>
            </>
          )}

          {moduleId === 'documents' && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="doc-num">Номер документа</label>
                  <input id="doc-num" className={`${INPUT_CLASS} font-mono`} value={str('number')} onChange={(e) => setField('number', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="doc-cat">Категория</label>
                  <select id="doc-cat" className={INPUT_CLASS} value={str('category')} onChange={(e) => setField('category', e.target.value)}>
                    {Object.entries(DOC_CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="doc-title">Название документа *</label>
                <input id="doc-title" className={INPUT_CLASS} value={str('title')} onChange={(e) => setField('title', e.target.value)} />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="doc-status">Статус</label>
                  <select id="doc-status" className={INPUT_CLASS} value={str('status')} onChange={(e) => setField('status', e.target.value)}>
                    {Object.entries(DOC_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="doc-owner">Ответственный</label>
                  <select id="doc-owner" className={INPUT_CLASS} value={str('ownerId')} onChange={(e) => setField('ownerId', e.target.value)}>
                    {state.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="doc-client">Клиент</label>
                  <select id="doc-client" className={INPUT_CLASS} value={str('clientId')} onChange={(e) => setField('clientId', e.target.value)}>
                    <option value="">Без привязки</option>
                    {state.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="doc-order">Заказ</label>
                  <select id="doc-order" className={INPUT_CLASS} value={str('orderId')} onChange={(e) => setField('orderId', e.target.value)}>
                    <option value="">Без привязки</option>
                    {state.orders.map((o) => <option key={o.id} value={o.id}>{o.number}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="doc-sum">Краткое содержание</label>
                <textarea id="doc-sum" rows={3} className={TEXTAREA_CLASS} value={str('summary')} onChange={(e) => setField('summary', e.target.value)} />
              </div>
            </>
          )}

          {!['sales', 'clients', 'marketing', 'products', 'orders', 'production', 'finance', 'employees', 'tasks', 'documents'].includes(moduleId) && (
            <>
              <div>
                <label className={LABEL_CLASS} htmlFor="cust-title">Название объекта *</label>
                <input id="cust-title" className={INPUT_CLASS} value={str('title')} onChange={(e) => setField('title', e.target.value)} />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="cust-status">Статус</label>
                  <select id="cust-status" className={INPUT_CLASS} value={str('status')} onChange={(e) => setField('status', e.target.value)}>
                    {Object.entries(CUSTOM_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="cust-value">Оценка / сумма (₽)</label>
                  <input id="cust-value" type="number" className={`${INPUT_CLASS} font-mono`} value={str('value')} onChange={(e) => setField('value', e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="cust-emp">Ответственный</label>
                  <select id="cust-emp" className={INPUT_CLASS} value={str('assigneeId')} onChange={(e) => setField('assigneeId', e.target.value)}>
                    <option value="">Не назначен</option>
                    {state.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="cust-client">Связанный клиент</label>
                  <select id="cust-client" className={INPUT_CLASS} value={str('relatedClientId')} onChange={(e) => setField('relatedClientId', e.target.value)}>
                    <option value="">Без привязки</option>
                    {state.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="cust-notes">Описание</label>
                <textarea id="cust-notes" rows={3} className={TEXTAREA_CLASS} value={str('notes')} onChange={(e) => setField('notes', e.target.value)} />
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-[#252B37] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#2B3445] bg-[#191E29] px-4 py-2 text-xs font-medium text-[#CBD5E1] hover:bg-[#222938]"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              {editingId ? 'Сохранить изменения' : 'Создать запись'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
