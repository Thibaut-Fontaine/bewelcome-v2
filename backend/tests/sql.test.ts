import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  escapeLikePattern,
  memberDisplayNameSql,
  type SqlQuery,
} from '../src/repositories/sqlUtils.js';
import {
  buildLocationPlacesExactQuery,
  buildLocationPlacesPrefixQuery,
  mapLocationRow,
  primaryLocationTerm,
  splitLocationTerm,
  LOCATION_PLACE_EXACT_LIMIT,
  LOCATION_PLACE_PREFIX_LIMIT,
} from '../src/repositories/locationSql.js';
import {
  buildMemberSearchCountQuery,
  buildMemberSearchItemsQuery,
  mapMemberSearchRow,
  type MemberSearchRow,
} from '../src/repositories/memberSearchSql.js';
import {
  MEMBER_COMMENT_AUTHOR_STATUSES,
  type MemberSearchQuery,
} from '../src/repositories/memberTypes.js';

const MALICIOUS_TERM = "Ber%'; DROP TABLE bw.members; --";
const LEGACY_COMMENT_AUTHOR_STATUSES = [
  'Active',
  'ActiveHidden',
  'AskToLeave',
  'ChoiceInactive',
  'OutOfRemind',
  'SuspendedBeta',
  'Pending',
] as const;
const COMMENT_AUTHOR_PREDICATE = `author.status IN (${LEGACY_COMMENT_AUTHOR_STATUSES.map(
  (status) => `'${status}'`,
).join(', ')})`;

function baseQuery(overrides: Partial<MemberSearchQuery> = {}): MemberSearchQuery {
  return {
    location: 'Berlin',
    keywords: null,
    distance: 20,
    groups: [],
    languages: [],
    minAge: null,
    maxAge: null,
    gender: [],
    canHost: 1,
    lastActive: 24,
    order: 6,
    direction: 2,
    page: 1,
    items: 20,
    accommodationYes: true,
    accommodationNo: true,
    offersDinner: false,
    offersTour: false,
    accessible: false,
    hasProfilePicture: false,
    hasAboutMe: false,
    noSmoking: false,
    noAlcohol: false,
    noDrugs: false,
    hasComments: false,
    showMap: false,
    showOptions: true,
    locationFullname: 'Berlin, Germany',
    locationName: 'Berlin',
    locationGeonameId: 2950159,
    locationLatitude: 52.52437,
    locationLongitude: 13.41053,
    locationAdminUnit: false,
    showOnMap: false,
    minLatitude: null,
    minLongitude: null,
    maxLatitude: null,
    maxLongitude: null,
    authenticated: false,
    ...overrides,
  };
}

function orderByClause(text: string): string {
  const marker = '\nORDER BY ';
  const start = text.indexOf(marker);
  if (start === -1) return '';
  const rest = text.slice(start + marker.length);
  const end = rest.indexOf('\nLIMIT ');
  return end === -1 ? rest : rest.slice(0, end);
}

function expectSafeQuery(sql: SqlQuery, forbidden: string[]): void {
  expect(Array.isArray(sql.params)).toBe(true);
  for (const fragment of forbidden) {
    expect(sql.text).not.toContain(fragment);
  }
}

describe('escapeLikePattern', () => {
  it('escapes backslash, percent and underscore for LIKE/ILIKE with ESCAPE backslash', () => {
    expect(escapeLikePattern('100%_a\\b')).toBe('100\\%\\_a\\\\b');
  });
});

describe('location term parsing', () => {
  it('splits comma-separated hierarchy and trims/filters empty parts', () => {
    expect(splitLocationTerm(' Berlin , , Land Berlin ,Germany ')).toEqual([
      'Berlin',
      'Land Berlin',
      'Germany',
    ]);
    expect(splitLocationTerm(' , , ')).toEqual([]);
    expect(splitLocationTerm('Berlin')).toEqual(['Berlin']);
  });

  it('uses the first segment as the primary term', () => {
    expect(primaryLocationTerm(' , Berlin, Germany')).toBe('Berlin');
    expect(primaryLocationTerm('')).toBe('');
  });
});

