import { describe, expect, it } from 'vitest';
import { memberDisplayNameSql, type SqlQuery } from '../src/repositories/sqlUtils.js';
import {
  MEMBER_SUGGESTION_STATUSES,
  buildMemberSuggestionsQuery,
} from '../src/search/memberSuggestions.js';
import {
  buildExistingConversationQuery,
  buildMemberPreviewLegQuery,
  buildMemberPreviewPicturesQuery,
  buildMemberPreviewQuery,
  buildMemberReplyRateQuery,
  computeReplyRate,
} from '../src/search/memberPreview.js';
import {
  buildWikiSearchQuery,
  wikiCreateUrl,
  wikiPageTitle,
  wikiPageUrl,
  wikiSnippet,
} from '../src/search/wikiSearch.js';
import {
  buildGroupCategoriesQuery,
  buildGroupSearchCountQuery,
  buildGroupSearchItemsQuery,
} from '../src/search/groupsSearch.js';
import type { GroupSearchQuery } from '../src/search/groupsSearch.js';
import {
  buildForumSearchCountQuery,
  buildForumSearchItemsQuery,
  isForumModerator,
} from '../src/search/forumsSearch.js';
import type { ForumSearchQuery } from '../src/search/forumsSearch.js';
import {
  buildActivitySearchCountQuery,
  buildActivitySearchItemsQuery,
} from '../src/search/activitiesSearch.js';
import type { ActivitySearchQuery } from '../src/search/activitiesSearch.js';
import {
  buildInboxSearchCountQuery,
  buildInboxSearchItemsQuery,
  inboxSnippet,
} from '../src/search/inboxSearch.js';
import type { InboxSearchQuery } from '../src/search/inboxSearch.js';

function assertParameterized(sql: SqlQuery, forbidden = ['DROP', '--']) {
  for (const token of forbidden) {
    expect(sql.text).not.toContain(token);
  }
  // Every presence of a user-controlled placeholder must be backed by params.
  const maxPlaceholder = Math.max(
    0,
    ...[...sql.text.matchAll(/\$(\d+)/g)].map((match) => Number(match[1])),
  );
  expect(sql.params.length).toBe(maxPlaceholder);
}

const MALICIOUS = "Ber%_' OR 1=1; DROP TABLE bw.members; --";

function baseGroupQuery(overrides: Partial<GroupSearchQuery> = {}): GroupSearchQuery {
  return {
    name: '',
    nameParts: [],
    category: null,
    location: null,
    locationName: null,
    order: 'nameasc',
    page: 1,
    perPage: 30,
    archived: false,
    distance: 0,
    ...overrides,
  };
}

function baseForumQuery(overrides: Partial<ForumSearchQuery> = {}): ForumSearchQuery {
  return {
    q: 'hosting',
    page: 1,
    perPage: 30,
    viewerId: 42,
    isModerator: false,
    ...overrides,
  };
}

function baseActivityQuery(overrides: Partial<ActivitySearchQuery> = {}): ActivitySearchQuery {
  return { q: 'hike', page: 1, perPage: 20, ...overrides };
}

function baseInboxQuery(overrides: Partial<InboxSearchQuery> = {}): InboxSearchQuery {
  return {
    viewerId: 42,
    q: 'hello',
    folder: 'conversations',
    page: 1,
    perPage: 20,
    initiator: 2,
    unreadOnly: false,
    ...overrides,
  };
}

describe('member suggestions SQL', () => {
  it('parameterizes term/mode/limit and uses allowed active statuses', () => {
    const contains = buildMemberSuggestionsQuery({
      term: MALICIOUS,
      mode: 'contains',
      limit: 10,
    });
    expect(contains.text).toContain('bw.members');
    expect(contains.text).toContain("ILIKE $1");
    expect(contains.text).toContain("ESCAPE '\\'");
    expect(contains.text).toContain('ORDER BY');
    expect(contains.text).toMatch(/DESC/);
    expect(contains.params[0]).toBe(`%${MALICIOUS.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')}%`);
    expect(contains.params[1]).toBe(10);
    for (const status of MEMBER_SUGGESTION_STATUSES) {
      expect(contains.text).toContain(`'${status}'`);
    }
    assertParameterized(contains);

    const starts = buildMemberSuggestionsQuery({ term: 'al', mode: 'starts_with', limit: 20 });
    expect(starts.text).toMatch(/ASC/);
    expect(starts.params[0]).toBe('al%');
    expect(starts.params[1]).toBe(20);
    expect(starts.text).not.toBe(contains.text);
  });
});

