import type { AiSystemState } from './ai';

export type CoreModuleId =
  | 'company'
  | 'sales'
  | 'clients'
  | 'marketing'
  | 'products'
  | 'production'
  | 'orders'
  | 'finance'
  | 'employees'
  | 'tasks'
  | 'documents'
  | 'analytics';

export type ModuleId = CoreModuleId | string;

export type EntityModuleKey =
  | 'deals'
  | 'clients'
  | 'marketingChannels'
  | 'products'
  | 'productionJobs'
  | 'orders'
  | 'transactions'
  | 'employees'
  | 'tasks'
  | 'documents'
  | 'customItems';

export type ModuleStatus = 'active' | 'attention' | 'risk';

export type DealStage = 'lead' | 'qualification' | 'proposal' | 'negotiation' | 'won' | 'lost';
export type ClientStatus = 'active' | 'prospect' | 'paused';
export type ChannelStatus = 'active' | 'paused' | 'testing';
export type OrderStatus = 'new' | 'confirmed' | 'in_production' | 'ready' | 'shipped' | 'cancelled';
export type ProductionStage = 'queue' | 'materials' | 'assembly' | 'qc' | 'done';
export type TransactionType = 'income' | 'expense';
export type TransactionStatus = 'completed' | 'planned';
export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';
export type DocumentCategory = 'contract' | 'act' | 'invoice' | 'spec' | 'regulation';
export type CustomItemStatus = 'active' | 'in_progress' | 'paused' | 'done';

export interface CompanyProfile {
  name: string;
  tagline: string;
  industry: string;
  city: string;
  taxId: string;
  currency: string;
  isDemoData: boolean;
}

export interface Deal {
  id: string;
  title: string;
  clientId: string;
  channelId?: string;
  ownerId: string;
  amount: number;
  stage: DealStage;
  probability: number;
  expectedCloseDate: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientInteraction {
  id: string;
  date: string;
  type: 'call' | 'meeting' | 'email' | 'note';
  summary: string;
}

export interface Client {
  id: string;
  name: string;
  contactPerson: string;
  email: string;
  phone: string;
  segment: 'Enterprise' | 'SMB' | 'Retail' | 'Partner';
  status: ClientStatus;
  ownerId: string;
  city: string;
  notes: string;
  interactions: ClientInteraction[];
  createdAt: string;
  updatedAt: string;
}

export interface MarketingChannel {
  id: string;
  name: string;
  type: 'SEO' | 'PPC' | 'Email' | 'Partner' | 'Events' | 'Social';
  budget: number;
  leadsCount: number;
  convertedCount: number;
  status: ChannelStatus;
  ownerId: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  unit: string;
  active: boolean;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderLineItem {
  productId: string;
  quantity: number;
  unitPrice: number;
}

export interface Order {
  id: string;
  number: string;
  clientId: string;
  dealId?: string;
  items: OrderLineItem[];
  totalAmount: number;
  status: OrderStatus;
  dueDate: string;
  ownerId: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductionJob {
  id: string;
  code: string;
  title: string;
  orderId: string;
  stage: ProductionStage;
  dueDate: string;
  assigneeId: string;
  progress: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceTransaction {
  id: string;
  date: string;
  type: TransactionType;
  category: string;
  description: string;
  amount: number;
  status: TransactionStatus;
  orderId?: string;
  clientId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Employee {
  id: string;
  name: string;
  role: string;
  department: string;
  email: string;
  phone: string;
  status: 'active' | 'vacation' | 'inactive';
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskItem {
  id: string;
  title: string;
  moduleId: ModuleId;
  assigneeId: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string;
  relatedOrderId?: string;
  relatedClientId?: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessDocument {
  id: string;
  number: string;
  title: string;
  category: DocumentCategory;
  clientId?: string;
  orderId?: string;
  ownerId: string;
  status: 'draft' | 'review' | 'signed' | 'archived';
  updatedAt: string;
  createdAt: string;
  summary: string;
}

export interface CustomModuleItem {
  id: string;
  moduleId: string;
  title: string;
  status: CustomItemStatus;
  value: number;
  assigneeId?: string;
  relatedClientId?: string;
  relatedOrderId?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ModuleNodeDefinition {
  id: ModuleId;
  name: string;
  shortName: string;
  description: string;
  icon: string;
  accent: string;
  x: number;
  y: number;
  isCore: boolean;
  isCustom?: boolean;
  category: 'core' | 'growth' | 'operations' | 'finance' | 'support' | 'analytics';
}

export interface ModuleEdgeDefinition {
  id: string;
  from: ModuleId;
  to: ModuleId;
  label: string;
  kind: 'process' | 'data' | 'hub';
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  moduleId: ModuleId;
  entityId: string;
  entityTitle: string;
  action: 'create' | 'update' | 'delete';
  summary: string;
}

export interface WorkspaceState {
  version: number;
  company: CompanyProfile;
  modules: ModuleNodeDefinition[];
  edges: ModuleEdgeDefinition[];
  deals: Deal[];
  clients: Client[];
  marketingChannels: MarketingChannel[];
  products: Product[];
  orders: Order[];
  productionJobs: ProductionJob[];
  transactions: FinanceTransaction[];
  employees: Employee[];
  tasks: TaskItem[];
  documents: BusinessDocument[];
  customItems: CustomModuleItem[];
  auditLog: AuditEntry[];
  ai: AiSystemState;
  lastUpdatedAt: string;
}

export interface ModuleKpiSummary {
  primaryLabel: string;
  primaryValue: string;
  secondaryLabel: string;
  secondaryValue: string;
  activeCount: number;
  totalCount: number;
  status: ModuleStatus;
  statusLabel: string;
}

export interface RelationLink {
  targetModuleId: ModuleId;
  targetEntityId: string;
  targetTitle: string;
  relationLabel: string;
  meta?: string;
}
