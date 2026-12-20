import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AuthConfig } from '../auth/authConfig.js';
import { requireAuth, requireCsrf, requireSelf } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { buildMeta } from '../http/envelope.js';
import { ERROR_CODES, errorEnvelope, type ErrorItem } from '../http/errors.js';
import type {
  MemberProfileRecord,
  MemberProfileRepository,
  MemberProfileUpdate,
  PreferenceCatalogItem,
} from '../repositories/memberProfileRepository.js';
import {
  parseAccountUpdate,
  parseMemberProfilePatch,
  parsePasswordChange,
  parsePreferencesPatch,
  parseUsernameParams,
} from '../validation/memberSchemas.js';

export interface MemberProfileRouteDeps {
  memberProfileRepository: MemberProfileRepository;
  authService: AuthService;
  authConfig: AuthConfig;
  now?: () => Date;
}

function sendValidation(reply: FastifyReply, errors: ErrorItem[]) {
  return reply.code(422).send(errorEnvelope(...errors));
}

function fullYearsBetween(birthdate: string, now: Date): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthdate);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const nowYear = now.getUTCFullYear();
  const nowMonth = now.getUTCMonth() + 1;
  const nowDay = now.getUTCDate();
  let age = nowYear - year;
  if (nowMonth < month || (nowMonth === month && nowDay < day)) age -= 1;
  return age >= 0 && age < 150 ? age : null;
}

function computeAge(profile: MemberProfileRecord, now: Date): number | null {
  if (profile.birthdate) {
    const age = fullYearsBetween(profile.birthdate, now);
    if (age !== null) return age;
  }
  if (
    profile.birthyear !== null &&
    profile.birthmonth !== null &&
    profile.birthday !== null
  ) {
    const month = String(profile.birthmonth).padStart(2, '0');
    const day = String(profile.birthday).padStart(2, '0');
    return fullYearsBetween(`${profile.birthyear}-${month}-${day}`, now);
  }
  return null;
}

/**
 * Public profile serialization. Email, address, birthdate, legal names and
 * birth parts are never returned. Display-name precedence matches legacy
 * `Member::getDisplayName()`: non-empty short_name, then visible trimmed name
 * (NAME_HIDDEN bit 1 clear and show_name not false), else username.
 */
export function serializePublicProfile(profile: MemberProfileRecord, now: Date) {
  const hide = profile.hideAttribute ?? 0;
  const nameVisible = profile.showName !== false && (hide & 1) === 0;
  const ageVisible = profile.showAge !== false && (hide & 4) === 0;
  const genderVisible = profile.showGender !== false && (hide & 2) === 0;
  const shortName = profile.shortName ?? '';
  const trimmedName = (profile.name ?? '').trim();
  const displayName =
    shortName !== ''
      ? shortName
      : nameVisible && trimmedName !== ''
        ? trimmedName
        : profile.username;
  const age = ageVisible ? computeAge(profile, now) : null;
  return {
    id: String(profile.id),
    username: profile.username,
    display_name: displayName,
    name: nameVisible && trimmedName !== '' ? profile.name : null,
    short_name: shortName !== '' ? shortName : null,
    about_me: profile.aboutMe,
    occupation: profile.occupation,
    hobbies: profile.hobbies,
    books: profile.books,
    music: profile.music,
    movies: profile.movies,
    organizations: profile.organizations,
    past: profile.pastTrips,
    planned: profile.plannedTrips,
    please_bring: profile.pleaseBring,
    where_you_sleep: profile.whereYouSleep,
    offer_guests: profile.offerGuests,
    offer_hosts: profile.offerHosts,
    getting_there: profile.gettingThere,
    house_rules: profile.houseRules,
    max_length_of_stay: profile.maxLengthOfStay,
    max_guests: profile.maxGuests,
    accommodation: profile.accommodation,
    additional_accommodation_info: profile.additionalAccommodationInfo,
    i_live_with: profile.iLiveWith,
    standard_offers: profile.standardOffers,
    restrictions: profile.restrictions,
    profile_language: profile.profileLanguage,
    gender: genderVisible ? profile.gender : null,
    age,
    show_name: nameVisible,
    show_age: ageVisible,
    show_gender: genderVisible,
    status: profile.status,
    created: profile.created ? profile.created.toISOString() : null,
    profile_picture_url: null,
    location: null,
    languages: [] as string[],
  };
}

