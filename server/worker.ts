import crypto from 'node:crypto';
import type { GoogleGenAI } from '@google/genai';
import { CompanyDatabase, DEFAULT_WORKSPACE_ID, type PersistentEventRecord, type WorkflowStepLog } from './db.ts';
import { agentToolRegistry } from './agentTools.ts';
import { analyzeEventWithAi } from './aiEventAnalyzer.ts';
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
  mode: 'local_in_process_worker' | 'external_queue_configured';
  durableExternalQueue: boolean;
  providerLabel: string;
  warning?: string;
}

export function getExecutionEngineStatus(): ExecutionEngineStatus {
  const cloudTasks = process.env.CLOUD_TASKS_QUEUE?.trim();
  const pubsubTopic = process.env.PUBSUB_TOPIC?.trim();
  if (cloudTasks || pubsubTopic) {
    return {
      mode: 'external_queue_configured',
      durableExternalQueue: true,
      providerLabel: cloudTasks ? `Cloud Tasks (${cloudTasks})` : `Pub/Sub (${pubsubTopic})`,
    };
  }
  return {
    mode: 'local_in_process_worker',
    durableExternalQueue: false,
    providerLabel: 'Встроенный фоновый воркер процесса (SQLite lease queue)',
    warning:
      'Внешняя очередь (Cloud Tasks / Pub/Sub) не настроена. Для multi-instance production требуется подключить распределённую очередь.',
  };
}

export class EventWorker {
  private db: CompanyDatabase;
  private aiClientProvider: () => GoogleGenAI | null;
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
    db: CompanyDatabase,
    options?: {
      workerId?: string;
      pollIntervalMs?: number;
      scanIntervalMs?: number;
      leaseDurationMs?: number;
      aiClientProvider?: () => GoogleGenAI | null;
    },
  ) {
    this.db = db;
    this.workerId = options?.workerId ?? `worker-${crypto.randomBytes(4).toString('hex')}`;
    this.pollIntervalMs = options?.pollIntervalMs ?? Number(process.env.EVENT_WORKER_INTERVAL_MS || 8_000);
    this.scanIntervalMs = options?.scanIntervalMs ?? Number(process.env.SCHEDULED_SCAN_INTERVAL_MS || 300_000);
    this.leaseDurationMs = options?.leaseDurationMs ?? 120_000;
    this.aiClientProvider = options?.aiClientProvider ?? (() => null);
  }

  start(): void {
    if (this.pollTimer) return;
    const recovered = this.db.recoverStuckEvents();
    if (recovered > 0) {
      this.db.appendAudit({
        workspaceId: DEFAULT_WORKSPACE_ID,
        actorType: 'worker',
        actorId: this.workerId,
        initiatingEvent: 'server_restart_recovery',
        targetModule: 'company',
        targetEntityId: null,
        operation: 'recover_stuck_events',
        permissionLevel: 'system',
        permissionDecision: 'auto',
        approvalId: null,
        payloadHash: null,
        status: 'ok',
        resultSummary: `Восстановлено ${recovered} прерванных событий с истекшим lease после перезапуска.`,
        errorMessage: null,
      });
    }

    this.pollTimer = setInterval(() => {
      void this.tick();
    }, this.pollIntervalMs);

    this.scanTimer = setInterval(() => {
      this.runScheduledScan(DEFAULT_WORKSPACE_ID);
    }, this.scanIntervalMs);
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

  runScheduledScan(
    workspaceId = DEFAULT_WORKSPACE_ID,
    referenceDateIso?: string,
  ): { enqueued: number; deduplicated: number } {
    const snap = this.db.getWorkspace(workspaceId);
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

      const res = this.db.enqueueEvent({
        workspaceId,
        idempotencyKey: `scan:${workspaceId}:${dayKey}:${type}:${alert.entityId ?? alert.id}`,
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

  async tick(maxBatch = 10): Promise<number> {
    if (this.isTicking) return 0;
    this.isTicking = true;
    let processed = 0;
    try {
      for (let i = 0; i < maxBatch; i++) {
        const evt = this.db.claimNextPendingEvent(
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
    const startedAt = new Date().toISOString();
    const snap = this.db.getWorkspace(event.workspaceId);
    const ws = snap.state;
    const matchedRules = ws.ai.workflowRules.filter(
      (r) => r.enabled && r.trigger === event.type,
    );

    try {
      if (matchedRules.length === 0) {
        this.db.recordWorkflowRun({
          workspaceId: event.workspaceId,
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
        this.db.completeEvent(event.id);
        this.processedThisBoot += 1;
        return;
      }

      // Autonomous hybrid AI analysis runs once per event with cross-module context & memory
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
        const decision = this.db.checkPolicy(rule.permissionLevel, event.workspaceId);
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
          this.db.recordWorkflowRun({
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
          this.db.recordWorkflowRun({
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
          this.db.recordWorkflowRun({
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

        const latest = this.db.getWorkspace(event.workspaceId);
        const ruleRef = latest.state.ai.workflowRules.find((r) => r.id === rule.id);
        if (ruleRef) {
          ruleRef.executionCount += 1;
          ruleRef.lastTriggeredAt = new Date().toISOString();
          this.db.saveWorkspace(latest.state, latest.version, event.workspaceId);
        }
      }

      this.db.completeEvent(event.id);
      this.processedThisBoot += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Сбой обработки события в воркере.';
      const nextStatus = this.db.failEvent(event.id, msg);
      this.failedThisBoot += 1;
      this.db.appendAudit({
        workspaceId: event.workspaceId,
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
