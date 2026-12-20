import type { Queryable } from '../db/types.js';
import { MEMBER_COMMENT_AUTHOR_STATUSES } from './memberTypes.js';
import { escapeLikePattern, memberDisplayNameSql, SqlParams } from './sqlUtils.js';

export interface MemberCommentRecord {
  id: number;
  toMemberId: number;
  fromMemberId: number;
  fromUsername: string;
  fromDisplayName: string;
  toUsername: string;
  quality: string | null;
  relations: string | null;
  comment: string | null;
  showToOtherMembers: boolean;
  editingAllowed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemberNoteRecord {
  id: number;
  ownerMemberId: number;
  memberId: number;
  ownerUsername: string;
  memberUsername: string;
  category: string | null;
  comment: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProfileNoteCategoryRecord {
  id: number;
  name: string;
  sortOrder: number;
}

export interface FriendshipRecord {
  id: number;
  leftId: number;
  rightId: number;
  requesterId: number;
  leftUsername: string;
  rightUsername: string;
  confirmed: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface VisitorRecord {
  id: number;
  visitorId: number;
  visitorUsername: string;
  visitorDisplayName: string;
  visitedAt: Date;
}

export interface CommentListQuery {
  toMemberId: number;
  page: number;
  perPage: number;
}

export interface CreateCommentInput {
  toMemberId: number;
  fromMemberId: number;
  quality: string;
  relations: string | null;
  comment: string;
  showToOtherMembers: boolean;
  editingAllowed: boolean;
  now: Date;
}

export interface CommentUpdatePatch {
  quality?: string;
  relations?: string | null;
  comment?: string;
  showToOtherMembers?: boolean;
}

export interface NoteListQuery {
  ownerMemberId: number;
  memberId: number;
  q: string | null;
  category: string | null;
  order: 'newest' | 'oldest';
  page: number;
  perPage: number;
}

export interface CreateNoteInput {
  ownerMemberId: number;
  memberId: number;
  category: string | null;
  comment: string;
  now: Date;
}

export interface FriendshipListQuery {
  memberId: number;
  viewerId: number;
  page: number;
  perPage: number;
}

export interface VisitorListQuery {
  memberId: number;
  page: number;
  perPage: number;
}

export interface MemberSocialRepository {
  listComments(query: CommentListQuery): Promise<{ items: MemberCommentRecord[]; total: number }>;
  findCommentById(commentId: number): Promise<MemberCommentRecord | null>;
  createComment(input: CreateCommentInput): Promise<MemberCommentRecord>;
  updateComment(
    commentId: number,
    patch: CommentUpdatePatch,
    now: Date,
  ): Promise<MemberCommentRecord | null>;
  deleteComment(commentId: number): Promise<boolean>;

  listNoteCategories(): Promise<ProfileNoteCategoryRecord[]>;
  listNotes(query: NoteListQuery): Promise<{ items: MemberNoteRecord[]; total: number }>;
  findNoteById(noteId: number): Promise<MemberNoteRecord | null>;
  createNote(input: CreateNoteInput): Promise<MemberNoteRecord>;
  updateNote(
    noteId: number,
    patch: { category?: string | null; comment?: string },
    now: Date,
  ): Promise<MemberNoteRecord | null>;
  deleteNote(noteId: number): Promise<boolean>;

  listFriendships(query: FriendshipListQuery): Promise<{ items: FriendshipRecord[]; total: number }>;
  findFriendshipById(friendshipId: number): Promise<FriendshipRecord | null>;
  findFriendshipBetween(aId: number, bId: number): Promise<FriendshipRecord | null>;
  createFriendship(input: { requesterId: number; targetId: number; now: Date }): Promise<FriendshipRecord>;
  confirmFriendship(friendshipId: number, now: Date): Promise<FriendshipRecord | null>;
  deleteFriendship(friendshipId: number): Promise<boolean>;

  listVisitors(query: VisitorListQuery): Promise<{ items: VisitorRecord[]; total: number }>;
}

type Row = Record<string, unknown>;

function toDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}

function toDateOrNull(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  return toDate(value);
}

function nullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function mapComment(row: Row): MemberCommentRecord {
  return {
    id: Number(row.id),
    toMemberId: Number(row.to_member_id),
    fromMemberId: Number(row.from_member_id),
    fromUsername: String(row.from_username),
    fromDisplayName: String(row.from_display_name ?? row.from_username),
    toUsername: String(row.to_username),
    quality: nullableString(row.quality),
    relations: nullableString(row.relations),
    comment: nullableString(row.comment),
    showToOtherMembers: row.show_to_other_members === true,
    editingAllowed: row.editing_allowed === true,
    createdAt: toDate(row.created),
    updatedAt: toDate(row.updated),
  };
}

function mapNote(row: Row): MemberNoteRecord {
  return {
    id: Number(row.id),
    ownerMemberId: Number(row.owner_member_id),
    memberId: Number(row.member_id),
    ownerUsername: String(row.owner_username),
    memberUsername: String(row.member_username),
    category: nullableString(row.category),
    comment: nullableString(row.comment),
    createdAt: toDate(row.created),
    updatedAt: toDate(row.updated),
  };
}

function mapFriendship(row: Row): FriendshipRecord {
  return {
    id: Number(row.id),
    leftId: Number(row.left_id),
    rightId: Number(row.right_id),
    requesterId: Number(row.requester_id),
    leftUsername: String(row.left_username),
    rightUsername: String(row.right_username),
    confirmed: toDateOrNull(row.confirmed),
    createdAt: toDate(row.created),
    updatedAt: toDate(row.updated),
  };
}

function mapVisitor(row: Row): VisitorRecord {
  return {
    id: Number(row.id),
    visitorId: Number(row.visitor_id),
    visitorUsername: String(row.visitor_username),
    visitorDisplayName: String(row.visitor_display_name ?? row.visitor_username),
    visitedAt: toDate(row.visited_at),
  };
}

const COMMENT_SELECT = `SELECT c.id, c.to_member_id, c.from_member_id,
       author.username::text AS from_username,
       ${memberDisplayNameSql('author')} AS from_display_name,
       target.username::text AS to_username,
       c.quality::text AS quality, c.relations::text AS relations,
       c.comment, c.show_to_other_members, c.editing_allowed,
       c.created, c.updated
  FROM bw.comments c
  JOIN bw.members author ON author.id = c.from_member_id
  JOIN bw.members target ON target.id = c.to_member_id`;

const NOTE_SELECT = `SELECT n.id, n.owner_member_id, n.member_id,
       owner.username::text AS owner_username,
       subject.username::text AS member_username,
       n.category, n.comment, n.created, n.updated
  FROM bw.profile_notes n
  JOIN bw.members owner ON owner.id = n.owner_member_id
  JOIN bw.members subject ON subject.id = n.member_id`;

const FRIENDSHIP_SELECT = `SELECT f.id, f.left_id, f.right_id, f.requester_id,
       l.username::text AS left_username,
       r.username::text AS right_username,
       f.confirmed, f.created, f.updated
  FROM bw.friendships f
  JOIN bw.members l ON l.id = f.left_id
  JOIN bw.members r ON r.id = f.right_id`;

export class PostgresMemberSocialRepository implements MemberSocialRepository {
  constructor(private readonly db: Queryable) {}

  async listComments(
    query: CommentListQuery,
  ): Promise<{ items: MemberCommentRecord[]; total: number }> {
    const statuses = [...MEMBER_COMMENT_AUTHOR_STATUSES];
    const countResult = await this.db.query<Row>(
      `SELECT COUNT(*)::int AS total
         FROM bw.comments c
         JOIN bw.members author ON author.id = c.from_member_id
        WHERE c.to_member_id = $1
          AND c.show_to_other_members = TRUE
          AND author.status::text = ANY($2::text[])`,
      [query.toMemberId, statuses],
    );
    const total = Number(countResult.rows[0]?.total ?? 0);
    const offset = (query.page - 1) * query.perPage;
    const itemsResult = await this.db.query<Row>(
      `${COMMENT_SELECT}
        WHERE c.to_member_id = $1
          AND c.show_to_other_members = TRUE
          AND author.status::text = ANY($2::text[])
        ORDER BY c.created DESC, c.id DESC
        LIMIT $3 OFFSET $4`,
      [query.toMemberId, statuses, query.perPage, offset],
    );
    return { items: itemsResult.rows.map(mapComment), total };
  }

  async findCommentById(commentId: number): Promise<MemberCommentRecord | null> {
    const result = await this.db.query<Row>(
      `${COMMENT_SELECT}
        WHERE c.id = $1
        LIMIT 1`,
      [commentId],
    );
    const row = result.rows[0];
    return row ? mapComment(row) : null;
  }

  async createComment(input: CreateCommentInput): Promise<MemberCommentRecord> {
    const inserted = await this.db.query<Row>(
      `INSERT INTO bw.comments
         (relations, quality, comment, updated, created, admin_action,
          show_to_other_members, editing_allowed, to_member_id, from_member_id)
       VALUES ($1::bw.comment_relation, $2::bw.comment_quality, $3, $4, $4,
               'NothingNeeded'::bw.comment_admin_action, $5, $6, $7, $8)
       RETURNING id`,
      [
        input.relations,
        input.quality,
        input.comment,
        input.now,
        input.showToOtherMembers,
        input.editingAllowed,
        input.toMemberId,
        input.fromMemberId,
      ],
    );
    const id = Number(inserted.rows[0]?.id);
    const created = await this.findCommentById(id);
    if (!created) throw new Error('Created comment could not be loaded.');
    return created;
  }

  async updateComment(
    commentId: number,
    patch: CommentUpdatePatch,
    now: Date,
  ): Promise<MemberCommentRecord | null> {
    const params = new SqlParams();
    const assignments: string[] = [];
    if (patch.quality !== undefined) {
      assignments.push(`quality = ${params.add(patch.quality)}::bw.comment_quality`);
    }
    if (patch.relations !== undefined) {
      assignments.push(`relations = ${params.add(patch.relations)}::bw.comment_relation`);
    }
    if (patch.comment !== undefined) {
      assignments.push(`comment = ${params.add(patch.comment)}`);
    }
    if (patch.showToOtherMembers !== undefined) {
      assignments.push(`show_to_other_members = ${params.add(patch.showToOtherMembers)}`);
    }
    if (assignments.length === 0) return this.findCommentById(commentId);
    assignments.push(`updated = ${params.add(now)}`);
    const idPlaceholder = params.add(commentId);
    const result = await this.db.query<Row>(
      `UPDATE bw.comments
          SET ${assignments.join(', ')}
        WHERE id = ${idPlaceholder}
        RETURNING id`,
      params.snapshot(),
    );
    if (!result.rows[0]) return null;
    return this.findCommentById(commentId);
  }

  async deleteComment(commentId: number): Promise<boolean> {
    const result = await this.db.query(
      'DELETE FROM bw.comments WHERE id = $1',
      [commentId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listNoteCategories(): Promise<ProfileNoteCategoryRecord[]> {
    const result = await this.db.query<Row>(
      `SELECT id, name, sort_order
         FROM bw.profile_note_categories
        ORDER BY sort_order ASC, name ASC`,
    );
    return result.rows.map((row) => ({
      id: Number(row.id),
      name: String(row.name),
      sortOrder: Number(row.sort_order ?? 0),
    }));
  }

  async listNotes(
    query: NoteListQuery,
  ): Promise<{ items: MemberNoteRecord[]; total: number }> {
    const params: unknown[] = [query.ownerMemberId, query.memberId];
    let where = 'n.owner_member_id = $1 AND n.member_id = $2';
    if (query.q !== null && query.q !== '') {
      params.push(`%${escapeLikePattern(query.q)}%`);
      where += ` AND n.comment ILIKE $${params.length} ESCAPE '\\'`;
    }
    if (query.category !== null && query.category !== '') {
      params.push(query.category);
      where += ` AND n.category = $${params.length}`;
    }
    const countResult = await this.db.query<Row>(
      `SELECT COUNT(*)::int AS total
         FROM bw.profile_notes n
        WHERE ${where}`,
      [...params],
    );
    const total = Number(countResult.rows[0]?.total ?? 0);
    const direction = query.order === 'oldest' ? 'ASC' : 'DESC';
    const limitPlaceholder = `$${params.length + 1}`;
    const offsetPlaceholder = `$${params.length + 2}`;
    const itemsResult = await this.db.query<Row>(
      `${NOTE_SELECT}
        WHERE ${where}
        ORDER BY n.created ${direction}, n.id ${direction}
        LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
      [...params, query.perPage, (query.page - 1) * query.perPage],
    );
    return { items: itemsResult.rows.map(mapNote), total };
  }

  async findNoteById(noteId: number): Promise<MemberNoteRecord | null> {
    const result = await this.db.query<Row>(
      `${NOTE_SELECT}
        WHERE n.id = $1
        LIMIT 1`,
      [noteId],
    );
    const row = result.rows[0];
    return row ? mapNote(row) : null;
  }

  async createNote(input: CreateNoteInput): Promise<MemberNoteRecord> {
    const inserted = await this.db.query<Row>(
      `INSERT INTO bw.profile_notes
         (owner_member_id, member_id, category, comment, created, updated)
       VALUES ($1, $2, $3, $4, $5, $5)
       RETURNING id`,
      [input.ownerMemberId, input.memberId, input.category, input.comment, input.now],
    );
    const id = Number(inserted.rows[0]?.id);
    const created = await this.findNoteById(id);
    if (!created) throw new Error('Created note could not be loaded.');
    return created;
  }

  async updateNote(
    noteId: number,
    patch: { category?: string | null; comment?: string },
    now: Date,
  ): Promise<MemberNoteRecord | null> {
    const params = new SqlParams();
    const assignments: string[] = [];
    if (patch.category !== undefined) {
      assignments.push(`category = ${params.add(patch.category)}`);
    }
    if (patch.comment !== undefined) {
      assignments.push(`comment = ${params.add(patch.comment)}`);
    }
    if (assignments.length === 0) return this.findNoteById(noteId);
    assignments.push(`updated = ${params.add(now)}`);
    const idPlaceholder = params.add(noteId);
    const result = await this.db.query<Row>(
      `UPDATE bw.profile_notes
          SET ${assignments.join(', ')}
        WHERE id = ${idPlaceholder}
        RETURNING id`,
      params.snapshot(),
    );
    if (!result.rows[0]) return null;
    return this.findNoteById(noteId);
  }

  async deleteNote(noteId: number): Promise<boolean> {
    const result = await this.db.query(
      'DELETE FROM bw.profile_notes WHERE id = $1',
      [noteId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listFriendships(
    query: FriendshipListQuery,
  ): Promise<{ items: FriendshipRecord[]; total: number }> {
    const conditions = ['(f.left_id = $1 OR f.right_id = $1)'];
    const filterParams: unknown[] = [query.memberId];
    if (query.viewerId !== query.memberId) {
      conditions.push('(f.confirmed IS NOT NULL OR f.left_id = $2 OR f.right_id = $2)');
      filterParams.push(query.viewerId);
    }
    const where = conditions.join(' AND ');
    const countResult = await this.db.query<Row>(
      `SELECT COUNT(*)::int AS total
         FROM bw.friendships f
        WHERE ${where}`,
      filterParams,
    );
    const total = Number(countResult.rows[0]?.total ?? 0);
    const limitPlaceholder = `$${filterParams.length + 1}`;
    const offsetPlaceholder = `$${filterParams.length + 2}`;
    const itemsResult = await this.db.query<Row>(
      `${FRIENDSHIP_SELECT}
        WHERE ${where}
        ORDER BY f.updated DESC, f.id DESC
        LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
      [...filterParams, query.perPage, (query.page - 1) * query.perPage],
    );
    return { items: itemsResult.rows.map(mapFriendship), total };
  }

  async findFriendshipById(friendshipId: number): Promise<FriendshipRecord | null> {
    const result = await this.db.query<Row>(
      `${FRIENDSHIP_SELECT}
        WHERE f.id = $1
        LIMIT 1`,
      [friendshipId],
    );
    const row = result.rows[0];
    return row ? mapFriendship(row) : null;
  }

  async findFriendshipBetween(
    aId: number,
    bId: number,
  ): Promise<FriendshipRecord | null> {
    const result = await this.db.query<Row>(
      `${FRIENDSHIP_SELECT}
        WHERE (f.left_id = $1 AND f.right_id = $2)
           OR (f.left_id = $2 AND f.right_id = $1)
        LIMIT 1`,
      [aId, bId],
    );
    const row = result.rows[0];
    return row ? mapFriendship(row) : null;
  }

  async createFriendship(input: {
    requesterId: number;
    targetId: number;
    now: Date;
  }): Promise<FriendshipRecord> {
    const inserted = await this.db.query<Row>(
      `INSERT INTO bw.friendships (left_id, right_id, requester_id, created, updated)
       VALUES ($1, $2, $1, $3, $3)
       RETURNING id`,
      [input.requesterId, input.targetId, input.now],
    );
    const id = Number(inserted.rows[0]?.id);
    const created = await this.findFriendshipById(id);
    if (!created) throw new Error('Created friendship could not be loaded.');
    return created;
  }

  async confirmFriendship(
    friendshipId: number,
    now: Date,
  ): Promise<FriendshipRecord | null> {
    const result = await this.db.query<Row>(
      `UPDATE bw.friendships
          SET confirmed = $2, updated = $2
        WHERE id = $1
        RETURNING id`,
      [friendshipId, now],
    );
    if (!result.rows[0]) return null;
    return this.findFriendshipById(friendshipId);
  }

  async deleteFriendship(friendshipId: number): Promise<boolean> {
    const result = await this.db.query(
      'DELETE FROM bw.friendships WHERE id = $1',
      [friendshipId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listVisitors(
    query: VisitorListQuery,
  ): Promise<{ items: VisitorRecord[]; total: number }> {
    const countResult = await this.db.query<Row>(
      `SELECT COUNT(*)::int AS total
         FROM bw.profile_visits pv
        WHERE pv.member_id = $1`,
      [query.memberId],
    );
    const total = Number(countResult.rows[0]?.total ?? 0);
    const itemsResult = await this.db.query<Row>(
      `SELECT pv.id, pv.visitor_member_id AS visitor_id,
              v.username::text AS visitor_username,
              ${memberDisplayNameSql('v')} AS visitor_display_name,
              pv.created AS visited_at
         FROM bw.profile_visits pv
         JOIN bw.members v ON v.id = pv.visitor_member_id
        WHERE pv.member_id = $1
        ORDER BY pv.created DESC, pv.id DESC
        LIMIT $2 OFFSET $3`,
      [query.memberId, query.perPage, (query.page - 1) * query.perPage],
    );
    return { items: itemsResult.rows.map(mapVisitor), total };
  }
}