describe('member preview SQL', () => {
  it('selects only public/member fields and enforces hidden attribute bits', () => {
    const query = buildMemberPreviewQuery('alice');
    expect(query.text).toContain('bw.members');
    expect(query.text).toContain('username = $1::citext');
    expect(query.text).toContain(memberDisplayNameSql('m'));
    expect(query.text).not.toContain('m.name AS display_name');
    expect(query.text).toMatch(/hide_attribute, 0\) & 4/);
    expect(query.text).toMatch(/hide_attribute, 0\) & 2/);
    expect(query.text).toContain('show_to_other_members = true');
    expect(query.text).toContain('bw.member_profile_translations');
    expect(query.text.toLowerCase()).not.toContain('email');
    expect(query.text.toLowerCase()).not.toContain('birthdate AS');
    assertParameterized(query);
  });

  it('builds pictures, reply-rate, conversation and leg queries with parameters', () => {
    const pictures = buildMemberPreviewPicturesQuery(42);
    expect(pictures.text).toContain('bw.gallery_images');
    expect(pictures.text).toContain('LIMIT 40');
    expect(pictures.params).toEqual([42]);

    const rate = buildMemberReplyRateQuery(42);
    expect(rate.text).toContain('WITH RECURSIVE');
    expect(rate.text).toContain('bw.messages');
    expect(rate.text).toContain('request_id IS NOT NULL');
    expect(rate.params).toEqual([42, 12]);
    expect(computeReplyRate(0, 0)).toBeNull();
    expect(computeReplyRate(2, 2)).toBeNull();
    expect(computeReplyRate(4, 3)).toBe(75);

    const conversation = buildExistingConversationQuery(42, 43);
    expect(conversation.text).toContain('bw.conversations');
    expect(conversation.text).toContain('conversation_participants');
    expect(conversation.params).toContain(42);
    expect(conversation.params).toContain(43);

    const leg = buildMemberPreviewLegQuery('alice', 9);
    expect(leg.text).toContain('bw.trip_legs');
    expect(leg.text).toContain('removed IS NULL');
    expect(leg.text).toContain('tr.deleted IS NULL');
    expect(leg.params).toEqual([9, 'alice']);
  });
});

describe('wiki search SQL and helpers', () => {
  it('uses latest published global pages excluding Group_% with escaped LIKE and bounded limits', () => {
    const query = buildWikiSearchQuery(MALICIOUS, 50);
    expect(query.text).toContain('DISTINCT ON (w.pagename)');
    expect(query.text).toContain("w.scope = 'global'");
    expect(query.text).toContain("w.pagename NOT LIKE 'Group\\_%'");
    expect(query.text).toContain("status = 'published'");
    expect(query.text).toContain('ORDER BY pagename, version DESC');
    expect(query.text).toContain("ILIKE $1 ESCAPE '\\'");
    expect(query.text).toContain('LIMIT $2::int');
    expect(query.params[1]).toBe(50);
    expect(String(query.params[0])).toContain('\\%');
    expect(String(query.params[0])).toContain('\\_');
    assertParameterized(query);
  });

  it('builds titles/urls/create urls and snippets per legacy semantics', () => {
    expect(wikiPageTitle('Hosting_tips')).toBe('Hosting tips');
    expect(wikiPageUrl('Hosting_tips')).toBe('/wiki/Hosting_tips');
    expect(wikiCreateUrl('', false)).toBeNull();
    expect(wikiCreateUrl('New page', false)).toBe('/wiki/New_page/create');
    expect(wikiCreateUrl('New/page', false)).toBeNull();
    expect(wikiCreateUrl('Exact', true)).toBeNull();
    expect(wikiCreateUrl('Group My Group', false)).toBe('/wiki/Group_MyGroup/create');
    const snippet = wikiSnippet('Some long text about hosting travellers in Berlin.', 'hosting', false);
    expect(snippet).toContain('Some long text');
    expect(wikiSnippet('', 'x', false)).toBe('');
  });
});

