export interface LocationSuggestion {
  type: string;
  isAdminUnit: boolean;
  id: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  countryCode: string | null;
}

export interface LocationRepository {
  /** Prefix autocomplete for places (feature_class='P'), max 25 results. */
  searchPlaces(term: string, limit: number): Promise<LocationSuggestion[]>;
  /** Exact place autocomplete for places (feature_class='P'), max 100 results. */
  searchPlacesExact(term: string, limit: number): Promise<LocationSuggestion[]>;
}
