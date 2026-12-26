import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Check,
  Loader2,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  AgentActionRequest,
  AiProposedActionDto,
  IntegrationHealthResponse,
} from '../../types/ai';
import { ModuleId, WorkspaceState } from '../../types/business';
import { detectCompanyAlerts } from '../../services/agentContextService';
import { formatDateTime } from '../../utils/formatters';

interface CompanyAiDrawerProps {
  open: boolean;
  state: WorkspaceState;
  health: IntegrationHealthResponse | null;
  asking: boolean;
  onClose: () => void;
  onAskAi: (question: string) => Promise<void>;
  onNavigateEntity: (moduleId: ModuleId, entityId?: string) => void;
  onQueueProposedAction: (action: AiProposedActionDto) => void;
  onApproveAction: (approvalId: string) => void;
  onRejectAction: (approvalId: string) => void;
  onOpenAiCenter: (tab?: 'overview' | 'comms' | 'automations' | 'approvals' | 'permissions') => void;
}

type DrawerTab = 'chat' | 'signals' | 'approvals';

const QUICK_PROMPTS = [
  'Что происходит в компании сейчас?',
  'Какие лиды и сделки без внимания?',
  'Какие заказы под риском и почему?',
  'Что блокирует производство?',
  'На чём мне сфокусироваться сегодня?',
];

const SEVERITY_LABELS: Record<'critical' | 'warning' | 'info', { label: string; className: string }> = {
  critical: { label: 'Критично', className: 'text-rose-400' },
  warning: { label: 'Внимание', className: 'text-amber-400' },
  info: { label: 'Инфо', className: 'text-sky-400' },
};

