import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Queryable } from './types.js';

/**
 * Ordered, checksummed, transactional PostgreSQL migration runner.
 *
 * - Reads `backend/migrations/*.sql` in lexical order.
 * - Tracks applied migrations in `bw_meta.schema_migrations` (dedicated
 *   metadata schema, separate from `bw` and `bw_archive`).
 * - Refuses to run when an already-applied migration file's SHA-256 checksum
 *   changed.
 * - Wraps every migration in its own BEGIN/COMMIT/ROLLBACK on one client.
 * - Strips an outer `BEGIN; ... COMMIT;` pair when a migration file wraps itself
 *   in a transaction (such as `0002_search_expansion.sql`) so the embedded
 *   COMMIT cannot commit the runner-owned transaction early.
 * - Re-runs are idempotent (already-applied migrations are skipped).
 */

export const MIGRATIONS_TABLE = 'bw_meta.schema_migrations';
export const SCHEMA_MIGRATIONS_BOOTSTRAP_SQL = [
  'CREATE SCHEMA IF NOT EXISTS bw_meta;',
  `CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (`,
  '  filename text PRIMARY KEY,',
  '  checksum text NOT NULL,',
  '  applied_at timestamptz NOT NULL DEFAULT now(),',
  '  execution_ms integer NOT NULL DEFAULT 0 CHECK (execution_ms >= 0)',
  ');',
].join('\n');

/** Stable PostgreSQL advisory lock key used by the CLI / migrateDatabase. */
export const MIGRATION_LOCK_KEY = 741_852_001;

export const DEFAULT_MIGRATIONS_DIR = fileURLToPath(
  new URL('../../migrations/', import.meta.url),
);

export interface MigrationFile {
  filename: string;
  path: string;
  sql: string;
  /** SHA-256 hex digest of the raw file bytes. */
  checksum: string;
}

export interface MigrationSummary {
  filename: string;
  checksum: string;
}

export interface RunMigrationsOptions {
  migrationsDir?: string;
  now?: () => Date;
  log?: (line: string) => void;
}

export interface MigrationRunResult {
  applied: string[];
  skipped: string[];
  migrations: MigrationSummary[];
}

export class MigrationChecksumError extends Error {
  constructor(
    public readonly filename: string,
    public readonly expected: string,
    public readonly actual: string,
  ) {
    super(
      `Migration checksum mismatch for ${filename}: applied=${expected} local=${actual}`,
    );
    this.name = 'MigrationChecksumError';
  }
}

