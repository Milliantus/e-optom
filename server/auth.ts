import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DbUser, UserRole } from './db.ts';
import type { CompanyStorage } from './database/storage.ts';
import { findPrototypePollutionKey } from './database/protectedTables.ts';

export type RoleCapability =
  | 'read_data'
  | 'write_records'
  | 'import_reset'
  | 'manage_memory'
  | 'manage_automations'
  | 'approve_actions'
  | 'execute_sensitive'
  | 'view_audit'
  | 'manage_users'
  | 'manage_integrations'
  | 'run_ai_chat'
  | 'manage_channels';

export const ROLE_CAPABILITIES: Record<UserRole, ReadonlySet<RoleCapability>> = {
  owner: new Set<RoleCapability>([
    'read_data',
    'write_records',
    'import_reset',
    'manage_memory',
    'manage_automations',
    'approve_actions',
    'execute_sensitive',
    'view_audit',
    'manage_users',
    'manage_integrations',
    'run_ai_chat',
    'manage_channels',
  ]),
  admin: new Set<RoleCapability>([
    'read_data',
    'write_records',
    'import_reset',
    'manage_memory',
    'manage_automations',
    'approve_actions',
    'execute_sensitive',
    'view_audit',
    'manage_users',
    'manage_integrations',
    'run_ai_chat',
    'manage_channels',
  ]),
  manager: new Set<RoleCapability>([
    'read_data',
    'write_records',
    'manage_memory',
    'manage_automations',
    'approve_actions',
    'view_audit',
    'run_ai_chat',
  ]),
  employee: new Set<RoleCapability>([
    'read_data',
    'write_records',
    'run_ai_chat',
  ]),
};

export function hasCapability(role: UserRole, capability: RoleCapability): boolean {
  return ROLE_CAPABILITIES[role]?.has(capability) ?? false;
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'owner':
      return 'Владелец';
    case 'admin':
      return 'Администратор';
    case 'manager':
      return 'Менеджер';
    case 'employee':
      return 'Сотрудник';
  }
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface AuthenticatedRequest extends Request {
  authUser?: DbUser;
  authToken?: string;
  requestId?: string;
  rawBody?: Buffer;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length >= 16 && token.length <= 256 ? token : null;
}

/**
 * Mandatory server-side authentication middleware.
 * Never falls back to an anonymous owner or trusts client-supplied roles/workspace IDs.
 */
export function requireAuth(db: CompanyStorage) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error: 'Требуется авторизация. Выполните вход в систему.',
        code: 'AUTH_REQUIRED',
      });
      return;
    }

    Promise.resolve(db.getUserBySessionToken(token))
      .then((user) => {
        if (!user) {
          res.status(401).json({
            error: 'Сессия недействительна или истекла. Войдите снова.',
            code: 'SESSION_INVALID',
          });
          return;
        }
        req.authUser = user;
        req.authToken = token;
        next();
      })
      .catch(next);
  };
}

export function requireCapability(capability: RoleCapability) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Требуется авторизация.', code: 'AUTH_REQUIRED' });
      return;
    }
    if (!hasCapability(user.role, capability)) {
      res.status(403).json({
        error: `Недостаточно прав для операции (${capability}). Ваша роль: ${user.role}.`,
        code: 'FORBIDDEN',
        requiredCapability: capability,
      });
      return;
    }
    next();
  };
}

export function requireRoles(allowed: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Требуется авторизация.', code: 'AUTH_REQUIRED' });
      return;
    }
    if (!allowed.includes(user.role)) {
      res.status(403).json({
        error: `Доступ разрешён только для ролей: ${allowed.join(', ')}.`,
        code: 'FORBIDDEN',
      });
      return;
    }
    next();
  };
}

/**
 * Helper to read the verified authenticated user. Throws if misused outside requireAuth.
 */
export function getVerifiedUser(req: AuthenticatedRequest): DbUser {
  if (!req.authUser) {
    throw new Error('Unauthorized access to getVerifiedUser without requireAuth middleware.');
  }
  return req.authUser;
}

/**
 * Verifies one-time owner setup token when OWNER_SETUP_TOKEN is configured.
 * Security (P0.2): In production (NODE_ENV=production), missing OWNER_SETUP_TOKEN
 * MUST block owner creation — no unauthenticated fallback is permitted.
 */
export function verifyOwnerSetupToken(providedToken: string | undefined): {
  allowed: boolean;
  code?: 'SETUP_TOKEN_REQUIRED_IN_PROD' | 'SETUP_TOKEN_INVALID';
  reason?: string;
} {
  const configured = process.env.OWNER_SETUP_TOKEN?.trim();
  const isProd = process.env.NODE_ENV === 'production';
  if (!configured) {
    if (isProd) {
      return {
        allowed: false,
        code: 'SETUP_TOKEN_REQUIRED_IN_PROD',
        reason:
          'В production-режиме (NODE_ENV=production) переменная OWNER_SETUP_TOKEN обязательна для первоначального создания владельца.',
      };
    }
    return { allowed: true };
  }
  if (!providedToken || !constantTimeEqual(providedToken.trim(), configured)) {
    return {
      allowed: false,
      code: 'SETUP_TOKEN_INVALID',
      reason: 'Требуется корректный OWNER_SETUP_TOKEN для первоначальной настройки владельца.',
    };
  }
  return { allowed: true };
}