function serializeAccount(profile: MemberProfileRecord) {
  const hide = profile.hideAttribute ?? 0;
  const nameVisible = profile.showName !== false && (hide & 1) === 0;
  const ageVisible = profile.showAge !== false && (hide & 4) === 0;
  const genderVisible = profile.showGender !== false && (hide & 2) === 0;
  return {
    id: String(profile.id),
    username: profile.username,
    email: profile.email,
    locale: profile.locale ?? 'en',
    name: profile.name,
    short_name: profile.shortName,
    birthdate: profile.birthdate,
    gender: profile.gender,
    show_name: nameVisible,
    show_age: ageVisible,
    show_gender: genderVisible,
    status: profile.status,
    email_confirmed: ![
      'MailToConfirm',
      'MailConfirmed',
      'Pending',
      'DuplicateSigned',
      'NeedMore',
      'Rejected',
    ].includes(profile.status),
  };
}

function serializeCatalogItem(item: PreferenceCatalogItem) {
  return {
    id: String(item.id),
    codename: item.codename,
    description: item.description,
    code_description: item.codeDescription,
    default_value: item.defaultValue,
    possible_values: item.possibleValues
      ? item.possibleValues
          .split(';')
          .map((value) => value.trim())
          .filter((value) => value.length > 0)
      : [],
    status: item.status,
    position: item.position,
  };
}

function applyHideToggle(
  hide: number,
  bit: number,
  visible: boolean | undefined,
): number {
  if (visible === undefined) return hide;
  return visible ? hide & ~bit : hide | bit;
}

