import type { Queryable } from '../db/types.js';
import { memberDisplayNameSql } from './sqlUtils.js';

export interface FaqItemRecord {
  id: string;
  category_id: string;
  word_code: string | null;
  question: string | null;
  answer: string | null;
  active: boolean;
  sort_order: number;
}

export interface FaqCategoryRecord {
  id: string;
  word_code: string | null;
  description: string | null;
  sort_order: number;
  faqs: FaqItemRecord[];
}

export interface FaqCategorySummary {
  id: string;
  word_code: string | null;
  description: string | null;
  sort_order: number;
}

export interface CommunityNewsRecord {
  id: string;
  title: string | null;
  text: string | null;
  public: boolean;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  comments_count: number;
}

export interface CommunityNewsCommentRecord {
  id: string;
  community_news_id: string;
  parent_id: string | null;
  author_id: string | null;
  author_username: string | null;
  author_name: string | null;
  title: string | null;
  text: string | null;
  created_at: Date;
  deleted: boolean;
}

export interface CreateCommunityNewsCommentInput {
  newsId: number;
  authorId: number;
  title: string | null;
  text: string;
  parentId: number | null;
  now: Date;
}

export interface PublicContentRepository {
  getFaqCategory(category: string): Promise<FaqCategoryRecord | null>;
  listFaqCategories(): Promise<FaqCategorySummary[]>;
  listCommunityNews(query: {
    page: number;
    perPage: number;
  }): Promise<{ items: CommunityNewsRecord[]; total: number }>;
  getCommunityNews(id: number): Promise<CommunityNewsRecord | null>;
  listCommunityNewsComments(newsId: number): Promise<CommunityNewsCommentRecord[]>;
  findCommunityNewsCommentById(commentId: number): Promise<CommunityNewsCommentRecord | null>;
  createCommunityNewsComment(
    input: CreateCommunityNewsCommentInput,
  ): Promise<CommunityNewsCommentRecord>;
}

type Row = Record<string, unknown>;

function nullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function mapFaq(row: Row): FaqItemRecord {
  return {
    id: String(row.id),
    category_id: String(row.category_id),
    word_code: nullableString(row.word_code),
    question: nullableString(row.question),
    answer: nullableString(row.answer),
    active: row.active === true,
    sort_order: Number(row.sort_order ?? 0),
  };
}

function mapCategorySummary(row: Row): FaqCategorySummary {
  return {
    id: String(row.id),
    word_code: nullableString(row.word_code),
    description: nullableString(row.description),
    sort_order: Number(row.sort_order ?? 0),
  };
}

function mapNews(row: Row): CommunityNewsRecord {
  return {
    id: String(row.id),
    title: nullableString(row.title),
    text: nullableString(row.text),
    public: row.public === true,
    created_at: row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at)),
    updated_at: row.updated_at instanceof Date ? row.updated_at : new Date(String(row.updated_at)),
    created_by: nullableString(row.created_by),
    comments_count: Number(row.comments_count ?? 0),
  };
}

function mapNewsComment(row: Row): CommunityNewsCommentRecord {
  return {
    id: String(row.id),
    community_news_id: String(row.community_news_id),
    parent_id: nullableString(row.parent_id),
    author_id: nullableString(row.author_id),
    author_username: nullableString(row.author_username),
    author_name: nullableString(row.author_name),
    title: nullableString(row.title),
    text: nullableString(row.text),
    created_at: row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at)),
    deleted: row.deleted !== null && row.deleted !== undefined,
  };
}

const NEWS_SELECT = `SELECT n.id, n.title, n.text, n.public, n.created_at, n.updated_at,
       CASE WHEN creator.id IS NULL THEN NULL
            ELSE ${memberDisplayNameSql('creator')} END AS created_by,
       (SELECT COUNT(*)::int
          FROM bw.community_news_comments c
         WHERE c.community_news_id = n.id AND c.deleted IS NULL) AS comments_count
  FROM bw.community_news n
  LEFT JOIN bw.members creator ON creator.id = n.created_by_member_id`;

const NEWS_COMMENT_SELECT = `SELECT c.id, c.community_news_id, c.parent_id,
       author.id AS author_id,
       author.username::text AS author_username,
       CASE WHEN author.id IS NULL THEN NULL
            ELSE ${memberDisplayNameSql('author')} END AS author_name,
       c.title, c.text, c.created, c.deleted
  FROM bw.community_news_comments c
  LEFT JOIN bw.members author ON author.id = c.author_member_id`;

