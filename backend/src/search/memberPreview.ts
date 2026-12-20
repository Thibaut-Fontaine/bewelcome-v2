import type { Queryable } from '../db/types.js';
import type { MemberSearchResult } from '../repositories/memberTypes.js';
import {
  memberDisplayNameSql,
  SqlParams,
  type SqlQuery,
} from '../repositories/sqlUtils.js';

/** MemberStatusType::MEMBER_COMMENTS_ARRAY. */
const COMMENT_AUTHOR_STATUSES = [
  'Active',
  'ActiveHidden',
  'AskToLeave',
  'ChoiceInactive',
  'OutOfRemind',
  'SuspendedBeta',
  'Pending',
] as const;

const COMMENT_AUTHOR_PREDICATE = `author.status IN (${COMMENT_AUTHOR_STATUSES.map(
  (status) => `'${status}'`,
).join(', ')})`;

/** MemberStatusType::SIGNUP_UNFINISHED + non-browsable statuses (MemberVoter::MEMBER_VIEW). */
export const MEMBER_PREVIEW_INVISIBLE_STATUSES = [
  'TakenOut',
  'SuspendedBeta',
  'AskToLeave',
  'Buggy',
  'Banned',
  'Rejected',
  'PassedAway',
  'DuplicateSigned',
  'MailToConfirm',
  'MailConfirmed',
  'Activated',
] as const;

export const MEMBER_PREVIEW_VOLUNTEER_ROLES = [
  'ROLE_ADMIN_ADMIN',
  'ROLE_ADMIN_SAFETYTEAM',
  'ROLE_ADMIN_CHECKER',
  'ROLE_ADMIN_PROFILE',
] as const;

export interface MemberPreviewPicture {
  id: string;
  url: string;
  thumb: string;
  title: string | null;
  width: number | null;
  height: number | null;
}

export interface ExistingConversation {
  id: string;
  url: string;
  status?: string | null;
}

export interface MemberPreviewData {
  /** Not part of the API response; used for visibility checks. */
  status: string;
  member: MemberSearchResult;
  occupation: string | null;
  about_me: string | null;
  languages: string[];
  hosting: 'yes' | 'no' | null;
  reply_rate: number | null;
  comments_count: {
    total: number;
    positive: number;
    neutral: number;
    negative: number;
  };
  pictures: MemberPreviewPicture[];
  existing_conversation: ExistingConversation | null;
}

export interface MemberPreviewLeg {
  id: string;
  lookingForHosts: boolean;
}

export interface MemberPreviewRepository {
  getPreview(username: string, viewerId: number): Promise<MemberPreviewData | null>;
  validateLeg(username: string, legId: number): Promise<MemberPreviewLeg | null>;
}

export interface MemberPreviewActions {
  can_request: boolean;
  can_message: boolean;
  can_invite?: boolean;
  can_message_leg?: boolean;
  request_url?: string | null;
  message_url?: string | null;
  invite_url?: string | null;
}

export interface MemberPreviewContext {
  embed: boolean;
  leg: string | null;
  back: string | null;
  from: string | null;
  in: 'message' | 'request' | 'invitation' | null;
}

export interface MemberPreview {
  member: MemberSearchResult;
  occupation: string | null;
  about_me: string | null;
  languages: string[];
  hosting: 'yes' | 'no' | null;
  reply_rate: number | null;
  comments_count: {
    total: number;
    positive: number;
    neutral: number;
    negative: number;
  };
  pictures: MemberPreviewPicture[];
  profile_url: string;
  actions: MemberPreviewActions;
  existing_conversation: ExistingConversation | null;
  context: MemberPreviewContext;
}

export interface MemberPreviewBuildOptions {
  username: string;
  viewerUsername: string;
  embed: boolean;
  leg: number | null;
  back: string | null;
  from: string | null;
  in: 'message' | 'request' | 'invitation' | null;
}

