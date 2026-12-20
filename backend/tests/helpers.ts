import { buildApp, type AppDependencies } from '../src/app.js';
import type { AuthConfig } from '../src/auth/authConfig.js';
import { PasswordHasher } from '../src/auth/password.js';
import type { SecurityConfig } from '../src/http/security.js';
import { AuthService } from '../src/auth/service.js';
import type {
  LocationRepository,
  LocationSuggestion,
} from '../src/repositories/locationTypes.js';
import type {
  MemberSearchQuery,
  MemberSearchRepository,
  MemberSearchRepositoryResult,
  MemberSearchResult,
} from '../src/repositories/memberTypes.js';
import type { MemberProfileRepository } from '../src/repositories/memberProfileRepository.js';
import type { MemberSocialRepository } from '../src/repositories/memberSocialRepository.js';
import type { PublicContentRepository } from '../src/repositories/publicContentRepository.js';
import {
  InMemoryAuthRepository,
  makeTestAuthConfig,
} from './auth-helpers.js';
import {
  FakeActivitySearchRepository,
  FakeForumSearchRepository,
  FakeGroupSearchRepository,
  FakeInboxSearchRepository,
  FakeMemberPreviewRepository,
  FakeMemberSuggestionRepository,
  FakeWikiSearchRepository,
} from './search-fakes.js';

export const FIXED_NOW = new Date('2026-12-20T12:00:00.000Z');
export const TEST_SESSION_TOKEN = 'test-session-token-alice';
export const TEST_CSRF_TOKEN = 'test-csrf-token-alice';

export const CANONICAL_LOCATION_QUERY =
  'location=Berlin' +
  '&location_geoname_id=2950159' +
  '&location_latitude=52.52437' +
  '&location_longitude=13.41053' +
  '&location_name=Berlin' +
  '&location_fullname=Berlin%2C%20Germany';

export function sampleLocation(
  overrides: Partial<LocationSuggestion> = {},
): LocationSuggestion {
  return {
    type: 'search.places',
    isAdminUnit: false,
    id: '2950159',
    name: 'Berlin#Land Berlin#Germany',
    latitude: 52.52437,
    longitude: 13.41053,
    countryCode: 'DE',
    ...overrides,
  };
}

export function sampleMember(
  overrides: Partial<MemberSearchResult> = {},
): MemberSearchResult {
  return {
    member_id: '42',
    username: 'alice',
    display_name: 'Alice',
    city: 'Berlin',
    country: 'Germany',
    age: 34,
    gender: 'female',
    accommodation: 'yes',
    max_guests: 3,
    hosting_interest: 2,
    comment_count: 4,
    positive_count: 3,
    neutral_count: 1,
    negative_count: 0,
    last_active: '2026-12-01T10:00:00.000Z',
    created: '2015-05-01T09:00:00.000Z',
    avatar_url: '/members/avatar/alice/192',
    profile_url: '/members/alice',
    ...overrides,
  };
}

export class FakeLocationRepository implements LocationRepository {
  public placesCalls: Array<{ term: string; limit: number }> = [];
  public exactCalls: Array<{ term: string; limit: number }> = [];
  public placesResult: LocationSuggestion[] = [];
  public exactResult: LocationSuggestion[] = [];
  public failWith: Error | null = null;

  async searchPlaces(term: string, limit: number): Promise<LocationSuggestion[]> {
    this.placesCalls.push({ term, limit });
    if (this.failWith) throw this.failWith;
    return this.placesResult;
  }

  async searchPlacesExact(term: string, limit: number): Promise<LocationSuggestion[]> {
    this.exactCalls.push({ term, limit });
    if (this.failWith) throw this.failWith;
    return this.exactResult;
  }
}

export class FakeMemberSearchRepository implements MemberSearchRepository {
  public calls: MemberSearchQuery[] = [];
  public result: MemberSearchRepositoryResult = { items: [], total: 0, page: 1 };
  public failWith: Error | null = null;

  async search(query: MemberSearchQuery): Promise<MemberSearchRepositoryResult> {
    this.calls.push(query);
    if (this.failWith) throw this.failWith;
    return this.result;
  }
}

