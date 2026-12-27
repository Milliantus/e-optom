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
    .replace(/(password|pwd|secret|token)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');
}
