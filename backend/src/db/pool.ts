import { Pool } from 'pg';

/**
 * Creates a lazy node-postgres pool. No connection is opened until the first query.
 * DATABASE_URL is required only when the pool is actually created.
 */
export function createPool(databaseUrl: string): Pool {
  if (typeof databaseUrl !== 'string' || databaseUrl.trim() === '') {
    throw new Error('DATABASE_URL is required to create the database pool.');
  }
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: 'bewelcome-backend',
  });
  return pool;
}
