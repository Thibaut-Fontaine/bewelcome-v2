import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { QueryResult, QueryResultRow } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  MIGRATION_LOCK_KEY,
  MIGRATIONS_TABLE,
  MigrationChecksumError,
  MigrationExecutionError,
  loadMigrations,
  migrateDatabase,
  runMigrations,
  stripOuterTransaction,
} from '../src/db/migrate.js';

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

interface RecordedQuery {
  text: string;
  values: unknown[];
}

class FakeMigrationDb {
  public queries: RecordedQuery[] = [];
  public applied = new Map<string, { checksum: string; execution_ms: number }>();
  public failOnSqlContaining: string | null = null;
  public failOnInsertFor: string | null = null;
  public failOnBeginForMigration = false;

  async query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<R>> {
    const normalized = text.trim();
    this.queries.push({ text, values });

    if (this.failOnSqlContaining && normalized.includes(this.failOnSqlContaining)) {
      throw new Error(`simulated database failure: ${this.failOnSqlContaining}`);
    }
    if (
      normalized.startsWith('INSERT INTO ') &&
      normalized.includes(MIGRATIONS_TABLE) &&
      this.failOnInsertFor !== null &&
      values[0] === this.failOnInsertFor
    ) {
      throw new Error('simulated insert failure');
    }

    if (/^SELECT filename,\s*checksum FROM/i.test(normalized)) {
      const rows = [...this.applied.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([filename, value]) => ({ filename, checksum: value.checksum }));
      return { rows, rowCount: rows.length } as unknown as QueryResult<R>;
    }
    if (
      normalized.startsWith('INSERT INTO ') &&
      normalized.includes(MIGRATIONS_TABLE)
    ) {
      const filename = String(values[0]);
      const checksum = String(values[1]);
      const executionMs = Number(values[2] ?? 0);
      this.applied.set(filename, { checksum, execution_ms: executionMs });
      return { rows: [], rowCount: 1 } as unknown as QueryResult<R>;
    }
    return { rows: [], rowCount: 0 } as unknown as QueryResult<R>;
  }

  sqlQueries(): RecordedQuery[] {
    return this.queries.filter((q) => {
      const t = q.text.trim();
      return !/^(BEGIN|COMMIT|ROLLBACK|CREATE SCHEMA|CREATE TABLE IF NOT EXISTS bw_meta|SELECT filename,|INSERT INTO bw_meta|SELECT pg_advisory)/i.test(
        t,
      );
    });
  }
}

function makeTempMigrations(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'bw-migrate-test-'));
  for (const [name, sql] of Object.entries(files)) {
    writeFileSync(join(dir, name), sql, 'utf8');
  }
  return dir;
}