export class PostgresPublicContentRepository implements PublicContentRepository {
  constructor(private readonly db: Queryable) {}

  async getFaqCategory(category: string): Promise<FaqCategoryRecord | null> {
    const catResult = await this.db.query<Row>(
      `SELECT id, word_code, description, sort_order
         FROM bw.faq_categories
        WHERE id::text = $1 OR lower(word_code) = lower($1) OR lower(word_code) = lower('faq.' || $1)
        ORDER BY CASE
                   WHEN id::text = $1 THEN 0
                   WHEN lower(word_code) = lower($1) THEN 1
                   ELSE 2
                 END,
                 sort_order ASC, id ASC
        LIMIT 1`,
      [category],
    );
    const catRow = catResult.rows[0];
    if (!catRow) return null;
    const categoryId = Number(catRow.id);
    const faqsResult = await this.db.query<Row>(
      `SELECT id, category_id, word_code, question, answer, active, sort_order
         FROM bw.faqs
        WHERE category_id = $1 AND active = TRUE
        ORDER BY sort_order ASC, id ASC`,
      [categoryId],
    );
    return {
      ...mapCategorySummary(catRow),
      faqs: faqsResult.rows.map(mapFaq),
    };
  }

  async listFaqCategories(): Promise<FaqCategorySummary[]> {
    const result = await this.db.query<Row>(
      `SELECT id, word_code, description, sort_order
         FROM bw.faq_categories
        ORDER BY sort_order ASC, id ASC`,
    );
    return result.rows.map(mapCategorySummary);
  }

  async listCommunityNews(query: {
    page: number;
    perPage: number;
  }): Promise<{ items: CommunityNewsRecord[]; total: number }> {
    const countResult = await this.db.query<Row>(
      `SELECT COUNT(*)::int AS total
         FROM bw.community_news n
        WHERE n.public = TRUE`,
    );
    const total = Number(countResult.rows[0]?.total ?? 0);
    const itemsResult = await this.db.query<Row>(
      `${NEWS_SELECT}
        WHERE n.public = TRUE
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT $1 OFFSET $2`,
      [query.perPage, (query.page - 1) * query.perPage],
    );
    return { items: itemsResult.rows.map(mapNews), total };
  }

  async getCommunityNews(id: number): Promise<CommunityNewsRecord | null> {
    const result = await this.db.query<Row>(
      `${NEWS_SELECT}
        WHERE n.public = TRUE AND n.id = $1
        LIMIT 1`,
      [id],
    );
    const row = result.rows[0];
    return row ? mapNews(row) : null;
  }

  async listCommunityNewsComments(newsId: number): Promise<CommunityNewsCommentRecord[]> {
    const result = await this.db.query<Row>(
      `${NEWS_COMMENT_SELECT}
        WHERE c.community_news_id = $1 AND c.deleted IS NULL
        ORDER BY c.created ASC, c.id ASC`,
      [newsId],
    );
    return result.rows.map(mapNewsComment);
  }

  async findCommunityNewsCommentById(
    commentId: number,
  ): Promise<CommunityNewsCommentRecord | null> {
    const result = await this.db.query<Row>(
      `${NEWS_COMMENT_SELECT}
        WHERE c.id = $1 AND c.deleted IS NULL
        LIMIT 1`,
      [commentId],
    );
    const row = result.rows[0];
    return row ? mapNewsComment(row) : null;
  }

  async createCommunityNewsComment(
    input: CreateCommunityNewsCommentInput,
  ): Promise<CommunityNewsCommentRecord> {
    const inserted = await this.db.query<Row>(
      `INSERT INTO bw.community_news_comments
         (community_news_id, author_member_id, title, text, parent_id, created)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [input.newsId, input.authorId, input.title, input.text, input.parentId, input.now],
    );
    const id = Number(inserted.rows[0]?.id);
    const result = await this.db.query<Row>(
      `${NEWS_COMMENT_SELECT}
        WHERE c.id = $1
        LIMIT 1`,
      [id],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Created community news comment could not be loaded.');
    return mapNewsComment(row);
  }
}