export interface MemberPreviewBaseRow extends Record<string, unknown> {
  id: string | number;
  username: string;
  display_name: string | null;
  status: string;
  occupation: string | null;
  about_me: string | null;
  accommodation: 'yes' | 'no' | null;
  city: string | null;
  country: string | null;
  age: number | string | null;
  gender: 'male' | 'female' | 'other' | null;
  max_guests: number | string | null;
  hosting_interest: number | string | null;
  last_active: Date | string | null;
  created: Date | string | null;
  has_photo: boolean;
  languages: string[] | null;
  comment_count: number | string;
  positive_count: number | string;
  neutral_count: number | string;
  negative_count: number | string;
}

export interface MemberPreviewPictureRow extends Record<string, unknown> {
  id: string | number;
  title: string | null;
  width: number | string | null;
  height: number | string | null;
}

export interface MemberReplyRateRow extends Record<string, unknown> {
  received: number | string;
  answered: number | string;
}

export interface ExistingConversationRow extends Record<string, unknown> {
  id: string;
  folder: string | null;
}

export interface MemberPreviewLegRow extends Record<string, unknown> {
  id: string | number;
  options: string | null;
}

const COMMENT_COLS = `
  (SELECT count(*)::int FROM bw.comments c
     JOIN bw.members author ON author.id = c.from_member_id
    WHERE c.to_member_id = m.id
      AND c.show_to_other_members = true
      AND ${COMMENT_AUTHOR_PREDICATE}) AS comment_count,
  (SELECT count(*)::int FROM bw.comments c
     JOIN bw.members author ON author.id = c.from_member_id
    WHERE c.to_member_id = m.id
      AND c.show_to_other_members = true
      AND ${COMMENT_AUTHOR_PREDICATE}
      AND c.quality = 'positive') AS positive_count,
  (SELECT count(*)::int FROM bw.comments c
     JOIN bw.members author ON author.id = c.from_member_id
    WHERE c.to_member_id = m.id
      AND c.show_to_other_members = true
      AND ${COMMENT_AUTHOR_PREDICATE}
      AND c.quality = 'neutral') AS neutral_count,
  (SELECT count(*)::int FROM bw.comments c
     JOIN bw.members author ON author.id = c.from_member_id
    WHERE c.to_member_id = m.id
      AND c.show_to_other_members = true
      AND ${COMMENT_AUTHOR_PREDICATE}
      AND c.quality = 'negative') AS negative_count`;

/**
 * Public preview row + preview-only fields. Never selects email, street
 * address or birthdate; age/gender are computed only when not hidden.
 */
export function buildMemberPreviewQuery(username: string): SqlQuery {
  const params = new SqlParams();
  const usernameParam = params.add(username);
  return {
    text: `SELECT m.id::text AS id,
       m.username::text AS username,
       ${memberDisplayNameSql('m')} AS display_name,
       m.status::text AS status,
       NULLIF(trim(COALESCE(m.occupation, '')), '') AS occupation,
       COALESCE(
         NULLIF(trim(COALESCE(m.about_me, '')), ''),
         (SELECT t.profile_text
            FROM bw.member_profile_translations t
           WHERE t.member_id = m.id
             AND COALESCE(t.profile_text, '') <> ''
           ORDER BY t.id ASC
           LIMIT 1)
       ) AS about_me,
       m.accommodation::text AS accommodation,
       l.name AS city,
       COALESCE(cl.name, l.country) AS country,
       CASE WHEN m.birthdate IS NOT NULL AND (COALESCE(m.hide_attribute, 0) & 4) = 0
            THEN EXTRACT(YEAR FROM age(current_date, m.birthdate))::int
            ELSE NULL END AS age,
       CASE WHEN (COALESCE(m.hide_attribute, 0) & 2) = 0
            THEN m.gender::text ELSE NULL END AS gender,
       m.max_guests,
       m.hosting_interest,
       m.last_active,
       m.created,
       EXISTS (SELECT 1 FROM bw.member_photos p WHERE p.member_id = m.id) AS has_photo,
       COALESCE((
         SELECT array_agg(lower(lang.short_code::text) ORDER BY lang.short_code::text)
           FROM bw.member_language_levels ml
           JOIN bw.languages lang ON lang.id = ml.language_id
          WHERE ml.member_id = m.id
       ), ARRAY[]::text[]) AS languages,
       ${COMMENT_COLS}
  FROM bw.members m
  LEFT JOIN LATERAL (
    SELECT ma.*
      FROM bw.member_addresses ma
     WHERE ma.member_id = m.id AND ma.active
     ORDER BY ma.id DESC
     LIMIT 1
  ) a ON true
  LEFT JOIN bw.locations l ON l.id = a.location_id
  LEFT JOIN bw.locations cl ON cl.id = l.country_id
 WHERE m.username = ${usernameParam}::citext
 LIMIT 1`,
    params: params.snapshot(),
  };
}

