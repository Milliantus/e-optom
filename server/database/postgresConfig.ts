/**
 * Database storage-mode inspection and PostgreSQL configuration layer.
 * Unifies Cloud SQL structured variables (SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME)
 * as well as DATABASE_URL and standard PG* environment variables.
 * Enforces fail-closed production check: NODE_ENV=production MUST NOT fall back silently to SQLite.
 */

export type StorageMode = 'production_postgres' | 'development_sqlite';

export interface StorageEnvironmentInfo {
  mode: StorageMode;
  isProductionPersistenceConfigured: boolean;
  configuredSource: 'sql_vars' | 'database_url' | 'pg_vars' | 'none';
  providerLabel: string;
  warning: string | null;
  productionStartupError: string | null;
  configuredEnvKeys: string[];
  missingProductionKeys: string[];
  isCloudRun: boolean;
}

export interface PostgresPoolConfig {
  connectionString?: string;
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  database?: string;
  ssl: false | { rejectUnauthorized: boolean };
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
}

function parseSslSetting(env: NodeJS.ProcessEnv): false | { rejectUnauthorized: boolean } {
  const raw = env.SQL_SSL?.trim().toLowerCase();
  if (raw === 'true' || raw === '1' || raw === 'require' || raw === 'verify-full') {
    return {
      rejectUnauthorized: env.SQL_SSL_REJECT_UNAUTHORIZED?.trim().toLowerCase() !== 'false',
    };
  }
  return false;
}

export function inspectStorageEnvironment(env: NodeJS.ProcessEnv = process.env): StorageEnvironmentInfo {
  const requiredSqlKeys = ['SQL_HOST', 'SQL_USER', 'SQL_PASSWORD', 'SQL_DB_NAME'] as const;
  const requiredPgKeys = ['PGHOST', 'PGUSER', 'PGPASSWORD', 'PGDATABASE'] as const;

  const configuredSql = requiredSqlKeys.filter((k) => Boolean(env[k]?.trim()));
  const configuredPg = requiredPgKeys.filter((k) => Boolean(env[k]?.trim()));
  const hasDatabaseUrl = Boolean(env.DATABASE_URL?.trim());

  const sqlReady = configuredSql.length === requiredSqlKeys.length;
  const pgReady = configuredPg.length === requiredPgKeys.length;
  const isProd = env.NODE_ENV === 'production';
  const isCloudRun = Boolean(env.K_SERVICE);

  const configuredSource: StorageEnvironmentInfo['configuredSource'] = sqlReady
    ? 'sql_vars'
    : hasDatabaseUrl
      ? 'database_url'
      : pgReady
        ? 'pg_vars'
        : 'none';

  const isProductionPersistenceConfigured = configuredSource !== 'none';
  const missingProductionKeys = sqlReady
    ? []
    : requiredSqlKeys.filter((k) => !env[k]?.trim());

  if (isProductionPersistenceConfigured) {
    const labelMap = {
      sql_vars: 'Cloud SQL PostgreSQL (SQL_HOST / SQL_USER / SQL_DB_NAME)',
      database_url: 'PostgreSQL (DATABASE_URL)',
      pg_vars: 'PostgreSQL (PGHOST / PGUSER / PGDATABASE)',
      none: '',
    };
    return {
      mode: 'production_postgres',
      isProductionPersistenceConfigured: true,
      configuredSource,
      providerLabel: labelMap[configuredSource],
      warning: null,
      productionStartupError: null,
      configuredEnvKeys:
        configuredSource === 'database_url'
          ? ['DATABASE_URL']
          : configuredSource === 'pg_vars'
            ? [...configuredPg]
            : [...configuredSql],
      missingProductionKeys: [],
      isCloudRun,
    };
  }

  const productionStartupError = isProd
    ? 'CRITICAL STARTUP BLOCKER: NODE_ENV=production требует настроенный PostgreSQL (SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME, DATABASE_URL или PGHOST/PGUSER/PGPASSWORD/PGDATABASE). Автоматический fallback на SQLite в production отключён.'
    : null;

  return {
    mode: 'development_sqlite',
    isProductionPersistenceConfigured: false,
    configuredSource: 'none',
    providerLabel: 'Режим разработки/демо (SQLite WAL)',
    warning: isCloudRun
      ? 'Обнаружено окружение Cloud Run, но PostgreSQL не настроен. Локальный SQLite не гарантирует сохранность данных между редеплоями и несколькими инстансами.'
      : 'Используется локальный SQLite (WAL). Для продакшн-хранения подключите Cloud SQL PostgreSQL.',
    configuredEnvKeys: [...configuredSql, ...configuredPg],
    missingProductionKeys,
    productionStartupError,
    isCloudRun,
  };
}

export function assertProductionStorageConfigured(env: NodeJS.ProcessEnv = process.env): void {
  const info = inspectStorageEnvironment(env);
  if (info.productionStartupError) {
    throw new Error(info.productionStartupError);
  }
}

export function buildCloudSqlPoolConfig(env: NodeJS.ProcessEnv = process.env): PostgresPoolConfig | null {
  const info = inspectStorageEnvironment(env);
  if (!info.isProductionPersistenceConfigured) return null;

  const base = {
    ssl: parseSslSetting(env),
    max: Number(env.SQL_POOL_MAX || 10),
    idleTimeoutMillis: Number(env.SQL_IDLE_TIMEOUT_MS || 30_000),
    connectionTimeoutMillis: Number(env.SQL_CONN_TIMEOUT_MS || 10_000),
  };

  if (info.configuredSource === 'database_url') {
    return {
      connectionString: env.DATABASE_URL!.trim(),
      ...base,
    };
  }

  if (info.configuredSource === 'pg_vars') {
    return {
      host: env.PGHOST!.trim(),
      port: env.PGPORT ? Number(env.PGPORT) : 5432,
      user: env.PGUSER!.trim(),
      password: env.PGPASSWORD!.trim(),
      database: env.PGDATABASE!.trim(),
      ...base,
    };
  }

  return {
    host: env.SQL_HOST!.trim(),
    port: env.SQL_PORT ? Number(env.SQL_PORT) : 5432,
    user: env.SQL_USER!.trim(),
    password: env.SQL_PASSWORD!.trim(),
    database: env.SQL_DB_NAME!.trim(),
    ...base,
  };
}
