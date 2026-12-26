import {
  PermissionDecision,
  PermissionLevel,
  PermissionPolicy,
} from '../types/ai';

export const PERMISSION_LABELS: Record<PermissionLevel, { title: string; description: string }> = {
  read: {
    title: 'Чтение данных',
    description: 'Доступ к карточкам клиентов, сделок, заказов, производства, финансов и документов.',
  },
  analyze: {
    title: 'Анализ и прогнозирование',
    description: 'Расчёт рисков, отклонений KPI, узких мест и связей между модулями.',
  },
  draft: {
    title: 'Создание черновиков',
    description: 'Подготовка черновиков писем и ответов клиентам без внешней отправки.',
  },
  write: {
    title: 'Создание и изменение записей',
    description: 'Создание задач, изменение статусов сделок, заказов и рабочих заметок.',
  },
  workflow: {
    title: 'Запуск автоматизаций',
    description: 'Выполнение правил обработки событий и перераспределение приоритетов.',
  },
  external_message: {
    title: 'Внешние сообщения',
    description: 'Отправка сообщений клиентам через подключённые каналы (Email, Telegram, WhatsApp).',
  },
  sensitive: {
    title: 'Финансы и админ-действия',
    description: 'Критичные изменения финансовых операций, рисков, политик и прав доступа.',
  },
};

export function checkPermission(
  policy: PermissionPolicy,
  level: PermissionLevel,
): PermissionDecision {
  if (level === 'sensitive' && policy.sensitive === 'auto') {
    return 'approval';
  }
  return policy[level] ?? 'approval';
}

export function requiresHumanApproval(
  policy: PermissionPolicy,
  level: PermissionLevel,
): boolean {
  return checkPermission(policy, level) !== 'auto';
}