export function buildMemberPreviewPicturesQuery(memberId: number): SqlQuery {
  const params = new SqlParams();
  const idParam = params.add(memberId);
  return {
    text: `SELECT gi.id::text AS id, gi.title, gi.width, gi.height
FROM bw.gallery_images gi
WHERE gi.owner_member_id = ${idParam}::int
ORDER BY gi.created DESC NULLS LAST, gi.id DESC
LIMIT 40`,
    params: params.snapshot(),
  };
}

/**
 * Legacy MessageRepository::getReplyRates() port for the last 12 months:
 * hosting requests/invitations received and answered with any later message.
 */
export function buildMemberReplyRateQuery(memberId: number, months = 12): SqlQuery {
  const params = new SqlParams();
  const idParam = params.add(memberId);
  const monthsParam = params.add(months);
  return {
    text: `WITH RECURSIVE chain (member_id, root_id, id) AS (
  SELECT m.receiver_id, m.id, m.id
    FROM bw.messages m
   WHERE m.receiver_id = ${idParam}::int
     AND m.parent_id IS NULL
     AND m.request_id IS NOT NULL
     AND m.folder IS NOT NULL
     AND m.folder::text NOT IN ('Spam', 'Draft')
     AND m.status IS NOT NULL
     AND m.status::text NOT IN ('Draft', 'ToCheck', 'Freeze')
     AND m.created >= now() - make_interval(months => ${monthsParam}::int)
  UNION
  SELECT c.member_id, c.root_id, r.id
    FROM bw.messages r
    JOIN chain c ON r.parent_id = c.id
)
SELECT count(DISTINCT c.root_id)::int AS received,
       count(DISTINCT CASE
         WHEN m.sender_id = c.member_id AND m.id <> c.root_id AND m.status::text <> 'Draft'
         THEN c.root_id
       END)::int AS answered
  FROM chain c
  JOIN bw.messages m ON m.id = c.id`,
    params: params.snapshot(),
  };
}

export function buildExistingConversationQuery(
  viewerId: number,
  memberId: number,
): SqlQuery {
  const params = new SqlParams();
  const viewerParam = params.add(viewerId);
  const memberParam = params.add(memberId);
  return {
    text: `SELECT c.id AS id, c.folder::text AS folder
FROM bw.conversations c
JOIN bw.conversation_participants cp1
  ON cp1.conversation_id = c.id AND cp1.member_id = ${viewerParam}::int
JOIN bw.conversation_participants cp2
  ON cp2.conversation_id = c.id AND cp2.member_id = ${memberParam}::int
WHERE ${viewerParam}::int <> ${memberParam}::int
ORDER BY c.last_message_at DESC NULLS LAST, c.created_at DESC, c.id DESC
LIMIT 1`,
    params: params.snapshot(),
  };
}

export function buildMemberPreviewLegQuery(username: string, legId: number): SqlQuery {
  const params = new SqlParams();
  const legParam = params.add(legId);
  const usernameParam = params.add(username);
  return {
    text: `SELECT tl.id::text AS id, tl.options::text AS options
FROM bw.trip_legs tl
JOIN bw.trips tr ON tr.id = tl.trip_id
JOIN bw.members m ON m.id = tr.creator_id
WHERE tl.id = ${legParam}::int
  AND tl.removed IS NULL
  AND tr.deleted IS NULL
  AND m.username = ${usernameParam}::citext
LIMIT 1`,
    params: params.snapshot(),
  };
}

