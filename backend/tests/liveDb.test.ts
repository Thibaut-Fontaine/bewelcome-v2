import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadAuthConfig } from '../src/auth/authConfig.js';
import { PostgresAuthRepository } from '../src/auth/authRepository.js';
import { AuthService } from '../src/auth/service.js';
import { parseRememberValue, sha256Hex } from '../src/auth/tokens.js';
import { migrateDatabase } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';
import { PostgresLocationRepository } from '../src/repositories/locationRepository.js';
import { buildLocationPlacesPrefixQuery } from '../src/repositories/locationSql.js';
import { PostgresMemberSearchRepository } from '../src/repositories/memberSearchRepository.js';
import {
  buildMemberSearchCountQuery,
  buildMemberSearchItemsQuery,
} from '../src/repositories/memberSearchSql.js';
import { parseMemberSearchQuery } from '../src/validation/searchQuery.js';

const liveUrl = process.env.TEST_DATABASE_URL;

/**
 * Live PostgreSQL 16+/PostGIS validation suite.
 * Skipped entirely unless TEST_DATABASE_URL is set to a disposable database.
 * Requires a fresh/dedicated test database; migrations run idempotently and
 * all seeded rows are deleted in afterAll.
 */
describe.skipIf(!liveUrl)('live PostgreSQL 16+/PostGIS validation', () => {
  const RUN = randomBytes(4).toString('hex');
  const PASSWORD = 'Live test password 123!';
  const NEW_PASSWORD = 'Live rotated password 456!';
  const signupUsername = `liveauth${RUN}`;
  const signupEmail = `liveauth-${RUN}@example.test`;
  const locationGeonameId = 900_000_000 + parseInt(RUN.slice(0, 6), 16) % 90_000_000;
  const rightName = `livetest_${RUN}`;

  let pool: Pool;
  let searchMemberId: number | null = null;
  let locationId: number | null = null;
  let rightId: number | null = null;
  const authMemberIds: number[] = [];
  const memberIds: number[] = [];

  beforeAll(async () => {
    if (!liveUrl) return;
    pool = createPool(liveUrl);

    // Migrations must be idempotent on an existing migrated DB too.
    await migrateDatabase(pool);

    const location = await pool.query<{ id: number }>(
      `INSERT INTO bw.locations
         (name, coordinates, feature_class, feature_code, country, admin1,
          country_code, population, geoname_id)
       VALUES ('Berlin', ST_SetSRID(ST_MakePoint(13.41053, 52.52437), 4326)::geography,
               'P', 'PPL', 'Germany', 'Land Berlin', 'DE', 1000, $1)
       RETURNING id`,
      [locationGeonameId],
    );
    locationId = Number(location.rows[0]!.id);

    const member = await pool.query<{ id: number }>(
      `INSERT INTO bw.members
         (username, email, password, status, name, birthdate, gender,
          hide_attribute, accommodation, max_guests, hosting_interest,
          about_me, hobbies, last_active, created)
       VALUES ($1, $2, '!', 'Active', 'Live Tester', '1990-01-01', 'female',
               0, 'yes', 3, 2, 'yoga teacher', 'yoga', now(), now())
       RETURNING id`,
      [`live${RUN}`, `live-${RUN}@example.test`],
    );
    searchMemberId = Number(member.rows[0]!.id);
    memberIds.push(searchMemberId);
    authMemberIds.push(searchMemberId);

    await pool.query(
      `INSERT INTO bw.member_addresses
         (member_id, location_id, latitude, longitude, active, is_wheel_chair_accessible)
       VALUES ($1, $2, 52.52437, 13.41053, true, true)`,
      [searchMemberId, locationId],
    );

    const right = await pool.query<{ id: number }>(
      'INSERT INTO bw.rights (name, description) VALUES ($1, $2) RETURNING id',
      [rightName, 'live validation temporary right'],
    );
    rightId = Number(right.rows[0]!.id);
  });

  afterAll(async () => {
    if (!liveUrl || !pool) return;
    try {
      if (memberIds.length > 0) {
        await pool.query(
          'DELETE FROM bw.email_outbox WHERE recipient_member_id = ANY($1::int[]) OR to_email = ANY($2::citext[])',
          [memberIds, [signupEmail, `live-${RUN}@example.test`]],
        );
        await pool.query('DELETE FROM bw.password_resets WHERE member_id = ANY($1::int[])', [memberIds]);
        await pool.query('DELETE FROM bw.auth_sessions WHERE member_id = ANY($1::int[])', [memberIds]);
        await pool.query('DELETE FROM bw.remember_me_tokens WHERE member_id = ANY($1::int[])', [memberIds]);
        await pool.query('DELETE FROM bw.right_volunteers WHERE member_id = ANY($1::int[])', [memberIds]);
        await pool.query('DELETE FROM bw.member_addresses WHERE member_id = ANY($1::int[])', [memberIds]);
        await pool.query('DELETE FROM bw.member_profile_translations WHERE member_id = ANY($1::int[])', [memberIds]);
        await pool.query('DELETE FROM bw.member_language_levels WHERE member_id = ANY($1::int[])', [memberIds]);
        await pool.query('DELETE FROM bw.member_photos WHERE member_id = ANY($1::int[])', [memberIds]);
        await pool.query('DELETE FROM bw.comments WHERE to_member_id = ANY($1::int[]) OR from_member_id = ANY($1::int[])', [memberIds]);
        await pool.query('DELETE FROM bw.members WHERE id = ANY($1::int[])', [memberIds]);
      }
      if (rightId !== null) {
        await pool.query('DELETE FROM bw.right_volunteers WHERE right_id = $1', [rightId]);
        await pool.query('DELETE FROM bw.rights WHERE id = $1', [rightId]);
      }
      if (locationId !== null) {
        await pool.query('DELETE FROM bw.location_translations WHERE location_id = $1', [locationId]);
        await pool.query('DELETE FROM bw.locations WHERE id = $1', [locationId]);
      }
    } finally {
      await pool.end();
    }
  });

  it('runs on PostgreSQL 16+ with the required extensions and all schema objects applied', async () => {
    const version = await pool.query<{ server_version_num: string }>(
      'SHOW server_version_num',
    );
    expect(Number(version.rows[0]?.server_version_num)).toBeGreaterThanOrEqual(160000);

    const extensions = await pool.query<{ extname: string }>(
      'SELECT extname FROM pg_extension ORDER BY extname',
    );
    const extensionNames = extensions.rows.map((row) => row.extname);
    for (const required of ['pgcrypto', 'citext', 'pg_trgm', 'unaccent', 'postgis']) {
      expect(extensionNames).toContain(required);
    }
    const postgis = await pool.query<{ version: string }>('SELECT postgis_version() AS version');
    expect(postgis.rows[0]?.version).toMatch(/^\d+\.\d+/);

    const tableCounts = await pool.query<{ schema_name: string; count: string }>(
      `SELECT table_schema AS schema_name, count(*)::text AS count
         FROM information_schema.tables
        WHERE table_schema IN ('bw', 'bw_archive') AND table_type = 'BASE TABLE'
        GROUP BY table_schema ORDER BY table_schema`,
    );
    const counts = Object.fromEntries(tableCounts.rows.map((r) => [r.schema_name, Number(r.count)]));
    expect(counts).toEqual({ bw: 98, bw_archive: 21 });

    const migrations = await pool.query<{ filename: string; checksum: string }>(
      'SELECT filename, checksum FROM bw_meta.schema_migrations ORDER BY filename',
    );
    expect(migrations.rows).toEqual([
      {
        filename: '0001_baseline_schema.sql',
        checksum: '1c76b652bf475c3bcfd884f42031cf26d6afb302785bda5acf3f2c2cd1f7cf29',
      },
      {
        filename: '0002_search_expansion.sql',
        checksum: '58be7433522f67aaa5a50f7856c8cbde82c8a5ba6617b1484f73cda0e3afd8da',
      },
    ]);

    const generatedColumns = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name
         FROM information_schema.columns
        WHERE table_schema = 'bw'
          AND table_name IN ('members', 'member_profile_translations', 'locations', 'location_translations')
          AND is_generated = 'ALWAYS'`,
    );
    const generated = generatedColumns.rows.map((r) => `${r.table_name}.${r.column_name}`);
    for (const column of [
      'members.search_text',
      'members.search_vector_full',
      'members.search_vector',
      'member_profile_translations.search_vector',
      'locations.search_vector',
      'location_translations.search_vector',
    ]) {
      expect(generated).toContain(column);
    }

    const addedColumns = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name
         FROM information_schema.columns
        WHERE table_schema = 'bw'
          AND ((table_name = 'locations' AND column_name = 'country_code')
            OR (table_name = 'profile_note_categories' AND column_name = 'note_id'))`,
    );
    expect(addedColumns.rows.map((r) => `${r.table_name}.${r.column_name}`).sort()).toEqual([
      'locations.country_code',
      'profile_note_categories.note_id',
    ]);

    const indexes = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes
        WHERE schemaname = 'bw'
          AND indexname = ANY($1::text[])`,
      [[
        'idx_members_search_text_trgm',
        'idx_members_search_vector_full_gin',
        'idx_member_addresses_active_location_member',
        'idx_location_translations_location_language',
        'idx_right_volunteers_member_right',
        'idx_profile_note_categories_name',
        'idx_translation_strings_code_trgm',
        'idx_wiki_pages_content_trgm',
        'idx_groups_approved_name',
        'idx_locations_geoname_id_lookup',
      ]],
    );
    expect(indexes.rows).toHaveLength(10);

    const constraints = await pool.query<{ conname: string; def: string }>(
      `SELECT conname, pg_get_constraintdef(oid) AS def
         FROM pg_constraint
        WHERE connamespace = 'bw'::regnamespace
          AND conname = ANY($1::text[])`,
      [[
        'ck_right_volunteers_level',
        'ck_member_flags_level',
        'fk_bw_profile_note_categories_note_id',
      ]],
    );
    const defs = Object.fromEntries(constraints.rows.map((r) => [r.conname, r.def]));
    expect(defs.ck_right_volunteers_level).toMatch(/0.*10/);
    expect(defs.ck_member_flags_level).toMatch(/0.*10/);
    expect(defs.fk_bw_profile_note_categories_note_id).toContain('profile_notes');

    const statusEnum = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM pg_enum
        WHERE enumtypid = 'bw.member_status'::regtype`,
    );
    expect(Number(statusEnum.rows[0]?.count)).toBe(21);
  });

  it('executes location prefix/exact queries against PostGIS data and returns the seeded place', async () => {
    const repository = new PostgresLocationRepository(pool);

    const prefix = await repository.searchPlaces('Berlin', 25);
    const hit = prefix.find((entry) => entry.id === String(locationGeonameId));
    expect(hit).toBeDefined();
    expect(hit).toMatchObject({
      type: 'search.places',
      isAdminUnit: false,
      id: String(locationGeonameId),
      name: 'Berlin#Land Berlin#Germany',
      latitude: 52.52437,
      longitude: 13.41053,
      countryCode: 'DE',
    });

    const exact = await repository.searchPlacesExact('berlin', 100);
    expect(exact.some((entry) => entry.id === String(locationGeonameId))).toBe(true);

    const plan = await pool.query(
      `EXPLAIN (FORMAT JSON) ${buildLocationPlacesPrefixQuery('Berlin', 25).text}`,
      buildLocationPlacesPrefixQuery('Berlin', 25).params,
    );
    expect(plan.rows.length).toBeGreaterThan(0);
  });

  it('executes member-search queries (keywords/FTS, radius, comment counts/order 12, map bounds) and returns the seeded member', async () => {
    const repository = new PostgresMemberSearchRepository(pool);

    const parsed = parseMemberSearchQuery({
      location: 'Berlin',
      location_geoname_id: String(locationGeonameId),
      location_latitude: '52.52437',
      location_longitude: '13.41053',
      location_name: 'Berlin',
      location_fullname: 'Berlin, Land Berlin, Germany',
      keywords: 'yoga',
      distance: '20',
      accommodation_yes: 'true',
      accommodation_no: 'true',
      order: '6',
      direction: '2',
      items: '20',
      page: '1',
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const query = { ...parsed.value.query, authenticated: true };

    const result = await repository.search(query);
    expect(result.total).toBeGreaterThanOrEqual(1);
    const item = result.items.find((entry) => entry.member_id === String(searchMemberId));
    expect(item).toBeDefined();
    expect(item).toMatchObject({
      member_id: String(searchMemberId),
      username: `live${RUN}`,
      display_name: 'Live Tester',
      city: 'Berlin',
      country: 'Germany',
      gender: 'female',
      accommodation: 'yes',
      max_guests: 3,
      comment_count: 0,
      positive_count: 0,
      neutral_count: 0,
      negative_count: 0,
    });
    expect(item?.age).toBeGreaterThanOrEqual(30);
    expect(item).not.toHaveProperty('email');
    expect(item).not.toHaveProperty('birthdate');

    // Authenticated order 12 (raw comment count sort) must execute live.
    const order12 = await repository.search({ ...query, keywords: null, order: 12 });
    expect(order12.total).toBeGreaterThanOrEqual(1);

    // Map bounds branch (ST_Intersects / ST_MakeEnvelope).
    const mapQuery = {
      ...query,
      location: null,
      locationGeonameId: null,
      locationLatitude: null,
      locationLongitude: null,
      locationFullname: null,
      locationName: null,
      keywords: null,
      showOnMap: true,
      distance: -1,
      minLatitude: 52.3,
      minLongitude: 13.0,
      maxLatitude: 52.7,
      maxLongitude: 13.8,
      order: 14,
    };
    const mapResult = await repository.search(mapQuery);
    expect(mapResult.items.some((entry) => entry.member_id === String(searchMemberId))).toBe(true);

    // Query plans for the count and items queries.
    const countSql = buildMemberSearchCountQuery(query);
    const countPlan = await pool.query(
      `EXPLAIN (FORMAT JSON) ${countSql.text}`,
      countSql.params,
    );
    expect(countPlan.rows.length).toBeGreaterThan(0);
    const itemsSql = buildMemberSearchItemsQuery(query, { limit: 20, offset: 0 });
    const itemsPlan = await pool.query(
      `EXPLAIN (FORMAT JSON) ${itemsSql.text}`,
      itemsSql.params,
    );
    expect(itemsPlan.rows.length).toBeGreaterThan(0);
  });

  it('runs the full auth repository/service flow (signup/confirm/login/remember/CSRF/reset/logout) on PostgreSQL', async () => {
    const config = loadAuthConfig({});
    const hasherConfig = {
      ...config,
      argon2: { memoryCost: 1024, timeCost: 1, parallelism: 1, tagLength: 32 },
    };
    const repository = new PostgresAuthRepository(pool);
    const service = new AuthService({
      repository,
      config: hasherConfig,
      now: () => new Date(),
    });

    const signup = await service.signup({
      username: signupUsername,
      email: signupEmail,
      password: PASSWORD,
      locale: 'en',
      accommodation: 'yes',
      hostingInterest: 2,
    });
    expect(signup.ok).toBe(true);
    if (!signup.ok) return;
    const memberId = signup.member.id;
    authMemberIds.push(memberId);
    memberIds.push(memberId);

    const storedMember = await pool.query<{
      status: string;
      password: string;
      registration_key: string;
      locale: string;
    }>(
      'SELECT status::text AS status, password, registration_key, locale FROM bw.members WHERE id = $1',
      [memberId],
    );
    expect(storedMember.rows[0]?.status).toBe('MailToConfirm');
    expect(storedMember.rows[0]?.password).toMatch(/^\$argon2id\$v=19\$m=1024,t=1,p=1\$/);
    expect(storedMember.rows[0]?.password).not.toContain(PASSWORD);

    const signupOutbox = await pool.query<{ payload: Record<string, unknown>; template_key: string }>(
      `SELECT payload, template_key FROM bw.email_outbox
        WHERE recipient_member_id = $1 AND template_key = 'auth.signup_confirm'`,
      [memberId],
    );
    expect(signupOutbox.rows).toHaveLength(1);
    const registrationKey = String(signupOutbox.rows[0]!.payload.registration_key);
    expect(registrationKey).toMatch(/^[a-z0-9]{64}$/);
    expect(storedMember.rows[0]?.registration_key).toBe(sha256Hex(registrationKey));
    expect(storedMember.rows[0]?.registration_key).not.toBe(registrationKey);

    const confirmed = await service.confirmSignup(signupUsername, registrationKey);
    expect(confirmed?.status).toBe('MailConfirmed');
    expect(await service.confirmSignup(signupUsername, registrationKey)).toBeNull();

    const login = await service.login({
      identifier: signupEmail.toUpperCase(),
      password: PASSWORD,
    });
    expect(login.ok).toBe(true);
    if (!login.ok) return;
    const resolved = await service.resolveSession(login.issued.sessionToken);
    expect(resolved?.member.id).toBe(memberId);
    expect(resolved?.roles).toEqual(['ROLE_USER']);

    const rotatedCsrf = await service.issueCsrfToken(login.issued.auth.sessionId);
    expect(service.verifyCsrfToken({ ...login.issued.auth, csrfTokenHash: sha256Hex(rotatedCsrf) }, rotatedCsrf)).toBe(true);

    // Remember-me create + resume (rotation).
    const remembered = await service.login({
      identifier: signupUsername,
      password: PASSWORD,
      rememberMe: true,
    });
    expect(remembered.ok).toBe(true);
    if (!remembered.ok) return;
    const rememberValue = remembered.issued.rememberCookieValue!;
    const parsedRemember = parseRememberValue(rememberValue);
    expect(parsedRemember).not.toBeNull();
    const resumed = await service.loginFromRememberMe(rememberValue);
    expect(resumed?.auth.member.id).toBe(memberId);
    expect(resumed?.rememberCookieValue).not.toBe(rememberValue);
    expect(await service.loginFromRememberMe(rememberValue)).toBeNull();

    // Widened 0002 check allows level 0 (does not grant a role); level 2 does.
    await pool.query(
      'INSERT INTO bw.right_volunteers (member_id, right_id, level) VALUES ($1, $2, 0)',
      [memberId, rightId],
    );
    expect(await repository.getRightsForMember(memberId)).toEqual([]);
    await pool.query(
      'UPDATE bw.right_volunteers SET level = 2 WHERE member_id = $1 AND right_id = $2',
      [memberId, rightId],
    );
    expect(await repository.getRightsForMember(memberId)).toContain(rightName.toUpperCase());

    // Forgot / reset: hashed token, single use, sessions revoked.
    await service.forgotPassword(signupUsername);
    const resetOutbox = await pool.query<{ payload: Record<string, unknown> }>(
      `SELECT payload FROM bw.email_outbox
        WHERE recipient_member_id = $1 AND template_key = 'auth.password_reset'
        ORDER BY created_at DESC LIMIT 1`,
      [memberId],
    );
    const resetToken = String(resetOutbox.rows[0]!.payload.token);
    expect(resetToken).toMatch(/^[a-z0-9]{64}$/);
    const resetRows = await pool.query<{ token_hash: string; used_at: Date | null }>(
      'SELECT token_hash, used_at FROM bw.password_resets WHERE member_id = $1',
      [memberId],
    );
    expect(resetRows.rows.some((row) => row.token_hash === sha256Hex(resetToken) && row.used_at === null)).toBe(true);
    expect(resetRows.rows.every((row) => row.token_hash !== resetToken)).toBe(true);

    expect(await service.resetPassword(signupUsername, resetToken, NEW_PASSWORD)).toBe(true);
    expect(await service.resetPassword(signupUsername, resetToken, NEW_PASSWORD)).toBe(false);
    expect(await service.resolveSession(login.issued.sessionToken)).toBeNull();
    expect(await service.resolveSession(remembered.issued.sessionToken)).toBeNull();

    const oldLogin = await service.login({ identifier: signupUsername, password: PASSWORD });
    expect(oldLogin.ok).toBe(false);
    const newLogin = await service.login({ identifier: signupUsername, password: NEW_PASSWORD });
    expect(newLogin.ok).toBe(true);
    if (!newLogin.ok) return;

    await service.logout(newLogin.issued.auth.sessionId);
    expect(await service.resolveSession(newLogin.issued.sessionToken)).toBeNull();
  });
});
