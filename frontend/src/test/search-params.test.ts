import { describe, expect, it } from 'vitest';
import { parseAppSearch, stringifyAppSearch } from '../lib/searchSerializer';
import { buildMemberSearchQuery, parseSearchLocationsSearch } from '../features/search/searchParams';
import { formValuesFromSearch } from '../features/search/schema';

describe('search URL serialization and parsing', () => {
  it('round-trips canonical unquoted query strings without JSON-parsing scalar values', () => {
    const canonical =
      '?location=Berlin&location_geoname_id=2950159&keywords=123&location_latitude=52.52&location_longitude=13.405&distance=20&accommodation_no=false&page=1&items=20';
    const parsed = parseAppSearch(canonical);

    expect(parsed).toEqual({
      location: 'Berlin',
      location_geoname_id: '2950159',
      keywords: '123',
      location_latitude: '52.52',
      location_longitude: '13.405',
      distance: '20',
      accommodation_no: 'false',
      page: '1',
      items: '20',
    });
    expect(parsed.keywords).toBe('123');
    expect(parsed.location_geoname_id).toBe('2950159');
    expect(stringifyAppSearch(parsed)).toBe(canonical);
    expect(stringifyAppSearch(parsed)).not.toContain('%22');
  });

  it('keeps unquoted output for app-generated numeric, boolean and string params', () => {
    const out = stringifyAppSearch({
      location_geoname_id: '2988507',
      keywords: '123',
      distance: 20,
      page: 1,
      accommodation_yes: false,
      empty: undefined,
    });

    expect(out).toContain('location_geoname_id=2988507');
    expect(out).toContain('keywords=123');
    expect(out).toContain('distance=20');
    expect(out).toContain('accommodation_yes=false');
    expect(out).not.toContain('%22');
    expect(out).not.toContain('empty');
  });

  it('parses canonical deep-link params into typed search values', () => {
    const search = parseSearchLocationsSearch(
      parseAppSearch(
        '?location=Berlin&location_geoname_id=2950159&location_latitude=52.52&location_longitude=13.405&keywords=123&distance=20&accommodation_no=false&page=1&items=20',
      ),
    );

    expect(search).toEqual({
      location: 'Berlin',
      location_geoname_id: '2950159',
      location_latitude: 52.52,
      location_longitude: 13.405,
      keywords: '123',
      distance: 20,
      accommodation_no: false,
      page: 1,
      items: 20,
    });
    expect(typeof search.location_geoname_id).toBe('string');
    expect(typeof search.keywords).toBe('string');
  });

  it('preserves valid fields when individual URL params are invalid and normalizes numeric-looking values', () => {
    const search = parseSearchLocationsSearch({
      location: 'Berlin',
      location_geoname_id: 2950159,
      keywords: 123,
      page: 'abc',
      distance: 'not-a-number',
      items: '10',
      accommodation_no: false,
    });

    expect(search).toEqual({
      location: 'Berlin',
      location_geoname_id: '2950159',
      keywords: '123',
      items: 10,
      accommodation_no: false,
    });
    expect(buildMemberSearchQuery({ location: 'Berlin', distance: -1 }).distance).toBe(20);
  });

  it('parses and builds the full V1 canonical filters (age, gender, groups, languages, booleans, UI prefs)', () => {
    const search = parseSearchLocationsSearch({
      location: 'Berlin',
      location_geoname_id: '2950159',
      location_latitude: '52.52',
      location_longitude: '13.405',
      min_age: '24',
      max_age: '40',
      gender: 'male,female',
      groups: '1,2',
      languages: 'en,FR',
      offers_dinner: 'true',
      offers_tour: true,
      accessible: '1',
      has_profile_picture: 'true',
      has_about_me: 'true',
      no_smoking: 'true',
      no_alcohol: 'true',
      no_drugs: 'true',
      has_comments: 'true',
      show_map: 'true',
      show_options: 'false',
    });

    expect(search).toMatchObject({
      min_age: 24,
      max_age: 40,
      gender: ['male', 'female'],
      groups: [1, 2],
      languages: ['en', 'fr'],
      offers_dinner: true,
      offers_tour: true,
      accessible: true,
      has_profile_picture: true,
      has_about_me: true,
      no_smoking: true,
      no_alcohol: true,
      no_drugs: true,
      has_comments: true,
      show_map: true,
      show_options: false,
    });

    const query = buildMemberSearchQuery(search);
    expect(query).toMatchObject({
      min_age: 24,
      max_age: 40,
      gender: ['male', 'female'],
      groups: ['1', '2'],
      languages: ['en', 'fr'],
      offers_dinner: true,
      offers_tour: true,
      accessible: true,
      has_profile_picture: true,
      has_about_me: true,
      no_smoking: true,
      no_alcohol: true,
      no_drugs: true,
      has_comments: true,
      show_map: true,
      show_options: false,
    });
  });

  it('drops invalid individual new filter fields while preserving valid ones', () => {
    const search = parseSearchLocationsSearch({
      min_age: '25',
      max_age: '999',
      gender: 'male,robot',
      groups: '0,abc,2',
      languages: 'en,!!',
      accessible: 'not-a-bool',
      show_options: '0',
    });
    expect(search).toMatchObject({
      gender: ['male'],
      groups: [2],
      languages: ['en'],
      show_options: false,
    });
    expect(search.min_age).toBeUndefined();
    expect(search.max_age).toBeUndefined();
    expect(search.accessible).toBeUndefined();

    const query = buildMemberSearchQuery({ location: 'Berlin', location_geoname_id: '1', location_latitude: 1, location_longitude: 1 });
    expect(query.show_options).toBe(true);
    expect(query.has_comments).toBe(false);
  });

  it('treats the deferred legacy distance -1 as unavailable and falls back to the default', () => {
    const search = parseSearchLocationsSearch(
      parseAppSearch(
        '?location=Berlin&location_geoname_id=2950159&location_latitude=52.52&location_longitude=13.405&distance=-1',
      ),
    );

    expect(search.distance).toBeUndefined();
    expect(formValuesFromSearch(search).distance).toBe('20');
    expect(buildMemberSearchQuery(search).distance).toBe(20);
  });
});
