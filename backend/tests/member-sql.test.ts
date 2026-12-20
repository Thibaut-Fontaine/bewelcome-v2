import { describe, expect, it } from 'vitest';
import type { QueryResult, QueryResultRow } from 'pg';
import { PostgresMemberProfileRepository } from '../src/repositories/memberProfileRepository.js';
import { PostgresMemberSocialRepository } from '../src/repositories/memberSocialRepository.js';
import { PostgresPublicContentRepository } from '../src/repositories/publicContentRepository.js';
import { MEMBER_COMMENT_AUTHOR_STATUSES } from '../src/repositories/memberTypes.js';

class CaptureQueryable {
  public calls: Array<{ text: string; values: unknown[] }> = [];
  public handler: (text: string, values: unknown[]) => QueryResultRow[] = () => [];

  async query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<R>> {
    this.calls.push({ text, values });
    const rows = this.handler(text, values);
    return { rows: rows as R[], rowCount: rows.length, command: '', oid: 0, fields: [] };
  }

  get last() {
    return this.calls[this.calls.length - 1]!;
  }
}

function assertParameterized(text: string) {
  expect(text).not.toMatch(/'\s*\+\s*[A-Za-z_]/);
  expect(text).not.toContain('${');
  // User values must not be interpolated as SQL literals.
  expect(text).not.toMatch(/=\s*'[^']*'/);
  expect(text).not.toMatch(/ILIKE\s+'%/i);
}

describe('Postgres member profile repository SQL', () => {
  it('selects public/account columns by parameterized username/citext and maps rows', async () => {
    const db = new CaptureQueryable();
    db.handler = () => [
      {
        id: 42,
        username: 'alice',
        email: 'alice@example.com',
        status: 'Active',
        locale: 'en',
        name: 'Alice',
        short_name: 'Ali',
        hide_attribute: 4,
        show_name: true,
        show_age: false,
        show_gender: true,
        about_me: 'Bio',
        occupation: null,
        hobbies: null,
        books: null,
        music: null,
        movies: null,
        organizations: null,
        past_trips: null,
        planned_trips: null,
        please_bring: null,
        where_you_sleep: null,
        offer_guests: null,
        offer_hosts: null,
        getting_there: null,
        house_rules: null,
        max_length_of_stay: null,
        max_guests: 2,
        accommodation: 'yes',
        additional_accommodation_info: null,
        i_live_with: null,
        standard_offers: null,
        restrictions: null,
        gender: 'female',
        birthdate: '1990-01-02',
        firstname: null,
        secondname: null,
        lastname: null,
        birthyear: null,
        birthmonth: null,
        birthday: null,
        profile_language: 'en',
        created: '2020-01-01T00:00:00.000Z',
        updated: '2020-01-01T00:00:00.000Z',
      },
    ];
    const repo = new PostgresMemberProfileRepository(db);
    const profile = await repo.findProfileByUsername('alice');
    expect(db.last.text).toContain('FROM bw.members');
    expect(db.last.text).toContain('WHERE username = $1::citext');
    expect(db.last.values).toEqual(['alice']);
    assertParameterized(db.last.text);
    expect(profile).toMatchObject({
      id: 42,
      username: 'alice',
      shortName: 'Ali',
      hideAttribute: 4,
      showAge: false,
      aboutMe: 'Bio',
      accommodation: 'yes',
      maxGuests: 2,
    });
  });

  it('builds allowlisted parameterized UPDATE for profile patches', async () => {
    const db = new CaptureQueryable();
    db.handler = () => [{ id: 42, username: 'alice' }];
    const repo = new PostgresMemberProfileRepository(db);
    const now = new Date('2026-12-20T12:00:00.000Z');
    await repo.updateProfile(
      42,
      { aboutMe: 'New bio', maxGuests: 3, accommodation: 'no', 'bad; DROP TABLE bw.members--': 'x' } as never,
      now,
    );
    const sql = db.last.text;
    expect(sql).toMatch(/UPDATE bw\.members\s+SET/);
    expect(sql).toContain('about_me = $1');
    expect(sql).toContain('max_guests = $2');
    expect(sql).toContain('accommodation = $3::bw.accommodation_type');
    expect(sql).toContain('updated = $4');
    expect(sql).toContain('WHERE id = $5');
    expect(sql).not.toContain('DROP TABLE');
    expect(db.last.values).toEqual(['New bio', 3, 'no', now, 42]);
    assertParameterized(sql);
  });

  it('merges preference catalog defaults with stored values and upserts preferences parameterized', async () => {
    const db = new CaptureQueryable();
    db.handler = (text) => {
      if (text.includes('FROM bw.preference_catalog pc') && text.includes('LEFT JOIN')) {
        return [{ codename: 'ItemsPerPage', value: '20' }];
      }
      return [];
    };
    const repo = new PostgresMemberProfileRepository(db);
    const prefs = await repo.getMemberPreferences(42);
    expect(db.last.values).toEqual([42]);
    expect(db.last.text).toContain('LEFT JOIN bw.member_preferences');
    expect(db.last.text).toContain('mp.member_id = $1');
    expect(db.last.text).toContain('COALESCE(mp.value, pc.default_value)');
    expect(prefs).toEqual({ ItemsPerPage: '20' });
    assertParameterized(db.last.text);

    db.calls = [];
    await repo.setMemberPreferences(
      42,
      { ItemsPerPage: '50', PreferenceLocalTime: null },
      new Date('2026-12-20T12:00:00.000Z'),
    );
    expect(db.calls).toHaveLength(2);
    for (const call of db.calls) {
      expect(call.text).toContain('INSERT INTO bw.member_preferences');
      expect(call.text).toMatch(/ON CONFLICT \(member_id, preference_id\)\s+DO UPDATE/);
      expect(call.values).toHaveLength(4);
      expect(call.values[0]).toBe(42);
      expect(call.values[1]).toEqual(expect.any(String));
      expect(call.values[2] === null || typeof call.values[2] === 'string').toBe(true);
      expect(call.values[3]).toBeInstanceOf(Date);
      assertParameterized(call.text);
    }
    expect(db.calls.map((c) => c.values[1])).toEqual(['ItemsPerPage', 'PreferenceLocalTime']);
  });
});

describe('Postgres member social repository SQL', () => {
  it('lists visible comments with display-name SQL, author status filter and pagination params', async () => {
    const db = new CaptureQueryable();
    db.handler = (text) => {
      if (text.includes('COUNT(*)')) return [{ total: 1 }];
      return [
        {
          id: 5,
          to_member_id: 42,
          from_member_id: 43,
          from_username: 'bob',
          from_display_name: 'bob',
          to_username: 'alice',
          quality: 'positive',
          relations: 'friends',
          comment: 'Great',
          show_to_other_members: true,
          editing_allowed: true,
          created: '2026-12-01T10:00:00.000Z',
          updated: '2026-12-01T10:00:00.000Z',
        },
      ];
    };
    const repo = new PostgresMemberSocialRepository(db);
    const result = await repo.listComments({ toMemberId: 42, page: 2, perPage: 10 });
    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({ id: 5, fromDisplayName: 'bob', comment: 'Great' });
    const countCall = db.calls[0]!;
    const listCall = db.calls[1]!;
    expect(countCall.text).toContain('COUNT(*)');
    expect(countCall.values).toEqual([42, [...MEMBER_COMMENT_AUTHOR_STATUSES]]);
    expect(listCall.text).toContain('CASE');
    expect(listCall.text).toContain('short_name');
    expect(listCall.text).toContain('hide_attribute');
    expect(listCall.text).toContain('c.show_to_other_members = TRUE');
    expect(listCall.text).toContain('author.status::text = ANY($2::text[])');
    expect(listCall.text).toContain('LIMIT $3 OFFSET $4');
    expect(listCall.values).toEqual([42, [...MEMBER_COMMENT_AUTHOR_STATUSES], 10, 10]);
    assertParameterized(listCall.text);
  });

  it('scopes notes by owner and target member with escaped search and allowlisted order', async () => {
    const db = new CaptureQueryable();
    db.handler = (text) => (text.includes('COUNT(*)') ? [{ total: 0 }] : []);
    const repo = new PostgresMemberSocialRepository(db);
    await repo.listNotes({
      ownerMemberId: 42,
      memberId: 43,
      q: '50%_off',
      category: 'Home',
      order: 'oldest',
      page: 1,
      perPage: 20,
    });
    const listCall = db.calls[1]!;
    expect(listCall.text).toContain('n.owner_member_id = $1');
    expect(listCall.text).toContain('n.member_id = $2');
    expect(listCall.text).toContain('n.comment ILIKE $3');
    expect(listCall.text).toContain('n.category = $4');
    expect(listCall.text).toContain('ORDER BY n.created ASC, n.id ASC');
    expect(listCall.values).toEqual([42, 43, '%50\\%\\_off%', 'Home', 20, 0]);
    assertParameterized(listCall.text);
  });

  it('lists friendships with participant filter and confirmed-only for other viewers', async () => {
    const db = new CaptureQueryable();
    db.handler = (text) => (text.includes('COUNT(*)') ? [{ total: 0 }] : []);
    const repo = new PostgresMemberSocialRepository(db);
    await repo.listFriendships({ memberId: 42, viewerId: 42, page: 1, perPage: 20 });
    expect(db.calls[1]!.text).toContain('(f.left_id = $1 OR f.right_id = $1)');
    expect(db.calls[1]!.text).not.toContain('f.confirmed IS NOT NULL');
    expect(db.calls[1]!.values).toEqual([42, 20, 0]);
    db.calls = [];
    await repo.listFriendships({ memberId: 42, viewerId: 44, page: 1, perPage: 20 });
    expect(db.calls[1]!.text).toContain(
      '(f.confirmed IS NOT NULL OR f.left_id = $2 OR f.right_id = $2)',
    );
    expect(db.calls[1]!.values).toEqual([42, 44, 20, 0]);
    expect(db.calls[0]!.values).toEqual([42, 44]);
    assertParameterized(db.calls[1]!.text);
  });

  it('lists visitors self-scoped with display-name SQL and parameterized pagination', async () => {
    const db = new CaptureQueryable();
    db.handler = (text) => (text.includes('COUNT(*)') ? [{ total: 0 }] : []);
    const repo = new PostgresMemberSocialRepository(db);
    await repo.listVisitors({ memberId: 42, page: 1, perPage: 20 });
    expect(db.calls[1]!.text).toContain('pv.member_id = $1');
    expect(db.calls[1]!.text).toContain('ORDER BY pv.created DESC, pv.id DESC');
    expect(db.calls[1]!.values).toEqual([42, 20, 0]);
    assertParameterized(db.calls[1]!.text);
  });
});

describe('Postgres public content repository SQL', () => {
  it('loads FAQ category and active FAQs by id or word_code', async () => {
    const db = new CaptureQueryable();
    db.handler = (text) => {
      if (text.includes('FROM bw.faq_categories')) {
        return [{ id: 1, word_code: 'faq.general', description: 'General', sort_order: 1 }];
      }
      return [
        {
          id: 11,
          category_id: 1,
          word_code: 'faq.how',
          question: 'How?',
          answer: 'Like this.',
          active: true,
          sort_order: 1,
        },
      ];
    };
    const repo = new PostgresPublicContentRepository(db);
    const category = await repo.getFaqCategory('faq.general');
    expect(category).toMatchObject({ id: '1', word_code: 'faq.general' });
    expect(category?.faqs[0]).toMatchObject({ id: '11', question: 'How?', active: true });
    expect(db.calls[0]!.text).toContain('id::text = $1 OR lower(word_code) = lower($1)');
    expect(db.calls[0]!.text).toContain("lower(word_code) = lower('faq.' || $1)");
    expect(db.calls[0]!.values).toEqual(['faq.general']);
    expect(db.calls[1]!.text).toContain('WHERE category_id = $1 AND active = TRUE');
    expect(db.calls[1]!.values).toEqual([1]);
    assertParameterized(db.calls[1]!.text);

    db.calls = [];
    const slugCategory = await repo.getFaqCategory('general');
    expect(slugCategory).toMatchObject({ id: '1', word_code: 'faq.general' });
    expect(db.calls[0]!.values).toEqual(['general']);
    assertParameterized(db.calls[0]!.text);
  });

  it('looks up community news comments by id and filters deleted parents', async () => {
    const db = new CaptureQueryable();
    const repo = new PostgresPublicContentRepository(db);
    await repo.findCommunityNewsCommentById(2);
    expect(db.calls[0]!.text).toContain('WHERE c.id = $1 AND c.deleted IS NULL');
    expect(db.calls[0]!.values).toEqual([2]);
    assertParameterized(db.calls[0]!.text);
  });

  it('lists public community news only with parameterized pagination and detail/comments queries', async () => {
    const db = new CaptureQueryable();
    db.handler = (text) => {
      if (text.includes('COUNT(*)')) return [{ total: 0 }];
      return [];
    };
    const repo = new PostgresPublicContentRepository(db);
    await repo.listCommunityNews({ page: 1, perPage: 20 });
    expect(db.calls[1]!.text).toContain('n.public = TRUE');
    expect(db.calls[1]!.text).toContain('ORDER BY n.created_at DESC, n.id DESC');
    expect(db.calls[1]!.text).toContain('LIMIT $1 OFFSET $2');
    expect(db.calls[1]!.values).toEqual([20, 0]);
    assertParameterized(db.calls[1]!.text);

    db.calls = [];
    await repo.getCommunityNews(5);
    expect(db.calls[0]!.text).toContain('n.public = TRUE');
    expect(db.calls[0]!.text).toContain('n.id = $1');
    expect(db.calls[0]!.values).toEqual([5]);

    db.calls = [];
    await repo.listCommunityNewsComments(5);
    expect(db.calls[0]!.text).toContain('c.community_news_id = $1');
    expect(db.calls[0]!.text).toContain('c.deleted IS NULL');
    expect(db.calls[0]!.values).toEqual([5]);
  });

  it('creates community news comment with parameterized insert', async () => {
    const db = new CaptureQueryable();
    db.handler = (text) => {
      if (text.includes('INSERT INTO bw.community_news_comments')) return [{ id: 9 }];
      return [
        {
          id: 9,
          community_news_id: 5,
          parent_id: null,
          author_id: 42,
          author_username: 'alice',
          author_name: 'Alice',
          title: 'Hi',
          text: 'Hello',
          created_at: '2026-12-20T12:00:00.000Z',
          deleted: null,
        },
      ];
    };
    const repo = new PostgresPublicContentRepository(db);
    const now = new Date('2026-12-20T12:00:00.000Z');
    const created = await repo.createCommunityNewsComment({
      newsId: 5,
      authorId: 42,
      title: 'Hi',
      text: 'Hello',
      parentId: null,
      now,
    });
    expect(db.calls[0]!.text).toContain('INSERT INTO bw.community_news_comments');
    expect(db.calls[0]!.values).toEqual([5, 42, 'Hi', 'Hello', null, now]);
    expect(created).toMatchObject({ id: '9', text: 'Hello', deleted: false });
    assertParameterized(db.calls[0]!.text);
  });
});