/**
 * Blocks explicit attempts to spoof actorId, role, workspaceId, permissionLevel,
 * or bypassApproval via HTTP headers, query parameters, or top-level request body.
 * Authenticated identity MUST always come exclusively from the server session.
 */
export function rejectIdentitySpoofing(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const user = req.authUser;
  if (!user) {
    next();
    return;
  }

  const spoofHeaders = ['x-actor-id', 'x-user-role', 'x-role', 'x-workspace-id', 'x-permission-level', 'x-bypass-approval'];
  for (const h of spoofHeaders) {
    const val = req.headers[h];
    if (typeof val === 'string' && val.trim() !== '') {
      res.status(403).json({
        error: `Передача служебного заголовка ${h} запрещена: личность и роль определяются только серверной сессией.`,
        code: 'IDENTITY_SPOOFING_BLOCKED',
      });
      return;
    }
  }

  const q = req.query as Record<string, unknown>;
  for (const key of ['actorId', 'actorRole', 'role', 'workspaceId', 'bypassApproval']) {
    if (typeof q?.[key] === 'string' && q[key].trim() !== '') {
      res.status(403).json({
        error: `Подмена параметра ${key} через query-строку запрещена.`,
        code: 'IDENTITY_SPOOFING_BLOCKED',
      });
      return;
    }
  }

  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
  if (body) {
    if (typeof body.workspaceId === 'string' && body.workspaceId.trim() && body.workspaceId.trim() !== user.workspaceId) {
      res.status(403).json({
        error: 'Попытка подмены workspaceId заблокирована.',
        code: 'WORKSPACE_SPOOFING_BLOCKED',
      });
      return;
    }
    if (
      typeof body.actorId === 'string' ||
      typeof body.actorRole === 'string' ||
      body.bypassApproval !== undefined
    ) {
      res.status(403).json({
        error: 'Передача actorId / actorRole / bypassApproval от клиента запрещена.',
        code: 'IDENTITY_SPOOFING_BLOCKED',
      });
      return;
    }
  }

  next();
}

/**
 * Recursively blocks prototype-pollution keys (__proto__, constructor, prototype)
 * anywhere inside JSON request bodies.
 */
export function rejectPrototypePollution(req: Request, res: Response, next: NextFunction): void {
  if (!req.body || typeof req.body !== 'object') {
    next();
    return;
  }
  const dangerous = findPrototypePollutionKey(req.body);
  if (dangerous) {
    res.status(403).json({
      error: `Запрещённый ключ "${dangerous}" в теле запроса.`,
      code: 'PROTOTYPE_POLLUTION_ATTEMPT',
    });
    return;
  }
  next();
}

/**
 * Defense-in-depth Origin check for state-changing requests carrying Origin header.
 * Allows requests without Origin (server-to-server, CLI, tests) and matching hosts.
 */
export function validateMutationOrigin(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  // Inbound webhooks and worker push use cryptographic HMAC signatures instead of browser Origin
  if (req.path.startsWith('/api/webhooks/') || req.path === '/api/worker/push') {
    next();
    return;
  }
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') {
    next();
    return;
  }
  let originHost = '';
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    res.status(403).json({ error: 'Некорректный заголовок Origin.', code: 'INVALID_ORIGIN' });
    return;
  }
  const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string'
    ? req.headers['x-forwarded-host'].split(',')[0].trim().toLowerCase()
    : '';
  const host = (forwardedHost || req.headers.host || '').toLowerCase();
  if (host && originHost !== host) {
    res.status(403).json({
      error: 'Кросс-доменный запрос отклонён политикой безопасности Origin.',
      code: 'CROSS_ORIGIN_BLOCKED',
    });
    return;
  }
  next();
}

/**
 * Strict login rate limiter keyed by IP + normalized email.
 */
export function createLoginRateLimiter(maxAttempts = 8, windowMs = 15 * 60_000) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return {
    check(key: string): { allowed: boolean; retryAfterSec?: number } {
      const now = Date.now();
      const entry = buckets.get(key);
      if (!entry || entry.resetAt <= now) {
        return { allowed: true };
      }
      if (entry.count >= maxAttempts) {
        return {
          allowed: false,
          retryAfterSec: Math.ceil((entry.resetAt - now) / 1000),
        };
      }
      return { allowed: true };
    },
    recordFailure(key: string): void {
      const now = Date.now();
      const entry = buckets.get(key);
      if (!entry || entry.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
      } else {
        entry.count += 1;
      }
    },
    reset(key: string): void {
      buckets.delete(key);
    },
  };
}
