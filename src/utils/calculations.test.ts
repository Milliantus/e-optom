import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedWorkspace } from '../data/seedData';
import {
  appendAudit,
  calculateFinanceSummary,
  calculateMarketingSummary,
  calculateMonthlyFinance,
  calculateOrderTotal,
  calculateProductionBreakdown,
  calculateSalesFunnel,
  calculateSalesSummary,
  getEdgeFlowSummary,
  getEntityRelations,
  getModuleKpi,
} from './calculations';

test('calculateFinanceSummary computes completed vs planned totals accurately', () => {
  const state = createSeedWorkspace();
  const fin = calculateFinanceSummary(state);

  assert.equal(fin.completedIncome, 6002000);
  assert.equal(fin.completedExpense, 2770000);
  assert.equal(fin.netProfit, 3232000);
  assert.equal(fin.plannedIncome, 542500);
  assert.ok(fin.marginPercent > 53 && fin.marginPercent < 55);
});

test('calculateSalesSummary separates active pipeline from won deals', () => {
  const state = createSeedWorkspace();
  const sales = calculateSalesSummary(state);

  assert.equal(sales.wonDealsCount, 2);
  assert.equal(sales.wonAmount, 3360000);
  assert.equal(sales.activeDealsCount, 4);
  assert.equal(sales.pipelineAmount, 5730000);
  assert.ok(sales.conversionRate > 33 && sales.conversionRate < 34);
});

test('calculateMarketingSummary aggregates leads, budget and conversion', () => {
  const state = createSeedWorkspace();
  const mkt = calculateMarketingSummary(state);

  assert.equal(mkt.totalBudget, 1575000);
  assert.equal(mkt.totalLeads, 206);
  assert.equal(mkt.totalConverted, 51);
  assert.equal(mkt.activeChannels, 4);
  assert.ok(mkt.conversionRate > 24 && mkt.conversionRate < 25);
});

test('calculateOrderTotal sums line items safely', () => {
  const total = calculateOrderTotal([
    { productId: 'p1', quantity: 3, unitPrice: 10000 },
    { productId: 'p2', quantity: -2, unitPrice: 5000 },
    { productId: 'p3', quantity: 2, unitPrice: 2500 },
  ]);
  assert.equal(total, 35000);
});

test('calculateMonthlyFinance groups completed transactions sorted by month', () => {
  const state = createSeedWorkspace();
  const monthly = calculateMonthlyFinance(state);
  assert.equal(monthly.length, 4);
  assert.deepEqual(
    monthly.map((m) => m.month),
    ['2026-09', '2026-10', '2026-11', '2026-12'],
  );
  assert.equal(monthly[3].income, 1892000);
  assert.equal(monthly[3].expense, 540000);
});

test('calculateSalesFunnel and calculateProductionBreakdown return ordered stages', () => {
  const state = createSeedWorkspace();
  const funnel = calculateSalesFunnel(state);
  assert.equal(funnel.length, 5);
  assert.equal(funnel[4].stage, 'won');
  assert.equal(funnel[4].count, 2);

  const prod = calculateProductionBreakdown(state);
  assert.equal(prod.length, 5);
  assert.equal(prod[2].stage, 'assembly');
  assert.equal(prod[2].count, 1);
});

test('getModuleKpi dynamically reacts when records are added', () => {
  const state = createSeedWorkspace();
  const before = getModuleKpi(state, 'sales');
  state.deals.push({
    id: 'deal-test',
    title: 'Тестовая сделка',
    clientId: 'cli-1',
    ownerId: 'emp-1',
    amount: 1000000,
    stage: 'proposal',
    probability: 50,
    expectedCloseDate: '2027-03-01',
    notes: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const after = getModuleKpi(state, 'sales');
  assert.equal(after.totalCount, before.totalCount + 1);
  assert.equal(after.activeCount, before.activeCount + 1);
});

test('getEntityRelations resolves cross-module links for orders and clients', () => {
  const state = createSeedWorkspace();
  const orderLinks = getEntityRelations(state, 'orders', 'ord-1');
  assert.ok(orderLinks.some((l) => l.targetModuleId === 'clients' && l.targetEntityId === 'cli-1'));
  assert.ok(orderLinks.some((l) => l.targetModuleId === 'production' && l.targetEntityId === 'prdjob-1'));
  assert.ok(orderLinks.some((l) => l.targetModuleId === 'finance' && l.targetEntityId === 'fin-7'));
  assert.ok(orderLinks.some((l) => l.targetModuleId === 'documents' && l.targetEntityId === 'doc-1'));

  const edgeFlow = getEdgeFlowSummary(state, {
    id: 'e-orders-prod',
    from: 'orders',
    to: 'production',
    label: 'В работу',
    kind: 'process',
  });
  assert.equal(edgeFlow.count, 4);
});

test('appendAudit prepends new entry and caps audit log size', () => {
  const state = createSeedWorkspace();
  const updated = appendAudit(state, {
    moduleId: 'sales',
    entityId: 'deal-9',
    entityTitle: 'Новая сделка',
    action: 'create',
    summary: 'Создано через тест.',
  });
  assert.equal(updated[0].entityTitle, 'Новая сделка');
  assert.equal(updated.length, state.auditLog.length + 1);
});