export class MigrationExecutionError extends Error {
  constructor(
    public readonly filename: string,
    cause: unknown,
  ) {
    const detail = cause instanceof Error ? cause.message : 'unknown error';
    super(`Migration ${filename} failed: ${detail}`);
    this.name = 'MigrationExecutionError';
  }
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Loads `*.sql` migration files sorted lexically by filename. */
export function loadMigrations(
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): MigrationFile[] {
  const filenames = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return filenames.map((filename) => {
    const path = join(migrationsDir, filename);
    const bytes = readFileSync(path);
    return {
      filename,
      path,
      sql: bytes.toString('utf8'),
      checksum: sha256(bytes),
    };
  });
}

/**
 * If the first SQL statement is `BEGIN;` and the last is `COMMIT;`, return the
 * statements in between. Leading comments/whitespace are tolerated. Anything
 * else (including PL/pgSQL `BEGIN ... END;` bodies without an outer
 * transaction) is returned unchanged.
 */
export function stripOuterTransaction(sql: string): string {
  const leadingTrivia =
    /^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/.exec(sql)?.[0] ?? '';
  const rest = sql.slice(leadingTrivia.length);
  const beginMatch = /^BEGIN\s*;/i.exec(rest);
  if (!beginMatch) {
    return sql;
  }
  const afterBegin = rest.slice(beginMatch[0].length);
  const trailingMatch =
    /(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*$/.exec(afterBegin);
  const trailingLength = trailingMatch?.[0].length ?? 0;
  const beforeTrailing = afterBegin.slice(
    0,
    afterBegin.length - trailingLength,
  );
  const commitMatch = /\bCOMMIT\s*;\s*$/i.exec(beforeTrailing);
  if (!commitMatch) {
    return sql;
  }
  return beforeTrailing.slice(0, beforeTrailing.length - commitMatch[0].length);
}

interface AppliedRow {
  filename: string;
  checksum: string;
}

type MigrationRow = AppliedRow & Record<string, unknown>;

/**
 * Runs pending migrations against a single connection (the caller owns its
 * lifecycle). Each migration runs in its own transaction. Re-running is
 * idempotent.
 */
export async function runMigrations(
  client: Queryable,
  options: RunMigrationsOptions = {},
): Promise<MigrationRunResult> {
  const migrations = loadMigrations(options.migrationsDir);
  const log = options.log ?? (() => {});
  const now = options.now ?? (() => new Date());

  await client.query(SCHEMA_MIGRATIONS_BOOTSTRAP_SQL);

  const appliedResult = await client.query<MigrationRow>(
    `SELECT filename, checksum FROM ${MIGRATIONS_TABLE} ORDER BY filename`,
  );
  const applied = new Map<string, string>();
  for (const row of appliedResult.rows) {
    applied.set(row.filename, row.checksum);
  }

  // Verify all applied local migrations before touching anything.
  for (const migration of migrations) {
    const recorded = applied.get(migration.filename);
    if (recorded !== undefined && recorded !== migration.checksum) {
      throw new MigrationChecksumError(
        migration.filename,
        recorded,
        migration.checksum,
      );
    }
  }

  const appliedNow: string[] = [];
  const skipped: string[] = [];

  for (const migration of migrations) {
    if (applied.has(migration.filename)) {
      skipped.push(migration.filename);
      log(`skip ${migration.filename} (already applied)`);
      continue;
    }

    const startedAt = Date.now();
    const body = stripOuterTransaction(migration.sql);
    log(`apply ${migration.filename}`);
    await client.query('BEGIN');
    try {
      await client.query(body);
      const executionMs = Math.max(0, Date.now() - startedAt);
      await client.query(
        `INSERT INTO ${MIGRATIONS_TABLE} (filename, checksum, execution_ms) VALUES ($1, $2, $3)`,
        [migration.filename, migration.checksum, executionMs],
      );
      await client.query('COMMIT');
      appliedNow.push(migration.filename);
      applied.set(migration.filename, migration.checksum);
      log(`applied ${migration.filename}`);
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Preserve the original failure; the connection will surface a broken
        // transaction on the next use.
      }
      throw new MigrationExecutionError(migration.filename, error);
    }
  }

  // `now` is accepted for deterministic callers/tests; the tracking table uses
  // the database clock for applied_at so ordering is monotonic per server.
  void now;

  return {
    applied: appliedNow,
    skipped,
    migrations: migrations.map(({ filename, checksum }) => ({
      filename,
      checksum,
    })),
  };
}

export interface MigrationClient extends Queryable {
  release(): void;
}

export interface ConnectablePoolLike extends Queryable {
  connect?: () => Promise<MigrationClient>;
}

const UNLOCK_QUERY = 'SELECT pg_advisory_unlock($1)';
const LOCK_QUERY = 'SELECT pg_advisory_lock($1)';

/**
 * Production helper: acquires one connection, takes a session advisory lock
 * (so two deploy jobs cannot migrate concurrently), runs all migrations and
 * always releases the connection and lock. Accepts a plain Queryable (tests or
 * single-connection callers) when no `connect()` method is present.
 */
export async function migrateDatabase(
  pool: ConnectablePoolLike,
  options: RunMigrationsOptions = {},
): Promise<MigrationRunResult> {
  if (typeof pool.connect !== 'function') {
    return runMigrations(pool, options);
  }

  const client = await pool.connect();
  let locked = false;
  try {
    await client.query(LOCK_QUERY, [MIGRATION_LOCK_KEY]);
    locked = true;
    return await runMigrations(client, options);
  } finally {
    if (locked) {
      try {
        await client.query(UNLOCK_QUERY, [MIGRATION_LOCK_KEY]);
      } catch {
        // Releasing the connection also releases session advisory locks.
      }
    }
    client.release();
  }
}
