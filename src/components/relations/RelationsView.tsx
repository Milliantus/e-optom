import React, { useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, Link2 } from 'lucide-react';
import { ModuleId, WorkspaceState } from '../../types/business';
import { getEdgeFlowSummary } from '../../utils/calculations';
import { formatCompactCurrency } from '../../utils/formatters';
import { ORDER_STATUS_LABELS, PRODUCTION_STAGE_LABELS } from '../../utils/moduleMeta';

interface RelationsViewProps {
  state: WorkspaceState;
  onNavigateEntity: (moduleId: ModuleId, entityId: string) => void;
  onOpenModule: (moduleId: ModuleId) => void;
}

export function RelationsView({
  state,
  onNavigateEntity,
  onOpenModule,
}: RelationsViewProps) {
  const [kindFilter, setKindFilter] = useState<'all' | 'process' | 'data'>('all');

  const processChains = useMemo(() => {
    return state.orders.map((order) => {
      const client = state.clients.find((c) => c.id === order.clientId);
      const deal = order.dealId ? state.deals.find((d) => d.id === order.dealId) : undefined;
      const channel = deal?.channelId
        ? state.marketingChannels.find((m) => m.id === deal.channelId)
        : undefined;
      const job = state.productionJobs.find((j) => j.orderId === order.id);
      const txs = state.transactions.filter((t) => t.orderId === order.id);
      const docs = state.documents.filter((d) => d.orderId === order.id);
      return { order, client, deal, channel, job, txs, docs };
    });
  }, [state]);

  const edges = useMemo(() => {
    return state.edges.filter((e) => {
      if (e.kind === 'hub') return false;
      if (kindFilter === 'all') return true;
      return e.kind === kindFilter;
    });
  }, [state.edges, kindFilter]);

  return (
    <main className="h-full overflow-y-auto bg-[#0B0D11]">
      <div className="mx-auto max-w-[1200px] px-5 py-6 sm:px-8 sm:py-8 space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#F1F5F9]">
              Связи между модулями
            </h1>
            <p className="mt-1 text-sm text-[#8E98AC]">
              Сквозные цепочки бизнес-процессов от маркетингового канала до производства, документов и финансов.
            </p>
          </div>
          <div className="flex items-center rounded-lg border border-[#252B37] bg-[#12151B] p-0.5 self-start">
            {([
              { key: 'all', label: 'Все потоки' },
              { key: 'process', label: 'Процессы' },
              { key: 'data', label: 'Данные' },
            ] as const).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setKindFilter(tab.key)}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  kindFilter === tab.key
                    ? 'bg-[#202736] text-white'
                    : 'text-[#8590A5] hover:text-[#E2E8F0]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* End-to-End Chains */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-[#E2E8F0]">
            Сквозные цепочки заказов ({processChains.length})
          </h2>
          <div className="space-y-3">
            {processChains.map(({ order, client, deal, channel, job, txs, docs }) => {
              const paidSum = txs
                .filter((t) => t.type === 'income' && t.status === 'completed')
                .reduce((s, t) => s + t.amount, 0);
              return (
                <div
                  key={order.id}
                  className="rounded-xl border border-[#252B37] bg-[#12151B] p-4"
                >
                  <div className="flex flex-wrap items-center gap-y-2.5 gap-x-2 text-xs">
                    {channel && (
                      <button
                        type="button"
                        onClick={() => onNavigateEntity('marketing', channel.id)}
                        className="rounded-lg border border-[#273041] bg-[#171B24] px-3 py-1.5 text-left hover:border-blue-500/60"
                      >
                        <div className="text-[10px] text-[#7D879C]">Маркетинг</div>
                        <div className="font-medium text-[#E2E8F0]">{channel.name}</div>
                      </button>
                    )}

                    {deal && (
                      <span className="inline-flex items-center gap-2">
                        {channel && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#5E6A82]" />}
                        <button
                          type="button"
                          onClick={() => onNavigateEntity('sales', deal.id)}
                          className="rounded-lg border border-[#273041] bg-[#171B24] px-3 py-1.5 text-left hover:border-blue-500/60"
                        >
                          <div className="text-[10px] text-[#7D879C]">Сделка</div>
                          <div className="font-medium text-[#E2E8F0]">{deal.title}</div>
                        </button>
                      </span>
                    )}

                    {client && (
                      <span className="inline-flex items-center gap-2">
                        {(channel || deal) && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#5E6A82]" />}
                        <button
                          type="button"
                          onClick={() => onNavigateEntity('clients', client.id)}
                          className="rounded-lg border border-[#273041] bg-[#171B24] px-3 py-1.5 text-left hover:border-blue-500/60"
                        >
                          <div className="text-[10px] text-[#7D879C]">Клиент</div>
                          <div className="font-medium text-[#E2E8F0]">{client.name}</div>
                        </button>
                      </span>
                    )}

                    <span className="inline-flex items-center gap-2">
                      {(channel || deal || client) && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#5E6A82]" />}
                      <button
                        type="button"
                        onClick={() => onNavigateEntity('orders', order.id)}
                        className="rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-left hover:border-blue-400"
                      >
                        <div className="text-[10px] text-blue-300">Заказ · {ORDER_STATUS_LABELS[order.status]}</div>
                        <div className="font-mono font-semibold text-white">
                          {order.number} · {formatCompactCurrency(order.totalAmount)}
                        </div>
                      </button>
                    </span>

                    {job && (
                      <span className="inline-flex items-center gap-2">
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#5E6A82]" />
                        <button
                          type="button"
                          onClick={() => onNavigateEntity('production', job.id)}
                          className="rounded-lg border border-[#273041] bg-[#171B24] px-3 py-1.5 text-left hover:border-blue-500/60"
                        >
                          <div className="text-[10px] text-[#7D879C]">Производство</div>
                          <div className="font-medium text-[#E2E8F0]">
                            {job.code} · {PRODUCTION_STAGE_LABELS[job.stage]} ({job.progress}%)
                          </div>
                        </button>
                      </span>
                    )}

                    <span className="inline-flex items-center gap-2">
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#5E6A82]" />
                      <button
                        type="button"
                        onClick={() => onOpenModule('finance')}
                        className="rounded-lg border border-[#273041] bg-[#171B24] px-3 py-1.5 text-left hover:border-blue-500/60"
                      >
                        <div className="text-[10px] text-[#7D879C]">Финансы ({txs.length} опер.)</div>
                        <div className="font-mono font-medium text-emerald-400">
                          Оплачено {formatCompactCurrency(paidSum)}
                        </div>
                      </button>
                    </span>

                    {docs.length > 0 && (
                      <span className="inline-flex items-center gap-2">
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#5E6A82]" />
                        <button
                          type="button"
                          onClick={() => onNavigateEntity('documents', docs[0].id)}
                          className="rounded-lg border border-[#273041] bg-[#171B24] px-3 py-1.5 text-left hover:border-blue-500/60"
                        >
                          <div className="text-[10px] text-[#7D879C]">Документы</div>
                          <div className="font-medium text-[#E2E8F0]">{docs.length} привязано</div>
                        </button>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Cross-Module Edge Registry */}
        <section className="overflow-hidden rounded-xl border border-[#252B37] bg-[#12151B]">
          <div className="flex items-center gap-2 border-b border-[#252B37] px-5 py-4">
            <Link2 className="h-4 w-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Реестр связей между модулями</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[#252B37] bg-[#0F1218] text-[11px] font-medium text-[#8590A5]">
                  <th className="px-5 py-3">Источник</th>
                  <th className="px-4 py-3">Связь</th>
                  <th className="px-4 py-3">Приёмник</th>
                  <th className="px-4 py-3">Тип</th>
                  <th className="px-5 py-3 text-right">Актуальный поток</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2430] text-[13px]">
                {edges.map((edge) => {
                  const fromNode = state.modules.find((m) => m.id === edge.from);
                  const toNode = state.modules.find((m) => m.id === edge.to);
                  const flow = getEdgeFlowSummary(state, edge);
                  return (
                    <tr key={edge.id} className="hover:bg-[#171C26]">
                      <td className="px-5 py-3">
                        <button
                          type="button"
                          onClick={() => onOpenModule(edge.from)}
                          className="inline-flex items-center gap-1 font-medium text-[#E2E8F0] hover:text-blue-300"
                        >
                          <span>{fromNode?.shortName ?? edge.from}</span>
                          <ArrowUpRight className="h-3.5 w-3.5 text-[#707B92]" />
                        </button>
                      </td>
                      <td className="px-4 py-3 text-[#9AA5B9]">{edge.label}</td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => onOpenModule(edge.to)}
                          className="inline-flex items-center gap-1 font-medium text-[#E2E8F0] hover:text-blue-300"
                        >
                          <span>{toNode?.shortName ?? edge.to}</span>
                          <ArrowUpRight className="h-3.5 w-3.5 text-[#707B92]" />
                        </button>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#8590A5]">
                        {edge.kind === 'process' ? 'Бизнес-процесс' : 'Поток данных'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-[#CBD5E1]">
                        {flow.metric}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
