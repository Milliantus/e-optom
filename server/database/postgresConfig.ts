/**
 * Database storage-mode inspection and PostgreSQL readiness layer.
 * Respects Cloud SQL structured environment variables (SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME)
 * without eagerly probing connections at boot or fabricating production persistence.
 */

export type StorageMode = 'production_postgres' | 'development_sqlite';

export interface StorageEnvironmentInfo {
  mode: StorageMode;
  isProductionPersistenceConfigured: boolean;
  providerLabel: string;
  warning: string | null;
  configuredEnvKeys: string[];
  missingProductionKeys: string[];
  isCloudRun: boolean;
}

export function inspectStorageEnvironment(): StorageEnvironmentInfo {
  const requiredPgKeys = ['SQL_HOST', 'SQL_USER', 'SQL_PASSWORD', 'SQL_DB_NAME'];
  const configuredEnvKeys = requiredPgKeys.filter((k) => Boolean(process.env[k]?.trim()));
  const missingProductionKeys = requiredPgKeys.filter((k) => !process.env[k]?.trim());
  const isCloudRun = Boolean(process.env.K_SERVICE);
  const pgConfigured = missingProductionKeys.length === 0;

  if (pgConfigured) {
    return {
      mode: 'production_postgres',
      isProductionPersistenceConfigured: true,
      providerLabel: 'Cloud SQL PostgreSQL (настроен)',
      warning: null,
      configuredEnvKeys,
      missingProductionKeys: [],
      isCloudRun,
    };
  }

  return {
    mode: 'development_sqlite',
    isProductionPersistenceConfigured: false,
    providerLabel: 'Режим разработки/демо (SQLite)',
    warning: isCloudRun
      ? 'Обнаружено окружение Cloud Run, но PostgreSQL (SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME) не настроен. Локальный SQLite не гарантирует сохранность данных между редеплоями и несколькими инстансами.'
      : 'Используется локальный SQLite (WAL). Для продакшн-хранения подключите Cloud SQL PostgreSQL.',
    configuredEnvKeys,
    missingProductionKeys,
    isCloudRun,
  };
}

/**
 * Safe placeholder check for Cloud SQL PostgreSQL pool creation.
 * Requires the `pg` package to be installed after explicit user consent to provision Cloud SQL.
 */
export interface PostgresPoolConfig {
  host: string;
  user: string;
  password: string;
  database: string;
  ssl: false;
  max: number;
  idleTimeoutMillis: number;
}

export function buildCloudSqlPoolConfig(): PostgresPoolConfig | null {
  const env = inspectStorageEnvironment();
  if (!env.isProductionPersistenceConfigured) return null;
  return {
    host: process.env.SQL_HOST!.trim(),
    user: process.env.SQL_USER!.trim(),
    password: process.env.SQL_PASSWORD!.trim(),
    database: process.env.SQL_DB_NAME!.trim(),
    ssl: false,
    max: Number(process.env.SQL_POOL_MAX || 10),
    idleTimeoutMillis: Number(process.env.SQL_IDLE_TIMEOUT_MS || 30_000),
  };
}