describe('group search SQL', () => {
  it('queries approved groups, archived toggle, unfiltered agora exclusion, name parts/category/location and binds values', () => {
    const unfiltered = buildGroupSearchItemsQuery(baseGroupQuery(), { limit: 30, offset: 0 });
    expect(unfiltered.text).toContain('g.approved = 1');
    expect(unfiltered.text).toContain("g.name NOT LIKE '[Archived] %'");
    expect(unfiltered.text).toContain('g.id <> 0');
    expect(unfiltered.text).toContain('LIMIT');
    expect(unfiltered.text).toContain('OFFSET');
    assertParameterized(unfiltered);

    const filtered = buildGroupSearchItemsQuery(
      baseGroupQuery({
        name: 'Hiking Berlin',
        nameParts: ['Hiking', 'Berlin'],
        category: 3,
        location: 2950159,
        locationName: 'Berlin',
        order: 'membersdesc',
        archived: true,
        distance: 25,
      }),
      { limit: 10, offset: 10 },
    );
    expect(filtered.text).toContain('g.name LIKE');
    expect(filtered.text).toContain('unnest');
    expect(filtered.text).toContain('bw.group_group_categories');
    expect(filtered.text).toContain('ST_DWithin');
    expect(filtered.text).toContain('bw.group_memberships');
    expect(filtered.text).toContain('l.geoname_id');
    expect(filtered.text).toMatch(/ORDER BY[\s\S]*member_count DESC/);
    expect(filtered.params).toContain(3);
    expect(filtered.params).toContain(2950159);
    expect(filtered.params).toContain(10);
    expect(filtered.params).toContain(10);
    expect(filtered.text).not.toContain('g.id <> 0');

    const count = buildGroupSearchCountQuery(baseGroupQuery({ name: 'x', nameParts: ['x'] }));
    expect(count.text).toContain('count(*)');
    expect(count.text).toContain('g.approved = 1');
    assertParameterized(count);

    const categories = buildGroupCategoriesQuery();
    expect(categories.text).toContain('bw.group_categories');
    expect(categories.text).toContain('bw.group_category_translations');
  });

  it('allowlists all order choices and rejects unknown order values', () => {
    for (const order of [
      'nameasc',
      'namedesc',
      'membersasc',
      'membersdesc',
      'actasc',
      'actdesc',
      'createdasc',
      'createddesc',
    ] as const) {
      const query = buildGroupSearchItemsQuery(baseGroupQuery({ order }), { limit: 30, offset: 0 });
      expect(query.text).toContain('ORDER BY');
    }
    expect(() =>
      buildGroupSearchItemsQuery(
        baseGroupQuery({ order: 'bad' as unknown as GroupSearchQuery['order'] }),
        { limit: 30, offset: 0 },
      ),
    ).toThrow();
  });
});

describe('forum search SQL', () => {
  it('enforces post/thread/group visibility and binds keyword/viewer for non-moderators', () => {
    const query = buildForumSearchItemsQuery(baseForumQuery(), { limit: 30, offset: 0 });
    expect(query.text).toContain('bw.forum_posts');
    expect(query.text).toContain('bw.forum_threads');
    expect(query.text).toContain("fp.deleted = 'NotDeleted'");
    expect(query.text).toContain("ft.deleted = 'NotDeleted'");
    expect(query.text).toContain("'NoRestriction'");
    expect(query.text).toContain("'MembersOnly'");
    expect(query.text).toContain("'GroupOnly'");
    expect(query.text).toContain("status = 'In'");
    expect(query.text).toContain('g.members_only');
    expect(query.text).not.toContain("'ModeratorOnly'");
    expect(query.text).toContain("phraseto_tsquery('simple', unaccent($1))");
    expect(query.text).toContain(memberDisplayNameSql('author'));
    expect(query.text).not.toContain('author.name AS author_name');
    expect(query.text).toContain('ORDER BY fp.created DESC, fp.id DESC');
    expect(query.params).toContain('hosting');
    expect(query.params).toContain(42);
    assertParameterized(query);

    const count = buildForumSearchCountQuery(baseForumQuery());
    expect(count.text).toContain('count(*)');
    expect(count.params).toContain(42);
  });

  it('moderators bypass deleted/visibility filters and role derivation is allowlisted', () => {
    const moderator = buildForumSearchItemsQuery(
      baseForumQuery({ isModerator: true }),
      { limit: 30, offset: 0 },
    );
    expect(moderator.text).not.toContain("fp.deleted = 'NotDeleted'");
    expect(moderator.text).not.toContain('gm.status');
    expect(moderator.params).toEqual(['hosting', 30, 0]);
    expect(isForumModerator(['ROLE_USER', 'ROLE_ADMIN_FORUMMODERATOR'])).toBe(true);
    expect(isForumModerator(['ROLE_USER', 'ROLE_ADMIN_ADMIN'])).toBe(true);
    expect(isForumModerator(['ROLE_USER', 'ROLE_ADMIN'])).toBe(false);
    expect(isForumModerator(['ROLE_USER', 'ROLE_ADMIN_WORDS', 'ROLE_ADMIN'])).toBe(false);
    expect(isForumModerator(['ROLE_USER'])).toBe(false);
  });
});

