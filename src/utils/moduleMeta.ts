import type { ComponentType, CSSProperties } from 'react';
import {
  BadgeCheck,
  BarChart3,
  Boxes,
  Building2,
  CheckSquare,
  Compass,
  Cpu,
  Factory,
  FileText,
  Globe,
  Headphones,
  Layers,
  Megaphone,
  Package,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  ChannelStatus,
  ClientStatus,
  CustomItemStatus,
  DealStage,
  DocumentCategory,
  OrderStatus,
  ProductionStage,
  TaskPriority,
  TaskStatus,
} from '../types/business';

export const MODULE_ICONS: Record<string, ComponentType<{ className?: string; style?: CSSProperties }>> = {
  building: Building2,
  megaphone: Megaphone,
  'trending-up': TrendingUp,
  users: Users,
  package: Package,
  'shopping-cart': ShoppingCart,
  factory: Factory,
  wallet: Wallet,
  'bar-chart-3': BarChart3,
  'file-text': FileText,
  'check-square': CheckSquare,
  'badge-check': BadgeCheck,
  truck: Truck,
  boxes: Boxes,
  headphones: Headphones,
  shield: ShieldCheck,
  layers: Layers,
  globe: Globe,
  cpu: Cpu,
  compass: Compass,
};

export const ICON_CHOICES = [
  { key: 'truck', label: 'Логистика' },
  { key: 'boxes', label: 'Склад' },
  { key: 'headphones', label: 'Поддержка' },
  { key: 'shield', label: 'Безопасность' },
  { key: 'layers', label: 'Проекты' },
  { key: 'globe', label: 'Филиалы' },
  { key: 'cpu', label: 'ИТ-системы' },
  { key: 'compass', label: 'Стратегия' },
];

export const ACCENT_CHOICES = [
  { color: '#3B82F6', label: 'Кобальт' },
  { color: '#10B981', label: 'Изумруд' },
  { color: '#F59E0B', label: 'Янтарь' },
  { color: '#8B5CF6', label: 'Индиго' },
  { color: '#06B6D4', label: 'Циан' },
  { color: '#F97316', label: 'Медь' },
  { color: '#EC4899', label: 'Маджента' },
];

export function getModuleIcon(iconKey: string): ComponentType<{ className?: string; style?: CSSProperties }> {
  return MODULE_ICONS[iconKey] ?? Layers;
}

export const DEAL_STAGE_LABELS: Record<DealStage, string> = {
  lead: 'Лид',
  qualification: 'Квалификация',
  proposal: 'Предложение',
  negotiation: 'Переговоры',
  won: 'Выиграна',
  lost: 'Закрыта (отказ)',
};

export const CLIENT_STATUS_LABELS: Record<ClientStatus, string> = {
  active: 'Активный',
  prospect: 'Потенциальный',
  paused: 'На паузе',
};

export const CHANNEL_STATUS_LABELS: Record<ChannelStatus, string> = {
  active: 'Активен',
  testing: 'Тестирование',
  paused: 'Пауза',
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'Новый',
  confirmed: 'Подтверждён',
  in_production: 'В производстве',
  ready: 'Готов к отгрузке',
  shipped: 'Отгружен',
  cancelled: 'Отменён',
};

export const PRODUCTION_STAGE_LABELS: Record<ProductionStage, string> = {
  queue: 'Очередь',
  materials: 'Материалы',
  assembly: 'Сборка',
  qc: 'Контроль ОТК',
  done: 'Выпущено',
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'К выполнению',
  in_progress: 'В работе',
  review: 'На проверке',
  done: 'Выполнено',
};

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Низкий',
  medium: 'Средний',
  high: 'Высокий',
};

export const DOC_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  contract: 'Договор',
  act: 'Акт',
  invoice: 'Счёт',
  spec: 'Спецификация',
  regulation: 'Регламент',
};

export const DOC_STATUS_LABELS: Record<'draft' | 'review' | 'signed' | 'archived', string> = {
  draft: 'Черновик',
  review: 'Согласование',
  signed: 'Подписан',
  archived: 'Архив',
};

export const EMPLOYEE_STATUS_LABELS: Record<'active' | 'vacation' | 'inactive', string> = {
  active: 'В штате',
  vacation: 'В отпуске',
  inactive: 'Не активен',
};

export const CUSTOM_STATUS_LABELS: Record<CustomItemStatus, string> = {
  active: 'Активно',
  in_progress: 'В работе',
  paused: 'Пауза',
  done: 'Завершено',
};
