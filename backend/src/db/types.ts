import type { QueryResult, QueryResultRow } from 'pg';

/**
 * Minimal query surface satisfied by pg.Pool / pg.PoolClient.
 * Repositories accept this so tests can inject fakes without a live database.
 */
export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<R>>;
}
