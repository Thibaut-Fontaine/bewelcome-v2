import type { Queryable } from '../db/types.js';
import {
  buildLocationPlacesExactQuery,
  buildLocationPlacesPrefixQuery,
  LOCATION_PLACE_EXACT_LIMIT,
  LOCATION_PLACE_PREFIX_LIMIT,
  LOCATION_TYPE_PLACE_EXACT,
  LOCATION_TYPE_PLACES,
  mapLocationRow,
  primaryLocationTerm,
  type LocationRow,
} from './locationSql.js';
import type {
  LocationRepository,
  LocationSuggestion,
} from './locationTypes.js';

export class PostgresLocationRepository implements LocationRepository {
  constructor(private readonly db: Queryable) {}

  async searchPlaces(
    term: string,
    limit: number = LOCATION_PLACE_PREFIX_LIMIT,
  ): Promise<LocationSuggestion[]> {
    if (primaryLocationTerm(term) === '') return [];
    const sql = buildLocationPlacesPrefixQuery(term, limit);
    const result = await this.db.query<LocationRow & Record<string, unknown>>(
      sql.text,
      sql.params,
    );
    return result.rows.map((row) => mapLocationRow(row, LOCATION_TYPE_PLACES));
  }

  async searchPlacesExact(
    term: string,
    limit: number = LOCATION_PLACE_EXACT_LIMIT,
  ): Promise<LocationSuggestion[]> {
    if (primaryLocationTerm(term) === '') return [];
    const sql = buildLocationPlacesExactQuery(term, limit);
    const result = await this.db.query<LocationRow & Record<string, unknown>>(
      sql.text,
      sql.params,
    );
    return result.rows.map((row) => mapLocationRow(row, LOCATION_TYPE_PLACE_EXACT));
  }
}