describe('activity search SQL', () => {
  it('filters active non-ended activities by escaped keyword fields and binds values', () => {
    const query = buildActivitySearchItemsQuery(baseActivityQuery({ q: MALICIOUS }), {
      limit: 20,
      offset: 0,
    });
    expect(query.text).toContain('bw.activities');
    expect(query.text).toContain('a.status = 0');
    expect(query.text).toContain('a.ends >= now() OR a.starts >= now()');
    expect(query.text).toContain('a.search_text ILIKE $1');
    expect(query.text).not.toContain('a.title ILIKE');
    expect(query.text).toContain('l.name ILIKE $1');
    expect(query.text).toContain('c.name ILIKE $1');
    expect(query.text).toContain("ESCAPE '\\'");
    expect(query.text).toContain(memberDisplayNameSql('cb'));
    expect(query.text).not.toContain('cb.name AS created_by_name');
    expect(query.text).toContain('ORDER BY a.starts ASC, a.id ASC');
    expect(String(query.params[0])).toContain('\\%');
    assertParameterized(query);

    const count = buildActivitySearchCountQuery(baseActivityQuery());
    expect(count.text).toContain('count(*)');
    expect(count.text).toContain('a.status = 0');
  });
});

describe('inbox search SQL', () => {
  it('scopes to viewer, applies folder/initiator/unread/search conditions and binds values', () => {
    const query = buildInboxSearchItemsQuery(
      baseInboxQuery({ q: 'hello berlin', folder: 'requests', initiator: 3, unreadOnly: true }),
      { limit: 20, offset: 20 },
    );
    expect(query.text).toContain('bw.messages');
    expect(query.text).toContain('bw.subjects');
    expect(query.text).toContain('bw.hosting_requests');
    expect(query.text).toContain('m.sender_id = $1 OR m.receiver_id = $1');
    expect(query.text).toContain('hr.invite_for_leg_id IS NULL');
    expect(query.text).toContain('m.initiator_id IS DISTINCT FROM $1');
    expect(query.text).toContain('m.receiver_id = $1 AND m.first_read IS NULL');
    expect(query.text).toContain("to_tsquery('simple', $2)");
    expect(query.text).toContain('s.search_vector AS subject_search_vector');
    expect(query.text).toContain("bm.subject_search_vector @@ to_tsquery('simple', $2)");
    expect(query.text).toContain(memberDisplayNameSql('sender'));
    expect(query.text).toContain(memberDisplayNameSql('receiver'));
    expect(query.text).toContain(memberDisplayNameSql('p'));
    expect(query.text).not.toContain('sender.name AS sender_name');
    expect(query.text).not.toContain('receiver.name AS receiver_name');
    expect(query.text).not.toContain('COALESCE(p.name, p.username::text)');
    expect(query.text).toContain("'s' ||");
    expect(query.text).toContain("'m' ||");
    expect(query.text).toContain('ORDER BY t.created DESC, t.id DESC');
    expect(query.params).toContain(42);
    expect(query.params).toContain('hello:* & berlin:*');
    expect(query.params).toContain(20);
    assertParameterized(query);

    const count = buildInboxSearchCountQuery(baseInboxQuery({ q: '' }));
    expect(count.text).toContain('count(*)');
    expect(count.text).not.toContain('to_tsquery');
  });

  it('handles each folder branch, deleted visibility and builds snippets', () => {
    for (const folder of [
      'conversations',
      'messages',
      'requests',
      'invitations',
      'spam',
      'deleted',
    ] as const) {
      const query = buildInboxSearchItemsQuery(baseInboxQuery({ folder }), {
        limit: 20,
        offset: 0,
      });
      assertParameterized(query);
    }
    const deleted = buildInboxSearchItemsQuery(baseInboxQuery({ folder: 'deleted' }), {
      limit: 20,
      offset: 0,
    });
    expect(deleted.text).toContain('receiverdeleted');
    expect(deleted.text).toContain('senderdeleted');
    expect(deleted.text).toContain('m.delete_request');
    const spam = buildInboxSearchItemsQuery(baseInboxQuery({ folder: 'spam' }), {
      limit: 20,
      offset: 0,
    });
    expect(spam.text).toContain('SpamSayMember');
    expect(spam.text).toContain('SpamBlkWord');
    expect(spam.text).not.toContain('m.spam_info IS NOT NULL');
    expect(inboxSnippet('Hello there, this is a long message about hosting.', 'hosting')).toContain(
      'hosting',
    );
  });
});
