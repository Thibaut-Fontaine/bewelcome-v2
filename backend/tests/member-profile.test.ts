import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { PasswordHasher } from '../src/auth/password.js';
import { makeTestAuthConfig } from './auth-helpers.js';
import { FIXED_NOW, makeTestApp } from './helpers.js';
import { FakeMemberProfileRepository, FakeMemberSocialRepository } from './member-fakes.js';

type TestCtx = ReturnType<typeof makeTestApp>;

function seedPeople(profileRepo: FakeMemberProfileRepository) {
  profileRepo.seed({
    id: 42,
    username: 'alice',
    email: 'alice@example.com',
    name: 'Alice Martin',
    shortName: 'Ali',
    aboutMe: 'I love hiking.',
    occupation: 'Engineer',
    birthdate: '1992-05-10',
    gender: 'female',
    hideAttribute: 0,
    showName: true,
    showAge: true,
    showGender: true,
    accommodation: 'yes',
    maxGuests: 2,
    pastTrips: 'Morocco',
    plannedTrips: 'Japan',
  });
  profileRepo.seed({
    id: 43,
    username: 'bob',
    email: 'bob@example.com',
    name: 'Bob Durand',
    shortName: '',
    hideAttribute: 0,
    birthdate: '1985-03-02',
    gender: 'male',
    accommodation: 'no',
  });
  profileRepo.seed({
    id: 44,
    username: 'carol',
    email: 'carol@example.com',
    name: 'Carol Real',
    shortName: '',
    hideAttribute: 1,
    birthdate: '2000-01-01',
    gender: 'female',
  });
}

function setup(profileRepo = new FakeMemberProfileRepository()) {
  seedPeople(profileRepo);
  const socialRepo = new FakeMemberSocialRepository(profileRepo.profiles);
  const ctx = makeTestApp({
    memberProfileRepository: profileRepo as never,
    memberSocialRepository: socialRepo as never,
  });
  return { ctx, profileRepo, socialRepo };
}

async function withAuth(
  ctx: TestCtx,
  options: { method: string; url: string; payload?: unknown; csrf?: boolean; cookie?: boolean },
) {
  const headers: Record<string, string> = {};
  if (options.cookie !== false) headers.cookie = ctx.sessionCookie;
  if (options.csrf) headers['x-csrf-token'] = ctx.csrfToken;
  return ctx.app.inject({
    method: options.method as 'GET',
    url: options.url,
    headers,
    ...(options.payload !== undefined ? { payload: options.payload as object } : {}),
  });
}

