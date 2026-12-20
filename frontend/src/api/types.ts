/**
 * Hand-authored subset of the BeWelcome API contract for the first frontend
 * vertical slice (health, location suggestions, member search).
 *
 * Covers the shared error/envelope types (`ErrorEnvelope`, `ErrorItem`,
 * `ListMeta`, `HealthResponse`) and search DTOs (`LocationSuggestion`,
 * `LocationSuggestionList`, `MemberSearchResult`, `MemberSearchMapPoint`,
 * `SearchResultsPage`).
 *
 * IDs are opaque strings preserving legacy numeric values.
 */

export type QueryPrimitive = string | number | boolean | null | undefined;
export type QueryParams = Record<string, QueryPrimitive | QueryPrimitive[]>;

export interface ResponseMeta {
  request_id?: string;
  timestamp?: string;
  page?: number;
  per_page?: number;
  total?: number;
  total_pages?: number;
}

export interface ApiEnvelope<T> {
  data: T;
  meta?: ResponseMeta;
}

export interface ApiFieldError {
  code: string;
  message: string;
  field?: string;
  /**
   * Legacy translation key. Backend emits it at `details.message_key`
   * (OpenAPI ErrorItem.details); top-level `message_key` is tolerated for
   * compatibility. Used for fallback copy when the message is missing/key-like.
   */
  message_key?: string;
  details?: Record<string, unknown>;
}

export interface ErrorEnvelope {
  errors: ApiFieldError[];
}

export interface HealthResponse {
  status: string;
  version?: string;
  dependencies?: Record<string, unknown>;
}

/** `LocationSuggestion` (delta ADD schema). */
export interface LocationSuggestion {
  /** Localized type label (e.g. exact place / places / admin units / countries). */
  type: string;
  isAdminUnit: boolean;
  id: string;
  /** `name#admin1#country`; UI renders `#` as `, `. */
  name: string;
  latitude: number | null;
  longitude: number | null;
  countryCode?: string | null;
}

/** `LocationSuggestionList` (delta ADD schema). */
export interface LocationSuggestionList {
  locations: LocationSuggestion[];
}

/** `ListMeta` (base OpenAPI schema). */
export interface PaginationMeta {
  page: number;
  per_page: number;
  total: number;
  total_pages: number;
}

export type MemberGender = 'male' | 'female' | 'other';
export type AccommodationValue = 'yes' | 'no';

/** `MemberSearchResult` (delta ADD schema). No email / address / birthdate. */
export interface MemberSearchResult {
  member_id: string;
  username: string;
  display_name?: string;
  city?: string | null;
  country?: string | null;
  age?: number | null;
  gender?: MemberGender | null;
  accommodation?: AccommodationValue | null;
  max_guests?: number | null;
  hosting_interest?: number | null;
  comment_count?: number;
  positive_count?: number;
  neutral_count?: number;
  negative_count?: number;
  /** Authenticated viewer only. */
  message_count?: number | null;
  last_active?: string | null;
  created?: string | null;
  /** Authenticated viewer only percentage. */
  reply_rate?: number | null;
  avatar_url?: string | null;
  profile_url: string;
}

export interface MemberSearchMapPoint {
  username: string;
  latitude: number;
  longitude: number;
  hosting?: AccommodationValue | null;
}

/** Modified `SearchResultsPage` (delta); canonical list field is `items`. */
export interface SearchResultsPage {
  query?: Record<string, unknown>;
  filters?: Record<string, unknown>;
  items: MemberSearchResult[];
  map_members?: MemberSearchMapPoint[];
  pagination: PaginationMeta;
  /** @deprecated baseline compatibility field; not used by legacy search. */
  facets?: Record<string, unknown>;
}

/**
 * Canonical flat snake_case query for `GET /api/v1/search/members` (EP-171).
 * The first slice sends the core filters; the index signature leaves room for
 * deferred filters (groups, languages, gender, age, offers, ...).
 */