export interface TestAppOptions {
  locationRepository?: LocationRepository;
  memberSearchRepository?: MemberSearchRepository;
  memberSuggestionRepository?: FakeMemberSuggestionRepository;
  memberPreviewRepository?: FakeMemberPreviewRepository;
  wikiSearchRepository?: FakeWikiSearchRepository;
  groupSearchRepository?: FakeGroupSearchRepository;
  forumSearchRepository?: FakeForumSearchRepository;
  activitySearchRepository?: FakeActivitySearchRepository;
  inboxSearchRepository?: FakeInboxSearchRepository;
  memberProfileRepository?: MemberProfileRepository;
  memberSocialRepository?: MemberSocialRepository;
  publicContentRepository?: PublicContentRepository;
  now?: () => Date;
  authRepository?: InMemoryAuthRepository;
  authConfig?: AuthConfig;
  authService?: AuthService;
  securityConfig?: Partial<SecurityConfig>;
  /** Seed the default alice member + session (default true). */
  seedDefaultAuth?: boolean;
}

export const DEFAULT_SESSION_MAX_AGE_MS = 604_800 * 1000;

export function makeTestApp(options: TestAppOptions = {}) {
  const now = options.now ?? (() => FIXED_NOW);
  const locationRepository = options.locationRepository ?? new FakeLocationRepository();
  const memberSearchRepository =
    options.memberSearchRepository ?? new FakeMemberSearchRepository();
  const memberSuggestionRepository =
    options.memberSuggestionRepository ?? new FakeMemberSuggestionRepository();
  const memberPreviewRepository =
    options.memberPreviewRepository ?? new FakeMemberPreviewRepository();
  const wikiSearchRepository =
    options.wikiSearchRepository ?? new FakeWikiSearchRepository();
  const groupSearchRepository =
    options.groupSearchRepository ?? new FakeGroupSearchRepository();
  const forumSearchRepository =
    options.forumSearchRepository ?? new FakeForumSearchRepository();
  const activitySearchRepository =
    options.activitySearchRepository ?? new FakeActivitySearchRepository();
  const inboxSearchRepository =
    options.inboxSearchRepository ?? new FakeInboxSearchRepository();
  const memberProfileRepository = options.memberProfileRepository;
  const memberSocialRepository = options.memberSocialRepository;
  const publicContentRepository = options.publicContentRepository;
  const authConfig = options.authConfig ?? makeTestAuthConfig();
  const authRepository = options.authRepository ?? new InMemoryAuthRepository();

  if (options.seedDefaultAuth !== false) {
    authRepository.seedMember({
      id: 42,
      username: 'alice',
      email: 'alice@example.com',
      name: 'Alice',
      status: 'Active',
      locale: 'en',
    });
    authRepository.seedSession({
      memberId: 42,
      rawToken: TEST_SESSION_TOKEN,
      csrfToken: TEST_CSRF_TOKEN,
      createdAt: now(),
      expiresAt: new Date(now().getTime() + DEFAULT_SESSION_MAX_AGE_MS),
    });
  }

  const authService =
    options.authService ??
    new AuthService({
      repository: authRepository,
      config: authConfig,
      hasher: new PasswordHasher(authConfig.argon2),
      now,
    });

  const dependencies: AppDependencies = {
    locationRepository,
    memberSearchRepository,
    memberSuggestionRepository,
    memberPreviewRepository,
    wikiSearchRepository,
    groupSearchRepository,
    forumSearchRepository,
    activitySearchRepository,
    inboxSearchRepository,
    memberProfileRepository,
    memberSocialRepository,
    publicContentRepository,
    authService,
    authConfig,
    securityConfig: options.securityConfig,
    now,
    logger: false,
  };
  const app = buildApp(dependencies);
  return {
    app,
    locationRepository,
    memberSearchRepository,
    memberSuggestionRepository,
    memberPreviewRepository,
    wikiSearchRepository,
    groupSearchRepository,
    forumSearchRepository,
    activitySearchRepository,
    inboxSearchRepository,
    memberProfileRepository,
    memberSocialRepository,
    publicContentRepository,
    authRepository,
    authService,
    authConfig,
    now,
    sessionToken: TEST_SESSION_TOKEN,
    sessionCookie: `${authConfig.sessionCookieName}=${TEST_SESSION_TOKEN}`,
    csrfToken: TEST_CSRF_TOKEN,
  };
}

export function createClock(start: Date = FIXED_NOW) {
  let current = new Date(start.getTime());
  return {
    now: () => new Date(current.getTime()),
    advance(seconds: number): void {
      current = new Date(current.getTime() + seconds * 1000);
    },
    set(date: Date): void {
      current = new Date(date.getTime());
    },
  };
}
