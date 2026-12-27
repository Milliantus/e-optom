import crypto from 'node:crypto';
import type { GoogleGenAI } from '@google/genai';
import type { PersistentEventRecord, WorkflowStepLog } from './db.ts';
import type { CompanyStorage } from './database/storage.ts';
import { agentToolRegistry } from './agentTools.ts';
import { analyzeEventWithAi } from './aiEventAnalyzer.ts';
import { scrubSensitiveConnectionInfo } from './database/protectedTables.ts';
import { detectCompanyAlerts } from '../src/services/agentContextService.ts';

export interface WorkerStatus {
  running: boolean;
  workerId: string;
  pollIntervalMs: number;
  scanIntervalMs: number;
  leaseDurationMs: number;
  lastTickAt: string | null;
  lastScanAt: string | null;
  processedThisBoot: number;
  failedThisBoot: number;
}

export interface ExecutionEngineStatus {
  mode: 'local_in_process_worker' | 'external_queue_configured' | 'cloud_tasks' | 'pubsub';
  durableExternalQueue: boolean;
  providerLabel: string;
  warning?: string;
}

export interface ExecutionQueueTask {
  eventId: string;
  workspaceId: string;
  eventType: string;
  idempotencyKey: string;
}

export interface ExecutionQueueConnectionStatus {
  mode: 'local_in_process_worker' | 'cloud_tasks' | 'pubsub';
  durableExternalQueue: boolean;
  providerLabel: string;
  state: 'connected' | 'configured' | 'disconnected' | 'error';
  reachable: boolean;
  details: string;
  warning?: string;
}

export interface ExecutionQueue {
  readonly mode: 'local_in_process_worker' | 'cloud_tasks' | 'pubsub';
  enqueue(task: ExecutionQueueTask): Promise<{ enqueued: boolean; remoteTaskId?: string }>;
  verifyConnection(): Promise<ExecutionQueueConnectionStatus>;
}

export async function getGcpAccessToken(fetchFn: typeof fetch = fetch): Promise<string | null> {
  const staticToken = process.env.GOOGLE_ACCESS_TOKEN?.trim();
  if (staticToken) return staticToken;
  try {
    const res = await fetchFn(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: AbortSignal.timeout(1500),
      },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { access_token?: string };
    return json.access_token?.trim() || null;
  } catch {
    return null;
  }
}

export function signWorkerPushPayload(rawBody: Buffer | string, secret: string): string {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

export function verifyWorkerPushSignature(rawBody: Buffer, signatureHeader: string | undefined): {
  valid: boolean;
  reason?: string;
} {
  const secret = process.env.WORKER_PUSH_SECRET?.trim();
  if (!secret) {
    return { valid: false, reason: 'WORKER_PUSH_SECRET не настроен на сервере.' };
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return { valid: false, reason: 'Отсутствует или некорректен заголовок X-Worker-Push-Signature.' };
  }
  const expected = signWorkerPushPayload(rawBody, secret);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signatureHeader.trim(), 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'Подпись worker push-запроса недействительна.' };
  }
  return { valid: true };
}

export class LocalDatabaseQueue implements ExecutionQueue {
  readonly mode = 'local_in_process_worker' as const;
  private readonly db: CompanyStorage;

  constructor(db: CompanyStorage) {
    this.db = db;
  }

  async enqueue(task: ExecutionQueueTask): Promise<{ enqueued: boolean; remoteTaskId?: string }> {
    return { enqueued: true, remoteTaskId: task.eventId };
  }

  async verifyConnection(): Promise<ExecutionQueueConnectionStatus> {
    const health = await this.db.checkHealth();
    return {
      mode: this.mode,
      durableExternalQueue: false,
      providerLabel: `Локальная lease-очередь процесса (${this.db.providerName})`,
      state: health.ok ? 'connected' : 'error',
      reachable: health.ok,
      details: health.ok
        ? 'БД-очередь доступна и используется с lease-блокировками.'
        : health.error || 'БД-очередь недоступна.',
      warning:
        'Внешняя очередь (Cloud Tasks / Pub/Sub) не подключена. События исполняются встроенным воркером через таблицу events.',
    };
  }
}

