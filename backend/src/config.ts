export const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export interface AppConfig {
  port: number;
  host: string;
  databaseUrl: string | null;
  logLevel: LogLevel;
  nodeEnv: string;
}

/**
 * Loads runtime configuration from the process environment.
 * No .env file is read and no credentials have defaults.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawPort = env.PORT;
  let port = 3000;
  if (rawPort !== undefined) {
    const trimmed = rawPort.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new Error('Invalid PORT: must be an integer between 1 and 65535.');
    }
    port = Number(trimmed);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('Invalid PORT: must be an integer between 1 and 65535.');
    }
  }

  const host = env.HOST === undefined ? '127.0.0.1' : env.HOST.trim();
  if (host === '') {
    throw new Error('Invalid HOST: must be a non-empty hostname or IP address.');
  }

  const rawDatabaseUrl = env.DATABASE_URL;
  const databaseUrl =
    rawDatabaseUrl === undefined || rawDatabaseUrl.trim() === ''
      ? null
      : rawDatabaseUrl.trim();

  const rawLogLevel = env.LOG_LEVEL === undefined ? 'info' : env.LOG_LEVEL.trim();
  if (!(LOG_LEVELS as readonly string[]).includes(rawLogLevel)) {
    throw new Error(`Invalid LOG_LEVEL: must be one of ${LOG_LEVELS.join(', ')}.`);
  }
  const logLevel = rawLogLevel as LogLevel;

  const rawNodeEnv = env.NODE_ENV === undefined ? 'development' : env.NODE_ENV.trim();
  const nodeEnv = rawNodeEnv === '' ? 'development' : rawNodeEnv;

  return { port, host, databaseUrl, logLevel, nodeEnv };
}

export function requireDatabaseUrl(config: AppConfig): string {
  if (config.databaseUrl === null) {
    throw new Error(
      'DATABASE_URL is required when database access is enabled (set it in the process environment; no .env file is loaded).',
    );
  }
  return config.databaseUrl;
}