describe('location SQL builders', () => {
  it('builds a parameterized prefix query with PostGIS ST_Y/ST_X and translations', () => {
    const sql = buildLocationPlacesPrefixQuery('  Ber  ');

    expect(sql.text).toContain('bw.locations l');
    expect(sql.text).toContain('ST_Y(l.coordinates::geometry)::float8 AS latitude');
    expect(sql.text).toContain('ST_X(l.coordinates::geometry)::float8 AS longitude');
    expect(sql.text).toContain('COALESCE(l.country_code, c.country_code) AS country_code');
    expect(sql.text).toContain('bw.location_translations lt');
    expect(sql.text).toContain("l.feature_class = 'P'");
    expect(sql.text).toContain("ILIKE $2 ESCAPE '\\'");
    expect(sql.text).toContain('LIMIT $3::int');
    expect(sql.params).toEqual(['ber', 'Ber%', LOCATION_PLACE_PREFIX_LIMIT]);
  });

  it('keeps user input out of the SQL text and escapes LIKE wildcards', () => {
    const sql = buildLocationPlacesPrefixQuery(MALICIOUS_TERM);

    expectSafeQuery(sql, ['DROP TABLE', 'bw.members; --', MALICIOUS_TERM]);
    expect(sql.text).not.toContain('DROP');
    expect(sql.params[0]).toBe(MALICIOUS_TERM.toLowerCase());
    expect(sql.params[1]).toBe(
      "Ber\\%'; DROP TABLE bw.members; --%",
    );
    expect(sql.text).toContain('$1');
    expect(sql.text).toContain('$2');
    expect(sql.text).toContain('$3');
  });

  it('enforces the prefix limit allowlist (1..25)', () => {
    expect(LOCATION_PLACE_PREFIX_LIMIT).toBe(25);
    expect(() => buildLocationPlacesPrefixQuery('Ber', 0)).toThrow(RangeError);
    expect(() => buildLocationPlacesPrefixQuery('Ber', 26)).toThrow(RangeError);
    expect(() => buildLocationPlacesPrefixQuery('Ber', 1.5)).toThrow(RangeError);
    expect((buildLocationPlacesPrefixQuery('Ber', 10).params[2])).toBe(10);
  });

  it('rejects an empty primary term in the builder', () => {
    expect(() => buildLocationPlacesPrefixQuery(' , ')).toThrow(RangeError);
    expect(() => buildLocationPlacesExactQuery('')).toThrow(RangeError);
  });

  it('builds a parameterized exact query limited to 100 without prefix wildcards', () => {
    const sql = buildLocationPlacesExactQuery(MALICIOUS_TERM);

    expect(LOCATION_PLACE_EXACT_LIMIT).toBe(100);
    expect(sql.text).toContain('lower(l.name) = (SELECT t FROM term)');
    expect(sql.text).toContain('lower(lt.name) = (SELECT t FROM term)');
    expect(sql.text).not.toContain('ILIKE');
    expect(sql.text).toContain('LIMIT $2::int');
    expect(sql.params).toEqual([MALICIOUS_TERM.toLowerCase(), 100]);
    expectSafeQuery(sql, ['DROP TABLE', MALICIOUS_TERM]);
    expect(() => buildLocationPlacesExactQuery('Berlin', 101)).toThrow(RangeError);
  });

  it('maps location rows to the LocationSuggestion API shape', () => {
    const suggestion = mapLocationRow(
      {
        id: '2950159',
        name: 'Berlin#Land Berlin#Germany',
        latitude: 52.52437,
        longitude: 13.41053,
        country_code: null,
      },
      'search.places',
    );

    expect(suggestion).toEqual({
      type: 'search.places',
      isAdminUnit: false,
      id: '2950159',
      name: 'Berlin#Land Berlin#Germany',
      latitude: 52.52437,
      longitude: 13.41053,
      countryCode: null,
    });
  });
});