export class GoogleCloudTasksQueue implements ExecutionQueue {
  readonly mode = 'cloud_tasks' as const;
  private readonly queueResource: string;
  private readonly targetBaseUrl: string;
  private readonly pushSecret: string;
  private readonly fetchFn: typeof fetch;
  private readonly tokenProvider: () => Promise<string | null>;

  constructor(options: {
    queueResource: string;
    targetBaseUrl?: string;
    pushSecret?: string;
    fetchFn?: typeof fetch;
    tokenProvider?: () => Promise<string | null>;
  }) {
    this.queueResource = options.queueResource.trim();
    this.targetBaseUrl = (options.targetBaseUrl ?? process.env.APP_URL ?? '').replace(/\/+$/, '');
    this.pushSecret = options.pushSecret ?? process.env.WORKER_PUSH_SECRET?.trim() ?? '';
    this.fetchFn = options.fetchFn ?? fetch;
    this.tokenProvider = options.tokenProvider ?? (() => getGcpAccessToken(this.fetchFn));
  }

  async enqueue(task: ExecutionQueueTask): Promise<{ enqueued: boolean; remoteTaskId?: string }> {
    if (!this.targetBaseUrl) {
      throw new Error('APP_URL не задан для доставки задач Cloud Tasks.');
    }
    const token = await this.tokenProvider();
    if (!token) {
      throw new Error('Отсутствует OAuth-токен GCP для вызова Cloud Tasks API.');
    }
    const payloadStr = JSON.stringify(task);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.pushSecret) {
      headers['X-Worker-Push-Signature'] = signWorkerPushPayload(payloadStr, this.pushSecret);
    }

