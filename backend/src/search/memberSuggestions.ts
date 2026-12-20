import type { Queryable } from '../db/types.js';
import { escapeLikePattern, SqlParams, type SqlQuery } from '../repositories/sqlUtils.js';

/** Legacy MemberStatusType::ACTIVE_ALL_ARRAY (both branches). */
export const MEMBER_SUGGESTION_STATUSES = [
  'ActiveHidden',
  'Active',
  'ChoiceInactive',
  'OutOfRemind',
  'Pending',
] as const;

export type MemberSuggestionMode = 'contains' | 'starts_with';

export interface MemberSuggestionQuery {
  term: string;
  mode: MemberSuggestionMode;
  limit: number;
}

export interface MemberSuggestionRow {
  id: string;
  username: string;
}

export interface MemberSuggestion {
  id: string;
  label: string;
  value: string;
}

export interface MemberSuggestionRepository {
  suggest(query: MemberSuggestionQuery): Promise<MemberSuggestion[]>;
}

const STATUS_LIST = MEMBER_SUGGESTION_STATUSES.map((status) => `'${status}'`).join(', ');

export function buildMemberSuggestionsQuery(query: MemberSuggestionQuery): SqlQuery {
  if (query.mode !== 'contains' && query.mode !== 'starts_with') {
    throw new RangeError(`Unsupported member suggestion mode: ${String(query.mode)}`);
  }
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 20) {
    throw new RangeError('Member suggestion limit must be between 1 and 20.');
  }
  const params = new SqlParams();
  const escaped = escapeLikePattern(query.term);
  const pattern = query.mode === 'contains' ? `%${escaped}%` : `${escaped}%`;
  const patternParam = params.add(pattern);
  const limitParam = params.add(query.limit);
  const order = query.mode === 'contains' ? 'DESC' : 'ASC';
  return {
    text: `SELECT m.id::text AS id, m.username::text AS username
FROM bw.members m
WHERE m.status IN (${STATUS_LIST})
  AND m.username::text ILIKE ${patternParam} ESCAPE '\\'
ORDER BY m.username::text ${order}, m.id ASC
LIMIT ${limitParam}::int`,
    params: params.snapshot(),
  };
}

export function mapMemberSuggestionRow(row: MemberSuggestionRow): MemberSuggestion {
  const username = String(row.username);
  return {
    id: String(row.id),
    label: username,
    value: username,
  };
}

export class PostgresMemberSuggestionRepository implements MemberSuggestionRepository {
  constructor(private readonly db: Queryable) {}

  async suggest(query: MemberSuggestionQuery): Promise<MemberSuggestion[]> {
    const sql = buildMemberSuggestionsQuery(query);
    const result = await this.db.query<MemberSuggestionRow & Record<string, unknown>>(
      sql.text,
      sql.params,
    );
    return result.rows.map(mapMemberSuggestionRow);
  }
}