/** `MemberSummary` (base OpenAPI schema). */
export interface MemberSummary {
  id: string;
  username: string;
  name?: string;
  age?: number;
  gender?: string;
  city?: string;
  country?: string;
  profile_picture_url?: string;
  languages?: string[];
  last_active?: string;
}

/** `AuthSession` (base OpenAPI schema, GET /api/v1/auth/me and POST /api/v1/auth/login). */
export interface AuthSession {
  authenticated?: boolean;
  member?: MemberSummary | null;
  roles?: string[];
  csrf_token?: string;
  locale?: string;
  translation_mode?: boolean;
}

/** `CsrfResponse` (base OpenAPI schema, GET /api/v1/auth/csrf). */
export interface CsrfResponse {
  csrf_token: string;
}

/** `LoginRequest` (base OpenAPI schema, POST /api/v1/auth/login). */
export interface LoginRequest {
  /** Username or email. */
  username: string;
  password: string;
  remember_me?: boolean;
}

/** `SignupRequest` (base OpenAPI schema, POST /api/v1/auth/signup). */
export interface SignupRequest {
  locale?: string;
  username: string;
  email: string;
  password: string;
  terms_privacy: boolean;
  accommodation?: string;
  hosting_interest?: string;
}

/** `MemberSession` (base OpenAPI schema, response of POST /api/v1/auth/signup). */
export interface MemberSession {
  member?: MemberSummary;
  profile?: Record<string, unknown>;
  session?: AuthSession;
}

/** `PasswordForgotRequest` (base OpenAPI schema, POST /api/v1/auth/password/forgot). */
export interface PasswordForgotRequest {
  /** Username or email. */
  username: string;
  action?: string;
}

/** `PasswordResetRequest` (base OpenAPI schema, POST /api/v1/auth/password/reset/{username}/{token}). */
export interface PasswordResetRequest {
  password: string;
}

export type EmptyObject = Record<string, never>;

/** `MemberSuggestion` / `MemberSuggestionList` (search delta EP-182). */
export interface MemberSuggestion {
  id: string;
  label: string;
  value: string;
}

export interface MemberSuggestionList {
  items: MemberSuggestion[];
}

/** EP-177 `MemberPreview` typed shapes (no email/address/birthdate). */
export interface MemberPreviewActions {
  can_request: boolean;
  can_message: boolean;
  can_invite?: boolean;
  can_message_leg?: boolean;
  request_url?: string | null;
  message_url?: string | null;
  invite_url?: string | null;
}

export interface ExistingConversation {
  id: string;
  url: string;
  status?: string | null;
}

export interface MemberPreviewContext {
  embed?: boolean;
  leg?: string | null;
  back?: string | null;
  from?: string | null;
  in?: 'message' | 'request' | 'invitation' | null;
}

export interface MemberPreviewPicture {
  id: string;
  url: string;
  thumb: string;
  title?: string | null;
  width?: number | null;
  height?: number | null;
}

export interface MemberPreview {
  member: MemberSearchResult;
  occupation?: string | null;
  about_me?: string | null;
  languages?: string[];
  hosting?: 'yes' | 'no' | null;
  reply_rate?: number | null;
  comments_count: {
    total: number;
    positive: number;
    neutral: number;
    negative: number;
  };
  pictures: MemberPreviewPicture[];
  profile_url: string;
  actions: MemberPreviewActions;
  existing_conversation?: ExistingConversation | null;
  context?: MemberPreviewContext;
}

/** EP-183 `WikiSearchHit` / `WikiSearchPage` / `WikiSearchSuggest`. */
export interface WikiSearchHit {
  title: string;
  url: string;
  snippet: string;
}

export interface WikiSearchPage {
  query?: string;
  items: WikiSearchHit[];
  exact?: boolean;
  create_url?: string | null;
}

export interface WikiSearchSuggest {
  results: WikiSearchHit[];
  create: string | null;
}