describe('legacy member display name SQL', () => {
  it('prefers short_name, honors NAME_HIDDEN bit 1, and falls back to username', () => {
    const expression = memberDisplayNameSql('m');
    expect(expression).toContain("COALESCE(m.short_name, '') <> ''");
    expect(expression).toContain('(COALESCE(m.hide_attribute, 0) & 1) = 0');
    expect(expression).toContain("btrim(m.name) <> ''");
    expect(expression).toContain('ELSE m.username::text');
    expect(expression.indexOf('short_name')).toBeLessThan(
      expression.indexOf('hide_attribute'),
    );
  });
});

describe('member search SQL builders', () => {
  it('builds count and items queries from schema-correct tables and columns', () => {
    const count = buildMemberSearchCountQuery(baseQuery());
    const items = buildMemberSearchItemsQuery(baseQuery(), { limit: 20, offset: 0 });

    for (const sql of [count, items]) {
      expect(sql.text).toContain('WITH picked AS');
      expect(sql.text).toContain('FROM bw.locations l');
      expect(sql.text).toContain('WHERE l.geoname_id = $1::int');
      expect(sql.text).toContain('FROM bw.member_addresses ma');
      expect(sql.text).toContain('ma.member_id = m.id AND ma.active');
      expect(sql.text).toContain('LEFT JOIN bw.locations l ON l.id = a.location_id');
      expect(sql.text).toContain("m.status IN ('Active', 'OutOfRemind')");
      expect(sql.text).toContain('m.max_guests >= $2::int');
      expect(sql.text).toContain("m.accommodation IN ('yes', 'no')");
      // distance=20 > 0: PostGIS radius branch
      expect(sql.text).toContain('ST_DWithin(');
      expect(sql.text).toContain('l.coordinates,');
      expect(sql.text).toContain('ST_SetSRID(ST_MakePoint(');
      expect(sql.text).toContain('4326)::geography');
      expect(sql.text).not.toContain('m.email');
      expect(sql.text).not.toContain('birthdate AS');
    }
    expect(count.text).toContain('SELECT count(*)::int AS total FROM filtered');
    expect(items.text).toContain('FROM filtered f');
    expect(items.text).toContain(memberDisplayNameSql('f'));
    expect(items.text).not.toContain('f.name AS display_name');
    expect(count.text).toContain('m.short_name');
    expect(items.text).toContain('LIMIT $');
    expect(items.text).toContain('OFFSET $');
    expect(count.params).toContain(2950159);
    expect(items.params).toContain(20);
    expect(items.params).toContain(0);
    expect(count.params).toContain(13.41053);
    expect(count.params).toContain(52.52437);
  });

  it('parameterizes keywords and escaping without interpolating user input', () => {
    const keyword = "yoga%_'; DROP TABLE bw.members; --";
    const query = baseQuery({
      keywords: keyword,
      locationFullname: MALICIOUS_TERM,
      location: MALICIOUS_TERM,
      locationName: MALICIOUS_TERM,
    });
    const count = buildMemberSearchCountQuery(query);
    const items = buildMemberSearchItemsQuery(query, { limit: 20, offset: 0 });

    const escapedPattern = `%${escapeLikePattern(keyword)}%`;
    const patternIndex = count.params.indexOf(escapedPattern);
    const keywordIndex = count.params.indexOf(keyword);
    expect(patternIndex).toBeGreaterThanOrEqual(0);
    expect(keywordIndex).toBeGreaterThanOrEqual(0);

    for (const sql of [count, items]) {
      expectSafeQuery(sql, ['DROP TABLE', 'yoga%_', '--', 'SELECT *']);
      expect(sql.text).toContain(`ILIKE $${patternIndex + 1} ESCAPE '\\'`);
      expect(sql.text).toContain('m.search_vector_full @@ plainto_tsquery');
      expect(sql.text).toContain("plainto_tsquery('simple', unaccent($");
      expect(sql.text).toContain(`unaccent($${keywordIndex + 1})`);
      expect(sql.text).toContain('bw.member_profile_translations t');
      expect(sql.text).toContain('t.search_vector @@ plainto_tsquery');
      expect(sql.params).toContain(escapedPattern);
      expect(sql.params).toContain(keyword);
    }
    // Display-only picker echoes (location, location_fullname, location_name) are not bound at all.
    expect(count.params).not.toContain('Berlin');
    expect(items.params).not.toContain(MALICIOUS_TERM);
    // Count query still has the same filter params as items (minus order/pagination params).
    expect(count.params.slice(0, count.params.indexOf(keyword) + 1)).toEqual(
      items.params.slice(0, items.params.indexOf(keyword) + 1),
    );
  });

  it('uses IN for both accommodation values and equality for a single value', () => {
    const both = buildMemberSearchCountQuery(baseQuery());
    expect(both.text).toContain("m.accommodation IN ('yes', 'no')");

    const yesOnly = buildMemberSearchCountQuery(
      baseQuery({ accommodationYes: true, accommodationNo: false }),
    );
    expect(yesOnly.text).toContain("m.accommodation = 'yes'");
    expect(yesOnly.text).not.toContain("m.accommodation = 'no'");

    const noOnly = buildMemberSearchCountQuery(
      baseQuery({ accommodationYes: false, accommodationNo: true }),
    );
    expect(noOnly.text).toContain("m.accommodation = 'no'");
    expect(noOnly.text).not.toContain("m.accommodation = 'yes'");
  });

  it('supports groups, languages, gender, age, activity and profile filters', () => {
    const sql = buildMemberSearchCountQuery(
      baseQuery({
        groups: [3, 9],
        languages: ['en', 'pt-br'],
        gender: ['female', 'other'],
        minAge: 26,
        maxAge: 44,
        lastActive: 6,
        canHost: 5,
        hasComments: true,
        hasProfilePicture: true,
        hasAboutMe: true,
        noSmoking: true,
        noAlcohol: true,
        noDrugs: true,
        offersDinner: true,
        offersTour: true,
        accessible: true,
      }),
    );

    expect(sql.text).toContain('bw.group_memberships gm');
    expect(sql.text).toContain('gm.group_id = ANY(');
    expect(sql.text).toContain('bw.member_language_levels ml');
    expect(sql.text).toContain('JOIN bw.languages lang ON lang.id = ml.language_id');
    expect(sql.text).toContain('lower(lang.short_code::text) = ANY(');
    expect(sql.text).toContain('m.gender::text = ANY(');
    expect(sql.text).toContain('(coalesce(m.hide_attribute, 0) & 2) = 0');
    expect(sql.text).toContain('(coalesce(m.hide_attribute, 0) & 4) = 0');
    expect(sql.text).toContain('m.birthdate <=');
    expect(sql.text).toContain('m.birthdate >');
    expect(sql.text).toContain('make_interval(months =>');
    expect(sql.text).toContain('m.max_guests >= $2::int');
    expect(sql.text).toContain('bw.comments c');
    expect(sql.text).toContain('bw.member_photos p');
    expect(sql.text).toContain('bw.member_profile_translations t');
    expect(sql.text).toContain("m.restrictions LIKE '%NoSmoker%'");
    expect(sql.text).toContain("m.restrictions LIKE '%NoAlchool%'");
    expect(sql.text).toContain("m.restrictions LIKE '%NoDrugs%'");
    expect(sql.text).toContain("m.standard_offers LIKE '%Dinner%'");
    expect(sql.text).toContain("m.standard_offers LIKE '%GuidedTour%'");
    expect(sql.text).toContain('aa.is_wheel_chair_accessible');
    expect(sql.params).toContainEqual([3, 9]);
    expect(sql.params).toContainEqual(['en', 'pt-br']);
    expect(sql.params).toContainEqual(['female', 'other']);
    expect(sql.params).toContain(26);
    expect(sql.params).toContain(44);
    expect(sql.params).toContain(6);
    expect(sql.params).toContain(5);
  });

  it('skips the last_active cutoff for 2400 months', () => {
    const sql = buildMemberSearchCountQuery(baseQuery({ lastActive: 2400 }));
    expect(sql.text).not.toContain('make_interval(months =>');
    expect(sql.params).not.toContain(2400);
  });

  it('uses the exact location branch for distance=0', () => {
    const sql = buildMemberSearchCountQuery(baseQuery({ distance: 0 }));
    expect(sql.text).toContain('a.location_id = (SELECT id FROM picked)');
    expect(sql.text).not.toContain('ST_DWithin');
    expect(sql.text).not.toContain('ST_Intersects');
  });

  it('uses the map bounds branch for show_on_map queries', () => {
    const sql = buildMemberSearchCountQuery(
      baseQuery({
        showOnMap: true,
        distance: -1,
        location: null,
        locationFullname: null,
        locationName: null,
        locationGeonameId: null,
        locationLatitude: null,
        locationLongitude: null,
        minLatitude: 52.3,
        minLongitude: 13.0,
        maxLatitude: 52.7,
        maxLongitude: 13.8,
      }),
    );
    expect(sql.text).toContain('ST_Intersects(');
    expect(sql.text).toContain('l.coordinates::geometry');
    expect(sql.text).toContain('ST_MakeEnvelope(');
    expect(sql.text).not.toContain('ST_DWithin');
    expect(sql.params).toContain(52.3);
    expect(sql.params).toContain(13.0);
    expect(sql.params).toContain(52.7);
    expect(sql.params).toContain(13.8);
  });

  it('uses the admin unit branch when location_admin_unit is true', () => {
    const sql = buildMemberSearchCountQuery(baseQuery({ locationAdminUnit: true }));
    expect(sql.text).toContain('feature_code LIKE \'PCL%\'');
    expect(sql.text).toContain("p.feature_code = 'ADM1'");
    expect(sql.text).toContain('l.country_id = p.id OR l.id = p.id');
    expect(sql.text).toContain('l.admin1_id = p.id');
    expect(sql.text).not.toContain('ST_DWithin');
  });

  it('maps order and direction through an allowlist (no interpolation)', () => {
    const usernameAsc = buildMemberSearchItemsQuery(
      baseQuery({ order: 2, direction: 1 }),
      { limit: 5, offset: 0 },
    );
    expect(usernameAsc.text).toContain('ORDER BY f.username ASC, f.id ASC');

    const loginAsc = buildMemberSearchItemsQuery(
      baseQuery({ order: 8, direction: 1 }),
      { limit: 5, offset: 0 },
    );
    // Legacy order 8 (login) inverts the requested direction.
    expect(loginAsc.text).toContain('f.last_active DESC NULLS LAST');
    expect(loginAsc.text).not.toContain('f.last_active ASC');

    const membershipDesc = buildMemberSearchItemsQuery(
      baseQuery({ order: 10, direction: 2 }),
      { limit: 5, offset: 0 },
    );
    expect(membershipDesc.text).toContain('f.created DESC, f.id ASC');

    const guestCommentsAsc = buildMemberSearchItemsQuery(
      baseQuery({ order: 12, direction: 1 }),
      { limit: 5, offset: 0 },
    );
    // Anonymous viewers always get last_active DESC for order 12 (legacy ignores direction).
    expect(orderByClause(guestCommentsAsc.text)).toBe(
      'f.last_active DESC NULLS LAST, f.id DESC',
    );

    const accommodationDesc = buildMemberSearchItemsQuery(
      baseQuery({ order: 6, direction: 2 }),
      { limit: 5, offset: 0 },
    );
    expect(accommodationDesc.text).toContain(
      "(CASE WHEN f.has_photo THEN 1 ELSE 0 END) + (CASE WHEN f.has_about_me THEN 2 ELSE 0 END) DESC",
    );

    const distanceAsc = buildMemberSearchItemsQuery(
      baseQuery({ order: 14, direction: 1 }),
      { limit: 5, offset: 0 },
    );
    expect(distanceAsc.text).toContain('ST_Distance(f.location_coordinates');
    expect(distanceAsc.text).toContain('ASC NULLS LAST');
    expect(distanceAsc.params).toContain(13.41053);
    expect(distanceAsc.params).toContain(52.52437);
  });

  it('rejects orders, directions and pagination values outside the allowlist', () => {
    expect(() =>
      buildMemberSearchItemsQuery(baseQuery({ order: 99 as never }), { limit: 20, offset: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      buildMemberSearchItemsQuery(baseQuery({ direction: 3 as never }), {
        limit: 20,
        offset: 0,
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildMemberSearchItemsQuery(baseQuery(), { limit: 0, offset: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      buildMemberSearchItemsQuery(baseQuery(), { limit: 101, offset: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      buildMemberSearchItemsQuery(baseQuery(), { limit: 20, offset: -1 }),
    ).toThrow(RangeError);
    expect(() => buildMemberSearchCountQuery(baseQuery({ items: 7 as never }))).toThrow(
      RangeError,
    );
    expect(() =>
      buildMemberSearchCountQuery(baseQuery({ authenticated: 'yes' as never })),
    ).toThrow(RangeError);
  });

  it('returns zero comment counts for anonymous viewers and ignores direction for order 12', () => {
    for (const direction of [1, 2] as const) {
      const sql = buildMemberSearchItemsQuery(
        baseQuery({ order: 12, direction, authenticated: false }),
        { limit: 5, offset: 0 },
      );

      expect(sql.text).toContain('0::int AS comment_count');
      expect(sql.text).toContain('0::int AS positive_count');
      expect(sql.text).toContain('0::int AS neutral_count');
      expect(sql.text).toContain('0::int AS negative_count');
      expect(sql.text).not.toContain('bw.members author');
      expect(sql.text).not.toContain('show_to_other_members');
      expect(sql.text).not.toContain('c_order');

      const orderBy = orderByClause(sql.text);
      expect(orderBy).toBe('f.last_active DESC NULLS LAST, f.id DESC');
      expect(orderBy).not.toContain('comment_count');
    }
  });

  it('uses the legacy MEMBER_COMMENTS_ARRAY author-status predicate for all authenticated comment counts', () => {
    expect([...MEMBER_COMMENT_AUTHOR_STATUSES]).toEqual([
      ...LEGACY_COMMENT_AUTHOR_STATUSES,
    ]);

    const items = buildMemberSearchItemsQuery(
      baseQuery({ authenticated: true }),
      { limit: 20, offset: 0 },
    );
    const count = buildMemberSearchCountQuery(baseQuery({ authenticated: true }));

    for (const sql of [items, count]) {
      // Total + positive/neutral/negative subqueries all join the comment author and filter status.
      expect(
        sql.text.match(/JOIN bw\.members author ON author\.id = c\.from_member_id/g),
      ).toHaveLength(4);
      expect(
        sql.text.split(COMMENT_AUTHOR_PREDICATE).length - 1,
        COMMENT_AUTHOR_PREDICATE,
      ).toBe(4);
      expect(sql.text.match(/c\.show_to_other_members = true/g)).toHaveLength(4);
      expect(sql.text).not.toContain('0::int AS comment_count');
    }

    expect(items.text).toContain("c.quality = 'positive')");
    expect(items.text).toContain("c.quality = 'neutral')");
    expect(items.text).toContain("c.quality = 'negative')");
  });

  it('orders authenticated order 12 by the raw comment count with direction and deterministic tie-breakers', () => {
    const asc = buildMemberSearchItemsQuery(
      baseQuery({ order: 12, direction: 1, authenticated: true }),
      { limit: 5, offset: 0 },
    );
    const desc = buildMemberSearchItemsQuery(
      baseQuery({ order: 12, direction: 2, authenticated: true }),
      { limit: 5, offset: 0 },
    );

    expect(orderByClause(asc.text)).toBe(
      '(SELECT count(*) FROM bw.comments c_order WHERE c_order.to_member_id = f.id) ASC, f.last_active DESC NULLS LAST, f.id DESC',
    );
    expect(orderByClause(desc.text)).toBe(
      '(SELECT count(*) FROM bw.comments c_order WHERE c_order.to_member_id = f.id) DESC, f.last_active DESC NULLS LAST, f.id DESC',
    );

    // The raw ordering count includes every comment regardless of visibility or author status.
    const rawCountExpression =
      '(SELECT count(*) FROM bw.comments c_order WHERE c_order.to_member_id = f.id)';
    expect(rawCountExpression).not.toContain('show_to_other_members');
    expect(rawCountExpression).not.toContain('status');
    // Displayed counts in the same query still use the visible/allowed-author rule.
    expect(
      asc.text.split(COMMENT_AUTHOR_PREDICATE).length - 1,
    ).toBe(4);
  });

  it('MEMBER_COMMENTS_ARRAY statuses all exist in the baseline bw.member_status enum', () => {
    const schema = readFileSync(
      new URL('../migrations/0001_baseline_schema.sql', import.meta.url),
      'utf8',
    );
    const enumMatch = schema.match(/CREATE TYPE bw\.member_status AS ENUM \(([^)]*)\)/);
    expect(enumMatch).not.toBeNull();
    const enumBody = enumMatch?.[1] ?? '';

    for (const status of MEMBER_COMMENT_AUTHOR_STATUSES) {
      expect(enumBody).toContain(`'${status}'`);
    }
    expect(MEMBER_COMMENT_AUTHOR_STATUSES).toHaveLength(7);
  });

  it('maps raw member rows to MemberSearchResult without private fields', () => {
    const rawRow: MemberSearchRow & {
      email: string;
      birthdate: string;
      street_name: string;
    } = {
      id: '42',
      username: 'alice',
      display_name: 'Alice',
      city: 'Berlin',
      country: 'Germany',
      age: 34,
      gender: 'female',
      accommodation: 'yes',
      max_guests: 3,
      hosting_interest: 2,
      comment_count: 4,
      positive_count: 3,
      neutral_count: 1,
      negative_count: 0,
      last_active: new Date('2026-12-01T10:00:00.000Z'),
      created: new Date('2015-05-01T09:00:00.000Z'),
      has_photo: true,
      email: 'alice@example.org',
      birthdate: '1992-04-01',
      street_name: 'Main Street 1',
    };

    const mapped = mapMemberSearchRow(rawRow);

    expect(mapped).toEqual({
      member_id: '42',
      username: 'alice',
      display_name: 'Alice',
      city: 'Berlin',
      country: 'Germany',
      age: 34,
      gender: 'female',
      accommodation: 'yes',
      max_guests: 3,
      hosting_interest: 2,
      comment_count: 4,
      positive_count: 3,
      neutral_count: 1,
      negative_count: 0,
      last_active: '2026-12-01T10:00:00.000Z',
      created: '2015-05-01T09:00:00.000Z',
      avatar_url: '/members/avatar/alice/192',
      profile_url: '/members/alice',
    });
    expect(Object.keys(mapped).sort()).toEqual(
      [
        'accommodation',
        'age',
        'avatar_url',
        'city',
        'comment_count',
        'country',
        'created',
        'display_name',
        'gender',
        'hosting_interest',
        'last_active',
        'max_guests',
        'member_id',
        'negative_count',
        'neutral_count',
        'positive_count',
        'profile_url',
        'username',
      ].sort(),
    );
    expect(JSON.stringify(mapped)).not.toContain('example.org');
    expect(JSON.stringify(mapped)).not.toContain('Main Street');
    expect(JSON.stringify(mapped)).not.toContain('1992');
  });

  it('maps nullable and hidden fields and omits null display names', () => {
    const mapped = mapMemberSearchRow({
      id: '7',
      username: 'bob',
      display_name: null,
      city: null,
      country: null,
      age: null,
      gender: null,
      accommodation: null,
      max_guests: null,
      hosting_interest: null,
      comment_count: 0,
      positive_count: 0,
      neutral_count: 0,
      negative_count: 0,
      last_active: null,
      created: new Date('2020-01-02T03:04:05.000Z'),
      has_photo: false,
      email: 'bob@example.org',
    } as MemberSearchRow);

    expect(mapped).toEqual({
      member_id: '7',
      username: 'bob',
      city: null,
      country: null,
      age: null,
      gender: null,
      accommodation: null,
      max_guests: null,
      hosting_interest: null,
      comment_count: 0,
      positive_count: 0,
      neutral_count: 0,
      negative_count: 0,
      last_active: null,
      created: '2020-01-02T03:04:05.000Z',
      avatar_url: null,
      profile_url: '/members/bob',
    });
    expect('display_name' in mapped).toBe(false);
  });
});