export function registerMemberProfileRoutes(
  app: FastifyInstance,
  deps: MemberProfileRouteDeps,
): void {
  const currentTime = (): Date => (deps.now ? deps.now() : new Date());
  const guardDeps = {
    authService: deps.authService,
    authConfig: deps.authConfig,
    now: deps.now,
  };
  const auth = requireAuth(guardDeps);
  const csrf = requireCsrf(guardDeps);
  const self = requireSelf('username');
  const selfUnsafe = [auth, csrf, self];
  const selfRead = [auth, self];

  // GET /api/v1/members/{username} — public/member profile view.
  app.get('/api/v1/members/:username', async (request, reply) => {
    const params = parseUsernameParams(request.params);
    if (!params.ok) return sendValidation(reply, params.errors);
    const profile = await deps.memberProfileRepository.findProfileByUsername(
      params.value.username,
    );
    if (!profile) {
      return reply.code(404).send(
        errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message: 'Member not found.' }),
      );
    }
    return reply.code(200).send({
      data: {
        member: serializePublicProfile(profile, currentTime()),
        page: { username: profile.username },
        permissions: [] as string[],
      },
      meta: buildMeta(request.id, currentTime()),
    });
  });

  // PATCH /api/v1/members/{username} — own profile edit.
  app.patch(
    '/api/v1/members/:username',
    { preHandler: selfUnsafe },
    async (request, reply) => {
      const params = parseUsernameParams(request.params);
      if (!params.ok) return sendValidation(reply, params.errors);
      const parsed = parseMemberProfilePatch(request.body);
      if (!parsed.ok) return sendValidation(reply, parsed.errors);
      const viewer = request.auth!.member;
      const existing = await deps.memberProfileRepository.findProfileById(viewer.id);
      if (!existing) {
        return reply.code(404).send(
          errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message: 'Member not found.' }),
        );
      }
      const value = parsed.value;
      const patch: MemberProfileUpdate = {};
      const assignText = <
        K extends keyof MemberProfileUpdate,
      >(
        key: K,
        v: MemberProfileUpdate[K] | undefined,
      ) => {
        if (v !== undefined) patch[key] = v;
      };
      assignText('name', value.name);
      assignText('shortName', value.short_name);
      assignText('aboutMe', value.about_me);
      assignText('occupation', value.occupation);
      assignText('hobbies', value.hobbies);
      assignText('books', value.books);
      assignText('music', value.music);
      assignText('movies', value.movies);
      assignText('organizations', value.organizations);
      if (value.past !== undefined) patch.pastTrips = value.past;
      else if (value.past_trips !== undefined) patch.pastTrips = value.past_trips;
      if (value.planned !== undefined) patch.plannedTrips = value.planned;
      else if (value.planned_trips !== undefined) {
        patch.plannedTrips = value.planned_trips;
      }
      assignText('pleaseBring', value.please_bring);
      assignText('whereYouSleep', value.where_you_sleep);
      assignText('offerGuests', value.offer_guests);
      assignText('offerHosts', value.offer_hosts);
      assignText('gettingThere', value.getting_there);
      assignText('houseRules', value.house_rules);
      assignText('maxLengthOfStay', value.max_length_of_stay);
      assignText('maxGuests', value.max_guests);
      assignText('accommodation', value.accommodation);
      assignText('additionalAccommodationInfo', value.additional_accommodation_info);
      assignText('iLiveWith', value.i_live_with);
      assignText('standardOffers', value.standard_offers);
      assignText('restrictions', value.restrictions);
      assignText('gender', value.gender);
      assignText('birthdate', value.birthdate);
      assignText('firstname', value.firstname);
      assignText('secondname', value.secondname);
      assignText('lastname', value.lastname);
      assignText('birthyear', value.birthyear);
      assignText('birthmonth', value.birthmonth);
      assignText('birthday', value.birthday);
      if (value.profile_language !== undefined) {
        patch.profileLanguage = value.profile_language;
      } else if (value.language !== undefined) {
        patch.profileLanguage = value.language;
      }
      let hide = existing.hideAttribute ?? 0;
      hide = applyHideToggle(hide, 1, value.show_name);
      hide = applyHideToggle(hide, 4, value.show_age);
      hide = applyHideToggle(hide, 2, value.show_gender);
      if (value.show_name !== undefined) patch.showName = value.show_name;
      if (value.show_age !== undefined) patch.showAge = value.show_age;
      if (value.show_gender !== undefined) patch.showGender = value.show_gender;
      if (
        value.show_name !== undefined ||
        value.show_age !== undefined ||
        value.show_gender !== undefined
      ) {
        patch.hideAttribute = hide;
      }
      const updated = await deps.memberProfileRepository.updateProfile(
        viewer.id,
        patch,
        currentTime(),
      );
      if (!updated) {
        return reply.code(404).send(
          errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message: 'Member not found.' }),
        );
      }
      return reply.code(200).send({
        data: serializePublicProfile(updated, currentTime()),
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  // GET /api/v1/members/{username}/account — own account data.
  app.get(
    '/api/v1/members/:username/account',
    { preHandler: selfRead },
    async (request, reply) => {
      const viewer = request.auth!.member;
      const profile = await deps.memberProfileRepository.findProfileById(viewer.id);
      if (!profile) {
        return reply.code(404).send(
          errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message: 'Member not found.' }),
        );
      }
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({
        data: serializeAccount(profile),
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  // PATCH /api/v1/members/{username}/account — own account identity/flags.
  app.patch(
    '/api/v1/members/:username/account',
    { preHandler: selfUnsafe },
    async (request, reply) => {
      const parsed = parseAccountUpdate(request.body);
      if (!parsed.ok) return sendValidation(reply, parsed.errors);
      const viewer = request.auth!.member;
      const existing = await deps.memberProfileRepository.findProfileById(viewer.id);
      if (!existing) {
        return reply.code(404).send(
          errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message: 'Member not found.' }),
        );
      }
      const value = parsed.value;
      const patch: MemberProfileUpdate = {};
      if (value.name !== undefined) patch.name = value.name;
      if (value.short_name !== undefined) patch.shortName = value.short_name;
      if (value.birthdate !== undefined) patch.birthdate = value.birthdate;
      if (value.gender !== undefined) patch.gender = value.gender;
      let hide = existing.hideAttribute ?? 0;
      hide = applyHideToggle(hide, 1, value.show_name);
      hide = applyHideToggle(hide, 4, value.show_age);
      hide = applyHideToggle(hide, 2, value.show_gender);
      if (value.show_name !== undefined) patch.showName = value.show_name;
      if (value.show_age !== undefined) patch.showAge = value.show_age;
      if (value.show_gender !== undefined) patch.showGender = value.show_gender;
      if (
        value.show_name !== undefined ||
        value.show_age !== undefined ||
        value.show_gender !== undefined
      ) {
        patch.hideAttribute = hide;
      }
      const updated = await deps.memberProfileRepository.updateProfile(
        viewer.id,
        patch,
        currentTime(),
      );
      if (!updated) {
        return reply.code(404).send(
          errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message: 'Member not found.' }),
        );
      }
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({
        data: serializeAccount(updated),
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  // PATCH /api/v1/members/{username}/password — step-up password change.
  app.patch(
    '/api/v1/members/:username/password',
    { preHandler: selfUnsafe },
    async (request, reply) => {
      const parsed = parsePasswordChange(request.body);
      if (!parsed.ok) return sendValidation(reply, parsed.errors);
      const viewer = request.auth!.member;
      const outcome = await deps.authService.changePassword(
        viewer.id,
        parsed.value.current,
        parsed.value.password,
      );
      if (outcome === 'not_found') {
        return reply.code(404).send(
          errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message: 'Member not found.' }),
        );
      }
      if (outcome === 'invalid_current') {
        return sendValidation(reply, [
          {
            code: ERROR_CODES.VALIDATION_FAILED,
            message: 'Current password is incorrect.',
            field: 'current',
          },
        ]);
      }
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({
        data: {},
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  // GET /api/v1/members/{username}/preferences — own preferences + catalog.
  app.get(
    '/api/v1/members/:username/preferences',
    { preHandler: selfRead },
    async (request, reply) => {
      const viewer = request.auth!.member;
      const [catalog, preferences] = await Promise.all([
        deps.memberProfileRepository.listPreferenceCatalog(),
        deps.memberProfileRepository.getMemberPreferences(viewer.id),
      ]);
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({
        data: {
          preferences,
          catalog: catalog.map(serializeCatalogItem),
        },
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  // PATCH /api/v1/members/{username}/preferences — validated codename map.
  app.patch(
    '/api/v1/members/:username/preferences',
    { preHandler: selfUnsafe },
    async (request, reply) => {
      const parsed = parsePreferencesPatch(request.body);
      if (!parsed.ok) return sendValidation(reply, parsed.errors);
      const viewer = request.auth!.member;
      const catalog = await deps.memberProfileRepository.listPreferenceCatalog();
      const byCodename = new Map(catalog.map((item) => [item.codename.toLowerCase(), item]));
      const errors: ErrorItem[] = [];
      const normalized: Record<string, string | null> = {};
      for (const [rawCodename, rawValue] of Object.entries(parsed.value.preferences)) {
        const item = byCodename.get(rawCodename.toLowerCase());
        if (!item) {
          errors.push({
            code: ERROR_CODES.VALIDATION_FAILED,
            message: 'Unknown preference codename.',
            field: `preferences.${rawCodename}`,
          });
          continue;
        }
        if (rawValue !== null && item.possibleValues) {
          const allowed = item.possibleValues
            .split(';')
            .map((value) => value.trim())
            .filter((value) => value.length > 0);
          if (allowed.length > 0 && !allowed.includes(rawValue)) {
            errors.push({
              code: ERROR_CODES.VALIDATION_FAILED,
              message: `Preference value must be one of: ${allowed.join(', ')}.`,
              field: `preferences.${rawCodename}`,
            });
            continue;
          }
        }
        normalized[item.codename] = rawValue;
      }
      if (errors.length > 0) return sendValidation(reply, errors);
      await deps.memberProfileRepository.setMemberPreferences(
        viewer.id,
        normalized,
        currentTime(),
      );
      const [updatedCatalog, preferences] = await Promise.all([
        deps.memberProfileRepository.listPreferenceCatalog(),
        deps.memberProfileRepository.getMemberPreferences(viewer.id),
      ]);
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({
        data: {
          preferences,
          catalog: updatedCatalog.map(serializeCatalogItem),
        },
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );
}