export function CompanyAiDrawer({
  open,
  state,
  health,
  asking,
  onClose,
  onAskAi,
  onNavigateEntity,
  onQueueProposedAction,
  onApproveAction,
  onRejectAction,
  onOpenAiCenter,
}: CompanyAiDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>('chat');
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  const alerts = useMemo(() => detectCompanyAlerts(state), [state]);
  const pendingApprovals = useMemo(
    () => state.ai.approvals.filter((a) => a.status === 'pending'),
    [state.ai.approvals],
  );
  const criticalCount = alerts.filter((a) => a.severity === 'critical').length;

  const moduleNameMap = useMemo(
    () => new Map(state.modules.map((m) => [m.id, m.shortName || m.name])),
    [state.modules],
  );

  if (!open) return null;

  const handleSubmit = async (questionText?: string) => {
    const q = (questionText ?? input).trim();
    if (!q || asking) return;
    if (!questionText) setInput('');
    setTab('chat');
    await onAskAi(q);
    window.setTimeout(() => {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const geminiConfigured = health?.ai.configured ?? false;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-label="Панель Company AI"
        className="flex h-full w-full max-w-[460px] flex-col border-l border-[#252B37] bg-[#101319] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#252B37] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-500/30 bg-blue-500/10 text-blue-400">
              <Bot className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-[#F1F5F9]">Company AI</h2>
              <p className="truncate text-[11px] text-[#8E98AC]">
                {health === null
                  ? 'Проверка подключения к серверу…'
                  : geminiConfigured
                    ? `${health.database?.ok ? `SQLite v${health.database.version}` : 'Локальный режим'} · ${health.worker?.toolsCount ?? 0} инстр. · ${health.ai.model}`
                    : 'Gemini API не настроен (нужен GEMINI_API_KEY)'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAiCenter(tab === 'approvals' ? 'approvals' : 'overview');
              }}
              className="whitespace-nowrap rounded-lg border border-[#252B37] px-2.5 py-1.5 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#3A4559] hover:text-white"
            >
              Открыть AI-центр
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть Company AI"
              className="rounded-lg p-1.5 text-[#8E98AC] transition-colors hover:bg-[#1B212D] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="grid shrink-0 grid-cols-3 border-b border-[#252B37] bg-[#0D1016] text-xs font-medium">
          {(
            [
              { key: 'chat', label: 'Диалог' },
              {
                key: 'signals',
                label: alerts.length > 0 ? `Сигналы (${alerts.length})` : 'Сигналы',
              },
              {
                key: 'approvals',
                label:
                  pendingApprovals.length > 0
                    ? `Одобрения (${pendingApprovals.length})`
                    : 'Одобрения',
              },
            ] as const
          ).map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`relative whitespace-nowrap py-2.5 text-center transition-colors ${
                  active ? 'text-white' : 'text-[#8E98AC] hover:text-[#CBD5E1]'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute right-4 bottom-0 left-4 h-[2px] rounded-full bg-blue-500" />
                )}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        {tab === 'chat' && (
          <>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {/* Live compact summary */}
              <div className="rounded-xl border border-[#252B37] bg-[#141821] px-3.5 py-2.5 text-xs text-[#9AA4B8]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#E6E9EF]">Срез системы</span>
                  <span className="tabular-nums text-[11px] text-[#7D879B]">
                    {criticalCount > 0 ? `${criticalCount} критич. · ` : ''}
                    {alerts.length} сигн. · {pendingApprovals.length} одобр.
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#8E98AC]">
                  {health?.database?.ok
                    ? `Авторизованная БД SQLite · Воркер: ${health.worker?.running ? 'активен' : 'остановлен'} · Очередь: ${health.worker?.queue.pending ?? 0}. Внешние каналы не подключены.`
                    : 'Ответы строятся по реальным данным модулей. Внешние каналы отправки не подключены.'}
                </p>
              </div>

              {state.ai.chatHistory.length === 0 ? (
                <div className="space-y-3 pt-2">
                  <p className="text-xs font-medium text-[#CBD5E1]">Быстрые вопросы по компании</p>
                  <div className="space-y-1.5">
                    {QUICK_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={asking}
                        onClick={() => void handleSubmit(prompt)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#252B37] bg-[#141821] px-3 py-2 text-left text-xs text-[#CBD5E1] transition-colors hover:border-blue-500/40 hover:bg-[#181E2B] hover:text-white disabled:opacity-50"
                      >
                        <span>{prompt}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#6B768B]" />
                      </button>
                    ))}
                  </div>
                  {health && !geminiConfigured && (
                    <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
                      Серверная переменная <code className="font-mono">GEMINI_API_KEY</code> не задана.
                      Локальные сигналы, очередь одобрений и правила автоматизации работают без API, но
                      ответы на свободные вопросы требуют настроенного ключа на сервере.
                    </div>
                  )}
                </div>
              ) : (
                state.ai.chatHistory.map((msg) => (
                  <div
                    key={msg.id}
                    className={`space-y-2 ${msg.role === 'user' ? 'flex flex-col items-end' : ''}`}
                  >
                    <div
                      className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-blue-600 text-white'
                          : msg.error
                            ? 'border border-rose-500/30 bg-rose-500/10 text-rose-200'
                            : 'border border-[#252B37] bg-[#141821] text-[#E6E9EF]'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                      {msg.executedTools && msg.executedTools.length > 0 && (
                        <div className="mt-2 space-y-1 border-t border-[#252B37] pt-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#7D879B]">
                            Выполненные инструменты сервера ({msg.executedTools.length})
                          </p>
                          <div className="space-y-1">
                            {msg.executedTools.map((tool, tIdx) => (
                              <div
                                key={`${msg.id}-tool-${tIdx}`}
                                className="flex items-start justify-between gap-2 rounded-md bg-[#0E1117] px-2 py-1 text-[11px]"
                              >
                                <div className="min-w-0">
                                  <span className="font-mono text-[#CBD5E1]">{tool.name}</span>
                                  <p className="truncate text-[10px] text-[#7D879B]">{tool.summary}</p>
                                </div>
                                <span
                                  className={`shrink-0 font-mono text-[10px] ${
                                    tool.status === 'delivered_externally'
                                      ? 'text-emerald-300'
                                      : tool.status === 'executed' || tool.status === 'ok'
                                        ? 'text-emerald-400'
                                        : tool.status === 'approval_required'
                                          ? 'text-amber-400'
                                          : 'text-rose-400'
                                  }`}
                                >
                                  {tool.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {msg.reasoning && (
                        <p className="mt-2 border-t border-[#252B37] pt-2 text-[11px] text-[#8E98AC]">
                          <span className="font-medium text-[#A7B2C6]">Основание:</span> {msg.reasoning}
                        </p>
                      )}
                    </div>

                    {msg.insights && msg.insights.length > 0 && (
                      <div className="w-full space-y-1.5">
                        {msg.insights.map((ins, idx) => {
                          const sev = SEVERITY_LABELS[ins.severity] ?? SEVERITY_LABELS.info;
                          return (
                            <button
                              key={`${msg.id}-ins-${idx}`}
                              type="button"
                              onClick={() => {
                                onClose();
                                onNavigateEntity(ins.moduleId, ins.entityId);
                              }}
                              className="w-full rounded-lg border border-[#252B37] bg-[#12161E] px-3 py-2 text-left transition-colors hover:border-[#3A4559]"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className={`font-semibold ${sev.className}`}>{sev.label}</span>
                                <span className="text-[#7D879B]">
                                  {moduleNameMap.get(ins.moduleId) ?? ins.moduleId}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs font-medium text-[#E6E9EF]">{ins.title}</p>
                              <p className="mt-0.5 text-[11px] text-[#8E98AC]">{ins.detail}</p>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {msg.references && msg.references.length > 0 && (
                      <div className="flex w-full flex-wrap gap-1.5">
                        {msg.references.map((ref, idx) => (
                          <button
                            key={`${msg.id}-ref-${idx}`}
                            type="button"
                            onClick={() => {
                              onClose();
                              onNavigateEntity(ref.moduleId, ref.entityId);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-[#252B37] bg-[#141821] px-2 py-1 text-[11px] text-[#CBD5E1] transition-colors hover:border-blue-500/40 hover:text-white"
                          >
                            <span>{ref.label}</span>
                            <ArrowUpRight className="h-3 w-3 text-[#7D879B]" />
                          </button>
                        ))}
                      </div>
                    )}

                    {msg.proposedActions && msg.proposedActions.length > 0 && (
                      <div className="w-full space-y-1.5">
                        {msg.proposedActions.map((act, idx) => (
                          <div
                            key={`${msg.id}-act-${idx}`}
                            className="rounded-lg border border-blue-500/25 bg-blue-500/5 px-3 py-2.5 text-xs"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="font-medium text-[#E6E9EF]">{act.title}</p>
                                <p className="mt-0.5 text-[11px] text-[#9AA4B8]">{act.description}</p>
                              </div>
                              <span className="shrink-0 font-mono text-[10px] text-[#8E98AC]">
                                {act.permissionLevel}
                              </span>
                            </div>
                            <div className="mt-2 flex items-center justify-between gap-2">
                              <span className="text-[10px] text-[#7D879B]">{act.reasoning}</span>
                              <button
                                type="button"
                                onClick={() => onQueueProposedAction(act)}
                                className="whitespace-nowrap shrink-0 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-blue-500"
                              >
                                В очередь одобрений
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <span className="text-[10px] text-[#687387]">{formatDateTime(msg.timestamp)}</span>
                  </div>
                ))
              )}

              {asking && (
                <div className="flex items-center gap-2 rounded-xl border border-[#252B37] bg-[#141821] px-3.5 py-2.5 text-xs text-[#9AA4B8]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" />
                  Анализирую данные модулей через Gemini API…
                </div>
              )}
              <div ref={endRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSubmit();
              }}
              className="shrink-0 border-t border-[#252B37] bg-[#0D1016] p-3.5"
            >
              <div className="flex items-end gap-2">
                <textarea
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSubmit();
                    }
                  }}
                  placeholder="Спросите о сделках, заказах, производстве или финансах…"
                  className="flex-1 resize-none rounded-lg border border-[#252B37] bg-[#141821] px-3 py-2 text-xs text-[#E6E9EF] placeholder-[#687387] focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={asking || !input.trim()}
                  aria-label="Отправить вопрос"
                  className="flex h-[54px] w-11 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white transition-colors hover:bg-blue-500 disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </form>
          </>
        )}

        {tab === 'signals' && (
          <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
            <div className="flex items-center justify-between text-xs text-[#8E98AC]">
              <span>Обнаружено по живым данным</span>
              <span className="tabular-nums font-medium text-[#E6E9EF]">{alerts.length}</span>
            </div>
            {alerts.length === 0 ? (
              <div className="rounded-xl border border-[#252B37] bg-[#141821] p-4 text-xs text-[#8E98AC]">
                Критичных отклонений и рисков сейчас не найдено.
              </div>
            ) : (
              alerts.map((alert) => {
                const sev = SEVERITY_LABELS[alert.severity];
                return (
                  <button
                    key={alert.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateEntity(alert.moduleId, alert.entityId);
                    }}
                    className="w-full rounded-xl border border-[#252B37] bg-[#141821] p-3.5 text-left transition-colors hover:border-[#3A4559]"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={`inline-flex items-center gap-1 font-semibold ${sev.className}`}>
                        {alert.severity === 'critical' ? (
                          <ShieldAlert className="h-3.5 w-3.5" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        )}
                        {sev.label}
                      </span>
                      <span className="text-[#7D879B]">
                        {moduleNameMap.get(alert.moduleId) ?? alert.moduleId}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-[#E6E9EF]">{alert.title}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#9AA4B8]">{alert.detail}</p>
                    <p className="mt-1.5 text-[11px] text-[#7D879B]">
                      Рекомендация: {alert.recommendation}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        )}

        {tab === 'approvals' && (
          <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
            {pendingApprovals.length === 0 ? (
              <div className="rounded-xl border border-[#252B37] bg-[#141821] p-4 text-xs text-[#8E98AC]">
                Очередь одобрений пуста. Новые запросы появятся при срабатывании автоматизаций или
                предложений Company AI.
              </div>
            ) : (
              pendingApprovals.map((apr: AgentActionRequest) => (
                <div
                  key={apr.id}
                  className="space-y-2 rounded-xl border border-[#252B37] bg-[#141821] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-[#8E98AC]">{apr.permissionLevel}</span>
                    <span className="text-[#7D879B]">{formatDateTime(apr.createdAt)}</span>
                  </div>
                  <p className="font-semibold text-[#E6E9EF]">{apr.title}</p>
                  <p className="text-[11px] leading-relaxed text-[#9AA4B8]">{apr.description}</p>
                  <p className="rounded-lg bg-[#0E1117] px-2.5 py-1.5 text-[11px] text-[#8E98AC]">
                    {apr.reasoning}
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    {apr.targetEntityId ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateEntity(apr.moduleId, apr.targetEntityId);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300"
                      >
                        Открыть запись
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onRejectAction(apr.id)}
                        className="rounded-lg border border-[#2F394D] px-2.5 py-1.5 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E2533]"
                      >
                        Отклонить
                      </button>
                      <button
                        type="button"
                        onClick={() => onApproveAction(apr.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-500"
                      >
                        <Check className="h-3 w-3" />
                        Одобрить
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
