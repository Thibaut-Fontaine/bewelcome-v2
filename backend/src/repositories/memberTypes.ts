export const MEMBER_SEARCH_STATUSES = ['Active', 'OutOfRemind'] as const;

/**
 * Legacy MemberStatusType::MEMBER_COMMENTS_ARRAY. Only comments authored by
 * members in these statuses contribute to member-search comment counts
 * (visible comments only: show_to_other_members = true). Every value exists in
 * bw.member_status.
 */
export const MEMBER_COMMENT_AUTHOR_STATUSES = [
  'Active',
  'ActiveHidden',
  'AskToLeave',
  'ChoiceInactive',
  'OutOfRemind',
  'SuspendedBeta',
  'Pending',
] as const;

export const MEMBER_DISTANCE_VALUES = [-1, 0, 5, 10, 15, 20, 50, 100, 200] as const;
export const MEMBER_CAN_HOST_VALUES = [1, 2, 3, 4, 5, 10, 20] as const;
export const MEMBER_LAST_ACTIVE_VALUES = [1, 2, 3, 6, 12, 24, 2400] as const;
export const MEMBER_ORDER_VALUES = [2, 6, 8, 10, 12, 14] as const;
export const MEMBER_DIRECTION_VALUES = [1, 2] as const;
export const MEMBER_ITEM_VALUES = [5, 10, 20, 50, 100] as const;
export const MEMBER_GENDER_VALUES = ['male', 'female', 'other'] as const;

export type MemberGender = (typeof MEMBER_GENDER_VALUES)[number];
export type MemberSearchOrder = (typeof MEMBER_ORDER_VALUES)[number];
export type MemberSearchDirection = (typeof MEMBER_DIRECTION_VALUES)[number];

/** Normalized, validated member-search query passed to the repository layer. */
export interface MemberSearchQuery {
  location: string | null;
  keywords: string | null;
  distance: number;
  groups: number[];
  languages: string[];
  minAge: number | null;
  maxAge: number | null;
  gender: MemberGender[];
  canHost: number;
  lastActive: number;
  order: MemberSearchOrder;
  direction: MemberSearchDirection;
  page: number;
  items: number;
  accommodationYes: boolean;
  accommodationNo: boolean;
  offersDinner: boolean;
  offersTour: boolean;
  accessible: boolean;
  hasProfilePicture: boolean;
  hasAboutMe: boolean;
  noSmoking: boolean;
  noAlcohol: boolean;
  noDrugs: boolean;
  hasComments: boolean;
  showMap: boolean;
  showOptions: boolean;
  locationFullname: string | null;
  locationName: string | null;
  locationGeonameId: number | null;
  locationLatitude: number | null;
  locationLongitude: number | null;
  locationAdminUnit: boolean;
  showOnMap: boolean;
  minLatitude: number | null;
  minLongitude: number | null;
  maxLatitude: number | null;
  maxLongitude: number | null;
  /**
   * Server-side viewer context, never a request parameter (default false).
   * false = anonymous/guest semantics: all comment counts are 0 and order 12 sorts
   * by last_active DESC (legacy SearchAdapter.php:131, 352-361).
   * true = authenticated semantics: visible counts from allowed author statuses
   * (MEMBER_COMMENTS_ARRAY) and order 12 by raw comment count. Auth wiring
   * (SG-004) must set this from the resolved session/bearer, never from query input.
   */
  authenticated: boolean;
}

/** Public member card shape (MemberSearchResult in the API delta). */
export interface MemberSearchResult {
  member_id: string;
  username: string;
  display_name?: string;
  city: string | null;
  country: string | null;
  age: number | null;
  gender: MemberGender | null;
  accommodation: 'yes' | 'no' | null;
  max_guests: number | null;
  hosting_interest: number | null;
  comment_count: number;
  positive_count: number;
  neutral_count: number;
  negative_count: number;
  last_active: string | null;
  created: string | null;
  avatar_url: string | null;
  profile_url: string;
}

export interface MemberSearchRepositoryResult {
  items: MemberSearchResult[];
  total: number;
  /** Effective page after out-of-range normalization. */
  page: number;
}

export interface MemberSearchRepository {
  search(query: MemberSearchQuery): Promise<MemberSearchRepositoryResult>;
}
