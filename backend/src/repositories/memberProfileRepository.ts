import type { Queryable } from '../db/types.js';
import { SqlParams } from './sqlUtils.js';

export interface MemberProfileRecord {
  id: number;
  username: string;
  email: string;
  status: string;
  locale: string | null;
  name: string | null;
  shortName: string | null;
  hideAttribute: number | null;
  showName: boolean | null;
  showAge: boolean | null;
  showGender: boolean | null;
  aboutMe: string | null;
  occupation: string | null;
  hobbies: string | null;
  books: string | null;
  music: string | null;
  movies: string | null;
  organizations: string | null;
  pastTrips: string | null;
  plannedTrips: string | null;
  pleaseBring: string | null;
  whereYouSleep: string | null;
  offerGuests: string | null;
  offerHosts: string | null;
  gettingThere: string | null;
  houseRules: string | null;
  maxLengthOfStay: string | null;
  maxGuests: number | null;
  accommodation: 'yes' | 'no' | null;
  additionalAccommodationInfo: string | null;
  iLiveWith: string | null;
  standardOffers: string | null;
  restrictions: string | null;
  gender: 'male' | 'female' | 'other' | null;
  birthdate: string | null;
  firstname: string | null;
  secondname: string | null;
  lastname: string | null;
  birthyear: number | null;
  birthmonth: number | null;
  birthday: number | null;
  profileLanguage: string | null;
  created: Date | null;
  updated: Date | null;
}

export type MemberProfileUpdate = Partial<
  Omit<MemberProfileRecord, 'id' | 'username' | 'email' | 'status' | 'locale' | 'created' | 'updated'>
>;

export interface PreferenceCatalogItem {
  id: number;
  codename: string;
  description: string | null;
  codeDescription: string | null;
  defaultValue: string | null;
  possibleValues: string | null;
  status: string | null;
  position: number | null;
}

export interface MemberProfileRepository {
  findProfileByUsername(username: string): Promise<MemberProfileRecord | null>;
  findProfileById(id: number): Promise<MemberProfileRecord | null>;
  updateProfile(
    id: number,
    patch: MemberProfileUpdate,
    now: Date,
  ): Promise<MemberProfileRecord | null>;
  listPreferenceCatalog(): Promise<PreferenceCatalogItem[]>;
  getMemberPreferences(memberId: number): Promise<Record<string, string | null>>;
  setMemberPreferences(
    memberId: number,
    values: Record<string, string | null>,
    now: Date,
  ): Promise<void>;
}

const PROFILE_COLUMNS = `id, username::text AS username, email::text AS email,
  status::text AS status, locale, name, short_name, hide_attribute,
  show_name, show_age, show_gender, about_me, occupation, hobbies, books,
  music, movies, organizations, past_trips, planned_trips, please_bring,
  where_you_sleep, offer_guests, offer_hosts, getting_there, house_rules,
  max_length_of_stay, max_guests, accommodation::text AS accommodation,
  additional_accommodation_info, i_live_with, standard_offers, restrictions,
  gender::text AS gender, birthdate::text AS birthdate, firstname, secondname,
  lastname, birthyear, birthmonth, birthday, profile_language, created, updated`;

/** Allowlisted camelCase patch keys -> SQL column/cast. Unknown keys are ignored. */
const PROFILE_PATCH_COLUMNS: Readonly<
  Record<string, { column: string; cast?: string }>
> = {
  name: { column: 'name' },
  shortName: { column: 'short_name' },
  hideAttribute: { column: 'hide_attribute' },
  showName: { column: 'show_name' },
  showAge: { column: 'show_age' },
  showGender: { column: 'show_gender' },
  aboutMe: { column: 'about_me' },
  occupation: { column: 'occupation' },
  hobbies: { column: 'hobbies' },
  books: { column: 'books' },
  music: { column: 'music' },
  movies: { column: 'movies' },
  organizations: { column: 'organizations' },
  pastTrips: { column: 'past_trips' },
  plannedTrips: { column: 'planned_trips' },
  pleaseBring: { column: 'please_bring' },
  whereYouSleep: { column: 'where_you_sleep' },
  offerGuests: { column: 'offer_guests' },
  offerHosts: { column: 'offer_hosts' },
  gettingThere: { column: 'getting_there' },
  houseRules: { column: 'house_rules' },
  maxLengthOfStay: { column: 'max_length_of_stay' },
  maxGuests: { column: 'max_guests' },
  accommodation: { column: 'accommodation', cast: 'bw.accommodation_type' },
  additionalAccommodationInfo: { column: 'additional_accommodation_info' },
  iLiveWith: { column: 'i_live_with' },
  standardOffers: { column: 'standard_offers' },
  restrictions: { column: 'restrictions' },
  gender: { column: 'gender', cast: 'bw.gender_type' },
  birthdate: { column: 'birthdate' },
  firstname: { column: 'firstname' },
  secondname: { column: 'secondname' },
  lastname: { column: 'lastname' },
  birthyear: { column: 'birthyear' },
  birthmonth: { column: 'birthmonth' },
  birthday: { column: 'birthday' },
  profileLanguage: { column: 'profile_language' },
};

type Row = Record<string, unknown>;

function toDate(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value : new Date(String(value));
}

function nullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapProfile(row: Row): MemberProfileRecord {
  return {
    id: Number(row.id),
    username: String(row.username),
    email: String(row.email),
    status: String(row.status),
    locale: nullableString(row.locale),
    name: nullableString(row.name),
    shortName: nullableString(row.short_name),
    hideAttribute: nullableNumber(row.hide_attribute),
    showName: typeof row.show_name === 'boolean' ? row.show_name : null,
    showAge: typeof row.show_age === 'boolean' ? row.show_age : null,
    showGender: typeof row.show_gender === 'boolean' ? row.show_gender : null,
    aboutMe: nullableString(row.about_me),
    occupation: nullableString(row.occupation),
    hobbies: nullableString(row.hobbies),
    books: nullableString(row.books),
    music: nullableString(row.music),
    movies: nullableString(row.movies),
    organizations: nullableString(row.organizations),
    pastTrips: nullableString(row.past_trips),
    plannedTrips: nullableString(row.planned_trips),
    pleaseBring: nullableString(row.please_bring),
    whereYouSleep: nullableString(row.where_you_sleep),
    offerGuests: nullableString(row.offer_guests),
    offerHosts: nullableString(row.offer_hosts),
    gettingThere: nullableString(row.getting_there),
    houseRules: nullableString(row.house_rules),
    maxLengthOfStay: nullableString(row.max_length_of_stay),
    maxGuests: nullableNumber(row.max_guests),
    accommodation:
      row.accommodation === 'yes' || row.accommodation === 'no'
        ? row.accommodation
        : null,
    additionalAccommodationInfo: nullableString(row.additional_accommodation_info),
    iLiveWith: nullableString(row.i_live_with),
    standardOffers: nullableString(row.standard_offers),
    restrictions: nullableString(row.restrictions),
    gender:
      row.gender === 'male' || row.gender === 'female' || row.gender === 'other'
        ? row.gender
        : null,
    birthdate: nullableString(row.birthdate),
    firstname: nullableString(row.firstname),
    secondname: nullableString(row.secondname),
    lastname: nullableString(row.lastname),
    birthyear: nullableNumber(row.birthyear),
    birthmonth: nullableNumber(row.birthmonth),
    birthday: nullableNumber(row.birthday),
    profileLanguage: nullableString(row.profile_language),
    created: toDate(row.created),
    updated: toDate(row.updated),
  };
}

export class PostgresMemberProfileRepository implements MemberProfileRepository {
  constructor(private readonly db: Queryable) {}

  async findProfileByUsername(username: string): Promise<MemberProfileRecord | null> {
    const result = await this.db.query<Row>(
      `SELECT ${PROFILE_COLUMNS}
         FROM bw.members
        WHERE username = $1::citext
        LIMIT 1`,
      [username],
    );
    const row = result.rows[0];
    return row ? mapProfile(row) : null;
  }

  async findProfileById(id: number): Promise<MemberProfileRecord | null> {
    const result = await this.db.query<Row>(
      `SELECT ${PROFILE_COLUMNS}
         FROM bw.members
        WHERE id = $1
        LIMIT 1`,
      [id],
    );
    const row = result.rows[0];
    return row ? mapProfile(row) : null;
  }

  async updateProfile(
    id: number,
    patch: MemberProfileUpdate,
    now: Date,
  ): Promise<MemberProfileRecord | null> {
    const params = new SqlParams();
    const assignments: string[] = [];
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      const column = PROFILE_PATCH_COLUMNS[key];
      if (!column) continue;
      const placeholder = params.add(value);
      assignments.push(
        `${column.column} = ${placeholder}${column.cast ? `::${column.cast}` : ''}`,
      );
    }
    assignments.push(`updated = ${params.add(now)}`);
    const idPlaceholder = params.add(id);
    const result = await this.db.query<Row>(
      `UPDATE bw.members
          SET ${assignments.join(', ')}
        WHERE id = ${idPlaceholder}
        RETURNING ${PROFILE_COLUMNS}`,
      params.snapshot(),
    );
    const row = result.rows[0];
    return row ? mapProfile(row) : null;
  }

  async listPreferenceCatalog(): Promise<PreferenceCatalogItem[]> {
    const result = await this.db.query<Row>(
      `SELECT id, codename::text AS codename, codedescription, description,
              default_value, possible_values, status, position
         FROM bw.preference_catalog
        ORDER BY position NULLS LAST, codename`,
    );
    return result.rows.map((row) => ({
      id: Number(row.id),
      codename: String(row.codename),
      description: nullableString(row.description),
      codeDescription: nullableString(row.codedescription),
      defaultValue: nullableString(row.default_value),
      possibleValues: nullableString(row.possible_values),
      status: nullableString(row.status),
      position: nullableNumber(row.position),
    }));
  }

  async getMemberPreferences(memberId: number): Promise<Record<string, string | null>> {
    const result = await this.db.query<Row>(
      `SELECT pc.codename::text AS codename,
              COALESCE(mp.value, pc.default_value) AS value
         FROM bw.preference_catalog pc
         LEFT JOIN bw.member_preferences mp
           ON mp.preference_id = pc.id AND mp.member_id = $1
        ORDER BY pc.position NULLS LAST, pc.codename`,
      [memberId],
    );
    const values: Record<string, string | null> = {};
    for (const row of result.rows) {
      values[String(row.codename)] = nullableString(row.value);
    }
    return values;
  }

  async setMemberPreferences(
    memberId: number,
    values: Record<string, string | null>,
    now: Date,
  ): Promise<void> {
    for (const [codename, value] of Object.entries(values)) {
      await this.db.query(
        `INSERT INTO bw.member_preferences
           (member_id, preference_id, value, created, updated)
         SELECT $1, pc.id, $3, $4, $4
           FROM bw.preference_catalog pc
          WHERE pc.codename = $2::citext
         ON CONFLICT (member_id, preference_id)
         DO UPDATE SET value = EXCLUDED.value, updated = EXCLUDED.updated`,
        [memberId, codename, value, now],
      );
    }
  }
}