    const res = await this.fetchFn(`https://cloudtasks.googleapis.com/v2/${this.queueResource}/tasks`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        task: {
          httpRequest: {
            httpMethod: 'POST',
            url: `${this.targetBaseUrl}/api/worker/push`,
            headers,
            body: Buffer.from(payloadStr, 'utf8').toString('base64'),
          },
        },
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Cloud Tasks API error ${res.status}: ${txt.slice(0, 200)}`);
    }
    const json = (await res.json()) as { name?: string };
    return { enqueued: true, remoteTaskId: json.name };
  }

  async verifyConnection(): Promise<ExecutionQueueConnectionStatus> {
    if (!/^projects\/[^/]+\/locations\/[^/]+\/queues\/[^/]+$/.test(this.queueResource)) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Cloud Tasks (${this.queueResource})`,
        state: 'error',
        reachable: false,
        details: 'Неверный формат CLOUD_TASKS_QUEUE (ожидается projects/<p>/locations/<l>/queues/<q>).',
        warning: 'Исправьте формат CLOUD_TASKS_QUEUE.',
      };
    }
    const token = await this.tokenProvider();
    if (!token) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Cloud Tasks (${this.queueResource})`,
        state: 'configured',
        reachable: false,
        details: 'CLOUD_TASKS_QUEUE задан, но GCP OAuth/Metadata токен недоступен в текущем окружении.',
        warning: 'Внешняя очередь настроена в env, но недостижима без GCP credentials.',
      };
    }
    try {
      const res = await this.fetchFn(`https://cloudtasks.googleapis.com/v2/${this.queueResource}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(4_000),
      });
      if (!res.ok) {
        return {
          mode: this.mode,
          durableExternalQueue: false,
          providerLabel: `Cloud Tasks (${this.queueResource})`,
          state: 'error',
          reachable: false,
          details: `Cloud Tasks API вернул HTTP ${res.status}.`,
        };
      }
      return {
        mode: this.mode,
        durableExternalQueue: true,
        providerLabel: `Cloud Tasks (${this.queueResource})`,
        state: 'connected',
        reachable: true,
        details: 'Очередь Cloud Tasks подтверждена реальным запросом API.',
      };
    } catch (err) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Cloud Tasks (${this.queueResource})`,
        state: 'error',
        reachable: false,
        details: err instanceof Error ? err.message : 'Ошибка подключения к Cloud Tasks.',
      };
    }
  }
}

export class GooglePubSubQueue implements ExecutionQueue {
  readonly mode = 'pubsub' as const;
  private readonly topicResource: string;
  private readonly fetchFn: typeof fetch;
  private readonly tokenProvider: () => Promise<string | null>;

  constructor(options: {
    topicResource: string;
    fetchFn?: typeof fetch;
    tokenProvider?: () => Promise<string | null>;
  }) {
    this.topicResource = options.topicResource.trim();
    this.fetchFn = options.fetchFn ?? fetch;
    this.tokenProvider = options.tokenProvider ?? (() => getGcpAccessToken(this.fetchFn));
  }

  async enqueue(task: ExecutionQueueTask): Promise<{ enqueued: boolean; remoteTaskId?: string }> {
    const token = await this.tokenProvider();
    if (!token) {
      throw new Error('Отсутствует OAuth-токен GCP для публикации в Pub/Sub.');
    }
    const res = await this.fetchFn(`https://pubsub.googleapis.com/v1/${this.topicResource}:publish`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: [
          {
            data: Buffer.from(JSON.stringify(task), 'utf8').toString('base64'),
            attributes: { workspaceId: task.workspaceId, eventId: task.eventId },
          },
        ],
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Pub/Sub publish error ${res.status}: ${txt.slice(0, 200)}`);
    }
    const json = (await res.json()) as { messageIds?: string[] };
    return { enqueued: true, remoteTaskId: json.messageIds?.[0] };
  }

  async verifyConnection(): Promise<ExecutionQueueConnectionStatus> {
    if (!/^projects\/[^/]+\/topics\/[^/]+$/.test(this.topicResource)) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Pub/Sub (${this.topicResource})`,
        state: 'error',
        reachable: false,
        details: 'Неверный формат PUBSUB_TOPIC (ожидается projects/<p>/topics/<t>).',
      };
    }
    const token = await this.tokenProvider();
    if (!token) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Pub/Sub (${this.topicResource})`,
        state: 'configured',
        reachable: false,
        details: 'PUBSUB_TOPIC задан, но GCP OAuth/Metadata токен недоступен в текущем окружении.',
        warning: 'Топик Pub/Sub настроен в env, но недостижим без GCP credentials.',
      };
    }
    try {
      const res = await this.fetchFn(`https://pubsub.googleapis.com/v1/${this.topicResource}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(4_000),
      });
      if (!res.ok) {
        return {
          mode: this.mode,
          durableExternalQueue: false,
          providerLabel: `Pub/Sub (${this.topicResource})`,
          state: 'error',
          reachable: false,
          details: `Pub/Sub API вернул HTTP ${res.status}.`,
        };
      }
      return {
        mode: this.mode,
        durableExternalQueue: true,
        providerLabel: `Pub/Sub (${this.topicResource})`,
        state: 'connected',
        reachable: true,
        details: 'Топик Pub/Sub подтверждён реальным запросом API.',
      };
    } catch (err) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Pub/Sub (${this.topicResource})`,
        state: 'error',
        reachable: false,
        details: err instanceof Error ? err.message : 'Ошибка подключения к Pub/Sub.',
      };
    }
  }
}

export function createExecutionQueue(db: CompanyStorage): ExecutionQueue {
  const cloudTasks = process.env.CLOUD_TASKS_QUEUE?.trim();
  if (cloudTasks) {
    return new GoogleCloudTasksQueue({ queueResource: cloudTasks });
  }
  const pubsubTopic = process.env.PUBSUB_TOPIC?.trim();
  if (pubsubTopic) {
    return new GooglePubSubQueue({ topicResource: pubsubTopic });
  }
  return new LocalDatabaseQueue(db);
}

export function getExecutionEngineStatus(): ExecutionEngineStatus {
  const cloudTasks = process.env.CLOUD_TASKS_QUEUE?.trim();
  const pubsubTopic = process.env.PUBSUB_TOPIC?.trim();
  if (cloudTasks || pubsubTopic) {
    return {
      mode: 'external_queue_configured',
      durableExternalQueue: false, // Reachability is only proven via verifyExecutionQueueConnection()
      providerLabel: cloudTasks ? `Cloud Tasks (${cloudTasks})` : `Pub/Sub (${pubsubTopic})`,
      warning: 'Наличие переменной окружения не подтверждает доступность очереди без live-проверки.',
    };
  }
  return {
    mode: 'local_in_process_worker',
    durableExternalQueue: false,
    providerLabel: 'Встроенный фоновый воркер процесса (DB lease queue)',
    warning:
      'Внешняя очередь (Cloud Tasks / Pub/Sub) не настроена. Для multi-instance production требуется подключить распределённую очередь.',
  };
}

export class EventWorker {
  private db: CompanyStorage;
  private aiClientProvider: () => GoogleGenAI | null;
  private queue: ExecutionQueue;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private scanTimer: ReturnType<typeof setInterval> | null = null;
  private isTicking = false;

  readonly workerId: string;
  readonly pollIntervalMs: number;
  readonly scanIntervalMs: number;
  readonly leaseDurationMs: number;
  lastTickAt: string | null = null;
  lastScanAt: string | null = null;
  processedThisBoot = 0;
  failedThisBoot = 0;

  constructor(
    db: CompanyStorage,
    options?: {
      workerId?: string;
      pollIntervalMs?: number;
      scanIntervalMs?: number;
      leaseDurationMs?: number;
      aiClientProvider?: () => GoogleGenAI | null;
      executionQueue?: ExecutionQueue;
    },
  ) {
    this.db = db;
    this.workerId = options?.workerId ?? `worker-${crypto.randomBytes(4).toString('hex')}`;
    this.pollIntervalMs = options?.pollIntervalMs ?? Number(process.env.EVENT_WORKER_INTERVAL_MS || 8_000);
    this.scanIntervalMs = options?.scanIntervalMs ?? Number(process.env.SCHEDULED_SCAN_INTERVAL_MS || 300_000);
    this.leaseDurationMs = options?.leaseDurationMs ?? 120_000;
    this.aiClientProvider = options?.aiClientProvider ?? (() => null);
    this.queue = options?.executionQueue ?? createExecutionQueue(db);
  }

  getExecutionQueue(): ExecutionQueue {
    return this.queue;
  }

  async dispatchQueuedEvent(event: PersistentEventRecord): Promise<{ enqueued: boolean; remoteTaskId?: string }> {
    return this.queue.enqueue({
      eventId: event.id,
      workspaceId: event.workspaceId,
      eventType: event.type,
      idempotencyKey: event.idempotencyKey,
    });
  }

  start(): void {
    if (this.pollTimer) return;
    void this.recoverOnBoot();

    this.pollTimer = setInterval(() => {
      void this.tick();
    }, this.pollIntervalMs);

    this.scanTimer = setInterval(() => {
      void this.runScheduledScanAll();
    }, this.scanIntervalMs);
  }

  private async recoverOnBoot(): Promise<void> {
    try {
      await this.db.recoverStuckEvents();
      const staleApprovalCutoff = new Date(Date.now() - 5 * 60_000).toISOString();
      const workspaceIds = await this.db.listActiveWorkspaceIds();
      for (const wsId of workspaceIds) {
        const recoveredApprovals = await this.db.recoverStuckExecutingApprovals(staleApprovalCutoff, wsId);
        if (recoveredApprovals > 0) {
          await this.db.appendAudit({
            workspaceId: wsId,
            actorType: 'worker',
            actorId: this.workerId,
            initiatingEvent: 'server_restart_recovery',
            targetModule: 'company',
            targetEntityId: null,
            operation: 'recover_stuck_state',
            permissionLevel: 'system',
            permissionDecision: 'auto',
            approvalId: null,
            payloadHash: null,
            status: 'ok',
            resultSummary: `После перезапуска переведено в ручное восстановление застрявших одобрений: ${recoveredApprovals}.`,
            errorMessage: null,
          });
        }
      }
    } catch {
      // Avoid crashing background timer on boot recovery race
    }
  }

  stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.scanTimer) {
      clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
  }

  getStatus(): WorkerStatus {
    return {
      running: Boolean(this.pollTimer),
      workerId: this.workerId,
      pollIntervalMs: this.pollIntervalMs,
      scanIntervalMs: this.scanIntervalMs,
      leaseDurationMs: this.leaseDurationMs,
      lastTickAt: this.lastTickAt,
      lastScanAt: this.lastScanAt,
      processedThisBoot: this.processedThisBoot,
      failedThisBoot: this.failedThisBoot,
    };
  }

  async runScheduledScan(
    workspaceId: string,
    referenceDateIso?: string,
  ): Promise<{ enqueued: number; deduplicated: number }> {
    const wsId = typeof workspaceId === 'string' ? workspaceId.trim() : '';
    if (!wsId) {
      throw new Error('Invalid workspaceId: runScheduledScan requires an explicit non-empty workspaceId.');
    }
    const snap = await this.db.getWorkspace(wsId);
    const alerts = detectCompanyAlerts(snap.state, referenceDateIso);
    const dayKey = (referenceDateIso ?? new Date().toISOString()).slice(0, 10);
    let enqueued = 0;
    let deduplicated = 0;

    for (const alert of alerts) {
      const type =
        alert.category === 'production'
          ? 'production_delay'
          : alert.category === 'sales'
            ? 'deal_inactivity'
            : alert.category === 'finance'
              ? 'payment_overdue'
              : alert.category === 'tasks'
                ? 'task_overdue'
                : alert.category === 'kpi'
                  ? 'kpi_deviation'
                  : 'new_message';

      const res = await this.db.enqueueEvent({
        workspaceId: wsId,
        idempotencyKey: `scan:${wsId}:${dayKey}:${type}:${alert.entityId ?? alert.id}`,
        type,
        severity: alert.severity,
        title: alert.title,
        description: `${alert.detail} Рекомендация: ${alert.recommendation}`,
        moduleId: alert.moduleId,
        entityId: alert.entityId ?? null,
        responsibleEmployeeId: snap.state.employees.find((e) => e.status === 'active')?.id ?? null,
        payload: { source: 'scheduled_scan', recommendation: alert.recommendation },
      });
      if (res.deduplicated) deduplicated += 1;
      else enqueued += 1;
    }

    this.lastScanAt = new Date().toISOString();
    return { enqueued, deduplicated };
  }

  async runScheduledScanAll(referenceDateIso?: string): Promise<{
    scannedWorkspaces: number;
    enqueued: number;
    deduplicated: number;
    errors: Array<{ workspaceId: string; error: string }>;
  }> {
    const workspaceIds = await this.db.listActiveWorkspaceIds();
    let enqueued = 0;
    let deduplicated = 0;
    const errors: Array<{ workspaceId: string; error: string }> = [];

    for (const wsId of workspaceIds) {
      try {
        const res = await this.runScheduledScan(wsId, referenceDateIso);
        enqueued += res.enqueued;
        deduplicated += res.deduplicated;
      } catch (err) {
        errors.push({
          workspaceId: wsId,
          error: scrubSensitiveConnectionInfo(err instanceof Error ? err.message : String(err)).slice(0, 240),
        });
      }
    }
    this.lastScanAt = new Date().toISOString();
    return {
      scannedWorkspaces: workspaceIds.length - errors.length,
      enqueued,
      deduplicated,
      errors,
    };
  }

  async tick(maxBatch = 10): Promise<number> {
    if (this.isTicking) return 0;
    this.isTicking = true;
    let processed = 0;
    try {
      for (let i = 0; i < maxBatch; i++) {
        const evt = await this.db.claimNextPendingEvent(
          new Date().toISOString(),
          this.workerId,
          this.leaseDurationMs,
        );
        if (!evt) break;
        await this.processEvent(evt);
        processed += 1;
      }
      this.lastTickAt = new Date().toISOString();
    } finally {
      this.isTicking = false;
    }
    return processed;
  }

  async processEvent(event: PersistentEventRecord, options?: { forceDeterministic?: boolean }): Promise<void> {
    const wsId = typeof event?.workspaceId === 'string' ? event.workspaceId.trim() : '';
    if (!wsId) {
      throw new Error('Invalid workspaceId: EventWorker.processEvent requires a non-empty event.workspaceId.');
    }
    const startedAt = new Date().toISOString();
    const snap = await this.db.getWorkspace(wsId);
    const ws = snap.state;
    const matchedRules = ws.ai.workflowRules.filter(
      (r) => r.enabled && r.trigger === event.type,
    );

    try {
      if (matchedRules.length === 0) {
        await this.db.recordWorkflowRun({
          workspaceId: wsId,
          eventId: event.id,
          ruleId: 'none',
          ruleName: 'Нет активных правил',
          status: 'skipped',
          steps: [
            { step: '1_detect_event', status: 'ok', detail: `Получено событие ${event.type} (worker: ${this.workerId}).`, timestamp: startedAt },
            { step: '2_match_rules', status: 'skipped', detail: 'Активные правила для этого типа события не найдены.', timestamp: new Date().toISOString() },
          ],
          error: null,
          startedAt,
          completedAt: new Date().toISOString(),
        });
        await this.db.completeEvent(event.id, wsId);
        this.processedThisBoot += 1;
        return;
      }

      const analysis = await analyzeEventWithAi({
        db: this.db,
        event,
        aiClient: this.aiClientProvider(),
        forceDeterministic: options?.forceDeterministic,
      });

      for (const rule of matchedRules) {
        const steps: WorkflowStepLog[] = [
          {
            step: '1_detect_event',
            status: 'ok',
            detail: `${event.type}: ${event.title} (worker: ${this.workerId})`,
            timestamp: startedAt,
          },
          {
            step: '2_retrieve_context',
            status: 'ok',
            detail: analysis.evidenceUsed.length > 0 ? analysis.evidenceUsed.join(' · ') : `Модуль ${event.moduleId} (прямых связей не найдено)`,
            timestamp: new Date().toISOString(),
          },
          {
            step: '3_ai_analyze',
            status: 'ok',
            detail: `[${analysis.engine}${analysis.model ? `:${analysis.model}` : ''}] ${analysis.summary}${analysis.insufficientEvidence ? ' · недостаточно данных' : ''}${analysis.needsHumanAttention ? ' · требуется внимание человека' : ''}`,
            timestamp: new Date().toISOString(),
          },
        ];

        const shouldEscalate = analysis.shouldEscalate || analysis.insufficientEvidence || event.severity === 'critical';
        const decision = await this.db.checkPolicy(rule.permissionLevel, event.workspaceId);
        const allowAuto =
          decision === 'auto' &&
          rule.autoRunLowRisk &&
          !shouldEscalate &&
          !analysis.needsHumanAttention &&
          rule.actionType === 'create_task';

        const toolName =
          rule.actionType === 'flag_risk' || analysis.suggestedTool === 'flagBusinessRisk'
            ? 'flagBusinessRisk'
            : 'createTask';

        const toolArgs = {
          title: analysis.suggestedTitle || `[AI] ${event.title}`,
          moduleId: event.moduleId,
          targetEntityId: event.entityId ?? undefined,
          assigneeId: event.responsibleEmployeeId ?? undefined,
          priority: analysis.priority === 'critical' || analysis.priority === 'high' ? 'high' : 'medium',
          reasoning: `Автоматизация «${rule.name}» (${analysis.engine}). ${analysis.suggestedReasoning}${analysis.insufficientEvidence ? ' [Внимание: недостаточно данных для автозаключения]' : ''}`,
        };

        const idemKey = `wf:${event.id}:${rule.id}`;
        const execResult = await agentToolRegistry.execute({
          db: this.db,
          name: toolName,
          args: toolArgs,
          idempotencyKey: idemKey,
          actor: {
            type: 'worker',
            id: `workflow:${rule.id}`,
            bypassApproval: allowAuto,
          },
          workspaceId: event.workspaceId,
        });

        if (execResult.status === 'approval_required') {
          steps.push({
            step: '4_approval_gate',
            status: 'awaiting_approval',
            detail: String(execResult.result.message ?? 'Запрошено одобрение человека.'),
            timestamp: new Date().toISOString(),
          });
          await this.db.recordWorkflowRun({
            workspaceId: event.workspaceId,
            eventId: event.id,
            ruleId: rule.id,
            ruleName: rule.name,
            status: 'awaiting_approval',
            steps,
            error: null,
            startedAt,
            completedAt: new Date().toISOString(),
          });
        } else if (execResult.ok) {
          steps.push({
            step: '4_execute_action',
            status: 'ok',
            detail: String(execResult.result.summary ?? 'Выполнено.'),
            timestamp: new Date().toISOString(),
          });
          await this.db.recordWorkflowRun({
            workspaceId: event.workspaceId,
            eventId: event.id,
            ruleId: rule.id,
            ruleName: rule.name,
            status: 'completed',
            steps,
            error: null,
            startedAt,
            completedAt: new Date().toISOString(),
          });
        } else {
          steps.push({
            step: '4_execute_action',
            status: 'failed',
            detail: String(execResult.result.error ?? 'Ошибка выполнения.'),
            timestamp: new Date().toISOString(),
          });
          await this.db.recordWorkflowRun({
            workspaceId: event.workspaceId,
            eventId: event.id,
            ruleId: rule.id,
            ruleName: rule.name,
            status: 'failed',
            steps,
            error: String(execResult.result.error ?? 'Ошибка'),
            startedAt,
            completedAt: new Date().toISOString(),
          });
        }

        const latest = await this.db.getWorkspace(event.workspaceId);
        const ruleRef = latest.state.ai.workflowRules.find((r) => r.id === rule.id);
        if (ruleRef) {
          ruleRef.executionCount += 1;
          ruleRef.lastTriggeredAt = new Date().toISOString();
          await this.db.saveWorkspace(latest.state, latest.version, event.workspaceId);
        }
      }

      await this.db.completeEvent(event.id, wsId);
      this.processedThisBoot += 1;
    } catch (err) {
      const msg = scrubSensitiveConnectionInfo(
        err instanceof Error ? err.message : 'Сбой обработки события в воркере.',
      ).slice(0, 600);
      const nextStatus = await this.db.failEvent(event.id, msg, wsId);
      this.failedThisBoot += 1;
      await this.db.appendAudit({
        workspaceId: wsId,
        actorType: 'worker',
        actorId: this.workerId,
        initiatingEvent: `event:${event.id}`,
        targetModule: event.moduleId,
        targetEntityId: event.entityId,
        operation: 'process_event',
        permissionLevel: 'workflow',
        permissionDecision: 'auto',
        approvalId: null,
        payloadHash: null,
        status: 'failed',
        resultSummary:
          nextStatus === 'dead_letter'
            ? 'Событие перенесено в dead_letter после всех попыток.'
            : 'Запланирован повтор обработки события.',
        errorMessage: msg,
      });
    }
  }
}
