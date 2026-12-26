import 'dotenv/config';
import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  CompanyDatabase,
  ConflictError,
  DEFAULT_WORKSPACE_ID,
  canonicalHash,
  toFrontendApproval,
  type MemoryKind,
  type MemoryVerification,
  type UserRole,
} from './server/db.ts';
import {
  createLoginRateLimiter,
  getVerifiedUser,
  requireAuth,
  requireCapability,
  verifyOwnerSetupToken,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { agentToolRegistry, classifyTextDeterministic } from './server/agentTools.ts';
import {
  getChannelStatuses,
  parseCrmWebhook,
  parseTelegramUpdate,
  parseWhatsAppWebhook,
  verifySmtpConnection,
  verifyWebhookSignatureRaw,
  type ChannelId,
} from './server/channels.ts';
import { inspectStorageEnvironment } from './server/database/postgresConfig.ts';
import { runCompanyAiOrchestrator } from './server/orchestrator.ts';
import { EventWorker, getExecutionEngineStatus } from './server/worker.ts';
import type { CompanyEventType } from './src/types/ai.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-helium';
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 75_000);
const IS_PROD = process.env.NODE_ENV === 'production';

function logJson(level: 'info' | 'warn' | 'error', event: string, meta?: Record<string, unknown>): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta ?? {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function safeString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function stripJsonFence(text: string): string {
  const trimmed = text.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

function extractHttpStatus(err: unknown): number {
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    if (typeof rec.status === 'number' && rec.status >= 400 && rec.status < 600) return rec.status;
    if (typeof rec.code === 'number' && rec.code >= 400 && rec.code < 600) return rec.code;
  }
  return 502;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Превышено время ожидания (${Math.round(ms / 1000)}с): ${label}.`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const existing = buckets.get(ip);
    if (!existing || existing.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.status(429).json({ error: 'Слишком много запросов. Повторите попытку позже.' });
      return;
    }
    existing.count += 1;
    next();
  };
}

const DRAFT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    intent: { type: 'string' },
    sentiment: { type: 'string', enum: ['positive', 'neutral', 'negative', 'urgent'] },
    urgency: { type: 'string', enum: ['low', 'medium', 'high'] },
    draftReply: { type: 'string' },
    reasoning: { type: 'string' },
    shouldEscalate: { type: 'boolean' },
    escalationReason: { type: 'string' },
    suggestedFollowUpTask: { type: 'string' },
  },
  required: [
    'intent',
    'sentiment',
    'urgency',
    'draftReply',
    'reasoning',
    'shouldEscalate',
    'escalationReason',
    'suggestedFollowUpTask',
  ],
};

function buildAuthenticatedIntegrationHealth(
  db: CompanyDatabase,
  worker: EventWorker,
  workspaceId: string,
) {
  const aiConfigured = Boolean(getGeminiClient());
  const dbHealth = db.checkHealth();
  const storageEnv = inspectStorageEnvironment();
  const executionEngine = getExecutionEngineStatus();
  const workerStatus = worker.getStatus();
  const queueStats = db.getQueueStats(workspaceId);
  const pendingApprovals = db.listApprovals(workspaceId, 'pending').length;
  const wfRuns = db.listWorkflowRuns(workspaceId, 50);
  const failedWorkflows = wfRuns.filter((r) => r.status === 'failed').length;
  const channels = getChannelStatuses();

  return {
    ai: {
      configured: aiConfigured,
      provider: 'Gemini API (Interactions)',
      model: MODEL_NAME,
      status: aiConfigured ? 'connected' : 'not_configured',
    },
    database: dbHealth,
    storage: storageEnv,
    executionEngine,
    worker: {
      ...workerStatus,
      queue: queueStats,
      failedWorkflows,
      pendingApprovals,
      toolsCount: agentToolRegistry.list().length,
    },
    channels: [
      ...channels,
      {
        id: 'postgresql',
        name: 'Cloud SQL PostgreSQL',
        configured: storageEnv.mode === 'production_postgres',
        state: storageEnv.mode === 'production_postgres' ? 'configured' : 'disconnected',
        details: storageEnv.warning || storageEnv.providerLabel,
      },
    ],
    serverTime: new Date().toISOString(),
  };
}

export function createApp(options?: { db?: CompanyDatabase; worker?: EventWorker }) {
  const db = options?.db ?? new CompanyDatabase();
  const worker =
    options?.worker ??
    new EventWorker(db, {
      aiClientProvider: getGeminiClient,
    });
  const loginLimiter = createLoginRateLimiter(8, 15 * 60_000);
  const auth = requireAuth(db);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Request correlation ID & structured request logging (never logs secrets or auth headers)
  app.use((req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const incoming = req.headers['x-request-id'];
    const reqId =
      typeof incoming === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming)
        ? incoming
        : crypto.randomUUID();
    req.requestId = reqId;
    res.setHeader('X-Request-Id', reqId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const started = Date.now();
    res.on('finish', () => {
      if (req.path.startsWith('/api/')) {
        logJson(res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info', 'http_request', {
          requestId: reqId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - started,
        });
      }
    });
    next();
  });

  // Preserve exact raw HTTP bytes for webhook HMAC-SHA256 verification
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as AuthenticatedRequest).rawBody = Buffer.from(buf);
      },
    }),
  );

  app.use('/api', createRateLimiter(240, 60_000));
  app.use('/api/ai', createRateLimiter(30, 60_000));

  // ===== PUBLIC ENDPOINTS ONLY (No operational data or secrets) =====
  app.get('/api/health', (_req: Request, res: Response) => {
    const storageEnv = inspectStorageEnvironment();
    const engine = getExecutionEngineStatus();
    const dbOk = db.checkHealth().ok;
    res.status(dbOk ? 200 : 503).json({
      ok: dbOk,
      status: dbOk ? 'healthy' : 'degraded',
      storageMode: storageEnv.mode,
      executionEngineMode: engine.mode,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/business-os-full-project.zip', (_req: Request, res: Response) => {
    const zipPath = path.resolve(__dirname, 'public', 'business-os-full-project.zip');
    if (!fs.existsSync(zipPath)) {
      res.status(404).json({ error: 'Архив проекта не найден.' });
      return;
    }
    res.download(zipPath, 'business-os-full-project.zip');
  });

  app.get('/api/auth/status', (_req: Request, res: Response) => {
    res.json({
      hasOwner: db.countUsers() > 0,
      requiresSetupToken: Boolean(process.env.OWNER_SETUP_TOKEN?.trim()),
    });
  });

  // Strict one-time owner bootstrap (locked forever after first owner is created)
  app.post('/api/auth/setup-owner', (req: AuthenticatedRequest, res: Response) => {
    if (db.countUsers() > 0) {
      res.status(403).json({
        error: 'Владелец системы уже создан. Повторная инициализация заблокирована.',
        code: 'OWNER_ALREADY_EXISTS',
      });
      return;
    }

    const tokenCheck = verifyOwnerSetupToken(
      typeof req.body?.setupToken === 'string' ? req.body.setupToken : undefined,
    );
    if (!tokenCheck.allowed) {
      res.status(403).json({ error: tokenCheck.reason, code: 'SETUP_TOKEN_INVALID' });
      return;
    }

    const email = safeString(req.body?.email, 160);
    const name = safeString(req.body?.name, 120);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const companyName = safeString(req.body?.companyName, 120);
    if (!email.includes('@') || !name || password.length < 10) {
      res.status(400).json({ error: 'Укажите корректный email, имя и пароль длиной не менее 10 символов.' });
      return;
    }

    try {
      db.ensureWorkspace(DEFAULT_WORKSPACE_ID, companyName || 'Основная компания', false);
      const user = db.createUser({
        email,
        name,
        password,
        role: 'owner',
        workspaceId: DEFAULT_WORKSPACE_ID,
      });
      const token = db.createSession(user.id);
      db.appendAudit({
        workspaceId: user.workspaceId,
        actorType: 'user',
        actorId: user.email,
        initiatingEvent: 'owner_bootstrap',
        targetModule: 'employees',
        targetEntityId: user.id,
        operation: 'setup_owner',
        permissionLevel: 'sensitive',
        permissionDecision: 'approved',
        approvalId: null,
        payloadHash: canonicalHash({ email: user.email, role: 'owner' }),
        status: 'ok',
        resultSummary: `Выполнена однократная инициализация владельца ${user.email}.`,
        errorMessage: null,
      });
      res.status(201).json({ user, token });
    } catch (err) {
      res.status(409).json({
        error: err instanceof Error ? err.message : 'Не удалось создать владельца.',
      });
    }
  });

  // Public registration is strictly disabled — invitations only
  app.post('/api/auth/register', (_req: Request, res: Response) => {
    res.status(403).json({
      error: 'Свободная регистрация отключена. Запросите приглашение у владельца или администратора.',
      code: 'REGISTRATION_DISABLED',
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const email = safeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const limiterKey = `${ip}:${email}`;

    const gate = loginLimiter.check(limiterKey);
    if (!gate.allowed) {
      res.status(429).json({
        error: `Слишком много неудачных попыток входа. Повторите через ${gate.retryAfterSec} с.`,
        code: 'LOGIN_RATE_LIMITED',
      });
      return;
    }

    const user = db.authenticateUser(email, password);
    if (!user) {
      loginLimiter.recordFailure(limiterKey);
      res.status(401).json({ error: 'Неверный email или пароль.', code: 'INVALID_CREDENTIALS' });
      return;
    }

    loginLimiter.reset(limiterKey);
    const token = db.createSession(user.id);
    db.appendAudit({
      workspaceId: user.workspaceId,
      actorType: 'user',
      actorId: user.email,
      initiatingEvent: 'auth_login',
      targetModule: 'employees',
      targetEntityId: user.id,
      operation: 'login',
      permissionLevel: 'read',
      permissionDecision: 'auto',
      approvalId: null,
      payloadHash: null,
      status: 'ok',
      resultSummary: `Вход в систему (${user.role}).`,
      errorMessage: null,
    });
    res.json({ user, token });
  });

  app.post('/api/auth/accept-invite', (req: Request, res: Response) => {
    const inviteToken = safeString(req.body?.inviteToken, 200);
    const name = safeString(req.body?.name, 120);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!inviteToken || !name || password.length < 10) {
      res.status(400).json({ error: 'Укажите токен приглашения, имя и пароль не менее 10 символов.' });
      return;
    }
    try {
      const user = db.acceptInvitation({ inviteToken, name, password });
      const token = db.createSession(user.id);
      db.appendAudit({
        workspaceId: user.workspaceId,
        actorType: 'user',
        actorId: user.email,
        initiatingEvent: 'auth_accept_invite',
        targetModule: 'employees',
        targetEntityId: user.id,
        operation: 'accept_invitation',
        permissionLevel: 'sensitive',
        permissionDecision: 'approved',
        approvalId: null,
        payloadHash: canonicalHash({ email: user.email, role: user.role }),
        status: 'ok',
        resultSummary: `Принято приглашение: ${user.email} (${user.role}).`,
        errorMessage: null,
      });
      res.status(201).json({ user, token });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Не удалось принять приглашение.' });
    }
  });

  // ===== VERIFIED INBOUND WEBHOOKS (Raw-body HMAC + Real parsers) =====
  app.post('/api/webhooks/:channel', async (req: AuthenticatedRequest, res: Response) => {
    const channel = safeString(req.params.channel, 30) as ChannelId;
    if (!['telegram', 'whatsapp', 'crm_webhook'].includes(channel)) {
      res.status(404).json({ error: 'Неизвестный канал webhook.' });
      return;
    }

    const rawBody = req.rawBody ?? Buffer.alloc(0);
    const sigHeader =
      (req.headers['x-telegram-bot-api-secret-token'] as string | undefined) ||
      (req.headers['x-hub-signature-256'] as string | undefined) ||
      (req.headers['x-webhook-signature'] as string | undefined);

    const sig = verifyWebhookSignatureRaw(channel, rawBody, sigHeader);
    if (!sig.valid) {
      res.status(401).json({ error: sig.reason });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const messages = [];
    const statusUpdates = [];

    if (channel === 'telegram') {
      const parsed = parseTelegramUpdate(body);
      if (parsed) messages.push(parsed);
    } else if (channel === 'whatsapp') {
      const parsed = parseWhatsAppWebhook(body);
      messages.push(...parsed.messages);
      statusUpdates.push(...parsed.statuses);
    } else {
      const parsed = parseCrmWebhook(body);
      if (parsed) messages.push(parsed);
    }

    let updatedStatuses = 0;
    for (const st of statusUpdates) {
      if (db.updateDeliveryStatusByExternalId(st.externalMessageId, st.status, st.error ?? null)) {
        updatedStatuses += 1;
      }
    }

    const enqueuedEvents: string[] = [];
    let deduplicatedCount = 0;

    for (const msg of messages) {
      const binding = db.findClientByChannelExternalId(channel, msg.senderExternalId);
      const targetWsId = binding?.workspaceId ?? DEFAULT_WORKSPACE_ID;
      const targetClientId = binding?.clientId ?? msg.clientId ?? null;

      const isNew = db.registerWebhookMessage(msg.externalMessageId, channel, targetWsId);
      if (!isNew) {
        deduplicatedCount += 1;
        continue;
      }

      const cls = classifyTextDeterministic(msg.text);
      const enq = db.enqueueEvent({
        workspaceId: targetWsId,
        idempotencyKey: `webhook:${channel}:${msg.externalMessageId}`,
        type: cls.shouldEscalate ? 'customer_complaint' : 'new_message',
        severity: cls.shouldEscalate ? 'critical' : cls.urgency === 'high' ? 'warning' : 'info',
        title: `Входящее сообщение (${channel})${msg.senderName ? ` от ${msg.senderName}` : ''}`,
        description: msg.text,
        moduleId: 'clients',
        entityId: targetClientId,
        payload: {
          channel,
          externalMessageId: msg.externalMessageId,
          senderExternalId: msg.senderExternalId,
          senderName: msg.senderName ?? null,
          matchedBinding: Boolean(binding),
          classification: cls,
        },
      });
      enqueuedEvents.push(enq.event.id);
    }

    res.status(202).json({
      ok: true,
      receivedMessages: messages.length,
      enqueuedEvents,
      deduplicatedCount,
      updatedStatuses,
    });
  });

  // ===== AUTHENTICATED SESSION ROUTES =====
  app.get('/api/auth/me', auth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ authenticated: true, user: getVerifiedUser(req) });
  });

  app.post('/api/auth/logout', auth, (req: AuthenticatedRequest, res: Response) => {
    if (req.authToken) db.deleteSession(req.authToken);
    res.json({ ok: true });
  });

  app.get('/api/integrations/health', auth, (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    res.json(buildAuthenticatedIntegrationHealth(db, worker, user.workspaceId));
  });

  // ===== USER, ROLE, INVITATION & SESSION MANAGEMENT (owner/admin only) =====
  app.get('/api/users', auth, requireCapability('manage_users'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    res.json({ users: db.listUsersByWorkspace(user.workspaceId) });
  });

  app.patch('/api/users/:id/role', auth, requireCapability('manage_users'), (req: AuthenticatedRequest, res: Response) => {
    const actor = getVerifiedUser(req);
    const targetId = safeString(req.params.id, 80);
    const nextRole = safeString(req.body?.role, 30) as UserRole;
    if (!['admin', 'manager', 'employee'].includes(nextRole)) {
      res.status(400).json({ error: 'Допустимые роли для назначения: admin, manager, employee.' });
      return;
    }
    const wsUsers = db.listUsersByWorkspace(actor.workspaceId);
    const target = wsUsers.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: 'Пользователь не найден в вашей рабочей области.' });
      return;
    }
    if (target.role === 'owner') {
      res.status(403).json({ error: 'Роль владельца нельзя изменить через этот маршрут.' });
      return;
    }
    if (actor.role === 'admin' && (target.role === 'admin' || nextRole === 'admin')) {
      res.status(403).json({ error: 'Только владелец может назначать или изменять роль администратора.' });
      return;
    }

    const updated = db.updateUserRole(targetId, actor.workspaceId, nextRole);
    db.appendAudit({
      workspaceId: actor.workspaceId,
      actorType: 'user',
      actorId: actor.email,
      initiatingEvent: 'rbac_role_change',
      targetModule: 'employees',
      targetEntityId: targetId,
      operation: 'update_user_role',
      permissionLevel: 'sensitive',
      permissionDecision: 'approved',
      approvalId: null,
      payloadHash: canonicalHash({ targetId, from: target.role, to: nextRole }),
      status: 'ok',
      resultSummary: `Роль пользователя ${target.email} изменена: ${target.role} → ${nextRole}.`,
      errorMessage: null,
    });
    res.json({ user: updated });
  });

  app.post('/api/users/:id/revoke-sessions', auth, requireCapability('manage_users'), (req: AuthenticatedRequest, res: Response) => {
    const actor = getVerifiedUser(req);
    const targetId = safeString(req.params.id, 80);
    const target = db.listUsersByWorkspace(actor.workspaceId).find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: 'Пользователь не найден в вашей рабочей области.' });
      return;
    }
    const revokedCount = db.revokeUserSessions(targetId);
    db.appendAudit({
      workspaceId: actor.workspaceId,
      actorType: 'user',
      actorId: actor.email,
      initiatingEvent: 'session_revocation',
      targetModule: 'employees',
      targetEntityId: targetId,
      operation: 'revoke_user_sessions',
      permissionLevel: 'sensitive',
      permissionDecision: 'approved',
      approvalId: null,
      payloadHash: canonicalHash({ targetId, revokedCount }),
      status: 'ok',
      resultSummary: `Отозвано активных сессий для ${target.email}: ${revokedCount}.`,
      errorMessage: null,
    });
    res.json({ ok: true, revokedCount });
  });

  app.get('/api/invitations', auth, requireCapability('manage_users'), (req: AuthenticatedRequest, res: Response) => {
    const actor = getVerifiedUser(req);
    res.json({ invitations: db.listInvitations(actor.workspaceId) });
  });

  app.post('/api/invitations', auth, requireCapability('manage_users'), (req: AuthenticatedRequest, res: Response) => {
    const actor = getVerifiedUser(req);
    const email = safeString(req.body?.email, 160).toLowerCase();
    const role = safeString(req.body?.role, 30) as Exclude<UserRole, 'owner'>;
    if (!email.includes('@') || !['admin', 'manager', 'employee'].includes(role)) {
      res.status(400).json({ error: 'Укажите корректный email и роль (admin, manager, employee).' });
      return;
    }
    if (role === 'admin' && actor.role !== 'owner') {
      res.status(403).json({ error: 'Приглашать администраторов может только владелец.' });
      return;
    }

    const { inviteToken, record } = db.createInvitation({
      workspaceId: actor.workspaceId,
      email,
      role,
      createdBy: actor.email,
    });
    db.appendAudit({
      workspaceId: actor.workspaceId,
      actorType: 'user',
      actorId: actor.email,
      initiatingEvent: 'user_invite',
      targetModule: 'employees',
      targetEntityId: null,
      operation: 'create_invitation',
      permissionLevel: 'sensitive',
      permissionDecision: 'approved',
      approvalId: null,
      payloadHash: canonicalHash({ email, role }),
      status: 'ok',
      resultSummary: `Создано приглашение для ${email} с ролью ${role}.`,
      errorMessage: null,
    });
    res.status(201).json({
      inviteToken,
      invitation: {
        workspaceId: record.workspaceId,
        email: record.email,
        role: record.role,
        createdBy: record.createdBy,
        expiresAt: record.expiresAt,
        usedAt: record.usedAt,
        createdAt: record.createdAt,
      },
    });
  });

  // ===== CHANNEL BINDINGS, DELIVERIES & SMTP VERIFICATION =====
  app.get('/api/channels/bindings', auth, requireCapability('read_data'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    res.json({ bindings: db.listChannelBindings(user.workspaceId) });
  });

  app.post('/api/channels/bindings', auth, requireCapability('manage_channels'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const channel = safeString(req.body?.channel, 30) as ChannelId;
    const externalId = safeString(req.body?.externalId, 120);
    const clientId = safeString(req.body?.clientId, 80);
    if (!['email', 'telegram', 'whatsapp', 'crm_webhook'].includes(channel) || !externalId || !clientId) {
      res.status(400).json({ error: 'Обязательны channel, externalId и clientId.' });
      return;
    }
    db.bindChannelClient(user.workspaceId, channel, externalId, clientId);
    res.status(201).json({ ok: true, bindings: db.listChannelBindings(user.workspaceId) });
  });

  app.get('/api/channels/deliveries', auth, requireCapability('read_data'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    res.json({ deliveries: db.listMessageDeliveries(user.workspaceId, 60) });
  });

  app.post('/api/channels/verify-smtp', auth, requireCapability('manage_channels'), async (_req: AuthenticatedRequest, res: Response) => {
    const result = await verifySmtpConnection();
    res.status(result.ok ? 200 : 503).json(result);
  });

  // ===== AUTHORITATIVE WORKSPACE (Strict workspaceId isolation) =====
  app.get('/api/workspace', auth, requireCapability('read_data'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    try {
      res.json(db.getWorkspace(user.workspaceId));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Ошибка загрузки рабочей области.' });
    }
  });

  app.put('/api/workspace', auth, requireCapability('write_records'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    try {
      const state = req.body?.state;
      const expectedVersion =
        typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined;
      const saved = db.saveWorkspace(state, expectedVersion, user.workspaceId);
      res.json(saved);
    } catch (err) {
      if (err instanceof ConflictError) {
        res.status(409).json({
          error: err.message,
          currentVersion: err.currentVersion,
          latest: db.getWorkspace(user.workspaceId),
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка сохранения рабочей области.' });
    }
  });

  app.get('/api/workspace/backups', auth, requireCapability('read_data'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    res.json({ backups: db.listBackups(user.workspaceId) });
  });

  app.post('/api/workspace/backups', auth, requireCapability('import_reset'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const reason = safeString(req.body?.reason, 160) || 'Ручная резервная копия';
    res.status(201).json(db.createBackup(reason, user.workspaceId));
  });

  app.post('/api/workspace/import', auth, requireCapability('import_reset'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    try {
      const saved = db.importWorkspaceWithBackup(req.body?.state, user.email, user.workspaceId);
      res.json(saved);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка импорта рабочей области.' });
    }
  });

  app.post('/api/workspace/reset', auth, requireCapability('import_reset'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    try {
      const saved = db.resetWorkspaceWithBackup(user.email, user.workspaceId);
      res.json(saved);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Ошибка сброса данных.' });
    }
  });

  // ===== COMPANY KNOWLEDGE & LONG-TERM MEMORY =====
  app.get('/api/memory', auth, requireCapability('read_data'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const kind = safeString(req.query.kind, 32) as MemoryKind | '';
    const query = safeString(req.query.query, 160);
    const moduleId = safeString(req.query.moduleId, 60);
    res.json({
      records: db.listMemory({
        workspaceId: user.workspaceId,
        kind: kind || undefined,
        query: query || undefined,
        moduleId: moduleId || undefined,
        limit: 100,
      }),
    });
  });

  app.post('/api/memory', auth, requireCapability('manage_memory'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const title = safeString(req.body?.title, 180);
    const content = safeString(req.body?.content, 3000);
    if (!title || !content) {
      res.status(400).json({ error: 'Заголовок и содержание записи памяти обязательны.' });
      return;
    }
    const kind = (['knowledge', 'operational', 'conversation'].includes(safeString(req.body?.kind, 30))
      ? safeString(req.body?.kind, 30)
      : 'knowledge') as MemoryKind;
    const verification = (['confirmed', 'inferred', 'recommendation'].includes(safeString(req.body?.verification, 30))
      ? safeString(req.body?.verification, 30)
      : 'confirmed') as MemoryVerification;
    const rec = db.createMemory({
      workspaceId: user.workspaceId,
      kind,
      category: safeString(req.body?.category, 80) || 'База знаний',
      title,
      content,
      verification,
      source: safeString(req.body?.source, 120) || `user:${user.email}`,
      moduleId: safeString(req.body?.moduleId, 60) || null,
      entityId: safeString(req.body?.entityId, 80) || null,
    });
    db.appendAudit({
      workspaceId: user.workspaceId,
      actorType: 'user',
      actorId: user.email,
      initiatingEvent: 'memory_create',
      targetModule: rec.moduleId ?? 'company',
      targetEntityId: rec.id,
      operation: 'create_memory',
      permissionLevel: 'write',
      permissionDecision: 'auto',
      approvalId: null,
      payloadHash: canonicalHash({ title, kind, verification }),
      status: 'ok',
      resultSummary: `Добавлена запись памяти «${rec.title}» (${rec.verification}).`,
      errorMessage: null,
    });
    res.status(201).json({ record: rec });
  });

  app.patch('/api/memory/:id', auth, requireCapability('manage_memory'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const id = safeString(req.params.id, 80);
    const updated = db.updateMemory(
      id,
      {
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        content: typeof req.body?.content === 'string' ? req.body.content : undefined,
        category: typeof req.body?.category === 'string' ? req.body.category : undefined,
        verification: ['confirmed', 'inferred', 'recommendation'].includes(safeString(req.body?.verification, 30))
          ? (safeString(req.body?.verification, 30) as MemoryVerification)
          : undefined,
      },
      user.workspaceId,
    );
    if (!updated) {
      res.status(404).json({ error: 'Запись памяти не найдена.' });
      return;
    }
    res.json({ record: updated });
  });

  app.delete('/api/memory/:id', auth, requireCapability('manage_memory'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const deleted = db.deleteMemory(safeString(req.params.id, 80), user.workspaceId);
    if (!deleted) {
      res.status(404).json({ error: 'Запись памяти не найдена.' });
      return;
    }
    res.json({ ok: true });
  });

  // ===== PERSISTENT EVENTS & WORKFLOW RUNS =====
  app.get('/api/events', auth, requireCapability('read_data'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    res.json({
      events: db.listEvents(user.workspaceId, 60),
      stats: db.getQueueStats(user.workspaceId),
      worker: worker.getStatus(),
      executionEngine: getExecutionEngineStatus(),
    });
  });

  app.post('/api/events', auth, requireCapability('manage_automations'), async (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const type = safeString(req.body?.type, 60) as CompanyEventType;
    const title = safeString(req.body?.title, 200);
    if (!type || !title) {
      res.status(400).json({ error: 'Обязательны type и title события.' });
      return;
    }
    const enqueued = db.enqueueEvent({
      workspaceId: user.workspaceId,
      idempotencyKey: safeString(req.body?.idempotencyKey, 160) || undefined,
      type,
      severity: ['critical', 'warning', 'info'].includes(safeString(req.body?.severity, 20))
        ? (safeString(req.body?.severity, 20) as 'critical' | 'warning' | 'info')
        : 'info',
      title,
      description: safeString(req.body?.description, 2000),
      moduleId: safeString(req.body?.moduleId, 60) || 'company',
      entityId: safeString(req.body?.entityId, 80) || null,
      responsibleEmployeeId: safeString(req.body?.responsibleEmployeeId, 80) || null,
      payload: typeof req.body?.payload === 'object' && req.body?.payload ? req.body.payload : {},
    });
    if (req.body?.processNow === true) {
      await worker.tick(5);
    }
    res.status(enqueued.deduplicated ? 200 : 201).json(enqueued);
  });

  app.post('/api/events/scan', auth, requireCapability('manage_automations'), async (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const scan = worker.runScheduledScan(user.workspaceId);
    const processed = await worker.tick(20);
    res.json({ ...scan, processed, stats: db.getQueueStats(user.workspaceId) });
  });

  app.get('/api/workflows/runs', auth, requireCapability('read_data'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    res.json({ runs: db.listWorkflowRuns(user.workspaceId, 60) });
  });

  // ===== BOUND, SINGLE-USE APPROVAL STATE MACHINE =====
  app.get('/api/approvals', auth, requireCapability('read_data'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const status = safeString(req.query.status, 40) || undefined;
    const rows = db.listApprovals(user.workspaceId, status);
    res.json({ approvals: rows.map(toFrontendApproval), rawApprovals: rows });
  });

  app.post('/api/approvals/:id/decide', auth, requireCapability('approve_actions'), async (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const id = safeString(req.params.id, 80);
    const decision = safeString(req.body?.decision, 20);
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'decision должен быть approve или reject.' });
      return;
    }

    const apr = db.getApproval(id, user.workspaceId);
    if (!apr) {
      res.status(404).json({ error: 'Запрос одобрения не найден.' });
      return;
    }
    if (apr.status !== 'pending' || apr.executedOnce) {
      res.status(409).json({
        error: `Запрос уже обработан (статус: ${apr.status}). Повторное выполнение заблокировано.`,
      });
      return;
    }
    if (new Date(apr.expiresAt).getTime() < Date.now()) {
      db.markApprovalStatus({
        id,
        workspaceId: user.workspaceId,
        expectedStatus: 'pending',
        nextStatus: 'expired',
        resultMessage: 'Срок действия одобрения истёк.',
        decidedBy: user.email,
      });
      res.status(410).json({ error: 'Срок действия запроса одобрения истёк.' });
      return;
    }

    const recomputed = canonicalHash({
      actionType: apr.actionType,
      targetEntityId: apr.targetEntityId,
      payload: apr.payload,
    });
    if (recomputed !== apr.payloadHash) {
      res.status(409).json({ error: 'Хэш параметров действия не совпадает — требуется новое одобрение.' });
      return;
    }

    if (decision === 'reject') {
      const marked = db.markApprovalStatus({
        id,
        workspaceId: user.workspaceId,
        expectedStatus: 'pending',
        nextStatus: 'rejected',
        resultMessage: 'Отклонено пользователем.',
        decidedBy: user.email,
      });
      if (!marked) {
        res.status(409).json({ error: 'Запрос уже обработан параллельно.' });
        return;
      }
      db.appendAudit({
        workspaceId: user.workspaceId,
        actorType: 'user',
        actorId: user.email,
        initiatingEvent: `approval:${apr.id}`,
        targetModule: apr.moduleId,
        targetEntityId: apr.targetEntityId,
        operation: apr.actionType,
        permissionLevel: apr.permissionLevel,
        permissionDecision: 'rejected',
        approvalId: apr.id,
        payloadHash: apr.payloadHash,
        status: 'denied',
        resultSummary: `Отклонено пользователем: ${apr.title}.`,
        errorMessage: null,
      });
      res.json({ ok: true, status: 'rejected', approval: toFrontendApproval(db.getApproval(id, user.workspaceId)!) });
      return;
    }

    // Atomic state transition: pending -> executing (locked executed_once = 1)
    const claimed = db.claimApprovalForExecution(id, user.workspaceId, user.email);
    if (!claimed) {
      res.status(409).json({ error: 'Запрос одобрения уже выполняется или выполнен.' });
      return;
    }

    let toolName = 'createTask';
    let toolArgs: Record<string, unknown> = {
      title: String((apr.payload.title as string) || apr.title),
      moduleId: apr.moduleId === 'tasks' ? 'production' : apr.moduleId,
      assigneeId: apr.payload.assigneeId,
      priority: apr.payload.priority ?? 'high',
      relatedOrderId: apr.moduleId === 'orders' ? apr.targetEntityId : undefined,
      relatedClientId: apr.moduleId === 'clients' ? apr.targetEntityId : undefined,
      reasoning: apr.reasoning,
    };

    if (typeof apr.payload.toolName === 'string' && apr.payload.args && typeof apr.payload.args === 'object') {
      toolName = apr.payload.toolName;
      toolArgs = apr.payload.args as Record<string, unknown>;
    } else if (apr.actionType === 'draft_reply' && apr.payload.conversationId && apr.payload.draftReply) {
      toolName = 'sendCustomerMessage';
      toolArgs = {
        conversationId: String(apr.payload.conversationId),
        text: String(apr.payload.draftReply),
      };
    } else if (apr.actionType === 'update_deal_stage' && apr.targetEntityId && apr.payload.value) {
      toolName = 'updateDealStage';
      toolArgs = { dealId: apr.targetEntityId, stage: String(apr.payload.value), reasoning: apr.reasoning };
    } else if (apr.actionType === 'update_order_status' && apr.targetEntityId && apr.payload.value) {
      toolName = 'updateOrderStatus';
      toolArgs = { orderId: apr.targetEntityId, status: String(apr.payload.value), reasoning: apr.reasoning };
    } else if (apr.actionType === 'flag_risk') {
      toolName = 'flagBusinessRisk';
      toolArgs = {
        title: apr.title,
        moduleId: apr.moduleId,
        targetEntityId: apr.targetEntityId ?? undefined,
        reasoning: apr.reasoning,
      };
    }

    try {
      const exec = await agentToolRegistry.execute({
        db,
        name: toolName,
        args: toolArgs,
        idempotencyKey: `approval-exec:${apr.id}`,
        actor: {
          type: 'user',
          id: user.email,
          role: user.role,
          bypassApproval: true,
          approvalId: apr.id,
        },
        workspaceId: user.workspaceId,
      });

      const finalStatus: 'completed' | 'failed' | 'requires_manual_recovery' = exec.ok
        ? 'completed'
        : exec.status === 'denied'
          ? 'failed'
          : 'requires_manual_recovery';

      const summary = String(
        exec.result.summary ||
          exec.result.message ||
          (exec.ok ? 'Действие успешно выполнено.' : exec.result.error || 'Сбой выполнения инструмента.'),
      );

      db.finalizeApprovalExecution({
        id,
        workspaceId: user.workspaceId,
        finalStatus,
        resultMessage: summary,
      });

      res.status(exec.ok ? 200 : 422).json({
        ok: exec.ok,
        status: finalStatus,
        result: exec.result,
        approval: toFrontendApproval(db.getApproval(id, user.workspaceId)!),
        workspace: db.getWorkspace(user.workspaceId),
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Неожиданная ошибка при выполнении одобренного действия.';
      db.finalizeApprovalExecution({
        id,
        workspaceId: user.workspaceId,
        finalStatus: 'requires_manual_recovery',
        resultMessage: errMsg,
      });
      res.status(500).json({
        ok: false,
        status: 'requires_manual_recovery',
        error: errMsg,
        approval: toFrontendApproval(db.getApproval(id, user.workspaceId)!),
      });
    }
  });

  // Audited manual recovery for failed / requires_manual_recovery approvals (owner/admin only)
  app.post('/api/approvals/:id/recover', auth, requireCapability('execute_sensitive'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const id = safeString(req.params.id, 80);
    const resolution = safeString(req.body?.resolution, 30);
    const note = safeString(req.body?.note, 600);
    if ((resolution !== 'completed' && resolution !== 'rejected') || !note) {
      res.status(400).json({ error: 'Укажите resolution (completed | rejected) и комментарий восстановления.' });
      return;
    }

    const ok = db.resolveManualRecovery({
      id,
      workspaceId: user.workspaceId,
      resolution,
      note,
      resolvedBy: user.email,
    });
    if (!ok) {
      res.status(409).json({ error: 'Запрос не найден или не находится в состоянии failed / requires_manual_recovery.' });
      return;
    }
    db.appendAudit({
      workspaceId: user.workspaceId,
      actorType: 'user',
      actorId: user.email,
      initiatingEvent: `approval_recovery:${id}`,
      targetModule: 'company',
      targetEntityId: id,
      operation: 'recover_approval',
      permissionLevel: 'sensitive',
      permissionDecision: 'approved',
      approvalId: id,
      payloadHash: canonicalHash({ id, resolution, note }),
      status: 'ok',
      resultSummary: `Ручное восстановление одобрения ${id} → ${resolution}: ${note}`,
      errorMessage: null,
    });
    res.json({
      ok: true,
      approval: toFrontendApproval(db.getApproval(id, user.workspaceId)!),
    });
  });

  // ===== IMMUTABLE AUDIT LOG =====
  app.get('/api/audit', auth, requireCapability('view_audit'), (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const limit = Number(req.query.limit || 100);
    res.json({ entries: db.listAudit(user.workspaceId, Number.isFinite(limit) ? limit : 100) });
  });

  // ===== AGENT TOOL REGISTRY API =====
  app.get('/api/tools', auth, requireCapability('read_data'), (_req: Request, res: Response) => {
    res.json({ tools: agentToolRegistry.list() });
  });

  app.post('/api/tools/execute', auth, requireCapability('write_records'), async (req: AuthenticatedRequest, res: Response) => {
    const user = getVerifiedUser(req);
    const name = safeString(req.body?.name, 80);
    const args = req.body?.args && typeof req.body.args === 'object' ? (req.body.args as Record<string, unknown>) : {};
    const idemKey = safeString(req.body?.idempotencyKey, 160) || undefined;
    const outcome = await agentToolRegistry.execute({
      db,
      name,
      args,
      idempotencyKey: idemKey,
      workspaceId: user.workspaceId,
      actor: {
        type: 'agent',
        id: `direct:${user.email}`,
        role: user.role,
      },
    });
    res.status(outcome.status === 'denied' ? 403 : outcome.ok ? 200 : 400).json(outcome);
  });

  // ===== COMPANY AI ORCHESTRATOR (Bounded, Workspace-Isolated) =====
  app.post('/api/ai/chat', auth, requireCapability('run_ai_chat'), async (req: AuthenticatedRequest, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API не настроен на сервере. Проверьте переменную окружения GEMINI_API_KEY в Settings > Secrets.',
        code: 'AI_NOT_CONFIGURED',
      });
      return;
    }

    const question = safeString(req.body?.question, 2000);
    if (!question) {
      res.status(400).json({ error: 'Введите вопрос для Company AI.' });
      return;
    }

    const user = getVerifiedUser(req);
    const historyRaw = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];
    const history = historyRaw.map((h: Record<string, unknown>) => ({
      role: String(h.role || 'user'),
      content: safeString(h.content, 400),
    }));

    try {
      const result = await runCompanyAiOrchestrator({
        ai,
        db,
        workspaceId: user.workspaceId,
        actorId: user.email,
        actorRole: user.role,
        question,
        history,
        modelName: MODEL_NAME,
        timeoutMs: AI_TIMEOUT_MS,
      });
      res.json({
        ...result,
        insights: [],
        references: [],
        proposedActions: [],
      });
    } catch (err) {
      const status = extractHttpStatus(err);
      const message = err instanceof Error ? err.message : 'Ошибка обращения к Gemini API.';
      res.status(status).json({ error: message, code: 'AI_REQUEST_FAILED', executedTools: [] });
    }
  });

  app.post('/api/ai/draft-reply', auth, requireCapability('run_ai_chat'), async (req: AuthenticatedRequest, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API не настроен на сервере. Проверьте переменную окружения GEMINI_API_KEY в Settings > Secrets.',
        code: 'AI_NOT_CONFIGURED',
      });
      return;
    }

    const user = getVerifiedUser(req);
    const clientId = safeString(req.body?.clientId, 80);
    const incomingMessage = safeString(req.body?.message, 2000);
    if (!incomingMessage) {
      res.status(400).json({ error: 'Текст входящего сообщения пуст.' });
      return;
    }

    const historyExec = clientId
      ? await agentToolRegistry.execute({
          db,
          name: 'getCustomerHistory',
          args: { clientId },
          workspaceId: user.workspaceId,
          actor: { type: 'agent', id: `draft-reply:${user.email}`, role: user.role },
        })
      : { result: {} };
    const knowledge = db.retrieveRelevantMemory(incomingMessage, user.workspaceId, 5);
    const deterministic = classifyTextDeterministic(incomingMessage);

    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: MODEL_NAME,
          input: JSON.stringify({
            customerHistory: historyExec.result,
            companyKnowledge: knowledge.map((k) => ({ title: k.title, content: k.content, verification: k.verification })),
            deterministicClassification: deterministic,
            incomingMessage,
          }).slice(0, 35_000),
          system_instruction:
            'Подготовь профессиональный черновик ответа клиенту строго по фактам БД и базе знаний компании. Если жалоба, спор, скидка или нехватка данных — установи shouldEscalate: true. Не утверждай, что письмо отправлено.',
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: DRAFT_RESPONSE_SCHEMA,
          },
          generation_config: { thinking_level: 'low' },
          store: false,
        }),
        AI_TIMEOUT_MS,
        'Gemini draft-reply',
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Модель вернула пустой ответ.' });
        return;
      }
      const parsed = JSON.parse(stripJsonFence(rawText));
      res.json({
        model: MODEL_NAME,
        ...parsed,
        shouldEscalate: Boolean(parsed.shouldEscalate || deterministic.shouldEscalate),
      });
    } catch (err) {
      const status = extractHttpStatus(err);
      const message = err instanceof Error ? err.message : 'Ошибка подготовки черновика.';
      res.status(status).json({ error: message, code: 'AI_REQUEST_FAILED' });
    }
  });

  return { app, db, worker };
}

async function startServer() {
  const storageEnv = inspectStorageEnvironment();
  const engine = getExecutionEngineStatus();
  if (IS_PROD && storageEnv.warning) {
    logJson('warn', 'storage_warning', { message: storageEnv.warning });
  }
  if (IS_PROD && engine.warning) {
    logJson('warn', 'execution_engine_warning', { message: engine.warning });
  }
  if (!getGeminiClient()) {
    logJson('warn', 'ai_not_configured', { message: 'GEMINI_API_KEY is not set; AI endpoints will return 503.' });
  }

  const { app, db, worker } = createApp();

  if (!IS_PROD) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed) {
          next();
          return;
        }
        const patched = transformed.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled in AI Studio preview */',
        );
        res.type('application/javascript').send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  worker.start();

  const server = app.listen(PORT, '0.0.0.0', () => {
    logJson('info', 'server_started', {
      port: PORT,
      storageMode: storageEnv.mode,
      executionEngineMode: engine.mode,
      nodeVersion: process.version,
    });
  });

  const shutdown = (signal: string) => {
    logJson('info', 'server_shutdown_start', { signal });
    worker.stop();
    const forceTimer = setTimeout(() => process.exit(1), 10_000);
    forceTimer.unref();
    server.close(() => {
      db.close();
      logJson('info', 'server_shutdown_complete', { signal });
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

const isDirectEntry = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectEntry) {
  startServer().catch((err) => {
    logJson('error', 'server_start_failed', { error: err instanceof Error ? err.message : String(err) });
    process.exit(1);
  });
}
