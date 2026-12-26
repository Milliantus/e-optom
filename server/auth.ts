import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { CompanyDatabase, DbUser, UserRole } from './db.ts';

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
export function requireAuth(db: CompanyDatabase) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error: 'Требуется авторизация. Выполните вход в систему.',
        code: 'AUTH_REQUIRED',
      });
      return;
    }

    const user = db.getUserBySessionToken(token);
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
 * If unset, allows claiming the very first owner account ONLY when countUsers() === 0.
 */
export function verifyOwnerSetupToken(providedToken: string | undefined): {
  allowed: boolean;
  reason?: string;
} {
  const configured = process.env.OWNER_SETUP_TOKEN?.trim();
  if (!configured) {
    return { allowed: true };
  }
  if (!providedToken || !constantTimeEqual(providedToken.trim(), configured)) {
    return {
      allowed: false,
      reason: 'Требуется корректный OWNER_SETUP_TOKEN для первоначальной настройки владельца.',
    };
  }
  return { allowed: true };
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