describe('migration loader', () => {
  it('loads the two backend migrations in lexical order with SHA-256 checksums', () => {
    const migrations = loadMigrations(MIGRATIONS_DIR);
    expect(migrations.map((m) => m.filename)).toEqual([
      '0001_baseline_schema.sql',
      '0002_search_expansion.sql',
    ]);
    expect(migrations[0]?.checksum).toBe(
      '1c76b652bf475c3bcfd884f42031cf26d6afb302785bda5acf3f2c2cd1f7cf29',
    );
    expect(migrations[1]?.checksum).toBe(
      '58be7433522f67aaa5a50f7856c8cbde82c8a5ba6617b1484f73cda0e3afd8da',
    );
    expect(migrations[0]?.sql).toContain('CREATE TABLE bw.members (');
    expect(migrations[1]?.sql).toContain('idx_members_search_text_trgm');
  });

  it('ignores non-SQL files and sorts numerically by filename', () => {
    const dir = makeTempMigrations({
      '0002_b.sql': 'SELECT 2;',
      '0001_a.sql': 'SELECT 1;',
      'README.md': '# ignored',
    });
    try {
      const migrations = loadMigrations(dir);
      expect(migrations.map((m) => m.filename)).toEqual(['0001_a.sql', '0002_b.sql']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('stripOuterTransaction', () => {
  it('leaves SQL without an outer transaction unchanged', () => {
    const sql = 'CREATE TABLE t (id int);\nINSERT INTO t VALUES (1);\n';
    expect(stripOuterTransaction(sql)).toBe(sql);
  });

  it('strips leading comments plus a wrapping BEGIN/COMMIT pair', () => {
    const stripped = stripOuterTransaction(
      '-- header comment\nBEGIN;\nCREATE TABLE t (id int);\nCOMMIT;\n',
    );
    expect(stripped.trim()).toBe('CREATE TABLE t (id int);');
  });

  it('does not strip a BEGIN inside a PL/pgSQL function body when no outer transaction exists', () => {
    const sql = [
      'CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql AS $$',
      'BEGIN',
      '  RETURN NEW;',
      'END;',
      '$$;',
    ].join('\n');
    expect(stripOuterTransaction(sql)).toBe(sql);
  });

  it('strips the outer transaction of the real 0002 search expansion migration', () => {
    const migrations = loadMigrations(MIGRATIONS_DIR);
    const expansion = migrations[1];
    expect(expansion).toBeDefined();
    const stripped = stripOuterTransaction(expansion!.sql);
    expect(stripped).not.toMatch(/^\s*BEGIN\s*;/i);
    expect(stripped.trimEnd()).not.toMatch(/COMMIT\s*;\s*$/i);
    expect(stripped).toContain('CREATE INDEX IF NOT EXISTS idx_groups_approved_name');
    expect(stripped).toContain('CREATE EXTENSION IF NOT EXISTS pg_trgm;');
  });
});

describe('runMigrations (fake database)', () => {
  it('applies both migrations in order on a fresh database, each in its own transaction', async () => {
    const db = new FakeMigrationDb();
    const result = await runMigrations(db as never, { migrationsDir: MIGRATIONS_DIR });

    expect(result.applied).toEqual([
      '0001_baseline_schema.sql',
      '0002_search_expansion.sql',
    ]);
    expect(result.skipped).toEqual([]);
    expect(result.migrations.map((m) => m.filename)).toEqual([
      '0001_baseline_schema.sql',
      '0002_search_expansion.sql',
    ]);

    // Tracking table bootstrap uses a dedicated metadata schema so the
    // baseline table counts (98 bw + 21 bw_archive tables) stay unchanged.
    expect(
      db.queries.some((q) =>
        q.text.includes('CREATE TABLE IF NOT EXISTS bw_meta.schema_migrations'),
      ),
    ).toBe(true);
    expect(MIGRATIONS_TABLE).toBe('bw_meta.schema_migrations');

    // Per-migration transactions: BEGIN, SQL, INSERT tracking, COMMIT x2.
    const lifecycle = db.queries
      .map((q) => q.text.trim())
      .filter((t) =>
        /^(BEGIN|COMMIT|ROLLBACK)$/i.test(t) ||
        t.includes(MIGRATIONS_TABLE) ||
        t.includes('CREATE TABLE bw.members') ||
        t.includes('idx_groups_approved_name'),
      );
    const begins = lifecycle.filter((t) => /^BEGIN$/i.test(t));
    const commits = lifecycle.filter((t) => /^COMMIT$/i.test(t));
    expect(begins).toHaveLength(2);
    expect(commits).toHaveLength(2);

    // 0002's embedded BEGIN/COMMIT must be stripped so it cannot commit the
    // runner-owned transaction early.
    const executedSql = db.sqlQueries().map((q) => q.text);
    expect(executedSql).toHaveLength(2);
    expect(executedSql[0]).toContain('CREATE TABLE bw.members (');
    expect(executedSql[1]).toContain('idx_groups_approved_name');
    expect(executedSql[1]!.trimStart()).not.toMatch(/^BEGIN\s*;/i);
    expect(executedSql[1]!.trimEnd()).not.toMatch(/COMMIT\s*;\s*$/i);
  });

  it('is idempotent: a second run skips applied migrations without executing their SQL', async () => {
    const db = new FakeMigrationDb();
    await runMigrations(db as never, { migrationsDir: MIGRATIONS_DIR });
    const appliedAfterFirst = new Map(db.applied);
    const queriesBefore = db.queries.length;

    const second = await runMigrations(db as never, { migrationsDir: MIGRATIONS_DIR });

    expect(second.applied).toEqual([]);
    expect(second.skipped).toEqual([
      '0001_baseline_schema.sql',
      '0002_search_expansion.sql',
    ]);
    expect(db.applied).toEqual(appliedAfterFirst);
    expect(db.sqlQueries().filter((q) => db.queries.indexOf(q) >= queriesBefore)).toEqual([]);
    const newQueries = db.queries.slice(queriesBefore).map((q) => q.text.trim());
    expect(newQueries.some((t) => /^BEGIN$/i.test(t))).toBe(false);
  });

  it('rejects a modified migration whose checksum differs from the applied row', async () => {
    const db = new FakeMigrationDb();
    db.applied.set('0001_baseline_schema.sql', {
      checksum: 'deadbeef',
      execution_ms: 1,
    });
    db.applied.set('0002_search_expansion.sql', {
      checksum: '58be7433522f67aaa5a50f7856c8cbde82c8a5ba6617b1484f73cda0e3afd8da',
      execution_ms: 1,
    });

    await expect(
      runMigrations(db as never, { migrationsDir: MIGRATIONS_DIR }),
    ).rejects.toBeInstanceOf(MigrationChecksumError);
    expect(db.sqlQueries()).toEqual([]);
  });

  it('rolls back and records nothing when a migration fails mid-way', async () => {
    const db = new FakeMigrationDb();
    db.failOnSqlContaining = 'idx_groups_approved_name';

    await expect(
      runMigrations(db as never, { migrationsDir: MIGRATIONS_DIR }),
    ).rejects.toBeInstanceOf(MigrationExecutionError);

    // 0001 was committed; 0002 was rolled back and not recorded.
    expect([...db.applied.keys()]).toEqual(['0001_baseline_schema.sql']);
    const texts = db.queries.map((q) => q.text.trim());
    const lastRollback = texts.lastIndexOf('ROLLBACK');
    expect(lastRollback).toBeGreaterThan(-1);
    expect(texts.slice(lastRollback)).not.toContain('COMMIT');
    await expect(
      runMigrations(db as never, { migrationsDir: MIGRATIONS_DIR }),
    ).rejects.toBeInstanceOf(MigrationExecutionError);
  });

  it('rolls back when recording the applied migration row fails', async () => {
    const db = new FakeMigrationDb();
    db.failOnInsertFor = '0001_baseline_schema.sql';

    await expect(
      runMigrations(db as never, { migrationsDir: MIGRATIONS_DIR }),
    ).rejects.toBeInstanceOf(MigrationExecutionError);
    expect(db.applied.size).toBe(0);
    const texts = db.queries.map((q) => q.text.trim());
    expect(texts).toContain('ROLLBACK');
  });

  it('reports an execution error containing the migration filename but no SQL body', async () => {
    const db = new FakeMigrationDb();
    db.failOnSqlContaining = 'CREATE TABLE bw.members';
    try {
      await runMigrations(db as never, { migrationsDir: MIGRATIONS_DIR });
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(MigrationExecutionError);
      expect((error as Error).message).toContain('0001_baseline_schema.sql');
      expect((error as Error).message).not.toContain('CREATE TABLE bw.members (');
    }
  });

  it('runs custom migrations from a temporary directory in order', async () => {
    const dir = makeTempMigrations({
      '0001_one.sql': 'CREATE TABLE one (id int);',
      '0002_two.sql': 'BEGIN;\nCREATE TABLE two (id int);\nCOMMIT;',
    });
    try {
      const db = new FakeMigrationDb();
      const result = await runMigrations(db as never, { migrationsDir: dir });
      expect(result.applied).toEqual(['0001_one.sql', '0002_two.sql']);
      const sql = db.sqlQueries().map((q) => q.text.trim());
      expect(sql[0]).toBe('CREATE TABLE one (id int);');
      expect(sql[1]).toContain('CREATE TABLE two (id int);');
      expect(sql[1].trimStart()).not.toMatch(/^BEGIN/i);
      expect(sql[1].trimEnd()).not.toMatch(/COMMIT;?$/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('migrateDatabase (pool wrapper)', () => {
  it('acquires a client, takes an advisory lock, runs migrations and always releases the client', async () => {
    const db = new FakeMigrationDb();
    let releaseCalls = 0;
    const pool = {
      query: db.query.bind(db),
      async connect() {
        return {
          query: db.query.bind(db),
          release() {
            releaseCalls += 1;
          },
        };
      },
    };

    const result = await migrateDatabase(pool as never, { migrationsDir: MIGRATIONS_DIR });

    expect(result.applied).toEqual([
      '0001_baseline_schema.sql',
      '0002_search_expansion.sql',
    ]);
    expect(releaseCalls).toBe(1);
    const lockQuery = db.queries.find((q) => /pg_advisory_lock/i.test(q.text));
    expect(lockQuery?.values).toEqual([MIGRATION_LOCK_KEY]);
    const unlockQuery = db.queries.find((q) => /pg_advisory_unlock/i.test(q.text));
    expect(unlockQuery?.values).toEqual([MIGRATION_LOCK_KEY]);
  });

  it('releases the client even when a migration fails', async () => {
    const db = new FakeMigrationDb();
    db.failOnSqlContaining = 'CREATE TABLE bw.members';
    let releaseCalls = 0;
    const pool = {
      query: db.query.bind(db),
      async connect() {
        return {
          query: db.query.bind(db),
          release() {
            releaseCalls += 1;
          },
        };
      },
    };

    await expect(
      migrateDatabase(pool as never, { migrationsDir: MIGRATIONS_DIR }),
    ).rejects.toBeInstanceOf(MigrationExecutionError);
    expect(releaseCalls).toBe(1);
    expect(db.queries.some((q) => /pg_advisory_unlock/i.test(q.text))).toBe(true);
  });

  it('accepts a plain Queryable without connect() for tests and simple callers', async () => {
    const db = new FakeMigrationDb();
    const result = await migrateDatabase(db as never, { migrationsDir: MIGRATIONS_DIR });
    expect(result.applied).toHaveLength(2);
  });
});

describe('live migrations (TEST_DATABASE_URL)', () => {
  const liveUrl = process.env.TEST_DATABASE_URL;
  it.skipIf(!liveUrl)('applies all migrations on a live disposable PostgreSQL 16+ database', async () => {
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: liveUrl });
    try {
      const first = await migrateDatabase(pool, { migrationsDir: MIGRATIONS_DIR });
      expect([...first.applied, ...first.skipped].sort()).toEqual([
        '0001_baseline_schema.sql',
        '0002_search_expansion.sql',
      ]);
      expect(first.migrations.map((m) => m.filename)).toEqual([
        '0001_baseline_schema.sql',
        '0002_search_expansion.sql',
      ]);
      const second = await migrateDatabase(pool, { migrationsDir: MIGRATIONS_DIR });
      expect(second.applied).toEqual([]);
      expect(second.skipped).toEqual([
        '0001_baseline_schema.sql',
        '0002_search_expansion.sql',
      ]);
      const version = await pool.query<{ server_version_num: string }>(
        'SHOW server_version_num',
      );
      expect(Number(version.rows[0]?.server_version_num)).toBeGreaterThanOrEqual(160000);
    } finally {
      await pool.end();
    }
  });
});