export interface MemberProfileUpdate {
  name?: string | null;
  short_name?: string | null;
  about_me?: string | null;
  occupation?: string | null;
  hobbies?: string | null;
  books?: string | null;
  music?: string | null;
  movies?: string | null;
  organizations?: string | null;
  past?: string | null;
  planned?: string | null;
  please_bring?: string | null;
  where_you_sleep?: string | null;
  offer_guests?: string | null;
  offer_hosts?: string | null;
  getting_there?: string | null;
  house_rules?: string | null;
  max_length_of_stay?: string | null;
  max_guests?: number | null;
  accommodation?: AccommodationValue | null;
  additional_accommodation_info?: string | null;
  i_live_with?: string | null;
  standard_offers?: string | null;
  restrictions?: string | null;
  gender?: MemberGender | null;
  birthdate?: string | null;
  show_name?: boolean;
  show_age?: boolean;
  show_gender?: boolean;
  profile_language?: string | null;
}

/** Safe public member profile shape returned by GET/PATCH /api/v1/members/{username}. */
export interface MemberProfile {
  id: string;
  username: string;
  display_name: string;
  name?: string | null;
  short_name?: string | null;
  about_me?: string | null;
  occupation?: string | null;
  hobbies?: string | null;
  books?: string | null;
  music?: string | null;
  movies?: string | null;
  organizations?: string | null;
  past?: string | null;
  planned?: string | null;
  please_bring?: string | null;
  where_you_sleep?: string | null;
  offer_guests?: string | null;
  offer_hosts?: string | null;
  getting_there?: string | null;
  house_rules?: string | null;
  max_length_of_stay?: string | null;
  max_guests?: number | null;
  accommodation?: AccommodationValue | null;
  additional_accommodation_info?: string | null;
  i_live_with?: string | null;
  standard_offers?: string | null;
  restrictions?: string | null;
  profile_language?: string | null;
  gender?: MemberGender | null;
  age?: number | null;
  show_name?: boolean;
  show_age?: boolean;
  show_gender?: boolean;
  status?: string;
  created?: string | null;
  profile_picture_url?: string | null;
}

export interface MemberProfilePageData {
  member: MemberProfile;
  page?: Record<string, unknown>;
  permissions: string[];
}

/** Own account data (GET/PATCH /api/v1/members/{username}/account). */
export interface MemberAccount {
  id: string;
  username: string;
  email: string;
  locale: string;
  name: string | null;
  short_name: string | null;
  birthdate: string | null;
  gender: MemberGender | null;
  show_name: boolean;
  show_age: boolean;
  show_gender: boolean;
  status: string;
  email_confirmed: boolean;
}

export interface AccountUpdatePayload {
  name?: string | null;
  short_name?: string | null;
  birthdate?: string | null;
  gender?: MemberGender | null;
  show_name?: boolean;
  show_age?: boolean;
  show_gender?: boolean;
}

export interface PasswordChangePayload {
  current: string;
  password: string;
}

export interface PreferenceCatalogItem {
  id: string;
  codename: string;
  description: string | null;
  code_description: string | null;
  default_value: string | null;
  possible_values: string[];
  status: string | null;
  position: number | null;
}

export interface PreferencesResponse {
  preferences: Record<string, string | null>;
  catalog?: PreferenceCatalogItem[];
}

export type CommentQuality = 'positive' | 'neutral' | 'negative';
export type CommentRelation =
  | 'was_my_guest'
  | 'hosted_me'
  | 'only_once'
  | 'family'
  | 'close_friend'
  | 'travelled_Together'
  | 'friends'
  | 'chatted';

export interface MemberComment {
  id: string;
  from_username: string;
  from_display_name?: string;
  to_username: string;
  quality: string;
  relations: string | null;
  textfree: string;
  comment?: string;
  show_to_other_members?: boolean;
  editing_allowed?: boolean;
  created_at: string;
  updated_at: string;
}

