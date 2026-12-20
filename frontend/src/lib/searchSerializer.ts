/**
 * Canonical flat query-string (de)serialization for TanStack Router.
 *
 * TanStack Router's default `parseSearch` JSON-parses scalar values that look
 * like numbers/booleans/JSON (`location_geoname_id=2988507` -> number,
 * `keywords=123` -> number, `location=null` -> null), and its default
 * `stringifySearch` re-quotes such strings (`location_geoname_id=%222988507%22`).
 * Search URLs in BeWelcome are flat, unquoted query strings (matching the API
 * query parameters), so this serializer keeps every value as its raw string on
 * parse and emits canonical unquoted values on stringify. Field-level Zod
 * coercion in the route `validateSearch` produces typed search values.
 */
export function parseAppSearch(searchStr: string): Record<string, string> {
  const query = searchStr.startsWith('?') ? searchStr.slice(1) : searchStr;
  const result: Record<string, string> = {};
  if (!query) return result;
  const params = new URLSearchParams(query);
  for (const [key, value] of params.entries()) {
    // Flat scalar params: last occurrence wins, matching URLSearchParams.get().
    result[key] = value;
  }
  return result;
}

export function stringifyAppSearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      // Canonical URL lists are comma-separated scalars so the flat parser
      // (last occurrence wins) round-trips multi-value filters.
      const items = value
        .filter((item) => item !== undefined && item !== null && item !== '')
        .map((item) => String(item));
      if (items.length > 0) params.set(key, items.join(','));
      continue;
    }
    if (typeof value === 'object') {
      params.set(key, JSON.stringify(value));
      continue;
    }
    params.set(key, String(value));
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}
