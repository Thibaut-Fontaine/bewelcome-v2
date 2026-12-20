/**
 * Search Locations form choices aligned with the legacy BeWelcome search form.
 *
 * Numeric DTO enums (member search query params):
 * - distance: selectable [0, 5, 10, 15, 20, 50, 100, 200]; the legacy DTO also
 *   lists -1 ("See on map", key `search.see_map`), which requires show_on_map +
 *   bounds and is deferred in this slice (kept in DEFERRED_DISTANCE_OPTIONS for
 *   traceability, not rendered or forwarded; 500/1000 are rejected by the legacy DTO)
 * - can_host: [1, 2, 3, 4, 5, 10, 20]
 * - last_active: [1, 2, 3, 6, 12, 24, 2400] (months)
 * - order: [2, 6, 8, 10, 12, 14]
 * - direction: [1, 2]
 * - items: [5, 10, 20, 50, 100]
 */

export interface SearchOption {
  value: string;
  label: string;
  /** Legacy translation key / trace anchor. */
  key: string;
}

/** Selectable distances (km) in this slice (legacy -1 map-bounds mode is deferred). */
export const DISTANCE_NUMERIC_VALUES = [0, 5, 10, 15, 20, 50, 100, 200] as const;
/** Legacy DTO map-bounds value kept for traceability only until map-bounds mode lands. */
export const DEFERRED_DISTANCE_NUMERIC_VALUES = [-1] as const;
export const CAN_HOST_NUMERIC_VALUES = [1, 2, 3, 4, 5, 10, 20] as const;
export const LAST_ACTIVE_NUMERIC_VALUES = [1, 2, 3, 6, 12, 24, 2400] as const;
export const ORDER_NUMERIC_VALUES = [2, 6, 8, 10, 12, 14] as const;
export const DIRECTION_NUMERIC_VALUES = [1, 2] as const;
export const ITEMS_NUMERIC_VALUES = [5, 10, 20, 50, 100] as const;

export const DEFAULT_DISTANCE = 20;
export const DEFAULT_CAN_HOST = 1;
export const DEFAULT_LAST_ACTIVE = 24;
export const DEFAULT_ORDER = 6;
export const DEFAULT_DIRECTION = 2;
export const DEFAULT_ITEMS = 20;

/** Age filter enum 18..120 step 2 (search-api-delta EP-171). */
export const AGE_NUMERIC_VALUES: readonly number[] = Array.from(
  { length: 52 },
  (_, index) => 18 + index * 2,
);
export const AGE_OPTIONS: readonly SearchOption[] = AGE_NUMERIC_VALUES.map((age) => ({
  value: String(age),
  label: String(age),
  key: 'label.age',
}));

export const GENDER_NUMERIC_VALUES = ['male', 'female', 'other'] as const;
export type SearchGender = (typeof GENDER_NUMERIC_VALUES)[number];
export const GENDER_OPTIONS: readonly SearchOption[] = [
  { value: 'male', label: 'Male', key: 'search.gender.male' },
  { value: 'female', label: 'Female', key: 'search.gender.female' },
  { value: 'other', label: 'Other', key: 'search.gender.other' },
];

export const DISTANCE_OPTIONS: readonly SearchOption[] = [
  { value: '0', label: 'Exact location', key: 'search.radius.exact' },
  { value: '5', label: '5 km', key: 'search.radius.5' },
  { value: '10', label: '10 km', key: 'search.radius.10' },
  { value: '15', label: '15 km', key: 'search.radius.15' },
  { value: '20', label: '20 km', key: 'search.radius.20' },
  { value: '50', label: '50 km', key: 'search.radius.50' },
  { value: '100', label: '100 km', key: 'search.radius.100' },
  { value: '200', label: '200 km', key: 'search.radius.200' },
];

/**
 * Legacy distance -1 "See on map" (`search.see_map`, values `-1`) is documented
 * here for traceability but is NOT rendered in the select, NOT accepted by the
 * form/URL schema, and NOT sent to the API until map-bounds search
 * (`show_on_map` + bounds) is implemented. See README "Deferred".
 */
export const DEFERRED_DISTANCE_OPTIONS: readonly SearchOption[] = [
  { value: '-1', label: 'See on map (map bounds)', key: 'search.see_map' },
];

export const CAN_HOST_OPTIONS: readonly SearchOption[] = [
  { value: '1', label: '1 guest', key: 'searchcanhostatleast.1' },
  { value: '2', label: '2 guests', key: 'searchcanhostatleast.2' },
  { value: '3', label: '3 guests', key: 'searchcanhostatleast.3' },
  { value: '4', label: '4 guests', key: 'searchcanhostatleast.4' },
  { value: '5', label: '5 guests', key: 'searchcanhostatleast.5' },
  { value: '10', label: '10 guests', key: 'searchcanhostatleast.10' },
  { value: '20', label: '20 guests', key: 'searchcanhostatleast.20' },
];

export const LAST_ACTIVE_OPTIONS: readonly SearchOption[] = [
  { value: '1', label: 'Last month', key: 'search.filter.last.active.1month' },
  { value: '2', label: 'Last 2 months', key: 'search.filter.last.active.2months' },
  { value: '3', label: 'Last 3 months', key: 'search.filter.last.active.3months' },
  { value: '6', label: 'Last 6 months', key: 'search.filter.last.active.6months' },
  { value: '12', label: 'Last year', key: 'search.filter.last.active.year' },
  { value: '24', label: 'Last 2 years', key: 'search.filter.last.active.2years' },
  { value: '2400', label: 'All', key: 'search.filter.last.active.all' },
];

export const ORDER_OPTIONS: readonly SearchOption[] = [
  { value: '2', label: 'Username', key: 'search.order.username' },
  { value: '6', label: 'Accommodation', key: 'search.order.accommodation' },
  { value: '8', label: 'Last login', key: 'search.order.login' },
  { value: '10', label: 'Membership', key: 'search.order.membership' },
  { value: '12', label: 'Comments', key: 'search.order.comments' },
  { value: '14', label: 'Distance', key: 'search.order.distance' },
];

export const DIRECTION_OPTIONS: readonly SearchOption[] = [
  { value: '1', label: 'Ascending', key: 'search.direction.ascending' },
  { value: '2', label: 'Descending', key: 'search.direction.descending' },
];

export const ITEMS_OPTIONS: readonly SearchOption[] = [
  { value: '5', label: '5', key: 'label.items.5' },
  { value: '10', label: '10', key: 'label.items.10' },
  { value: '20', label: '20', key: 'label.items.20' },
  { value: '50', label: '50', key: 'label.items.50' },
  { value: '100', label: '100', key: 'label.items.100' },
];

/** Location suggestion `name` uses `#` separators; display renders them as `, `. */
export function formatLocationDisplayName(name: string): string {
  return name
    .split('#')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');
}

/** Legacy `location_name` hidden field = first `#` segment of the suggestion name. */
export function locationFirstSegment(name: string): string {
  const [first] = name.split('#');
  return (first ?? name).trim();
}
