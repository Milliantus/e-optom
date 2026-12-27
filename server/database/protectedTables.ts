/**
 * Centralized single source of truth for all PostgreSQL RLS-protected tables
 * and security credential validation rules.
 *
 * Used consistently by:
 *   - PostgresCompanyStorage.verifyRuntimeRoleSecurity()
 *   - server/database/postgresRls.test.ts
 *   - server/database/p12_3_failClosedProof.test.ts
 *   - Production credential bootstrap guards
 */

export const TENANT_PROTECTED_TABLES = [
  'workspaces',
  'backups',
  'company_memory',
  'events',
  'workflow_runs',
  'approvals',
  'immutable_audit',
  'idempotency_keys',
  'provider_webhooks',
  'channel_bindings',
  'message_deliveries',
  'users',
  'invitations',
  'sessions',
] as const;

export const SYSTEM_PROTECTED_TABLES = [
  'webhook_quarantine',
  'schema_migrations',
] as const;

export const ALL_PROTECTED_TABLES = [
  ...TENANT_PROTECTED_TABLES,
  ...SYSTEM_PROTECTED_TABLES,
] as const;

export type TenantProtectedTable = (typeof TENANT_PROTECTED_TABLES)[number];
export type SystemProtectedTable = (typeof SYSTEM_PROTECTED_TABLES)[number];
export type ProtectedTable = (typeof ALL_PROTECTED_TABLES)[number];

/**
 * Exact set of narrow SECURITY DEFINER system lookup functions permitted for
 * pre-tenant / cross-tenant resolution. Keep synchronized with postgresSchema.sql.
 */
export const SECURITY_DEFINER_SYSTEM_FUNCTIONS = [
  'sys_count_users',
  'sys_list_workspace_ids',
  'sys_workspace_exists',
  'sys_authenticate_user_lookup',
  'sys_validate_session_lookup',
  'sys_resolve_invitation_workspace',
  'sys_resolve_user_workspace',
  'sys_resolve_session_workspace',
  'sys_resolve_channel_binding',
  'sys_resolve_delivery_workspaces',
  'sys_peek_next_due_event_workspace',
  'sys_resolve_event_workspace',
] as const;

/**
 * Known placeholder / disposable CI passwords that MUST NEVER be accepted
 * in production runtime credentials or production bootstrap.
 */
const DISALLOWED_PRODUCTION_PASSWORDS = new Set([
  'bos_runtime_test_password',
  'migrator_test_password',
  'postgres',
  'password',
  'changeme',
  'test',
  'secret',
  'admin',
]);

export function isKnownInsecurePassword(password: string | undefined | null): boolean {
  if (typeof password !== 'string') return true;
  const trimmed = password.trim();
  if (!trimmed) return true;
  return DISALLOWED_PRODUCTION_PASSWORDS.has(trimmed.toLowerCase());
}

export function extractPasswordFromDatabaseUrl(databaseUrl: string | undefined | null): string | null {
  if (typeof databaseUrl !== 'string' || !databaseUrl.trim()) return null;
  try {
    const parsed = new URL(databaseUrl.trim());
    if (!parsed.password) return null;
    return decodeURIComponent(parsed.password);
  } catch {
    return null;
  }
}

export function inspectProductionCredentialIssues(env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.NODE_ENV !== 'production') return [];
  const issues: string[] = [];

  if (env.SQL_PASSWORD?.trim() && isKnownInsecurePassword(env.SQL_PASSWORD)) {
    issues.push('INSECURE_TEST_DB_PASSWORD');
  }
  if (env.PGPASSWORD?.trim() && isKnownInsecurePassword(env.PGPASSWORD)) {
    issues.push('INSECURE_TEST_DB_PASSWORD');
  }
  const urlPwd = extractPasswordFromDatabaseUrl(env.DATABASE_URL);
  if (urlPwd !== null && isKnownInsecurePassword(urlPwd)) {
    issues.push('INSECURE_TEST_DB_PASSWORD');
  }

  // Flag migration/owner role accidentally wired as production backend runtime user
  const runtimeUser =
    env.SQL_USER?.trim() ||
    env.PGUSER?.trim() ||
    (() => {
      try {
        return env.DATABASE_URL ? decodeURIComponent(new URL(env.DATABASE_URL).username) : '';
      } catch {
        return '';
      }
    })();

  if (runtimeUser && ['postgres', 'bos_migrator', 'cloudsqlsuperuser'].includes(runtimeUser.toLowerCase())) {
    issues.push('PRIVILEGED_RUNTIME_USER_CONFIGURED');
  }

  return Array.from(new Set(issues));
}

export function scrubSensitiveConnectionInfo(message: string): string {
  return message
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DATABASE_URL]')
    .replace(/\/bot[0-9]+:[A-Za-z0-9_-]+/gi, '/bot[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\bsk-[0-9A-Za-z_-]{16,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\bghp_[0-9A-Za-z]{20,}\b/g, '[REDACTED_TOKEN]')
    .replace(/(password|pwd|secret|token|api[_-]?key|authorization)\s*[:=]\s*[^\s,;'"&]+/gi, '$1=[REDACTED]');
}

export function redactSecretsForAudit(text: string): string {
  return scrubSensitiveConnectionInfo(text);
}

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively inspects parsed JSON values (bounded depth) for prototype-pollution keys.
 * Uses Object.keys / Object.prototype.hasOwnProperty so inherited properties are ignored
 * while own "__proto__" keys created by JSON.parse are caught.
 */
export function findPrototypePollutionKey(value: unknown, maxDepth = 12): string | null {
  const visit = (node: unknown, depth: number, seen: WeakSet<object>): string | null => {
    if (depth > maxDepth || !node || typeof node !== 'object') return null;
    if (seen.has(node as object)) return null;
    seen.add(node as object);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        const hit = visit(node[i], depth + 1, seen);
        if (hit) return hit;
      }
      return null;
    }

    const keys = Object.getOwnPropertyNames(node);
    for (const key of keys) {
      if (DANGEROUS_OBJECT_KEYS.has(key)) return key;
      const hit = visit((node as Record<string, unknown>)[key], depth + 1, seen);
      if (hit) return hit;
    }
    return null;
  };
  return visit(value, 0, new WeakSet<object>());
}

/**
 * Validates outbound HTTP(S) URLs against SSRF targets (loopback, link-local metadata, private RFC1918 ranges).
 */
export function validateSafeOutboundUrl(
  rawUrl: string,
  allowedHosts?: ReadonlySet<string>,
): { valid: true; url: URL } | { valid: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'Некорректный URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Разрешены только протоколы http:// и https://.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Учётные данные в URL запрещены.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::'
  ) {
    return { valid: false, reason: `Хост ${host} заблокирован политикой защиты от SSRF.` };
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    const isPrivate =
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168);
    if (isPrivate) {
      return { valid: false, reason: `Внутренний IP-адрес ${host} заблокирован политикой защиты от SSRF.` };
    }
  }
  if (allowedHosts && allowedHosts.size > 0 && !allowedHosts.has(host)) {
    return { valid: false, reason: `Хост ${host} не входит в список разрешённых доменов.` };
  }
  return { valid: true, url: parsed };
}

