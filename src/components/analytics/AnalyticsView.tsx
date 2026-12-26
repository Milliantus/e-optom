import React, { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { ModuleId, WorkspaceState } from '../../types/business';
import {
  calculateFinanceSummary,
  calculateMarketingSummary,
  calculateMonthlyFinance,
  calculateProductionBreakdown,
  calculateSalesFunnel,
  calculateSalesSummary,
} from '../../utils/calculations';
import {
  formatCompactCurrency,
  formatCurrency,
  formatMonthLabel,
  formatNumber,
  formatPercent,
} from '../../utils/formatters';

interface AnalyticsViewProps {
  state: WorkspaceState;
  onOpenModule: (moduleId: ModuleId) => void;
}

export function AnalyticsView({ state, onOpenModule }: AnalyticsViewProps) {
  const fin = useMemo(() => calculateFinanceSummary(state), [state]);
  const sales = useMemo(() => calculateSalesSummary(state), [state]);
  const mkt = useMemo(() => calculateMarketingSummary(state), [state]);
  const monthly = useMemo(() => calculateMonthlyFinance(state), [state]);
  const funnel = useMemo(() => calculateSalesFunnel(state), [state]);
  const production = useMemo(() => calculateProductionBreakdown(state), [state]);

  const maxMonthlyValue = Math.max(
    1,
    ...monthly.flatMap((m) => [m.income, m.expense]),
  );
  const maxFunnelAmount = Math.max(1, ...funnel.map((f) => f.amount));

  return (
    <main className="h-full overflow-y-auto bg-[#0B0D11]">
      <div className="mx-auto max-w-[1200px] px-5 py-6 sm:px-8 sm:py-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#F1F5F9]">
              Сводная аналитика
            </h1>
            <p className="mt-1 text-sm text-[#8E98AC]">
              Все показатели рассчитываются напрямую из текущих записей модулей {state.company.name}.
            </p>
          </div>
          <span className="text-xs text-[#7D879C]">
            Тестовый контур · обновлено из локальной базы
          </span>
        </div>

        {/* Executive KPI Grid */}
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#252B37] bg-[#252B37] lg:grid-cols-4">
          <div className="bg-[#12151B] px-5 py-4">
            <div className="text-xs text-[#8590A5]">Чистая прибыль</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#F1F5F9]">
              {formatCompactCurrency(fin.netProfit)}
            </div>
            <div className="mt-1 text-[11px] text-emerald-400">
              Рентабельность {formatPercent(fin.marginPercent)}
            </div>
          </div>
          <div className="bg-[#12151B] px-5 py-4">
            <div className="text-xs text-[#8590A5]">Фактическая выручка</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#F1F5F9]">
              {formatCompactCurrency(fin.completedIncome)}
            </div>
            <div className="mt-1 text-[11px] text-[#7D879C]">
              Расходы: {formatCompactCurrency(fin.completedExpense)}
            </div>
          </div>
          <div className="bg-[#12151B] px-5 py-4">
            <div className="text-xs text-[#8590A5]">Воронка продаж</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#F1F5F9]">
              {formatCompactCurrency(sales.pipelineAmount)}
            </div>
            <div className="mt-1 text-[11px] text-[#7D879C]">
              Прогноз: {formatCompactCurrency(sales.weightedForecast)}
            </div>
          </div>
          <div className="bg-[#12151B] px-5 py-4">
            <div className="text-xs text-[#8590A5]">Конверсия маркетинга</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#F1F5F9]">
              {formatPercent(mkt.conversionRate)}
            </div>
            <div className="mt-1 text-[11px] text-[#7D879C]">
              {formatNumber(mkt.totalConverted)} из {formatNumber(mkt.totalLeads)} лидов
            </div>
          </div>
        </div>

        {/* Charts Row */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Revenue vs Expenses SVG Bar Chart */}
          <section className="rounded-xl border border-[#252B37] bg-[#12151B] p-5 lg:col-span-7">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#F1F5F9]">
                  Динамика доходов и расходов
                </h2>
                <p className="mt-0.5 text-xs text-[#8590A5]">
                  Проведённые финансовые операции по месяцам
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenModule('finance')}
                className="flex items-center gap-1 whitespace-nowrap text-xs font-medium text-blue-400 hover:text-blue-300"
              >
                <span>Финансы</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {monthly.length === 0 ? (
              <p className="py-16 text-center text-xs text-[#7D879C]">
                Добавьте проведённые операции в модуль «Финансы», чтобы построить график.
              </p>
            ) : (
              <div className="mt-6">
                <div className="flex h-[220px] items-end justify-around gap-4 border-b border-[#252B37] px-2 pb-1">
                  {monthly.map((m) => {
                    const incomeH = Math.max(4, Math.round((m.income / maxMonthlyValue) * 185));
                    const expenseH = Math.max(4, Math.round((m.expense / maxMonthlyValue) * 185));
                    return (
                      <div key={m.month} className="flex flex-1 flex-col items-center justify-end gap-2 max-w-[110px]">
                        <div className="flex w-full items-end justify-center gap-2">
                          <div className="flex flex-col items-center gap-1">
                            <span className="font-mono text-[10px] tabular-nums text-emerald-400">
                              {formatCompactCurrency(m.income).replace(' ₽', '')}
                            </span>
                            <div
                              style={{ height: `${incomeH}px` }}
                              title={`Доход: ${formatCurrency(m.income)}`}
                              className="w-7 rounded-t-md bg-emerald-500/80 transition-opacity hover:opacity-100"
                            />
                          </div>
                          <div className="flex flex-col items-center gap-1">
                            <span className="font-mono text-[10px] tabular-nums text-rose-400">
                              {formatCompactCurrency(m.expense).replace(' ₽', '')}
                            </span>
                            <div
                              style={{ height: `${expenseH}px` }}
                              title={`Расход: ${formatCurrency(m.expense)}`}
                              className="w-7 rounded-t-md bg-rose-500/75 transition-opacity hover:opacity-100"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-2.5 flex justify-around px-2">
                  {monthly.map((m) => (
                    <div key={m.month} className="flex-1 text-center text-xs text-[#9AA5B9] max-w-[110px]">
                      {formatMonthLabel(m.month)}
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-center justify-end gap-4 text-[11px] text-[#9AA5B9]">
                  <span>Зелёный — доходы</span>
                  <span aria-hidden="true">·</span>
                  <span>Красный — расходы</span>
                </div>
              </div>
            )}
          </section>

          {/* Sales Funnel */}
          <section className="rounded-xl border border-[#252B37] bg-[#12151B] p-5 lg:col-span-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#F1F5F9]">Воронка продаж</h2>
                <p className="mt-0.5 text-xs text-[#8590A5]">Распределение сделок по этапам</p>
              </div>
              <button
                type="button"
                onClick={() => onOpenModule('sales')}
                className="flex items-center gap-1 whitespace-nowrap text-xs font-medium text-blue-400 hover:text-blue-300"
              >
                <span>Продажи</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {funnel.map((row) => {
                const widthPct = row.amount > 0 ? Math.max(6, (row.amount / maxFunnelAmount) * 100) : 0;
                return (
                  <div key={row.stage}>
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-[#E2E8F0]">
                        {row.label}
                        <span className="ml-1.5 text-[#7D879C]">({row.count})</span>
                      </span>
                      <span className="font-mono tabular-nums text-[#CBD5E1]">
                        {formatCompactCurrency(row.amount)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#1C2230]">
                      <div
                        style={{ width: `${widthPct}%` }}
                        className={`h-full rounded-full transition-all duration-300 ${
                          row.stage === 'won' ? 'bg-emerald-500' : 'bg-blue-500'
                        }`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Bottom Row: Marketing Table + Production Load */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="overflow-hidden rounded-xl border border-[#252B37] bg-[#12151B] lg:col-span-7">
            <div className="flex items-center justify-between border-b border-[#252B37] px-5 py-4">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Эффективность каналов маркетинга</h2>
              <button
                type="button"
                onClick={() => onOpenModule('marketing')}
                className="flex items-center gap-1 whitespace-nowrap text-xs font-medium text-blue-400 hover:text-blue-300"
              >
                <span>Маркетинг</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-[#252B37] bg-[#0F1218] text-[11px] font-medium text-[#8590A5]">
                    <th className="px-5 py-2.5">Канал</th>
                    <th className="px-4 py-2.5 text-right">Бюджет</th>
                    <th className="px-4 py-2.5 text-right">Лиды</th>
                    <th className="px-4 py-2.5 text-right">CPL</th>
                    <th className="px-5 py-2.5 text-right">Конв.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2430] text-[13px]">
                  {state.marketingChannels.map((ch) => {
                    const conv = ch.leadsCount > 0 ? (ch.convertedCount / ch.leadsCount) * 100 : 0;
                    const cpl = ch.leadsCount > 0 ? ch.budget / ch.leadsCount : 0;
                    return (
                      <tr key={ch.id} className="hover:bg-[#171C26]">
                        <td className="px-5 py-3 font-medium text-[#E2E8F0]">{ch.name}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#CBD5E1]">
                          {formatCompactCurrency(ch.budget)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#CBD5E1]">
                          {ch.leadsCount}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#CBD5E1]">
                          {formatCurrency(cpl)}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-emerald-400">
                          {formatPercent(conv)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-xl border border-[#252B37] bg-[#12151B] p-5 lg:col-span-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Этапы производства</h2>
              <button
                type="button"
                onClick={() => onOpenModule('production')}
                className="flex items-center gap-1 whitespace-nowrap text-xs font-medium text-blue-400 hover:text-blue-300"
              >
                <span>Производство</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-4 divide-y divide-[#1E2430]">
              {production.map((p) => (
                <div key={p.stage} className="flex items-center justify-between py-3 text-xs">
                  <div>
                    <div className="font-medium text-[#E2E8F0]">{p.label}</div>
                    <div className="text-[11px] text-[#7D879C]">Ср. готовность: {p.avgProgress}%</div>
                  </div>
                  <span className="font-mono text-sm font-semibold tabular-nums text-[#CBD5E1]">
                    {p.count} зад.
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
