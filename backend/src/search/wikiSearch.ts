import type { Queryable } from '../db/types.js';
import { escapeLikePattern, SqlParams, type SqlQuery } from '../repositories/sqlUtils.js';

export const WIKI_SEARCH_LIMIT = 50;
export const WIKI_SUGGEST_LIMIT = 6;
export const WIKI_FRONT_PAGE = 'WikiFrontPage';
/** Legacy translation key `wiki.start.page` (English fallback; i18n deferred). */
export const WIKI_FRONT_PAGE_TITLE = 'Wiki start page';

export interface WikiSearchRow {
  pagename: string;
  content: string | null;
  titleMatch: boolean;
}

export interface WikiSearchHit {
  title: string;
  url: string;
  snippet: string;
}

export interface WikiSearchRepository {
  search(text: string, limit: number): Promise<WikiSearchRow[]>;
}

export function buildWikiSearchQuery(text: string, limit: number): SqlQuery {
  if (!Number.isInteger(limit) || limit < 1 || limit > WIKI_SEARCH_LIMIT) {
    throw new RangeError(`Wiki search limit must be between 1 and ${WIKI_SEARCH_LIMIT}.`);
  }
  const params = new SqlParams();
  const pattern = `%${escapeLikePattern(text)}%`;
  const patternParam = params.add(pattern);
  const limitParam = params.add(limit);
  return {
    text: `WITH latest AS (
  SELECT DISTINCT ON (w.pagename)
         w.pagename, w.content, w.version, w.scope, w.status
    FROM bw.wiki_pages w
   WHERE w.scope = 'global'
     AND w.pagename NOT LIKE 'Group\\_%' ESCAPE '\\'
   ORDER BY pagename, version DESC
), matched AS (
  SELECT pagename, content,
         (replace(pagename, '_', ' ') ILIKE ${patternParam} ESCAPE '\\') AS title_match
    FROM latest
   WHERE status = 'published'
     AND (replace(pagename, '_', ' ') ILIKE ${patternParam} ESCAPE '\\'
          OR COALESCE(content, '') ILIKE ${patternParam} ESCAPE '\\')
)
SELECT pagename, content, title_match
  FROM matched
 ORDER BY title_match DESC, char_length(pagename), pagename
 LIMIT ${limitParam}::int`,
    params: params.snapshot(),
  };
}

export function wikiPageTitle(pagename: string): string {
  if (pagename === WIKI_FRONT_PAGE) return '';
  return pagename.replace(/_/g, ' ');
}

export function wikiPageUrl(pagename: string): string {
  return `/wiki/${encodeURIComponent(pagename)}`;
}

function wikiPageNameFromTitle(title: string): string {
  let pageName = title.trim();
  if (pageName.startsWith('Group ')) {
    pageName = `Group_${pageName.slice(6)}`;
  }
  if (pageName.startsWith('Group_')) {
    return pageName.replace(/\s+/g, '');
  }
  return pageName.replace(/\s+/g, '_');
}

export function wikiCreateUrl(query: string, exact: boolean): string | null {
  const pageName = wikiPageNameFromTitle(query);
  if (exact || pageName === '' || pageName.includes('/')) return null;
  return `/wiki/${encodeURIComponent(pageName)}/create`;
}

/** Approximate legacy WikiParser::plainText for snippets. */
export function wikiPlainText(markup: string): string {
  let text = markup.replace(/\r/g, '');
  // Drop category links (legacy splitCategories).
  text = text.replace(
    /^[ \t]*\[\[\s*category\s*:\s*([^\]|]+?)\s*(?:\|[^\]]*)?\]\][ \t]*(?:\n|$)|\[\[\s*category\s*:\s*([^\]|]+?)\s*(?:\|[^\]]*)?\]\]/gim,
    '',
  );
  text = text.replace(/\{\{[^{}]*\}\}|<!--[\s\S]*?-->|__[A-Z]+__/g, ' ');
  text = text.replace(/\[\[(?:[^\[\]|]*\|)?([^\[\]]*)\]\]/g, '$1');
  text = text.replace(/\[(?:https?|ftp):\/\/\S+\s+([^\]]*)\]/gi, '$1');
  text = text.replace(/''{2,}/g, '');
  text = text.replace(/^[=*#;:]+|=+\s*$|^-{4,}|\{\||\|\}|^\s*[|!]-?/gm, '');
  text = text.replace(/<[^>]*>/g, '');
  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'");
  return text.replace(/\s+/g, ' ').trim();
}

function cutText(text: string, from: number): string {
  const part = text.slice(from, from + 120);
  return text.length > from + 120 ? `${part.replace(/\s+$/, '')}…` : part;
}

export function wikiSnippet(
  content: string | null,
  text: string,
  titleMatch: boolean,
): string {
  const plain = wikiPlainText(content ?? '');
  const needle = text.trim().toLowerCase();
  const haystack = plain.toLowerCase();
  const position = titleMatch || needle === '' ? -1 : haystack.indexOf(needle);
  if (position < 0 || position < 40) return cutText(plain, 0);
  return `…${cutText(plain, position - 40)}`;
}

export function buildWikiHits(
  rows: readonly WikiSearchRow[],
  text: string,
): { items: WikiSearchHit[]; exact: boolean } {
  const needle = text.trim();
  let exact = false;
  const items: WikiSearchHit[] = [];
  for (const row of rows) {
    const pagename = String(row.pagename);
    const title = wikiPageTitle(pagename);
    if (
      needle !== '' &&
      (title.toLowerCase() === needle.toLowerCase() ||
        pagename.toLowerCase() === needle.toLowerCase())
    ) {
      exact = true;
    }
    items.push({
      title,
      url: wikiPageUrl(pagename),
      snippet: wikiSnippet(row.content ?? '', needle, Boolean(row.titleMatch)),
    });
  }
  return { items, exact };
}

interface WikiRow extends Record<string, unknown> {
  pagename: string;
  content: string | null;
  title_match: boolean;
}

export class PostgresWikiSearchRepository implements WikiSearchRepository {
  constructor(private readonly db: Queryable) {}

  async search(text: string, limit: number): Promise<WikiSearchRow[]> {
    const sql = buildWikiSearchQuery(text, limit);
    const result = await this.db.query<WikiRow>(sql.text, sql.params);
    return result.rows.map((row) => ({
      pagename: String(row.pagename),
      content: row.content === null || row.content === undefined ? null : String(row.content),
      titleMatch: Boolean(row.title_match),
    }));
  }
}