export interface MemberCommentsPage {
  items: MemberComment[];
  pagination: PaginationMeta;
}

export interface CommentCreatePayload {
  quality?: CommentQuality;
  relations?: CommentRelation | '';
  comment: string;
  show_to_other_members?: boolean;
}

export interface ProfileNote {
  id: string;
  member_username: string;
  owner_username: string;
  category: string | null;
  comment: string;
  created_at: string;
  updated_at: string;
}

export interface ProfileNotesPage {
  items: ProfileNote[];
  categories: string[];
  pagination: PaginationMeta;
}

export interface Friendship {
  id: string;
  requester_username: string;
  target_username: string;
  status: string;
  confirmed: boolean;
  confirmed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FriendshipsPage {
  items: Friendship[];
  pagination: PaginationMeta;
}

export interface VisitorEntry {
  id: string;
  visitor_username: string;
  visitor_display_name: string;
  visited_at: string;
}

export interface VisitorsPage {
  items: VisitorEntry[];
  pagination: PaginationMeta;
}

export interface StaticSection {
  heading: string;
  body: string;
}

export interface StaticNavigationLink {
  href: string;
  label: string;
}

export interface StaticPageResponse {
  page: {
    slug: string;
    title?: string;
    locale?: string;
    category?: string;
    id?: string;
  };
  content: {
    sections?: StaticSection[];
  };
  navigation?: { links: StaticNavigationLink[] };
}

export interface FaqItem {
  id: string;
  category_id: string;
  word_code: string | null;
  question: string;
  answer: string;
  active: boolean;
  sort_order: number;
}

export interface FaqCategoryPayload {
  id: string;
  word_code: string | null;
  description: string | null;
  sort_order: number;
  faqs?: FaqItem[];
}

export interface FaqPageResponse {
  page: { slug: string; category: string };
  content: {
    category: FaqCategoryPayload;
    categories?: FaqCategoryPayload[];
  };
  items: FaqItem[];
  navigation?: { links: StaticNavigationLink[] };
}

export interface CommunityNews {
  id: string;
  title: string;
  text: string;
  public: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  comments_count: number;
}

export interface CommunityNewsList {
  items: CommunityNews[];
  pagination: PaginationMeta;
}

export interface CommunityNewsComment {
  id: string;
  community_news_id: string;
  parent_id: string | null;
  author: MemberSummary | null;
  title: string | null;
  text: string;
  created_at: string;
  deleted: boolean;
}

export interface CommunityNewsDetail {
  news: CommunityNews;
  comments: CommunityNewsComment[];
}

export interface CommunityNewsCommentPayload {
  title?: string;
  text: string;
  parent_id?: string | null;
}

export interface MemberSearchQuery {
  location?: string;
  keywords?: string;
  distance?: number;
  groups?: string[];
  languages?: string[];
  min_age?: number;
  max_age?: number;
  gender?: string[];
  can_host?: number;
  last_active?: number;
  order?: number;
  direction?: number;
  items?: number;
  per_page?: number;
  page?: number;
  accommodation_yes?: boolean;
  accommodation_no?: boolean;
  offers_dinner?: boolean;
  offers_tour?: boolean;
  accessible?: boolean;
  has_profile_picture?: boolean;
  has_about_me?: boolean;
  no_smoking?: boolean;
  no_alcohol?: boolean;
  no_drugs?: boolean;
  has_comments?: boolean;
  show_map?: boolean;
  show_options?: boolean;
  location_fullname?: string;
  location_name?: string;
  location_geoname_id?: string;
  location_latitude?: number;
  location_longitude?: number;
  location_admin_unit?: boolean;
  show_on_map?: boolean;
  min_latitude?: number;
  min_longitude?: number;
  max_latitude?: number;
  max_longitude?: number;
  [key: string]: QueryPrimitive | QueryPrimitive[];
}