function stripPlainText(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function cleanNullableText(value: string | null, maxLength: number): string | null {
  if (value === null || value === undefined) return null;
  const text = stripPlainText(String(value));
  if (text === '') return null;
  return text.length > maxLength ? text.slice(0, maxLength) : text;
}

function toIsoString(value: Date | string | null): string | null {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toNumberOrNull(value: number | string | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function computeReplyRate(receivedInput: number, answeredInput: number): number | null {
  const received = Number(receivedInput);
  const answered = Number(answeredInput);
  if (!Number.isFinite(received) || received < 3) return null;
  const safeAnswered = Number.isFinite(answered) ? Math.max(0, answered) : 0;
  return Math.round((Math.min(safeAnswered, received) / received) * 100);
}

export function canViewMemberPreview(
  viewer: { username: string; roles: readonly string[] },
  targetUsername: string,
  status: string,
): boolean {
  if (viewer.username.toLowerCase() === targetUsername.toLowerCase()) return true;
  if (
    MEMBER_PREVIEW_VOLUNTEER_ROLES.some((role) => viewer.roles.includes(role))
  ) {
    return true;
  }
  return !(MEMBER_PREVIEW_INVISIBLE_STATUSES as readonly string[]).includes(status);
}

export function mapMemberPreviewBaseRow(row: MemberPreviewBaseRow): {
  status: string;
  member: MemberSearchResult;
  occupation: string | null;
  about_me: string | null;
  languages: string[];
  hosting: 'yes' | 'no' | null;
  comments_count: {
    total: number;
    positive: number;
    neutral: number;
    negative: number;
  };
} {
  const username = String(row.username);
  const encoded = encodeURIComponent(username);
  const displayName = row.display_name;
  const member: MemberSearchResult = {
    member_id: String(row.id),
    username,
    ...(displayName !== null && displayName !== undefined
      ? { display_name: displayName }
      : {}),
    city: row.city,
    country: row.country,
    age: toNumberOrNull(row.age),
    gender: row.gender,
    accommodation: row.accommodation,
    max_guests: toNumberOrNull(row.max_guests),
    hosting_interest: toNumberOrNull(row.hosting_interest),
    comment_count: Number(row.comment_count),
    positive_count: Number(row.positive_count),
    neutral_count: Number(row.neutral_count),
    negative_count: Number(row.negative_count),
    last_active: toIsoString(row.last_active),
    created: toIsoString(row.created),
    avatar_url: row.has_photo ? `/members/avatar/${encoded}/192` : null,
    profile_url: `/members/${encoded}`,
  };
  return {
    status: String(row.status),
    member,
    occupation: cleanNullableText(row.occupation, 200),
    about_me: cleanNullableText(row.about_me, 4000),
    languages: Array.isArray(row.languages)
      ? row.languages.filter((lang): lang is string => typeof lang === 'string')
      : [],
    hosting:
      row.accommodation === 'yes' || row.accommodation === 'no'
        ? row.accommodation
        : null,
    comments_count: {
      total: Number(row.comment_count),
      positive: Number(row.positive_count),
      neutral: Number(row.neutral_count),
      negative: Number(row.negative_count),
    },
  };
}

export function mapMemberPreviewPictureRow(
  row: MemberPreviewPictureRow,
): MemberPreviewPicture {
  const id = String(row.id);
  return {
    id,
    url: `/gallery/images/${encodeURIComponent(id)}/large`,
    thumb: `/gallery/images/${encodeURIComponent(id)}/medium`,
    title: row.title ?? null,
    width: toNumberOrNull(row.width),
    height: toNumberOrNull(row.height),
  };
}

export function mapExistingConversationRow(
  row: ExistingConversationRow,
): ExistingConversation {
  return {
    id: String(row.id),
    url: `/conversation/${encodeURIComponent(String(row.id))}`,
    status: row.folder ?? null,
  };
}

export function parseLegOptions(raw: string | null): MemberPreviewLeg | null {
  if (!raw) return null;
  if (/\bPrivate\b/.test(raw)) return null;
  return {
    id: '',
    lookingForHosts: /\bLookingForHosts\b/.test(raw),
  };
}

export function buildMemberPreview(
  options: MemberPreviewBuildOptions,
  data: MemberPreviewData,
  validatedLeg: MemberPreviewLeg | null,
): MemberPreview {
  const encoded = encodeURIComponent(data.member.username);
  const isSelf = options.viewerUsername.toLowerCase() === data.member.username.toLowerCase();
  const passedAway = data.status === 'PassedAway';
  const legId = validatedLeg ? validatedLeg.id : null;
  const inCtx = options.in;

  const canRequest =
    !isSelf &&
    !passedAway &&
    validatedLeg === null &&
    data.hosting === 'yes' &&
    inCtx !== 'request' &&
    inCtx !== 'invitation';
  const canMessage =
    !isSelf && !passedAway && validatedLeg === null && inCtx === null;
  const canInvite =
    !isSelf && !passedAway && validatedLeg !== null && validatedLeg.lookingForHosts;
  const canMessageLeg = !isSelf && !passedAway && validatedLeg !== null;

  return {
    member: data.member,
    occupation: data.occupation,
    about_me: data.about_me,
    languages: [...data.languages],
    hosting: data.hosting,
    reply_rate: data.reply_rate,
    comments_count: { ...data.comments_count },
    pictures: data.pictures.map((picture) => ({ ...picture })),
    profile_url: `/members/${encoded}`,
    actions: {
      can_request: canRequest,
      can_message: canMessage,
      can_invite: canInvite,
      can_message_leg: canMessageLeg,
      request_url: canRequest ? `/new/request/${encoded}` : null,
      message_url:
        canMessage || canMessageLeg ? `/new/message/${encoded}` : null,
      invite_url: canInvite && legId ? `/new/invitation/${legId}` : null,
    },
    existing_conversation: data.existing_conversation
      ? { ...data.existing_conversation }
      : null,
    context: {
      embed: options.embed,
      leg: legId,
      back: options.back,
      from: options.from,
      in: inCtx,
    },
  };
}

/** PostgreSQL member preview repository. */
export class PostgresMemberPreviewRepository implements MemberPreviewRepository {
  constructor(private readonly db: Queryable) {}

  async getPreview(username: string, viewerId: number): Promise<MemberPreviewData | null> {
    const baseSql = buildMemberPreviewQuery(username);
    const baseResult = await this.db.query<MemberPreviewBaseRow>(
      baseSql.text,
      baseSql.params,
    );
    const row = baseResult.rows[0];
    if (!row) return null;
    const mapped = mapMemberPreviewBaseRow(row);
    const memberId = Number(row.id);

    const picturesSql = buildMemberPreviewPicturesQuery(memberId);
    const picturesResult = await this.db.query<MemberPreviewPictureRow>(
      picturesSql.text,
      picturesSql.params,
    );

    const rateSql = buildMemberReplyRateQuery(memberId, 12);
    const rateResult = await this.db.query<MemberReplyRateRow>(
      rateSql.text,
      rateSql.params,
    );
    const rateRow = rateResult.rows[0];
    const replyRate = rateRow
      ? computeReplyRate(Number(rateRow.received), Number(rateRow.answered))
      : null;

    const conversationSql = buildExistingConversationQuery(viewerId, memberId);
    const conversationResult = await this.db.query<ExistingConversationRow>(
      conversationSql.text,
      conversationSql.params,
    );
    const conversationRow = conversationResult.rows[0];

    return {
      ...mapped,
      reply_rate: replyRate,
      pictures: picturesResult.rows.map(mapMemberPreviewPictureRow),
      existing_conversation: conversationRow
        ? mapExistingConversationRow(conversationRow)
        : null,
    };
  }

  async validateLeg(username: string, legId: number): Promise<MemberPreviewLeg | null> {
    const sql = buildMemberPreviewLegQuery(username, legId);
    const result = await this.db.query<MemberPreviewLegRow>(sql.text, sql.params);
    const row = result.rows[0];
    if (!row) return null;
    const parsed = parseLegOptions(row.options);
    if (!parsed) return null;
    return { id: String(row.id), lookingForHosts: parsed.lookingForHosts };
  }
}