describe('member profile, account, preferences and password', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  it('GET /api/v1/members/:username returns safe public profile fields and display name rules', async () => {
    const { ctx } = setup();
    app = ctx.app;

    const alice = await app.inject({ method: 'GET', url: '/api/v1/members/alice' });
    expect(alice.statusCode).toBe(200);
    const body = alice.json();
    expect(body.data.member).toMatchObject({
      username: 'alice',
      display_name: 'Ali',
      short_name: 'Ali',
      name: 'Alice Martin',
      about_me: 'I love hiking.',
      occupation: 'Engineer',
      accommodation: 'yes',
      max_guests: 2,
      past: 'Morocco',
      planned: 'Japan',
      gender: 'female',
      show_name: true,
      show_age: true,
      show_gender: true,
    });
    expect(typeof body.data.member.age).toBe('number');
    expect(body.data.permissions).toEqual([]);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('alice@example.com');
    expect(serialized).not.toContain('1992-05-10');
    expect(body.data.member).not.toHaveProperty('email');
    expect(body.data.member).not.toHaveProperty('birthdate');
    expect(body.meta.timestamp).toBe(FIXED_NOW.toISOString());

    const bob = await app.inject({ method: 'GET', url: '/api/v1/members/BOB' });
    expect(bob.statusCode).toBe(200);
    expect(bob.json().data.member.display_name).toBe('Bob Durand');
    expect(bob.json().data.member.short_name).toBeNull();

    const carol = await app.inject({ method: 'GET', url: '/api/v1/members/carol' });
    expect(carol.json().data.member.display_name).toBe('carol');
    expect(carol.json().data.member.name).toBeNull();
  });

  it('hides age/gender/name when show flags or NAME_HIDDEN hide them', async () => {
    const profileRepo = new FakeMemberProfileRepository();
    profileRepo.seed({
      id: 90,
      username: 'hidden',
      showName: false,
      showAge: false,
      showGender: false,
      name: 'Secret Name',
      birthdate: '1990-01-01',
      gender: 'other',
    });
    profileRepo.seed({
      id: 91,
      username: 'masked',
      hideAttribute: 7,
      name: 'Masked',
      birthdate: '1990-01-01',
      gender: 'male',
    });
    const { ctx } = setup(profileRepo);
    app = ctx.app;

    const hidden = await app.inject({ method: 'GET', url: '/api/v1/members/hidden' });
    expect(hidden.statusCode).toBe(200);
    expect(hidden.json().data.member).toMatchObject({
      display_name: 'hidden',
      name: null,
      age: null,
      gender: null,
      show_name: false,
      show_age: false,
      show_gender: false,
    });

    const masked = await app.inject({ method: 'GET', url: '/api/v1/members/masked' });
    expect(masked.json().data.member).toMatchObject({
      display_name: 'masked',
      name: null,
      age: null,
      gender: null,
    });
  });

  it('returns 404 for an unknown member profile', async () => {
    const { ctx } = setup();
    app = ctx.app;
    const res = await app.inject({ method: 'GET', url: '/api/v1/members/nobody' });
    expect(res.statusCode).toBe(404);
    expect(res.json().errors[0].code).toBe('NOT_FOUND');
    expect(JSON.stringify(res.json())).not.toContain('alice@example.com');
  });

  it('PATCH /api/v1/members/:username enforces auth, CSRF, self-only and strict validation', async () => {
    const { ctx, profileRepo } = setup();
    app = ctx.app;

    const anon = await app.inject({
      method: 'PATCH',
      url: '/api/v1/members/alice',
      payload: { about_me: 'x' },
    });
    expect(anon.statusCode).toBe(401);

    const noCsrf = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice',
      payload: { about_me: 'x' },
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json().errors[0].code).toBe('CSRF_TOKEN_INVALID');

    const other = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/bob',
      payload: { about_me: 'x' },
      csrf: true,
    });
    expect(other.statusCode).toBe(403);
    expect(other.json().errors[0].code).toBe('FORBIDDEN');

    const unknownField = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice',
      payload: { about_me: 'x', email: 'evil@example.com' },
      csrf: true,
    });
    expect(unknownField.statusCode).toBe(422);
    expect(unknownField.json().errors.some((e: { field?: string }) => e.field === 'email')).toBe(true);

    const invalid = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice',
      payload: { accommodation: 'maybe', max_guests: 500, birthdate: '2026-02-31' },
      csrf: true,
    });
    expect(invalid.statusCode).toBe(422);
    const fields = invalid.json().errors.map((e: { field?: string }) => e.field);
    expect(fields).toEqual(expect.arrayContaining(['accommodation', 'max_guests', 'birthdate']));

    const empty = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice',
      payload: {},
      csrf: true,
    });
    expect(empty.statusCode).toBe(422);

    expect(profileRepo.profiles.get(42)?.aboutMe).toBe('I love hiking.');
  });

  it('PATCH /api/v1/members/:username updates profile fields and maps aliases + privacy bits', async () => {
    const { ctx, profileRepo } = setup();
    app = ctx.app;

    const res = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice',
      csrf: true,
      payload: {
        name: 'Alice Updated',
        short_name: 'Al',
        about_me: 'Updated bio',
        occupation: 'Designer',
        hobbies: 'Reading',
        books: 'Dune',
        music: 'Jazz',
        movies: 'Amelie',
        organizations: 'NGO',
        past: 'Spain',
        planned: 'Canada',
        please_bring: 'A smile',
        where_you_sleep: 'Guest room',
        offer_guests: 'Dinner',
        offer_hosts: 'Coffee',
        getting_there: 'Tram 2',
        house_rules: 'No smoking',
        max_length_of_stay: '3 nights',
        max_guests: 4,
        accommodation: 'yes',
        additional_accommodation_info: 'Sofa',
        i_live_with: 'Cat',
        standard_offers: 'Dinner',
        restrictions: 'No pets',
        gender: 'female',
        birthdate: '1991-04-03',
        profile_language: 'en',
        show_name: true,
        show_age: false,
        show_gender: true,
        firstname: 'Alice',
        secondname: 'M',
        lastname: 'Martin',
        birthyear: 1991,
        birthmonth: 4,
        birthday: 3,
      },
    });
    expect(res.statusCode).toBe(200);
    const member = res.json().data;
    expect(member).toMatchObject({
      username: 'alice',
      display_name: 'Al',
      name: 'Alice Updated',
      about_me: 'Updated bio',
      occupation: 'Designer',
      hobbies: 'Reading',
      books: 'Dune',
      music: 'Jazz',
      movies: 'Amelie',
      organizations: 'NGO',
      past: 'Spain',
      planned: 'Canada',
      please_bring: 'A smile',
      where_you_sleep: 'Guest room',
      offer_guests: 'Dinner',
      offer_hosts: 'Coffee',
      getting_there: 'Tram 2',
      house_rules: 'No smoking',
      max_length_of_stay: '3 nights',
      max_guests: 4,
      accommodation: 'yes',
      additional_accommodation_info: 'Sofa',
      i_live_with: 'Cat',
      standard_offers: 'Dinner',
      restrictions: 'No pets',
      gender: 'female',
      age: null,
      show_age: false,
    });
    expect(JSON.stringify(res.json())).not.toContain('1991-04-03');
    const saved = profileRepo.profiles.get(42)!;
    expect(saved.pastTrips).toBe('Spain');
    expect(saved.plannedTrips).toBe('Canada');
    expect(saved.birthdate).toBe('1991-04-03');
    expect((saved.hideAttribute ?? 0) & 4).toBe(4);
    expect((saved.hideAttribute ?? 0) & 1).toBe(0);
    expect(saved.updated).toEqual(FIXED_NOW);
  });

  it('GET/PATCH /api/v1/members/:username/account are self-only and sync show flags into hide_attribute', async () => {
    const { ctx, profileRepo } = setup();
    app = ctx.app;

    const anon = await app.inject({ method: 'GET', url: '/api/v1/members/alice/account' });
    expect(anon.statusCode).toBe(401);

    const other = await withAuth(ctx, {
      method: 'GET',
      url: '/api/v1/members/bob/account',
      csrf: false,
    });
    expect(other.statusCode).toBe(403);

    const own = await withAuth(ctx, { method: 'GET', url: '/api/v1/members/alice/account' });
    expect(own.statusCode).toBe(200);
    expect(own.json().data).toMatchObject({
      id: '42',
      username: 'alice',
      email: 'alice@example.com',
      locale: 'en',
      name: 'Alice Martin',
      short_name: 'Ali',
      birthdate: '1992-05-10',
      gender: 'female',
      show_name: true,
      show_age: true,
      show_gender: true,
      status: 'Active',
      email_confirmed: true,
    });

    const patched = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice/account',
      csrf: true,
      payload: {
        name: 'Alice M.',
        short_name: 'AM',
        show_name: false,
        show_age: false,
        show_gender: true,
        birthdate: '1993-06-11',
        gender: 'other',
      },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().data).toMatchObject({
      name: 'Alice M.',
      short_name: 'AM',
      show_name: false,
      show_age: false,
      show_gender: true,
      birthdate: '1993-06-11',
      gender: 'other',
    });
    const saved = profileRepo.profiles.get(42)!;
    expect(saved.hideAttribute).toBe(5);

    const invalid = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice/account',
      csrf: true,
      payload: { gender: 'robot' },
    });
    expect(invalid.statusCode).toBe(422);
  });

  it('PATCH /api/v1/members/:username/password verifies current password, hashes with Argon2id and enforces CSRF/self', async () => {
    const { ctx } = setup();
    app = ctx.app;
    const hasher = new PasswordHasher(makeTestAuthConfig().argon2);
    const current = 'current secret passphrase';
    const newPassword = 'brand new secret passphrase';
    ctx.authRepository.members.get(42)!.password = await hasher.hash(current);

    const anon = await app.inject({
      method: 'PATCH',
      url: '/api/v1/members/alice/password',
      payload: { current, password: newPassword },
    });
    expect(anon.statusCode).toBe(401);

    const noCsrf = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice/password',
      payload: { current, password: newPassword },
    });
    expect(noCsrf.statusCode).toBe(403);

    const wrong = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice/password',
      csrf: true,
      payload: { current: 'wrong password', password: newPassword },
    });
    expect(wrong.statusCode).toBe(422);
    expect(wrong.json().errors[0].field).toBe('current');
    expect((await hasher.verify(current, ctx.authRepository.members.get(42)!.password)).valid).toBe(true);

    const weak = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice/password',
      csrf: true,
      payload: { current, password: 'short' },
    });
    expect(weak.statusCode).toBe(422);
    expect(weak.json().errors[0].field).toBe('password');

    const ok = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice/password',
      csrf: true,
      payload: { current, password: newPassword },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data).toEqual({});
    const stored = ctx.authRepository.members.get(42)!.password;
    expect(stored.startsWith('$argon2id$')).toBe(true);
    expect((await hasher.verify(newPassword, stored)).valid).toBe(true);
    expect((await hasher.verify(current, stored)).valid).toBe(false);

    const other = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/bob/password',
      csrf: true,
      payload: { current: newPassword, password: current },
    });
    expect(other.statusCode).toBe(403);
  });

  it('GET/PATCH /api/v1/members/:username/preferences return catalog with effective values and validate codenames/values', async () => {
    const { ctx } = setup();
    app = ctx.app;

    const anon = await app.inject({ method: 'GET', url: '/api/v1/members/alice/preferences' });
    expect(anon.statusCode).toBe(401);

    const other = await withAuth(ctx, { method: 'GET', url: '/api/v1/members/bob/preferences' });
    expect(other.statusCode).toBe(403);

    const initial = await withAuth(ctx, { method: 'GET', url: '/api/v1/members/alice/preferences' });
    expect(initial.statusCode).toBe(200);
    expect(initial.json().data.preferences).toEqual({
      PreferenceShowMap: 'Yes',
      ItemsPerPage: '20',
      PreferenceLocalTime: '0',
    });
    expect(initial.json().data.catalog).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          codename: 'ItemsPerPage',
          default_value: '20',
          possible_values: ['5', '10', '20', '50', '100'],
        }),
      ]),
    );

    const unknown = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice/preferences',
      csrf: true,
      payload: { preferences: { NotARealPreference: 'Yes' } },
    });
    expect(unknown.statusCode).toBe(422);
    expect(unknown.json().errors[0].field).toBe('preferences.NotARealPreference');

    const invalidValue = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice/preferences',
      csrf: true,
      payload: { preferences: { ItemsPerPage: '999' } },
    });
    expect(invalidValue.statusCode).toBe(422);
    expect(invalidValue.json().errors[0].field).toBe('preferences.ItemsPerPage');

    const extraField = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice/preferences',
      csrf: true,
      payload: { preferences: { PreferenceShowMap: 'No' }, password_new: 'leak' },
    });
    expect(extraField.statusCode).toBe(422);

    const ok = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/alice/preferences',
      csrf: true,
      payload: { preferences: { PreferenceShowMap: 'No', ItemsPerPage: '50' } },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.preferences.PreferenceShowMap).toBe('No');
    expect(ok.json().data.preferences.ItemsPerPage).toBe('50');

    const after = await withAuth(ctx, { method: 'GET', url: '/api/v1/members/alice/preferences' });
    expect(after.json().data.preferences.PreferenceShowMap).toBe('No');
    expect(after.json().data.preferences.ItemsPerPage).toBe('50');

    const otherPatch = await withAuth(ctx, {
      method: 'PATCH',
      url: '/api/v1/members/bob/preferences',
      csrf: true,
      payload: { preferences: { PreferenceShowMap: 'No' } },
    });
    expect(otherPatch.statusCode).toBe(403);
  });
});
