import type {
  MemberSuggestion,
  MemberSuggestionQuery,
  MemberSuggestionRepository,
} from '../src/search/memberSuggestions.js';
import type {
  MemberPreviewData,
  MemberPreviewLeg,
  MemberPreviewRepository,
} from '../src/search/memberPreview.js';
import type {
  WikiSearchRepository,
  WikiSearchRow,
} from '../src/search/wikiSearch.js';
import type {
  GroupCategoryResult,
  GroupResult,
  GroupSearchQuery,
  GroupSearchRepository,
  GroupSearchRepositoryResult,
} from '../src/search/groupsSearch.js';
import type {
  ForumSearchQuery,
  ForumSearchRepository,
  ForumSearchResult,
} from '../src/search/forumsSearch.js';
import type {
  ActivitySearchQuery,
  ActivitySearchRepository,
  ActivitySearchResult,
} from '../src/search/activitiesSearch.js';
import type {
  InboxSearchQuery,
  InboxSearchRepository,
  InboxSearchResult,
} from '../src/search/inboxSearch.js';

export class FakeMemberSuggestionRepository implements MemberSuggestionRepository {
  public calls: MemberSuggestionQuery[] = [];
  public result: MemberSuggestion[] = [];
  public failWith: Error | null = null;

  async suggest(query: MemberSuggestionQuery): Promise<MemberSuggestion[]> {
    this.calls.push(query);
    if (this.failWith) throw this.failWith;
    return this.result;
  }
}

export class FakeMemberPreviewRepository implements MemberPreviewRepository {
  public previewCalls: Array<{ username: string; viewerId: number }> = [];
  public legCalls: Array<{ username: string; legId: number }> = [];
  public result: MemberPreviewData | null = null;
  public legResult: MemberPreviewLeg | null = null;
  public failWith: Error | null = null;

  async getPreview(username: string, viewerId: number): Promise<MemberPreviewData | null> {
    this.previewCalls.push({ username, viewerId });
    if (this.failWith) throw this.failWith;
    return this.result;
  }

  async validateLeg(username: string, legId: number): Promise<MemberPreviewLeg | null> {
    this.legCalls.push({ username, legId });
    if (this.failWith) throw this.failWith;
    return this.legResult;
  }
}

export class FakeWikiSearchRepository implements WikiSearchRepository {
  public calls: Array<{ text: string; limit: number }> = [];
  public rows: WikiSearchRow[] = [];
  public failWith: Error | null = null;

  async search(text: string, limit: number): Promise<WikiSearchRow[]> {
    this.calls.push({ text, limit });
    if (this.failWith) throw this.failWith;
    return this.rows.slice(0, limit);
  }
}

export class FakeGroupSearchRepository implements GroupSearchRepository {
  public calls: GroupSearchQuery[] = [];
  public result: GroupSearchRepositoryResult = {
    items: [],
    total: 0,
    page: 1,
    categories: [],
  };
  public failWith: Error | null = null;

  async search(query: GroupSearchQuery): Promise<GroupSearchRepositoryResult> {
    this.calls.push(query);
    if (this.failWith) throw this.failWith;
    return this.result;
  }
}

export class FakeForumSearchRepository implements ForumSearchRepository {
  public calls: ForumSearchQuery[] = [];
  public result: ForumSearchResult = { items: [], total: 0, page: 1 };
  public failWith: Error | null = null;

  async search(query: ForumSearchQuery): Promise<ForumSearchResult> {
    this.calls.push(query);
    if (this.failWith) throw this.failWith;
    return this.result;
  }
}

export class FakeActivitySearchRepository implements ActivitySearchRepository {
  public calls: ActivitySearchQuery[] = [];
  public result: ActivitySearchResult = { items: [], total: 0, page: 1 };
  public failWith: Error | null = null;

  async search(query: ActivitySearchQuery): Promise<ActivitySearchResult> {
    this.calls.push(query);
    if (this.failWith) throw this.failWith;
    return this.result;
  }
}

export class FakeInboxSearchRepository implements InboxSearchRepository {
  public calls: InboxSearchQuery[] = [];
  public result: InboxSearchResult = { items: [], total: 0, page: 1 };
  public failWith: Error | null = null;

  async search(query: InboxSearchQuery): Promise<InboxSearchResult> {
    this.calls.push(query);
    if (this.failWith) throw this.failWith;
    return this.result;
  }
}

export const SAMPLE_MEMBER = {
  member_id: '42',
  username: 'alice',
  display_name: 'Alice Martin',
  city: 'Berlin',
  country: 'Germany',
  age: 34,
  gender: 'female' as const,
  accommodation: 'yes' as const,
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
};

export const SAMPLE_PREVIEW: MemberPreviewData = {
  status: 'Active',
  member: SAMPLE_MEMBER,
  occupation: 'Engineer',
  about_me: 'I like hosting travellers.',
  languages: ['en', 'fr'],
  hosting: 'yes',
  reply_rate: 75,
  comments_count: { total: 4, positive: 3, neutral: 1, negative: 0 },
  pictures: [
    {
      id: '12',
      url: '/gallery/images/12/large',
      thumb: '/gallery/images/12/medium',
      title: 'Trip',
      width: 800,
      height: 600,
    },
  ],
  existing_conversation: {
    id: 'conv-1',
    url: '/conversation/conv-1',
    status: 'Normal',
  },
};

export const SAMPLE_CATEGORY: GroupCategoryResult = {
  id: '3',
  name: 'Outdoors',
  name_localized: {},
  icon: 'mountain',
  keywords: ['hiking'],
};

export const SAMPLE_GROUP: GroupResult = {
  id: '10',
  name: 'Hiking Berlin',
  description: 'We hike.',
  type: 'Public',
  members_only: false,
  picture_url: '',
  approved: true,
  location: {
    geoname_id: '2950159',
    name: 'Berlin',
    fullname: 'Berlin, Land Berlin, Germany',
    latitude: 52.52437,
    longitude: 13.41053,
    country: 'Germany',
    admin1: 'Land Berlin',
  },
  member_count: 5,
  visible_posts: true,
  created_at: '2024-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};
