import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import {
  ALL_PROTECTED_TABLES,
  isKnownInsecurePassword,
} from './protectedTables.ts';

export const MIN_PRODUCTION_RUNTIME_PASSWORD_LENGTH = 16;

export interface RuntimePasswordValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Pure validator enforcing safe runtime role credentials before touching PostgreSQL.
 * Never returns or logs the supplied password string.
 */
export function validateRuntimeRolePassword(
  password: string | undefined | null,
  options?: { isProduction?: boolean },
): RuntimePasswordValidationResult {
  const isProd = options?.isProduction ?? process.env.NODE_ENV === 'production';
  if (typeof password !== 'string' || !password.trim()) {
    return { valid: false, reason: 'Runtime role password must be explicitly provided and non-empty.' };
  }
  const trimmed = password.trim();
  if (isKnownInsecurePassword(trimmed)) {
    return {
      valid: false,
      reason: 'Refused: runtime role password matches a disallowed placeholder or test password.',
    };
  }
  if (isProd && trimmed.length < MIN_PRODUCTION_RUNTIME_PASSWORD_LENGTH) {
    return {
      valid: false,
      reason: `Refused: production runtime role password must be at least ${MIN_PRODUCTION_RUNTIME_PASSWORD_LENGTH} characters.`,
    };
  }
  if (!isProd && trimmed.length < 12) {
    return {
      valid: false,
      reason: 'Refused: runtime role password must be at least 12 characters.',
    };
  }
  return { valid: true };
}

/**
 * Rejects accidental execution of production bootstrap with unsafe migration URL or role name.
 */
export function validateRuntimeRoleName(roleName: string | undefined | null): string {
  const name = (roleName ?? 'bos_app_runtime').trim();
  if (!/^[a-z_][a-z0-9_]{2,62}$/.test(name)) {
    throw new Error('Invalid runtime role name format.');
  }
  if (['postgres', 'bos_migrator', 'cloudsqlsuperuser', 'public'].includes(name.toLowerCase())) {
    throw new Error('Refused: privileged owner/migration role cannot be provisioned as runtime role.');
  }
  return name;
}

/**
 * Provisions `bos_app_runtime` using an owner/migration connection and explicit secret env var.
 * Never writes passwords to logs or stdout. Never resets an existing role password unless
 * `ROTATE_RUNTIME_ROLE_PASSWORD=true` is explicitly set.
 */
export async function bootstrapRuntimeRole(options: {
  migrationUrl: string;
  runtimePassword: string;
  roleName?: string;
  rotateExistingPassword?: boolean;
  isProduction?: boolean;
  applySchema?: boolean;
  schemaPath?: string;
  rolesSqlPath?: string;
}): Promise<{ roleName: string; passwordSet: boolean; ownedTablesCount: number }> {
  const roleName = validateRuntimeRoleName(options.roleName);
  const pwdCheck = validateRuntimeRolePassword(options.runtimePassword, {
    isProduction: options.isProduction,
  });
  if (!pwdCheck.valid) {
    throw new Error(pwdCheck.reason);
  }

  const pool = new Pool({
    connectionString: options.migrationUrl,
    max: 1,
    connectionTimeoutMillis: 10_000,
  });

  try {
    const rolesPath =
      options.rolesSqlPath ?? path.resolve(process.cwd(), 'server', 'database', 'postgresRoles.sql');
    if (fs.existsSync(rolesPath)) {
      const rolesSql = fs.readFileSync(rolesPath, 'utf8');
      await pool.query(rolesSql);
    }

    const client = await pool.connect();
    let passwordSet = false;
    try {
      await client.query('BEGIN');
      const existing = await client.query<{ rolcanlogin: boolean }>(
        'SELECT rolcanlogin FROM pg_roles WHERE rolname = $1',
        [roleName],
      );
      if (existing.rows.length === 0) {
        await client.query("SELECT set_config('bos.bootstrap_pwd', $1, true)", [options.runtimePassword]);
        await client.query("SELECT set_config('bos.bootstrap_role', $1, true)", [roleName]);
        await client.query(`
          DO $$
          BEGIN
            EXECUTE format(
              'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS',
              current_setting('bos.bootstrap_role', true),
              current_setting('bos.bootstrap_pwd', true)
            );
          END
          $$;
        `);
        passwordSet = true;
      } else if (!existing.rows[0].rolcanlogin || options.rotateExistingPassword) {
        await client.query("SELECT set_config('bos.bootstrap_pwd', $1, true)", [options.runtimePassword]);
        await client.query("SELECT set_config('bos.bootstrap_role', $1, true)", [roleName]);
        await client.query(`
          DO $$
          BEGIN
            EXECUTE format(
              'ALTER ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS',
              current_setting('bos.bootstrap_role', true),
              current_setting('bos.bootstrap_pwd', true)
            );
          END
          $$;
        `);
        passwordSet = true;
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    if (options.applySchema) {
      const schemaPath =
        options.schemaPath ?? path.resolve(process.cwd(), 'server', 'database', 'postgresSchema.sql');
      await pool.query(fs.readFileSync(schemaPath, 'utf8'));
    }

    const ownRes = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM pg_tables
       WHERE schemaname = 'public'
         AND tableowner = $1
         AND tablename = ANY($2::text[])`,
      [roleName, [...ALL_PROTECTED_TABLES]],
    );
    const ownedTablesCount = Number(ownRes.rows[0]?.cnt ?? 0);
    if (ownedTablesCount > 0) {
      throw new Error(
        `Runtime role "${roleName}" owns ${ownedTablesCount} protected table(s). Ownership must belong strictly to migration role.`,
      );
    }

    return { roleName, passwordSet, ownedTablesCount };
  } finally {
    await pool.end();
  }
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(process.cwd(), 'server/database/bootstrapRuntimeRole.ts');

if (isDirectEntry) {
  const migrationUrl = process.env.PG_MIGRATION_URL?.trim() ?? '';
  const runtimePassword = process.env.BOS_RUNTIME_PASSWORD?.trim() ?? '';
  if (!migrationUrl) {
    console.error('Missing PG_MIGRATION_URL environment variable.');
    process.exit(1);
  }
  bootstrapRuntimeRole({
    migrationUrl,
    runtimePassword,
    rotateExistingPassword: process.env.ROTATE_RUNTIME_ROLE_PASSWORD === 'true',
    applySchema: process.env.APPLY_SCHEMA === 'true',
  })
    .then((res) => {
      console.log(
        JSON.stringify({
          ok: true,
          roleName: res.roleName,
          passwordSet: res.passwordSet,
          ownedTablesCount: res.ownedTablesCount,
        }),
      );
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : 'Runtime role bootstrap failed.');
      process.exit(1);
    });
}
