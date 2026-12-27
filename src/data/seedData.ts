import type { ModuleEdgeDefinition, ModuleNodeDefinition, WorkspaceState } from "../types/business";
import { createSeedAiState } from "./aiSeedData";

export const DEFAULT_MODULES: ModuleNodeDefinition[] = [
  {
    id: "company",
    name: "\u041A\u043E\u043C\u043F\u0430\u043D\u0438\u044F",
    shortName: "\u041A\u043E\u043C\u043F\u0430\u043D\u0438\u044F",
    description: "\u0426\u0435\u043D\u0442\u0440\u0430\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0443\u0440 \u0443\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u044F: \u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0430, \u043A\u043B\u044E\u0447\u0435\u0432\u044B\u0435 \u043F\u043E\u043A\u0430\u0437\u0430\u0442\u0435\u043B\u0438 \u0438 \u0441\u0432\u044F\u0437\u044C \u0432\u0441\u0435\u0445 \u043F\u043E\u0434\u0440\u0430\u0437\u0434\u0435\u043B\u0435\u043D\u0438\u0439.",
    icon: "building",
    accent: "#3B82F6",
    x: 685,
    y: 390,
    isCore: true,
    category: "core"
  },
  {
    id: "marketing",
    name: "\u041C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433",
    shortName: "\u041C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433",
    description: "\u0418\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u0438 \u043B\u0438\u0434\u043E\u0432, \u0440\u0435\u043A\u043B\u0430\u043C\u043D\u044B\u0435 \u043A\u0430\u043D\u0430\u043B\u044B, \u0431\u044E\u0434\u0436\u0435\u0442\u044B, \u0437\u0430\u044F\u0432\u043A\u0438 \u0438 \u043A\u043E\u043D\u0432\u0435\u0440\u0441\u0438\u044F \u0432 \u0441\u0434\u0435\u043B\u043A\u0438.",
    icon: "megaphone",
    accent: "#8B5CF6",
    x: 80,
    y: 120,
    isCore: true,
    category: "growth"
  },
  {
    id: "sales",
    name: "\u041F\u0440\u043E\u0434\u0430\u0436\u0438",
    shortName: "\u041F\u0440\u043E\u0434\u0430\u0436\u0438",
    description: "\u0412\u043E\u0440\u043E\u043D\u043A\u0430 \u0441\u0434\u0435\u043B\u043E\u043A, \u044D\u0442\u0430\u043F\u044B \u043F\u0435\u0440\u0435\u0433\u043E\u0432\u043E\u0440\u043E\u0432, \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0435 \u043C\u0435\u043D\u0435\u0434\u0436\u0435\u0440\u044B \u0438 \u043F\u0440\u043E\u0433\u043D\u043E\u0437 \u0432\u044B\u0440\u0443\u0447\u043A\u0438.",
    icon: "trending-up",
    accent: "#3B82F6",
    x: 395,
    y: 80,
    isCore: true,
    category: "growth"
  },
  {
    id: "clients",
    name: "\u041A\u043B\u0438\u0435\u043D\u0442\u044B",
    shortName: "\u041A\u043B\u0438\u0435\u043D\u0442\u044B",
    description: "\u0415\u0434\u0438\u043D\u0430\u044F \u0431\u0430\u0437\u0430 \u0437\u0430\u043A\u0430\u0437\u0447\u0438\u043A\u043E\u0432, \u043A\u043E\u043D\u0442\u0430\u043A\u0442\u044B, \u0438\u0441\u0442\u043E\u0440\u0438\u044F \u043A\u043E\u043C\u043C\u0443\u043D\u0438\u043A\u0430\u0446\u0438\u0439 \u0438 \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u044B\u0435 \u0441\u0434\u0435\u043B\u043A\u0438 \u0441 \u0437\u0430\u043A\u0430\u0437\u0430\u043C\u0438.",
    icon: "users",
    accent: "#06B6D4",
    x: 720,
    y: 75,
    isCore: true,
    category: "growth"
  },
  {
    id: "products",
    name: "\u041F\u0440\u043E\u0434\u0443\u043A\u0442\u044B \u0438 \u0443\u0441\u043B\u0443\u0433\u0438",
    shortName: "\u041F\u0440\u043E\u0434\u0443\u043A\u0442\u044B",
    description: "\u041A\u0430\u0442\u0430\u043B\u043E\u0433 \u043E\u0431\u043E\u0440\u0443\u0434\u043E\u0432\u0430\u043D\u0438\u044F \u0438 \u0441\u0435\u0440\u0432\u0438\u0441\u043D\u044B\u0445 \u043F\u0430\u043A\u0435\u0442\u043E\u0432, \u043E\u0442\u043F\u0443\u0441\u043A\u043D\u0430\u044F \u0446\u0435\u043D\u0430, \u0441\u0435\u0431\u0435\u0441\u0442\u043E\u0438\u043C\u043E\u0441\u0442\u044C \u0438 \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C.",
    icon: "package",
    accent: "#14B8A6",
    x: 1055,
    y: 115,
    isCore: true,
    category: "operations"
  },
  {
    id: "orders",
    name: "\u0417\u0430\u043A\u0430\u0437\u044B",
    shortName: "\u0417\u0430\u043A\u0430\u0437\u044B",
    description: "\u041E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u043D\u044B\u0435 \u0437\u0430\u043A\u0430\u0437\u044B \u043A\u043B\u0438\u0435\u043D\u0442\u043E\u0432, \u0441\u043E\u0441\u0442\u0430\u0432 \u043F\u043E\u0437\u0438\u0446\u0438\u0439, \u0438\u0442\u043E\u0433\u043E\u0432\u044B\u0435 \u0441\u0443\u043C\u043C\u044B, \u0441\u0440\u043E\u043A\u0438 \u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u044B \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0438.",
    icon: "shopping-cart",
    accent: "#0EA5E9",
    x: 1165,
    y: 400,
    isCore: true,
    category: "operations"
  },
  {
    id: "production",
    name: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E",
    shortName: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E",
    description: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0435 \u0437\u0430\u0434\u0430\u043D\u0438\u044F \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0430\u043C, \u044D\u0442\u0430\u043F\u044B \u0441\u0431\u043E\u0440\u043A\u0438, \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u043A\u0430\u0447\u0435\u0441\u0442\u0432\u0430 \u0438 \u0441\u043E\u0431\u043B\u044E\u0434\u0435\u043D\u0438\u0435 \u0441\u0440\u043E\u043A\u043E\u0432.",
    icon: "factory",
    accent: "#F59E0B",
    x: 1055,
    y: 685,
    isCore: true,
    category: "operations"
  },
  {
    id: "finance",
    name: "\u0424\u0438\u043D\u0430\u043D\u0441\u044B",
    shortName: "\u0424\u0438\u043D\u0430\u043D\u0441\u044B",
    description: "\u0423\u0447\u0451\u0442 \u0434\u043E\u0445\u043E\u0434\u043E\u0432, \u0440\u0430\u0441\u0445\u043E\u0434\u043E\u0432 \u0438 \u043F\u0440\u0438\u0431\u044B\u043B\u0438, \u043F\u043B\u0430\u043D\u043E\u0432\u044B\u0435 \u0438 \u0444\u0430\u043A\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438 \u0441 \u043F\u0440\u0438\u0432\u044F\u0437\u043A\u043E\u0439 \u043A \u0437\u0430\u043A\u0430\u0437\u0430\u043C.",
    icon: "wallet",
    accent: "#10B981",
    x: 715,
    y: 720,
    isCore: true,
    category: "finance"
  },
  {
    id: "analytics",
    name: "\u0410\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430",
    shortName: "\u0410\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430",
    description: "\u0421\u0432\u043E\u0434\u043D\u044B\u0435 \u043F\u043E\u043A\u0430\u0437\u0430\u0442\u0435\u043B\u0438 \u044D\u0444\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u0438, \u0434\u0438\u043D\u0430\u043C\u0438\u043A\u0430 P&L, \u043A\u043E\u043D\u0432\u0435\u0440\u0441\u0438\u044F \u0432\u043E\u0440\u043E\u043D\u043A\u0438 \u0438 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0430.",
    icon: "bar-chart-3",
    accent: "#38BDF8",
    x: 385,
    y: 715,
    isCore: true,
    category: "analytics"
  },
  {
    id: "documents",
    name: "\u0414\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u044B",
    shortName: "\u0414\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u044B",
    description: "\u0420\u0435\u0435\u0441\u0442\u0440 \u0434\u043E\u0433\u043E\u0432\u043E\u0440\u043E\u0432, \u0441\u043F\u0435\u0446\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u0439, \u0441\u0447\u0435\u0442\u043E\u0432 \u0438 \u0430\u043A\u0442\u043E\u0432 \u0441 \u043F\u0440\u0438\u0432\u044F\u0437\u043A\u043E\u0439 \u043A \u043A\u043B\u0438\u0435\u043D\u0442\u0430\u043C \u0438 \u0437\u0430\u043A\u0430\u0437\u0430\u043C.",
    icon: "file-text",
    accent: "#94A3B8",
    x: 90,
    y: 665,
    isCore: true,
    category: "support"
  },
  {
    id: "tasks",
    name: "\u0417\u0430\u0434\u0430\u0447\u0438 \u0438 \u043F\u0440\u043E\u0446\u0435\u0441\u0441\u044B",
    shortName: "\u0417\u0430\u0434\u0430\u0447\u0438",
    description: "\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u044B\u0435 \u0437\u0430\u0434\u0430\u0447\u0438 \u043F\u043E\u0434\u0440\u0430\u0437\u0434\u0435\u043B\u0435\u043D\u0438\u0439, \u0441\u0442\u0430\u0442\u0443\u0441\u044B, \u043F\u0440\u0438\u043E\u0440\u0438\u0442\u0435\u0442\u044B, \u0441\u0440\u043E\u043A\u0438 \u0438 \u0438\u0441\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u0438.",
    icon: "check-square",
    accent: "#F97316",
    x: 65,
    y: 400,
    isCore: true,
    category: "support"
  },
  {
    id: "employees",
    name: "\u0421\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0438",
    shortName: "\u0421\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0438",
    description: "\u041A\u043E\u043C\u0430\u043D\u0434\u0430 \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438, \u0440\u043E\u043B\u0438, \u043F\u043E\u0434\u0440\u0430\u0437\u0434\u0435\u043B\u0435\u043D\u0438\u044F, \u043A\u043E\u043D\u0442\u0430\u043A\u0442\u044B \u0438 \u043D\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043F\u043E \u0442\u0435\u043A\u0443\u0449\u0438\u043C \u0437\u0430\u0434\u0430\u0447\u0430\u043C.",
    icon: "badge-check",
    accent: "#A78BFA",
    x: 365,
    y: 400,
    isCore: true,
    category: "support"
  }
];
export const DEFAULT_EDGES: ModuleEdgeDefinition[] = [
  // Основной сквозной бизнес-процесс
  { id: "e-mkt-sales", from: "marketing", to: "sales", label: "\u041B\u0438\u0434\u044B", kind: "process" },
  { id: "e-sales-clients", from: "sales", to: "clients", label: "\u041A\u043B\u0438\u0435\u043D\u0442\u044B", kind: "process" },
  { id: "e-clients-orders", from: "clients", to: "orders", label: "\u0417\u0430\u043A\u0430\u0437\u044B", kind: "process" },
  { id: "e-products-orders", from: "products", to: "orders", label: "\u0421\u043E\u0441\u0442\u0430\u0432", kind: "data" },
  { id: "e-orders-prod", from: "orders", to: "production", label: "\u0412 \u0440\u0430\u0431\u043E\u0442\u0443", kind: "process" },
  { id: "e-prod-finance", from: "production", to: "finance", label: "\u0421\u0435\u0431\u0435\u0441\u0442\u043E\u0438\u043C\u043E\u0441\u0442\u044C", kind: "data" },
  { id: "e-orders-finance", from: "orders", to: "finance", label: "\u041E\u043F\u043B\u0430\u0442\u0430", kind: "process" },
  { id: "e-finance-analytics", from: "finance", to: "analytics", label: "P&L", kind: "data" },
  { id: "e-sales-analytics", from: "sales", to: "analytics", label: "\u0412\u043E\u0440\u043E\u043D\u043A\u0430", kind: "data" },
  { id: "e-clients-docs", from: "clients", to: "documents", label: "\u0414\u043E\u0433\u043E\u0432\u043E\u0440\u044B", kind: "data" },
  { id: "e-orders-docs", from: "orders", to: "documents", label: "\u0410\u043A\u0442\u044B \u0438 \u0441\u0447\u0435\u0442\u0430", kind: "data" },
  { id: "e-emp-tasks", from: "employees", to: "tasks", label: "\u041D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0438\u044F", kind: "data" },
  { id: "e-tasks-prod", from: "tasks", to: "production", label: "\u041A\u043E\u043D\u0442\u0440\u043E\u043B\u044C", kind: "data" },
  // Радиальные связи с центром компании
  { id: "h-comp-sales", from: "company", to: "sales", label: "\u041F\u043B\u0430\u043D \u043F\u0440\u043E\u0434\u0430\u0436", kind: "hub" },
  { id: "h-comp-clients", from: "company", to: "clients", label: "\u041F\u043E\u0440\u0442\u0444\u0435\u043B\u044C", kind: "hub" },
  { id: "h-comp-orders", from: "company", to: "orders", label: "\u041F\u043E\u0442\u043E\u043A \u0437\u0430\u043A\u0430\u0437\u043E\u0432", kind: "hub" },
  { id: "h-comp-prod", from: "company", to: "production", label: "\u041C\u043E\u0449\u043D\u043E\u0441\u0442\u0438", kind: "hub" },
  { id: "h-comp-finance", from: "company", to: "finance", label: "\u041F\u0440\u0438\u0431\u044B\u043B\u044C", kind: "hub" },
  { id: "h-comp-analytics", from: "company", to: "analytics", label: "\u0421\u0432\u043E\u0434\u043A\u0430", kind: "hub" },
  { id: "h-comp-emp", from: "company", to: "employees", label: "\u041A\u043E\u043C\u0430\u043D\u0434\u0430", kind: "hub" },
  { id: "h-comp-products", from: "company", to: "products", label: "\u041A\u0430\u0442\u0430\u043B\u043E\u0433", kind: "hub" },
  { id: "h-comp-docs", from: "company", to: "documents", label: "\u0414\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u043E\u043E\u0431\u043E\u0440\u043E\u0442", kind: "hub" },
  { id: "h-comp-tasks", from: "company", to: "tasks", label: "\u041F\u0440\u043E\u0446\u0435\u0441\u0441\u044B", kind: "hub" },
  { id: "h-comp-mkt", from: "company", to: "marketing", label: "\u0420\u043E\u0441\u0442", kind: "hub" }
];
export function createSeedWorkspace(): WorkspaceState {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return {
    version: 1,
    lastUpdatedAt: now,
    company: {
      name: "\u0412\u0435\u043A\u0442\u043E\u0440 \u0413\u0440\u0443\u043F\u043F",
      tagline: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E \u0438 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0430 \u043C\u043E\u0434\u0443\u043B\u044C\u043D\u043E\u0433\u043E \u0441\u043A\u043B\u0430\u0434\u0441\u043A\u043E\u0433\u043E \u0438 \u0442\u043E\u0440\u0433\u043E\u0432\u043E\u0433\u043E \u043E\u0431\u043E\u0440\u0443\u0434\u043E\u0432\u0430\u043D\u0438\u044F",
      industry: "\u041F\u0440\u043E\u043C\u044B\u0448\u043B\u0435\u043D\u043D\u043E\u0435 \u043E\u0431\u043E\u0440\u0443\u0434\u043E\u0432\u0430\u043D\u0438\u0435 (B2B)",
      city: "\u0415\u043A\u0430\u0442\u0435\u0440\u0438\u043D\u0431\u0443\u0440\u0433",
      taxId: "6671094820",
      currency: "RUB",
      isDemoData: true
    },
    modules: DEFAULT_MODULES.map((m) => ({ ...m })),
    edges: DEFAULT_EDGES.map((e) => ({ ...e })),
    employees: [
      {
        id: "emp-1",
        name: "\u0410\u043B\u0435\u043A\u0441\u0435\u0439 \u041C\u043E\u0440\u043E\u0437\u043E\u0432",
        role: "\u0420\u0443\u043A\u043E\u0432\u043E\u0434\u0438\u0442\u0435\u043B\u044C \u043F\u0440\u043E\u0434\u0430\u0436",
        department: "\u041F\u0440\u043E\u0434\u0430\u0436\u0438",
        email: "a.morozov@vector-demo.ru",
        phone: "+7 (912) 410-18-22",
        status: "active",
        notes: "\u0412\u0435\u0434\u0451\u0442 \u043A\u043B\u044E\u0447\u0435\u0432\u044B\u0445 \u043A\u043E\u0440\u043F\u043E\u0440\u0430\u0442\u0438\u0432\u043D\u044B\u0445 \u043A\u043B\u0438\u0435\u043D\u0442\u043E\u0432 \u0438 \u0442\u0435\u043D\u0434\u0435\u0440\u043D\u044B\u0435 \u0441\u0434\u0435\u043B\u043A\u0438.",
        createdAt: "2026-01-10T09:00:00Z",
        updatedAt: "2026-12-18T11:30:00Z"
      },
      {
        id: "emp-2",
        name: "\u0414\u0430\u0440\u044C\u044F \u0421\u043E\u043A\u043E\u043B\u043E\u0432\u0430",
        role: "\u041C\u0435\u043D\u0435\u0434\u0436\u0435\u0440 \u043F\u043E \u0440\u0430\u0431\u043E\u0442\u0435 \u0441 \u043A\u043B\u0438\u0435\u043D\u0442\u0430\u043C\u0438",
        department: "\u041F\u0440\u043E\u0434\u0430\u0436\u0438",
        email: "d.sokolova@vector-demo.ru",
        phone: "+7 (912) 410-34-09",
        status: "active",
        notes: "\u0421\u043E\u043F\u0440\u043E\u0432\u043E\u0436\u0434\u0435\u043D\u0438\u0435 \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u044B\u0445 \u0437\u0430\u043A\u0430\u0437\u043E\u0432 \u0438 \u0440\u0430\u0441\u0448\u0438\u0440\u0435\u043D\u0438\u0435 \u043F\u043E\u0441\u0442\u0430\u0432\u043E\u043A.",
        createdAt: "2026-02-04T09:00:00Z",
        updatedAt: "2026-12-20T14:00:00Z"
      },
      {
        id: "emp-3",
        name: "\u0418\u0433\u043E\u0440\u044C \u041B\u0435\u0431\u0435\u0434\u0435\u0432",
        role: "\u041D\u0430\u0447\u0430\u043B\u044C\u043D\u0438\u043A \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0430",
        department: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E",
        email: "i.lebedev@vector-demo.ru",
        phone: "+7 (912) 410-55-14",
        status: "active",
        notes: "\u041F\u043B\u0430\u043D\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u0446\u0435\u0445\u0430 \u043C\u0435\u0442\u0430\u043B\u043B\u043E\u043A\u043E\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u0439 \u0438 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u043E\u0442\u0433\u0440\u0443\u0437\u043E\u043A.",
        createdAt: "2025-11-12T09:00:00Z",
        updatedAt: "2026-12-22T08:15:00Z"
      },
      {
        id: "emp-4",
        name: "\u041C\u0430\u0440\u0438\u043D\u0430 \u041E\u0440\u043B\u043E\u0432\u0430",
        role: "\u0424\u0438\u043D\u0430\u043D\u0441\u043E\u0432\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u0451\u0440",
        department: "\u0424\u0438\u043D\u0430\u043D\u0441\u044B",
        email: "m.orlova@vector-demo.ru",
        phone: "+7 (912) 410-72-41",
        status: "active",
        notes: "\u041A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u0434\u0435\u0431\u0438\u0442\u043E\u0440\u0441\u043A\u043E\u0439 \u0437\u0430\u0434\u043E\u043B\u0436\u0435\u043D\u043D\u043E\u0441\u0442\u0438, P&L \u0438 \u043F\u043B\u0430\u0442\u0451\u0436\u043D\u044B\u0439 \u043A\u0430\u043B\u0435\u043D\u0434\u0430\u0440\u044C.",
        createdAt: "2025-09-01T09:00:00Z",
        updatedAt: "2026-12-23T16:40:00Z"
      },
      {
        id: "emp-5",
        name: "\u0410\u0440\u0442\u0451\u043C \u0412\u043E\u043B\u043A\u043E\u0432",
        role: "\u041C\u0430\u0440\u043A\u0435\u0442\u043E\u043B\u043E\u0433-\u0430\u043D\u0430\u043B\u0438\u0442\u0438\u043A",
        department: "\u041C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433",
        email: "a.volkov@vector-demo.ru",
        phone: "+7 (912) 410-63-05",
        status: "active",
        notes: "B2B-\u043B\u0438\u0434\u043E\u0433\u0435\u043D\u0435\u0440\u0430\u0446\u0438\u044F, \u043E\u0442\u0440\u0430\u0441\u043B\u0435\u0432\u044B\u0435 \u0432\u044B\u0441\u0442\u0430\u0432\u043A\u0438 \u0438 \u0441\u043A\u0432\u043E\u0437\u043D\u0430\u044F \u0430\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430.",
        createdAt: "2026-03-14T09:00:00Z",
        updatedAt: "2026-12-21T10:10:00Z"
      },
      {
        id: "emp-6",
        name: "\u0415\u043B\u0435\u043D\u0430 \u041A\u0438\u0441\u0435\u043B\u0451\u0432\u0430",
        role: "\u0418\u043D\u0436\u0435\u043D\u0435\u0440 \u041E\u0422\u041A",
        department: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E",
        email: "e.kiseleva@vector-demo.ru",
        phone: "+7 (912) 410-91-33",
        status: "vacation",
        notes: "\u041F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 \u0433\u0435\u043E\u043C\u0435\u0442\u0440\u0438\u0438, \u043F\u043E\u043A\u0440\u0430\u0441\u043A\u0438 \u0438 \u043A\u043E\u043C\u043F\u043B\u0435\u043A\u0442\u0430\u0446\u0438\u0438 \u043F\u0435\u0440\u0435\u0434 \u0443\u043F\u0430\u043A\u043E\u0432\u043A\u043E\u0439.",
        createdAt: "2026-04-02T09:00:00Z",
        updatedAt: "2026-12-19T12:00:00Z"
      }
    ],
    marketingChannels: [
      {
        id: "mkt-1",
        name: "\u041A\u043E\u043D\u0442\u0435\u043A\u0441\u0442\u043D\u0430\u044F \u0440\u0435\u043A\u043B\u0430\u043C\u0430 B2B",
        type: "PPC",
        budget: 42e4,
        leadsCount: 68,
        convertedCount: 16,
        status: "active",
        ownerId: "emp-5",
        notes: "\u0417\u0430\u043F\u0440\u043E\u0441\u044B \u043F\u043E \u0441\u0442\u0435\u043B\u043B\u0430\u0436\u043D\u044B\u043C \u0441\u0438\u0441\u0442\u0435\u043C\u0430\u043C \u0438 \u043C\u043E\u0434\u0443\u043B\u044C\u043D\u044B\u043C \u0446\u0435\u0445\u0430\u043C.",
        createdAt: "2026-08-01T09:00:00Z",
        updatedAt: "2026-12-22T12:00:00Z"
      },
      {
        id: "mkt-2",
        name: "\u041E\u0442\u0440\u0430\u0441\u043B\u0435\u0432\u044B\u0435 \u0432\u044B\u0441\u0442\u0430\u0432\u043A\u0438 (\u0423\u0440\u0430\u043B)",
        type: "Events",
        budget: 65e4,
        leadsCount: 41,
        convertedCount: 12,
        status: "active",
        ownerId: "emp-5",
        notes: "\u0421\u0442\u0435\u043D\u0434 \u043D\u0430 \u0432\u044B\u0441\u0442\u0430\u0432\u043A\u0435 \u0441\u043A\u043B\u0430\u0434\u0441\u043A\u043E\u0439 \u043B\u043E\u0433\u0438\u0441\u0442\u0438\u043A\u0438 \u0438 \u043F\u0440\u044F\u043C\u044B\u0435 \u0432\u0441\u0442\u0440\u0435\u0447\u0438 \u0441 \u0434\u0438\u0440\u0435\u043A\u0442\u043E\u0440\u0430\u043C\u0438.",
        createdAt: "2026-07-10T09:00:00Z",
        updatedAt: "2026-12-17T15:30:00Z"
      },
      {
        id: "mkt-3",
        name: "\u041E\u0440\u0433\u0430\u043D\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u043F\u043E\u0438\u0441\u043A (SEO)",
        type: "SEO",
        budget: 18e4,
        leadsCount: 54,
        convertedCount: 11,
        status: "active",
        ownerId: "emp-5",
        notes: "\u041F\u043E\u0441\u0430\u0434\u043E\u0447\u043D\u044B\u0435 \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u044B \u0441 \u0442\u0435\u0445\u043D\u0438\u0447\u0435\u0441\u043A\u0438\u043C\u0438 \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0430\u043C\u0438 \u0438 \u043A\u0430\u043B\u044C\u043A\u0443\u043B\u044F\u0442\u043E\u0440\u043E\u043C \u043D\u0430\u0433\u0440\u0443\u0437\u043A\u0438.",
        createdAt: "2026-06-05T09:00:00Z",
        updatedAt: "2026-12-20T09:45:00Z"
      },
      {
        id: "mkt-4",
        name: "\u041F\u0430\u0440\u0442\u043D\u0451\u0440\u0441\u043A\u0430\u044F \u0441\u0435\u0442\u044C \u0438\u043D\u0442\u0435\u0433\u0440\u0430\u0442\u043E\u0440\u043E\u0432",
        type: "Partner",
        budget: 24e4,
        leadsCount: 24,
        convertedCount: 9,
        status: "active",
        ownerId: "emp-1",
        notes: "\u0410\u0433\u0435\u043D\u0442\u0441\u043A\u043E\u0435 \u0432\u043E\u0437\u043D\u0430\u0433\u0440\u0430\u0436\u0434\u0435\u043D\u0438\u0435 \u043F\u0440\u043E\u0435\u043A\u0442\u043D\u044B\u043C \u0431\u044E\u0440\u043E \u0438 \u0441\u0442\u0440\u043E\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u043C \u043F\u043E\u0434\u0440\u044F\u0434\u0447\u0438\u043A\u0430\u043C.",
        createdAt: "2026-05-19T09:00:00Z",
        updatedAt: "2026-12-21T18:00:00Z"
      },
      {
        id: "mkt-5",
        name: "Email-\u0446\u0435\u043F\u043E\u0447\u043A\u0438 \u043F\u043E \u0431\u0430\u0437\u0435 \u0441\u043D\u0430\u0431\u0436\u0435\u043D\u0438\u044F",
        type: "Email",
        budget: 85e3,
        leadsCount: 19,
        convertedCount: 3,
        status: "testing",
        ownerId: "emp-5",
        notes: "\u0422\u0435\u0441\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u043E\u0444\u0444\u0435\u0440\u0430 \u043D\u0430 \u0441\u0435\u0437\u043E\u043D\u043D\u0443\u044E \u0440\u0435\u0432\u0438\u0437\u0438\u044E \u0441\u043A\u043B\u0430\u0434\u043E\u0432.",
        createdAt: "2026-10-01T09:00:00Z",
        updatedAt: "2026-12-19T11:20:00Z"
      }
    ],
    clients: [
      {
        id: "cli-1",
        name: "\u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A",
        contactPerson: "\u0421\u0435\u0440\u0433\u0435\u0439 \u041F\u0430\u043D\u043E\u0432",
        email: "s.panov@severlog-demo.ru",
        phone: "+7 (343) 220-11-40",
        segment: "Enterprise",
        status: "active",
        ownerId: "emp-1",
        city: "\u0415\u043A\u0430\u0442\u0435\u0440\u0438\u043D\u0431\u0443\u0440\u0433",
        notes: "\u041A\u043B\u044E\u0447\u0435\u0432\u043E\u0439 \u043A\u043B\u0438\u0435\u043D\u0442 \u043F\u043E \u043E\u0441\u043D\u0430\u0449\u0435\u043D\u0438\u044E \u0440\u0430\u0441\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0445 \u0446\u0435\u043D\u0442\u0440\u043E\u0432.",
        interactions: [
          { id: "int-1", date: "2026-12-14", type: "meeting", summary: "\u0421\u043E\u0433\u043B\u0430\u0441\u043E\u0432\u0430\u043B\u0438 \u0441\u043F\u0435\u0446\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u044E \u0432\u0442\u043E\u0440\u043E\u0439 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0441\u043A\u043B\u0430\u0434\u0430 \u043D\u0430 1 400 \u043F\u0430\u043B\u043B\u0435\u0442\u043E\u043C\u0435\u0441\u0442." },
          { id: "int-2", date: "2026-12-21", type: "call", summary: "\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D \u0433\u0440\u0430\u0444\u0438\u043A \u043F\u0440\u0435\u0434\u043E\u043F\u043B\u0430\u0442\u044B \u0438 \u0432\u044B\u0435\u0437\u0434 \u043C\u043E\u043D\u0442\u0430\u0436\u043D\u0438\u043A\u043E\u0432." }
        ],
        createdAt: "2026-02-15T10:00:00Z",
        updatedAt: "2026-12-21T14:20:00Z"
      },
      {
        id: "cli-2",
        name: "\u0422\u0435\u0445\u043D\u043E\u0421\u0444\u0435\u0440\u0430 \u0420\u0438\u0442\u0435\u0439\u043B",
        contactPerson: "\u0410\u043D\u043D\u0430 \u0413\u0440\u043E\u043C\u043E\u0432\u0430",
        email: "a.gromova@technosphere-demo.ru",
        phone: "+7 (495) 602-88-15",
        segment: "Enterprise",
        status: "active",
        ownerId: "emp-1",
        city: "\u041C\u043E\u0441\u043A\u0432\u0430",
        notes: "\u0424\u0435\u0434\u0435\u0440\u0430\u043B\u044C\u043D\u0430\u044F \u0441\u0435\u0442\u044C, \u0440\u0435\u0433\u0443\u043B\u044F\u0440\u043D\u044B\u0435 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u044C\u043D\u044B\u0435 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0438 \u0442\u043E\u0440\u0433\u043E\u0432\u044B\u0445 \u043C\u043E\u0434\u0443\u043B\u0435\u0439.",
        interactions: [
          { id: "int-3", date: "2026-12-18", type: "email", summary: "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D \u043E\u0431\u043D\u043E\u0432\u043B\u0451\u043D\u043D\u044B\u0439 \u043F\u0440\u0430\u0439\u0441-\u043B\u0438\u0441\u0442 \u0438 \u0447\u0435\u0440\u0442\u0451\u0436 \u043E\u0441\u0442\u0440\u043E\u0432\u043D\u044B\u0445 \u0432\u0438\u0442\u0440\u0438\u043D." }
        ],
        createdAt: "2026-04-08T11:00:00Z",
        updatedAt: "2026-12-18T16:10:00Z"
      },
      {
        id: "cli-3",
        name: "\u041F\u0440\u043E\u043C\u0410\u0433\u0440\u043E \u0423\u0440\u0430\u043B",
        contactPerson: "\u0412\u0438\u043A\u0442\u043E\u0440 \u0417\u0430\u0439\u0446\u0435\u0432",
        email: "v.zaitsev@promagro-demo.ru",
        phone: "+7 (351) 790-44-02",
        segment: "SMB",
        status: "active",
        ownerId: "emp-2",
        city: "\u0427\u0435\u043B\u044F\u0431\u0438\u043D\u0441\u043A",
        notes: "\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0443\u0441\u0438\u043B\u0435\u043D\u043D\u0430\u044F \u0430\u043D\u0442\u0438\u043A\u043E\u0440\u0440\u043E\u0437\u0438\u0439\u043D\u0430\u044F \u043F\u043E\u043A\u0440\u0430\u0441\u043A\u0430 \u043A\u043E\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u0439.",
        interactions: [
          { id: "int-4", date: "2026-12-12", type: "call", summary: "\u041E\u0431\u0441\u0443\u0434\u0438\u043B\u0438 \u0441\u0440\u043E\u043A\u0438 \u0438\u0437\u0433\u043E\u0442\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u0440\u0430\u043C\u043E\u043A \u0438 \u043F\u043E\u0440\u043E\u0448\u043A\u043E\u0432\u043E\u0433\u043E \u043F\u043E\u043A\u0440\u044B\u0442\u0438\u044F." }
        ],
        createdAt: "2026-06-22T09:30:00Z",
        updatedAt: "2026-12-16T10:40:00Z"
      },
      {
        id: "cli-4",
        name: "\u041C\u0435\u0434\u041A\u043E\u043C\u043F\u043B\u0435\u043A\u0441 \u041F\u043B\u044E\u0441",
        contactPerson: "\u041E\u043B\u044C\u0433\u0430 \u0411\u0435\u043B\u043E\u0432\u0430",
        email: "o.belova@medcomplex-demo.ru",
        phone: "+7 (843) 511-29-70",
        segment: "SMB",
        status: "prospect",
        ownerId: "emp-2",
        city: "\u041A\u0430\u0437\u0430\u043D\u044C",
        notes: "\u0412\u044B\u0431\u0438\u0440\u0430\u044E\u0442 \u043F\u043E\u0441\u0442\u0430\u0432\u0449\u0438\u043A\u0430 \u0447\u0438\u0441\u0442\u044B\u0445 \u0441\u043A\u043B\u0430\u0434\u0441\u043A\u0438\u0445 \u0448\u043A\u0430\u0444\u043E\u0432 \u0438 \u0441\u0442\u0435\u043B\u043B\u0430\u0436\u0435\u0439.",
        interactions: [
          { id: "int-5", date: "2026-12-19", type: "meeting", summary: "\u041E\u043D\u043B\u0430\u0439\u043D-\u043F\u0440\u0435\u0437\u0435\u043D\u0442\u0430\u0446\u0438\u044F \u0442\u0438\u043F\u043E\u0432\u044B\u0445 \u0440\u0435\u0448\u0435\u043D\u0438\u0439 \u0438\u0437 \u043D\u0435\u0440\u0436\u0430\u0432\u0435\u044E\u0449\u0435\u0439 \u0441\u0442\u0430\u043B\u0438." }
        ],
        createdAt: "2026-11-05T13:00:00Z",
        updatedAt: "2026-12-19T17:15:00Z"
      },
      {
        id: "cli-5",
        name: "\u0411\u0430\u043B\u0442\u041F\u043E\u0440\u0442 \u0422\u0435\u0440\u043C\u0438\u043D\u0430\u043B",
        contactPerson: "\u041D\u0438\u043A\u043E\u043B\u0430\u0439 \u0414\u0435\u043D\u0438\u0441\u043E\u0432",
        email: "n.denisov@baltport-demo.ru",
        phone: "+7 (812) 401-67-23",
        segment: "Partner",
        status: "active",
        ownerId: "emp-1",
        city: "\u0421\u0430\u043D\u043A\u0442-\u041F\u0435\u0442\u0435\u0440\u0431\u0443\u0440\u0433",
        notes: "\u0418\u043D\u0442\u0435\u0433\u0440\u0430\u0446\u0438\u044F \u043C\u0435\u0437\u043E\u043D\u0438\u043D\u043D\u044B\u0445 \u043F\u043B\u0430\u0442\u0444\u043E\u0440\u043C \u0432 \u0434\u0435\u0439\u0441\u0442\u0432\u0443\u044E\u0449\u0438\u0439 \u0442\u0435\u0440\u043C\u0438\u043D\u0430\u043B.",
        interactions: [
          { id: "int-6", date: "2026-12-20", type: "note", summary: "\u041F\u043E\u043B\u0443\u0447\u0435\u043D \u0430\u043A\u0442 \u0437\u0430\u043C\u0435\u0440\u0430 \u043F\u0435\u0440\u0435\u043A\u0440\u044B\u0442\u0438\u0439 \u043E\u0442 \u0438\u043D\u0436\u0435\u043D\u0435\u0440\u0430 \u0437\u0430\u043A\u0430\u0437\u0447\u0438\u043A\u0430." }
        ],
        createdAt: "2026-07-12T08:45:00Z",
        updatedAt: "2026-12-20T12:30:00Z"
      }
    ],
    products: [
      {
        id: "prd-1",
        sku: "VG-ST-200",
        name: "\u0421\u0442\u0435\u043B\u043B\u0430\u0436 \u043F\u0430\u043B\u043B\u0435\u0442\u043D\u044B\u0439 VG-200",
        category: "\u0421\u043A\u043B\u0430\u0434\u0441\u043A\u0438\u0435 \u0441\u0438\u0441\u0442\u0435\u043C\u044B",
        price: 185e3,
        cost: 112e3,
        unit: "\u0441\u0435\u043A\u0446\u0438\u044F",
        active: true,
        description: "\u0423\u0441\u0438\u043B\u0435\u043D\u043D\u0430\u044F \u0441\u0435\u043A\u0446\u0438\u044F \u0433\u0440\u0443\u0437\u043E\u043F\u043E\u0434\u044A\u0451\u043C\u043D\u043E\u0441\u0442\u044C\u044E \u0434\u043E 4,5 \u0442 \u043D\u0430 \u044F\u0440\u0443\u0441 \u0441 \u043E\u0446\u0438\u043D\u043A\u043E\u0432\u0430\u043D\u043D\u044B\u043C\u0438 \u0440\u0430\u043C\u0430\u043C\u0438.",
        createdAt: "2025-10-01T09:00:00Z",
        updatedAt: "2026-12-10T10:00:00Z"
      },
      {
        id: "prd-2",
        sku: "VG-MZ-45",
        name: "\u041C\u043E\u0434\u0443\u043B\u044C\u043D\u0430\u044F \u043C\u0435\u0437\u043E\u043D\u0438\u043D\u043D\u0430\u044F \u043F\u043B\u0430\u0442\u0444\u043E\u0440\u043C\u0430",
        category: "\u041C\u0435\u0437\u043E\u043D\u0438\u043D\u044B",
        price: 92e4,
        cost: 59e4,
        unit: "\u043A\u043E\u043C\u043F\u043B\u0435\u043A\u0442",
        active: true,
        description: "\u0414\u0432\u0443\u0445\u044A\u044F\u0440\u0443\u0441\u043D\u0430\u044F \u043D\u0435\u0441\u0443\u0449\u0430\u044F \u043A\u043E\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u044F \u0441 \u043E\u0433\u0440\u0430\u0436\u0434\u0435\u043D\u0438\u044F\u043C\u0438 \u0438 \u043B\u0435\u0441\u0442\u043D\u0438\u0447\u043D\u044B\u043C \u043C\u0430\u0440\u0448\u0435\u043C.",
        createdAt: "2025-10-15T09:00:00Z",
        updatedAt: "2026-12-15T10:00:00Z"
      },
      {
        id: "prd-3",
        sku: "VG-RT-12",
        name: "\u0422\u043E\u0440\u0433\u043E\u0432\u044B\u0439 \u043E\u0441\u0442\u0440\u043E\u0432\u043D\u043E\u0439 \u043C\u043E\u0434\u0443\u043B\u044C",
        category: "\u0420\u0438\u0442\u0435\u0439\u043B",
        price: 14e4,
        cost: 84e3,
        unit: "\u043C\u043E\u0434\u0443\u043B\u044C",
        active: true,
        description: "\u0421\u0431\u043E\u0440\u043D\u044B\u0439 \u043C\u0435\u0442\u0430\u043B\u043B\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u043C\u043E\u0434\u0443\u043B\u044C \u0441 \u043F\u043E\u0440\u043E\u0448\u043A\u043E\u0432\u044B\u043C \u043F\u043E\u043A\u0440\u044B\u0442\u0438\u0435\u043C \u0438 \u043F\u043E\u0434\u0441\u0432\u0435\u0442\u043A\u043E\u0439.",
        createdAt: "2026-01-20T09:00:00Z",
        updatedAt: "2026-12-11T10:00:00Z"
      },
      {
        id: "prd-4",
        sku: "VG-IN-01",
        name: "\u0428\u0435\u0444-\u043C\u043E\u043D\u0442\u0430\u0436 \u0438 \u043F\u0443\u0441\u043A\u043E\u043D\u0430\u043B\u0430\u0434\u043A\u0430",
        category: "\u0421\u0435\u0440\u0432\u0438\u0441",
        price: 165e3,
        cost: 78e3,
        unit: "\u0443\u0441\u043B\u0443\u0433\u0430",
        active: true,
        description: "\u0412\u044B\u0435\u0437\u0434 \u043C\u043E\u043D\u0442\u0430\u0436\u043D\u043E\u0439 \u0431\u0440\u0438\u0433\u0430\u0434\u044B, \u0430\u043D\u043A\u0435\u0440\u043D\u043E\u0435 \u043A\u0440\u0435\u043F\u043B\u0435\u043D\u0438\u0435 \u0438 \u0438\u0441\u043F\u044B\u0442\u0430\u043D\u0438\u044F \u043D\u0430\u0433\u0440\u0443\u0437\u043A\u0438.",
        createdAt: "2025-11-01T09:00:00Z",
        updatedAt: "2026-12-08T10:00:00Z"
      },
      {
        id: "prd-5",
        sku: "VG-SS-30",
        name: "\u0421\u0442\u0435\u043B\u043B\u0430\u0436 \u0430\u0440\u0445\u0438\u0432\u043D\u044B\u0439 \u043D\u0435\u0440\u0436\u0430\u0432\u0435\u044E\u0449\u0438\u0439",
        category: "\u0421\u043F\u0435\u0446\u0441\u0435\u0440\u0438\u044F",
        price: 98e3,
        cost: 61e3,
        unit: "\u0441\u0435\u043A\u0446\u0438\u044F",
        active: false,
        description: "\u0421\u0435\u0440\u0438\u044F \u0434\u043B\u044F \u043B\u0430\u0431\u043E\u0440\u0430\u0442\u043E\u0440\u0438\u0439 \u0438 \u0444\u0430\u0440\u043C\u0430\u0446\u0435\u0432\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0445 \u0441\u043A\u043B\u0430\u0434\u043E\u0432 (\u043F\u043E\u0434 \u0437\u0430\u043A\u0430\u0437).",
        createdAt: "2026-03-10T09:00:00Z",
        updatedAt: "2026-12-01T10:00:00Z"
      }
    ],
    deals: [
      {
        id: "deal-1",
        title: "\u041E\u0441\u043D\u0430\u0449\u0435\u043D\u0438\u0435 2-\u0439 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0441\u043A\u043B\u0430\u0434\u0430",
        clientId: "cli-1",
        channelId: "mkt-4",
        ownerId: "emp-1",
        amount: 245e4,
        stage: "won",
        probability: 100,
        expectedCloseDate: "2026-12-15",
        notes: "\u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u043F\u043E\u0434\u043F\u0438\u0441\u0430\u043D, \u043F\u0435\u0440\u0435\u0434\u0430\u043D \u0432 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E \u0438 \u0444\u0438\u043D\u0430\u043D\u0441\u044B.",
        createdAt: "2026-11-02T10:00:00Z",
        updatedAt: "2026-12-15T15:00:00Z"
      },
      {
        id: "deal-2",
        title: "\u0421\u0435\u0440\u0438\u044F \u0442\u043E\u0440\u0433\u043E\u0432\u044B\u0445 \u043C\u043E\u0434\u0443\u043B\u0435\u0439 (12 \u043C\u0430\u0433\u0430\u0437\u0438\u043D\u043E\u0432)",
        clientId: "cli-2",
        channelId: "mkt-1",
        ownerId: "emp-1",
        amount: 168e4,
        stage: "negotiation",
        probability: 75,
        expectedCloseDate: "2027-01-18",
        notes: "\u0418\u0434\u0451\u0442 \u0441\u043E\u0433\u043B\u0430\u0441\u043E\u0432\u0430\u043D\u0438\u0435 \u0433\u0440\u0430\u0444\u0438\u043A\u0430 \u043E\u0442\u0433\u0440\u0443\u0437\u043E\u043A \u043F\u043E \u0440\u0435\u0433\u0438\u043E\u043D\u0430\u043C.",
        createdAt: "2026-11-28T11:20:00Z",
        updatedAt: "2026-12-22T12:10:00Z"
      },
      {
        id: "deal-3",
        title: "\u0421\u0442\u0435\u043B\u043B\u0430\u0436\u0438 \u0434\u043B\u044F \u0437\u0435\u0440\u043D\u043E\u0432\u043E\u0433\u043E \u0442\u0435\u0440\u043C\u0438\u043D\u0430\u043B\u0430",
        clientId: "cli-3",
        channelId: "mkt-2",
        ownerId: "emp-2",
        amount: 91e4,
        stage: "won",
        probability: 100,
        expectedCloseDate: "2026-12-10",
        notes: "\u0421\u0434\u0435\u043B\u043A\u0430 \u0437\u0430\u043A\u0440\u044B\u0442\u0430, \u0437\u0430\u043A\u0430\u0437 \u043D\u0430\u0445\u043E\u0434\u0438\u0442\u0441\u044F \u0432 \u0446\u0435\u0445\u0435.",
        createdAt: "2026-10-20T09:00:00Z",
        updatedAt: "2026-12-10T17:00:00Z"
      },
      {
        id: "deal-4",
        title: "\u041C\u0435\u0437\u043E\u043D\u0438\u043D \u0434\u043B\u044F \u0440\u0430\u0441\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0433\u043E \u0431\u043B\u043E\u043A\u0430",
        clientId: "cli-5",
        channelId: "mkt-2",
        ownerId: "emp-1",
        amount: 312e4,
        stage: "proposal",
        probability: 55,
        expectedCloseDate: "2027-01-29",
        notes: "\u041D\u0430\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E \u043A\u043E\u043C\u043C\u0435\u0440\u0447\u0435\u0441\u043A\u043E\u0435 \u043F\u0440\u0435\u0434\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u0441 3D-\u0440\u0430\u0441\u0447\u0451\u0442\u043E\u043C \u043D\u0430\u0433\u0440\u0443\u0437\u043E\u043A.",
        createdAt: "2026-12-03T14:00:00Z",
        updatedAt: "2026-12-21T09:30:00Z"
      },
      {
        id: "deal-5",
        title: "\u0410\u0440\u0445\u0438\u0432\u043D\u044B\u0435 \u0441\u0435\u043A\u0446\u0438\u0438 \u0434\u043B\u044F \u0444\u0430\u0440\u043C\u0441\u043A\u043B\u0430\u0434\u0430",
        clientId: "cli-4",
        channelId: "mkt-3",
        ownerId: "emp-2",
        amount: 54e4,
        stage: "qualification",
        probability: 30,
        expectedCloseDate: "2027-02-12",
        notes: "\u0423\u0442\u043E\u0447\u043D\u044F\u044E\u0442\u0441\u044F \u0442\u0440\u0435\u0431\u043E\u0432\u0430\u043D\u0438\u044F \u0441\u0435\u0440\u0442\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u0438 \u043F\u043E\u043A\u0440\u044B\u0442\u0438\u044F.",
        createdAt: "2026-12-12T10:30:00Z",
        updatedAt: "2026-12-20T16:40:00Z"
      },
      {
        id: "deal-6",
        title: "\u041F\u0438\u043B\u043E\u0442\u043D\u044B\u0439 \u043C\u043E\u0434\u0443\u043B\u044C \u0441\u0430\u043C\u043E\u0432\u044B\u0432\u043E\u0437\u0430",
        clientId: "cli-2",
        channelId: "mkt-5",
        ownerId: "emp-2",
        amount: 39e4,
        stage: "lead",
        probability: 15,
        expectedCloseDate: "2027-02-28",
        notes: "\u041F\u043E\u0441\u0442\u0443\u043F\u0438\u043B\u0430 \u0437\u0430\u044F\u0432\u043A\u0430 \u0438\u0437 email-\u0440\u0430\u0441\u0441\u044B\u043B\u043A\u0438, \u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D \u043F\u0435\u0440\u0432\u0438\u0447\u043D\u044B\u0439 \u0441\u043E\u0437\u0432\u043E\u043D.",
        createdAt: "2026-12-22T08:00:00Z",
        updatedAt: "2026-12-22T08:00:00Z"
      }
    ],
    orders: [
      {
        id: "ord-1",
        number: "\u0417\u041A-2026-104",
        clientId: "cli-1",
        dealId: "deal-1",
        items: [
          { productId: "prd-1", quantity: 8, unitPrice: 185e3 },
          { productId: "prd-4", quantity: 1, unitPrice: 165e3 }
        ],
        totalAmount: 1645e3,
        status: "in_production",
        dueDate: "2027-01-15",
        ownerId: "emp-1",
        notes: "\u041F\u0435\u0440\u0432\u0430\u044F \u043F\u0430\u0440\u0442\u0438\u044F \u0438\u0437 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u0430 \u0441 \u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A.",
        createdAt: "2026-12-16T09:00:00Z",
        updatedAt: "2026-12-22T15:00:00Z"
      },
      {
        id: "ord-2",
        number: "\u0417\u041A-2026-105",
        clientId: "cli-3",
        dealId: "deal-3",
        items: [
          { productId: "prd-1", quantity: 4, unitPrice: 185e3 },
          { productId: "prd-4", quantity: 1, unitPrice: 165e3 }
        ],
        totalAmount: 905e3,
        status: "ready",
        dueDate: "2026-12-29",
        ownerId: "emp-2",
        notes: "\u041F\u0440\u043E\u0445\u043E\u0434\u0438\u0442 \u0444\u0438\u043D\u0430\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u041E\u0422\u041A \u043F\u0435\u0440\u0435\u0434 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u043E\u0439 \u0422\u041A.",
        createdAt: "2026-12-11T10:30:00Z",
        updatedAt: "2026-12-23T11:15:00Z"
      },
      {
        id: "ord-3",
        number: "\u0417\u041A-2026-106",
        clientId: "cli-2",
        items: [
          { productId: "prd-3", quantity: 6, unitPrice: 14e4 }
        ],
        totalAmount: 84e4,
        status: "shipped",
        dueDate: "2026-12-18",
        ownerId: "emp-1",
        notes: "\u041E\u0442\u0433\u0440\u0443\u0436\u0435\u043D\u043E \u0438 \u0441\u043C\u043E\u043D\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u043E \u0432 3 \u0442\u043E\u0440\u0433\u043E\u0432\u044B\u0445 \u0442\u043E\u0447\u043A\u0430\u0445 \u041C\u043E\u0441\u043A\u0432\u044B.",
        createdAt: "2026-11-24T12:00:00Z",
        updatedAt: "2026-12-18T18:30:00Z"
      },
      {
        id: "ord-4",
        number: "\u0417\u041A-2026-107",
        clientId: "cli-5",
        items: [
          { productId: "prd-2", quantity: 1, unitPrice: 92e4 },
          { productId: "prd-4", quantity: 1, unitPrice: 165e3 }
        ],
        totalAmount: 1085e3,
        status: "confirmed",
        dueDate: "2027-01-24",
        ownerId: "emp-1",
        notes: "\u041E\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044F \u0430\u0432\u0430\u043D\u0441\u043E\u0432\u044B\u0439 \u043F\u043B\u0430\u0442\u0451\u0436 \u043F\u0435\u0440\u0435\u0434 \u0437\u0430\u043A\u0443\u043F\u043A\u043E\u0439 \u0448\u0432\u0435\u043B\u043B\u0435\u0440\u0430.",
        createdAt: "2026-12-20T14:20:00Z",
        updatedAt: "2026-12-22T10:05:00Z"
      }
    ],
    productionJobs: [
      {
        id: "prdjob-1",
        code: "\u041F\u0420-401",
        title: "\u0421\u0432\u0430\u0440\u043A\u0430 \u0438 \u043F\u043E\u043A\u0440\u0430\u0441\u043A\u0430 \u0440\u0430\u043C VG-200 (8 \u0441\u0435\u043A\u0446\u0438\u0439)",
        orderId: "ord-1",
        stage: "assembly",
        dueDate: "2027-01-08",
        assigneeId: "emp-3",
        progress: 62,
        notes: "\u041C\u0435\u0442\u0430\u043B\u043B \u0440\u0430\u0441\u043A\u0440\u043E\u0435\u043D, \u0438\u0434\u0451\u0442 \u0441\u0431\u043E\u0440\u043A\u0430 \u0441\u0438\u043B\u043E\u0432\u044B\u0445 \u0441\u0432\u044F\u0437\u0435\u0439.",
        createdAt: "2026-12-17T08:00:00Z",
        updatedAt: "2026-12-23T09:40:00Z"
      },
      {
        id: "prdjob-2",
        code: "\u041F\u0420-402",
        title: "\u0410\u043D\u0442\u0438\u043A\u043E\u0440\u0440\u043E\u0437\u0438\u0439\u043D\u0430\u044F \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0430 \u041F\u0440\u043E\u043C\u0410\u0433\u0440\u043E",
        orderId: "ord-2",
        stage: "qc",
        dueDate: "2026-12-28",
        assigneeId: "emp-6",
        progress: 90,
        notes: "\u041E\u0441\u0442\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u043C\u0430\u0440\u043A\u0438\u0440\u043E\u0432\u043A\u0443 \u0443\u043F\u0430\u043A\u043E\u0432\u043E\u0447\u043D\u044B\u0445 \u043C\u0435\u0441\u0442.",
        createdAt: "2026-12-12T08:30:00Z",
        updatedAt: "2026-12-23T11:00:00Z"
      },
      {
        id: "prdjob-3",
        code: "\u041F\u0420-403",
        title: "\u041A\u043E\u043C\u043F\u043B\u0435\u043A\u0442\u0430\u0446\u0438\u044F \u043C\u0435\u0437\u043E\u043D\u0438\u043D\u0430 \u0411\u0430\u043B\u0442\u041F\u043E\u0440\u0442",
        orderId: "ord-4",
        stage: "materials",
        dueDate: "2027-01-19",
        assigneeId: "emp-3",
        progress: 25,
        notes: "\u0420\u0435\u0437\u0435\u0440\u0432\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u043B\u0438\u0441\u0442\u043E\u0432\u043E\u0433\u043E \u043F\u0440\u043E\u043A\u0430\u0442\u0430 \u0438 \u043A\u0440\u0435\u043F\u0435\u0436\u0430 \u0443 \u043F\u043E\u0441\u0442\u0430\u0432\u0449\u0438\u043A\u0430.",
        createdAt: "2026-12-21T09:00:00Z",
        updatedAt: "2026-12-22T16:15:00Z"
      },
      {
        id: "prdjob-4",
        code: "\u041F\u0420-398",
        title: "\u041E\u0441\u0442\u0440\u043E\u0432\u043D\u044B\u0435 \u043C\u043E\u0434\u0443\u043B\u0438 \u0422\u0435\u0445\u043D\u043E\u0421\u0444\u0435\u0440\u0430 (6 \u0448\u0442.)",
        orderId: "ord-3",
        stage: "done",
        dueDate: "2026-12-16",
        assigneeId: "emp-3",
        progress: 100,
        notes: "\u0412\u044B\u043F\u0443\u0449\u0435\u043D\u043E \u0432 \u0441\u0440\u043E\u043A \u0438 \u043F\u0435\u0440\u0435\u0434\u0430\u043D\u043E \u0432 \u043B\u043E\u0433\u0438\u0441\u0442\u0438\u043A\u0443.",
        createdAt: "2026-11-26T08:00:00Z",
        updatedAt: "2026-12-16T18:00:00Z"
      }
    ],
    transactions: [
      {
        id: "fin-1",
        date: "2026-09-18",
        type: "income",
        category: "\u041E\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u043A\u0430\u0437\u043E\u0432",
        description: "\u041F\u043E\u0441\u0442\u0443\u043F\u043B\u0435\u043D\u0438\u0435 \u043F\u043E \u0440\u0430\u043C\u043E\u0447\u043D\u043E\u043C\u0443 \u0434\u043E\u0433\u043E\u0432\u043E\u0440\u0443 (\u0422\u0435\u0445\u043D\u043E\u0421\u0444\u0435\u0440\u0430)",
        amount: 142e4,
        status: "completed",
        clientId: "cli-2",
        createdAt: "2026-09-18T12:00:00Z",
        updatedAt: "2026-09-18T12:00:00Z"
      },
      {
        id: "fin-2",
        date: "2026-09-25",
        type: "expense",
        category: "\u0421\u044B\u0440\u044C\u0451 \u0438 \u043C\u0435\u0442\u0430\u043B\u043B",
        description: "\u0417\u0430\u043A\u0443\u043F\u043A\u0430 \u043F\u0440\u043E\u0444\u0438\u043B\u044C\u043D\u043E\u0439 \u0442\u0440\u0443\u0431\u044B \u0438 \u043B\u0438\u0441\u0442\u0430",
        amount: 76e4,
        status: "completed",
        createdAt: "2026-09-25T15:00:00Z",
        updatedAt: "2026-09-25T15:00:00Z"
      },
      {
        id: "fin-3",
        date: "2026-10-14",
        type: "income",
        category: "\u041E\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u043A\u0430\u0437\u043E\u0432",
        description: "\u0410\u0432\u0430\u043D\u0441 \u0438 \u0437\u0430\u043A\u0440\u044B\u0442\u0438\u0435 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0438 \u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A (Q3)",
        amount: 185e4,
        status: "completed",
        clientId: "cli-1",
        createdAt: "2026-10-14T11:30:00Z",
        updatedAt: "2026-10-14T11:30:00Z"
      },
      {
        id: "fin-4",
        date: "2026-10-28",
        type: "expense",
        category: "\u0424\u041E\u0422 \u0438 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E",
        description: "\u0412\u044B\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u0440\u043F\u043B\u0430\u0442\u044B \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0439 \u0441\u043C\u0435\u043D\u0435",
        amount: 98e4,
        status: "completed",
        createdAt: "2026-10-28T16:00:00Z",
        updatedAt: "2026-10-28T16:00:00Z"
      },
      {
        id: "fin-5",
        date: "2026-11-19",
        type: "income",
        category: "\u041E\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u043A\u0430\u0437\u043E\u0432",
        description: "\u041E\u043F\u043B\u0430\u0442\u0430 \u044D\u0442\u0430\u043F\u0430 \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-106",
        amount: 84e4,
        status: "completed",
        orderId: "ord-3",
        clientId: "cli-2",
        createdAt: "2026-11-19T14:10:00Z",
        updatedAt: "2026-11-19T14:10:00Z"
      },
      {
        id: "fin-6",
        date: "2026-11-26",
        type: "expense",
        category: "\u041C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433",
        description: "\u0423\u0447\u0430\u0441\u0442\u0438\u0435 \u0432 \u043E\u0442\u0440\u0430\u0441\u043B\u0435\u0432\u043E\u0439 \u0432\u044B\u0441\u0442\u0430\u0432\u043A\u0435 \u0438 PPC",
        amount: 49e4,
        status: "completed",
        createdAt: "2026-11-26T10:00:00Z",
        updatedAt: "2026-11-26T10:00:00Z"
      },
      {
        id: "fin-7",
        date: "2026-12-16",
        type: "income",
        category: "\u041F\u0440\u0435\u0434\u043E\u043F\u043B\u0430\u0442\u0430",
        description: "\u0410\u0432\u0430\u043D\u0441 60% \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104 (\u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A)",
        amount: 987e3,
        status: "completed",
        orderId: "ord-1",
        clientId: "cli-1",
        createdAt: "2026-12-16T13:05:00Z",
        updatedAt: "2026-12-16T13:05:00Z"
      },
      {
        id: "fin-8",
        date: "2026-12-18",
        type: "income",
        category: "\u041E\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u043A\u0430\u0437\u043E\u0432",
        description: "\u041E\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u043A\u0430\u0437\u0430 \u0417\u041A-2026-105 (\u041F\u0440\u043E\u043C\u0410\u0433\u0440\u043E \u0423\u0440\u0430\u043B)",
        amount: 905e3,
        status: "completed",
        orderId: "ord-2",
        clientId: "cli-3",
        createdAt: "2026-12-18T11:45:00Z",
        updatedAt: "2026-12-18T11:45:00Z"
      },
      {
        id: "fin-9",
        date: "2026-12-20",
        type: "expense",
        category: "\u0421\u044B\u0440\u044C\u0451 \u0438 \u043C\u0435\u0442\u0430\u043B\u043B",
        description: "\u0417\u0430\u043A\u0443\u043F\u043A\u0430 \u043E\u0446\u0438\u043D\u043A\u043E\u0432\u0430\u043D\u043D\u044B\u0445 \u0440\u0430\u043C \u043F\u043E\u0434 \u0417\u041A-2026-104",
        amount: 54e4,
        status: "completed",
        orderId: "ord-1",
        createdAt: "2026-12-20T09:20:00Z",
        updatedAt: "2026-12-20T09:20:00Z"
      },
      {
        id: "fin-10",
        date: "2026-12-29",
        type: "income",
        category: "\u041F\u043B\u0430\u043D\u043E\u0432\u044B\u0439 \u0430\u0432\u0430\u043D\u0441",
        description: "\u041E\u0436\u0438\u0434\u0430\u0435\u043C\u044B\u0439 \u0430\u0432\u0430\u043D\u0441 \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-107 (\u0411\u0430\u043B\u0442\u041F\u043E\u0440\u0442)",
        amount: 542500,
        status: "planned",
        orderId: "ord-4",
        clientId: "cli-5",
        createdAt: "2026-12-22T12:00:00Z",
        updatedAt: "2026-12-22T12:00:00Z"
      }
    ],
    tasks: [
      {
        id: "tsk-1",
        title: "\u0421\u043E\u0433\u043B\u0430\u0441\u043E\u0432\u0430\u0442\u044C \u043E\u043A\u043D\u043E \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0438 \u0441 \u0422\u041A \u0434\u043B\u044F \u0417\u041A-2026-105",
        moduleId: "orders",
        assigneeId: "emp-2",
        status: "in_progress",
        priority: "high",
        dueDate: "2026-12-27",
        relatedOrderId: "ord-2",
        relatedClientId: "cli-3",
        description: "\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0437\u0430\u0431\u043E\u0440 \u043F\u0430\u043B\u043B\u0435\u0442 \u0438 \u0441\u0442\u0440\u0430\u0445\u043E\u0432\u043A\u0443 \u0433\u0440\u0443\u0437\u0430 \u0434\u043E \u0427\u0435\u043B\u044F\u0431\u0438\u043D\u0441\u043A\u0430.",
        createdAt: "2026-12-21T10:00:00Z",
        updatedAt: "2026-12-23T09:00:00Z"
      },
      {
        id: "tsk-2",
        title: "\u041F\u0440\u043E\u0432\u0435\u0441\u0442\u0438 \u043F\u0440\u043E\u043C\u0435\u0436\u0443\u0442\u043E\u0447\u043D\u0443\u044E \u043F\u0440\u0438\u0451\u043C\u043A\u0443 \u0441\u0432\u0430\u0440\u043A\u0438 \u041F\u0420-401",
        moduleId: "production",
        assigneeId: "emp-3",
        status: "todo",
        priority: "high",
        dueDate: "2026-12-28",
        relatedOrderId: "ord-1",
        relatedClientId: "cli-1",
        description: "\u0421\u0432\u0435\u0440\u0438\u0442\u044C \u0434\u0438\u0430\u0433\u043E\u043D\u0430\u043B\u0438 \u0440\u0430\u043C \u0441 \u0447\u0435\u0440\u0442\u0435\u0436\u043E\u043C \u043F\u0435\u0440\u0435\u0434 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u043E\u0439 \u0432 \u043C\u0430\u043B\u044F\u0440\u043D\u0443\u044E \u043A\u0430\u043C\u0435\u0440\u0443.",
        createdAt: "2026-12-22T08:30:00Z",
        updatedAt: "2026-12-22T08:30:00Z"
      },
      {
        id: "tsk-3",
        title: "\u041F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u0438\u0442\u044C \u0444\u0438\u043D\u0430\u043B\u044C\u043D\u044B\u0439 \u0440\u0430\u0441\u0447\u0451\u0442 \u0440\u0435\u043D\u0442\u0430\u0431\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u0438 Q4",
        moduleId: "finance",
        assigneeId: "emp-4",
        status: "review",
        priority: "medium",
        dueDate: "2026-12-30",
        description: "\u0421\u0432\u0435\u0441\u0442\u0438 \u0444\u0430\u043A\u0442\u0438\u0447\u0435\u0441\u043A\u0443\u044E \u0441\u0435\u0431\u0435\u0441\u0442\u043E\u0438\u043C\u043E\u0441\u0442\u044C \u0437\u0430\u043A\u0430\u0437\u043E\u0432 \u0438 \u043C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433\u043E\u0432\u044B\u0435 \u0440\u0430\u0441\u0445\u043E\u0434\u044B.",
        createdAt: "2026-12-19T14:00:00Z",
        updatedAt: "2026-12-23T15:10:00Z"
      },
      {
        id: "tsk-4",
        title: "\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u041A\u041F \u0434\u043B\u044F \u0422\u0435\u0445\u043D\u043E\u0421\u0444\u0435\u0440\u0430 \u0420\u0438\u0442\u0435\u0439\u043B",
        moduleId: "sales",
        assigneeId: "emp-1",
        status: "in_progress",
        priority: "medium",
        dueDate: "2026-12-29",
        relatedClientId: "cli-2",
        description: "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043E\u043F\u0446\u0438\u044E \u0431\u044B\u0441\u0442\u0440\u043E\u0439 \u0437\u0430\u043C\u0435\u043D\u044B \u0446\u0435\u043D\u043D\u0438\u043A\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u0435\u043B\u0435\u0439.",
        createdAt: "2026-12-20T11:00:00Z",
        updatedAt: "2026-12-22T17:00:00Z"
      },
      {
        id: "tsk-5",
        title: "\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u0440\u0435\u0442\u0430\u0440\u0433\u0435\u0442\u0438\u043D\u0433 \u043F\u043E \u043F\u043E\u0441\u0435\u0442\u0438\u0442\u0435\u043B\u044F\u043C \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0430",
        moduleId: "marketing",
        assigneeId: "emp-5",
        status: "done",
        priority: "low",
        dueDate: "2026-12-20",
        description: "\u0421\u0435\u0433\u043C\u0435\u043D\u0442\u044B \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D\u044B \u043F\u043E \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430\u043C \u043F\u0430\u043B\u043B\u0435\u0442\u043D\u044B\u0445 \u0441\u0442\u0435\u043B\u043B\u0430\u0436\u0435\u0439 \u0438 \u043C\u0435\u0437\u043E\u043D\u0438\u043D\u043E\u0432.",
        createdAt: "2026-12-10T09:00:00Z",
        updatedAt: "2026-12-20T13:30:00Z"
      }
    ],
    documents: [
      {
        id: "doc-1",
        number: "\u0414\u041E\u0413-2026/088",
        title: "\u0414\u043E\u0433\u043E\u0432\u043E\u0440 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0438 \u2116088 \u2014 \u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A",
        category: "contract",
        clientId: "cli-1",
        orderId: "ord-1",
        ownerId: "emp-1",
        status: "signed",
        summary: "\u0420\u0430\u043C\u043E\u0447\u043D\u044B\u0439 \u0434\u043E\u0433\u043E\u0432\u043E\u0440 \u043D\u0430 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0443 \u0438 \u043C\u043E\u043D\u0442\u0430\u0436 \u0441\u0442\u0435\u043B\u043B\u0430\u0436\u043D\u043E\u0433\u043E \u043E\u0431\u043E\u0440\u0443\u0434\u043E\u0432\u0430\u043D\u0438\u044F.",
        createdAt: "2026-12-14T10:00:00Z",
        updatedAt: "2026-12-15T12:00:00Z"
      },
      {
        id: "doc-2",
        number: "\u0421\u041F\u0426-2026/104",
        title: "\u0421\u043F\u0435\u0446\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u044F \u043A \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104",
        category: "spec",
        clientId: "cli-1",
        orderId: "ord-1",
        ownerId: "emp-3",
        status: "signed",
        summary: "\u041F\u0435\u0440\u0435\u0447\u0435\u043D\u044C \u0440\u0430\u043C, \u0431\u0430\u043B\u043E\u043A, \u0430\u043D\u043A\u0435\u0440\u043E\u0432 \u0438 \u0434\u043E\u043F\u0443\u0441\u043A\u043E\u0432 \u043C\u043E\u043D\u0442\u0430\u0436\u0430.",
        createdAt: "2026-12-16T09:30:00Z",
        updatedAt: "2026-12-16T14:20:00Z"
      },
      {
        id: "doc-3",
        number: "\u0421\u0427-2026/219",
        title: "\u0421\u0447\u0451\u0442 \u043D\u0430 \u0430\u0432\u0430\u043D\u0441 \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-107",
        category: "invoice",
        clientId: "cli-5",
        orderId: "ord-4",
        ownerId: "emp-4",
        status: "review",
        summary: "50% \u043F\u0440\u0435\u0434\u043E\u043F\u043B\u0430\u0442\u0430 \u043D\u0430 \u0437\u0430\u043A\u0443\u043F\u043A\u0443 \u043C\u0435\u0442\u0430\u043B\u043B\u043E\u043F\u0440\u043E\u043A\u0430\u0442\u0430 \u043F\u043E\u0434 \u043C\u0435\u0437\u043E\u043D\u0438\u043D\u043D\u0443\u044E \u043F\u043B\u0430\u0442\u0444\u043E\u0440\u043C\u0443.",
        createdAt: "2026-12-20T15:00:00Z",
        updatedAt: "2026-12-22T09:40:00Z"
      },
      {
        id: "doc-4",
        number: "\u0410\u041A\u0422-2026/071",
        title: "\u0410\u043A\u0442 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043D\u044B\u0445 \u0440\u0430\u0431\u043E\u0442 \u2014 \u0422\u0435\u0445\u043D\u043E\u0421\u0444\u0435\u0440\u0430 \u0420\u0438\u0442\u0435\u0439\u043B",
        category: "act",
        clientId: "cli-2",
        orderId: "ord-3",
        ownerId: "emp-1",
        status: "signed",
        summary: "\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u0442 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0443 \u0438 \u0441\u0431\u043E\u0440\u043A\u0443 6 \u043E\u0441\u0442\u0440\u043E\u0432\u043D\u044B\u0445 \u043C\u043E\u0434\u0443\u043B\u0435\u0439 \u0431\u0435\u0437 \u0437\u0430\u043C\u0435\u0447\u0430\u043D\u0438\u0439.",
        createdAt: "2026-12-18T17:00:00Z",
        updatedAt: "2026-12-18T18:45:00Z"
      },
      {
        id: "doc-5",
        number: "\u0420\u0415\u0413-\u041E\u0422\u041A-04",
        title: "\u0420\u0435\u0433\u043B\u0430\u043C\u0435\u043D\u0442 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044F \u043A\u0430\u0447\u0435\u0441\u0442\u0432\u0430 \u043F\u043E\u043A\u0440\u0430\u0441\u043A\u0438",
        category: "regulation",
        ownerId: "emp-6",
        status: "draft",
        summary: "\u0412\u043D\u0443\u0442\u0440\u0435\u043D\u043D\u044F\u044F \u0438\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u044F \u043F\u043E \u0437\u0430\u043C\u0435\u0440\u0443 \u0442\u043E\u043B\u0449\u0438\u043D\u044B \u043F\u043E\u0440\u043E\u0448\u043A\u043E\u0432\u043E\u0433\u043E \u043F\u043E\u043A\u0440\u044B\u0442\u0438\u044F.",
        createdAt: "2026-12-08T11:00:00Z",
        updatedAt: "2026-12-19T12:15:00Z"
      }
    ],
    customItems: [],
    auditLog: [
      {
        id: "aud-1",
        timestamp: "2026-12-23T11:15:00Z",
        moduleId: "orders",
        entityId: "ord-2",
        entityTitle: "\u0417\u041A-2026-105",
        action: "update",
        summary: "\u0421\u0442\u0430\u0442\u0443\u0441 \u0437\u0430\u043A\u0430\u0437\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0451\u043D \u043D\u0430 \xAB\u0413\u043E\u0442\u043E\u0432 \u043A \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0435\xBB."
      },
      {
        id: "aud-2",
        timestamp: "2026-12-22T15:00:00Z",
        moduleId: "orders",
        entityId: "ord-1",
        entityTitle: "\u0417\u041A-2026-104",
        action: "update",
        summary: "\u0417\u0430\u043A\u0430\u0437 \u043F\u0435\u0440\u0435\u0434\u0430\u043D \u0432 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0443\u0440 (\u041F\u0420-401)."
      },
      {
        id: "aud-3",
        timestamp: "2026-12-22T08:00:00Z",
        moduleId: "sales",
        entityId: "deal-6",
        entityTitle: "\u041F\u0438\u043B\u043E\u0442\u043D\u044B\u0439 \u043C\u043E\u0434\u0443\u043B\u044C \u0441\u0430\u043C\u043E\u0432\u044B\u0432\u043E\u0437\u0430",
        action: "create",
        summary: "\u0421\u043E\u0437\u0434\u0430\u043D\u0430 \u043D\u043E\u0432\u0430\u044F \u0441\u0434\u0435\u043B\u043A\u0430 \u0438\u0437 \u043A\u0430\u043D\u0430\u043B\u0430 \xABEmail-\u0446\u0435\u043F\u043E\u0447\u043A\u0438 \u043F\u043E \u0431\u0430\u0437\u0435 \u0441\u043D\u0430\u0431\u0436\u0435\u043D\u0438\u044F\xBB."
      },
      {
        id: "aud-4",
        timestamp: "2026-12-20T09:20:00Z",
        moduleId: "finance",
        entityId: "fin-9",
        entityTitle: "\u0417\u0430\u043A\u0443\u043F\u043A\u0430 \u043E\u0446\u0438\u043D\u043A\u043E\u0432\u0430\u043D\u043D\u044B\u0445 \u0440\u0430\u043C \u043F\u043E\u0434 \u0417\u041A-2026-104",
        action: "create",
        summary: "\u0417\u0430\u0444\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u043D \u0440\u0430\u0441\u0445\u043E\u0434 540 000 \u20BD \u0441 \u043F\u0440\u0438\u0432\u044F\u0437\u043A\u043E\u0439 \u043A \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104."
      },
      {
        id: "aud-5",
        timestamp: "2026-12-16T13:05:00Z",
        moduleId: "finance",
        entityId: "fin-7",
        entityTitle: "\u0410\u0432\u0430\u043D\u0441 60% \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104 (\u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A)",
        action: "create",
        summary: "\u0417\u0430\u0447\u0438\u0441\u043B\u0435\u043D\u0430 \u043F\u0440\u0435\u0434\u043E\u043F\u043B\u0430\u0442\u0430 987 000 \u20BD \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104."
      }
    ],
    ai: createSeedAiState()
  };
}
