import type { Queryable } from '../db/types.js';
import {
  buildMemberSearchCountQuery,
  buildMemberSearchItemsQuery,
  mapMemberSearchRow,
  type MemberSearchRow,
} from './memberSearchSql.js';
import type {
  MemberSearchQuery,
  MemberSearchRepository,
  MemberSearchRepositoryResult,
} from './memberTypes.js';

interface CountRow {
  total: number | string;
}

export class PostgresMemberSearchRepository implements MemberSearchRepository {
  constructor(private readonly db: Queryable) {}

  async search(query: MemberSearchQuery): Promise<MemberSearchRepositoryResult> {
    const countSql = buildMemberSearchCountQuery(query);
    const countResult = await this.db.query<CountRow & Record<string, unknown>>(
      countSql.text,
      countSql.params,
    );
    const total = Number(countResult.rows[0]?.total ?? 0);
    const totalPages = total > 0 ? Math.ceil(total / query.items) : 0;

    // Normalize out-of-range pages like legacy Pagerfanta:
    // empty result -> page 1; past the end -> last page.
    const page = totalPages === 0 ? 1 : Math.min(query.page, totalPages);
    if (total === 0) {
      return { items: [], total: 0, page };
    }

    const offset = (page - 1) * query.items;
    const itemsSql = buildMemberSearchItemsQuery(query, {
      limit: query.items,
      offset,
    });
    const itemsResult = await this.db.query<
      MemberSearchRow & Record<string, unknown>
    >(itemsSql.text, itemsSql.params);

    return {
      items: itemsResult.rows.map(mapMemberSearchRow),
      total,
      page,
    };
  }
}
