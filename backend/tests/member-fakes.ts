import { MEMBER_COMMENT_AUTHOR_STATUSES } from '../src/repositories/memberTypes.js';

export interface FakeProfile {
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

export function makeFakeProfile(overrides: Partial<FakeProfile> & { username: string }): FakeProfile {
  return {
    id: 100 + overrides.username.length,
    email: `${overrides.username}@example.com`,
    status: 'Active',
    locale: 'en',
    name: null,
    shortName: null,
    hideAttribute: 0,
    showName: null,
    showAge: null,
    showGender: null,
    aboutMe: null,
    occupation: null,
    hobbies: null,
    books: null,
    music: null,
    movies: null,
    organizations: null,
    pastTrips: null,
    plannedTrips: null,
    pleaseBring: null,
    whereYouSleep: null,
    offerGuests: null,
    offerHosts: null,
    gettingThere: null,
    houseRules: null,
    maxLengthOfStay: null,
    maxGuests: null,
    accommodation: null,
    additionalAccommodationInfo: null,
    iLiveWith: null,
    standardOffers: null,
    restrictions: null,
    gender: null,
    birthdate: null,
    firstname: null,
    secondname: null,
    lastname: null,
    birthyear: null,
    birthmonth: null,
    birthday: null,
    profileLanguage: null,
    created: new Date('2020-01-01T00:00:00.000Z'),
    updated: new Date('2020-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

export function fakeDisplayName(member: {
  username: string;
  name: string | null;
  shortName: string | null;
  hideAttribute: number | null;
}): string {
  if (member.shortName && member.shortName !== '') return member.shortName;
  if (((member.hideAttribute ?? 0) & 1) === 0 && member.name && member.name.trim() !== '') {
    return member.name.trim();
  }
  return member.username;
}

export class FakeMemberProfileRepository {
  public readonly profiles = new Map<number, FakeProfile>();
  public readonly prefs = new Map<number, Map<string, string | null>>();
  public catalog: Array<{
    id: number;
    codename: string;
    description: string | null;
    codeDescription: string | null;
    defaultValue: string | null;
    possibleValues: string | null;
    status: string | null;
    position: number | null;
  }> = [
    {
      id: 1,
      codename: 'PreferenceShowMap',
      description: 'Show map',
      codeDescription: 'PreferenceShowMap',
      defaultValue: 'Yes',
      possibleValues: 'Yes;No',
      status: 'Normal',
      position: 10,
    },
    {
      id: 2,
      codename: 'ItemsPerPage',
      description: 'Items per page',
      codeDescription: 'PreferenceItemsPerPageDesc',
      defaultValue: '20',
      possibleValues: '5;10;20;50;100',
      status: 'Normal',
      position: 20,
    },
    {
      id: 3,
      codename: 'PreferenceLocalTime',
      description: 'Reference city',
      codeDescription: 'PreferenceLocalTimeDesc',
      defaultValue: '0',
      possibleValues: '',
      status: 'Normal',
      position: 30,
    },
  ];
  public calls: string[] = [];

  seed(profile: Partial<FakeProfile> & { username: string }): FakeProfile {
    const full = makeFakeProfile(profile);
    this.profiles.set(full.id, full);
    return { ...full };
  }

  async findProfileByUsername(username: string): Promise<FakeProfile | null> {
    this.calls.push(`findProfileByUsername:${username}`);
    const needle = username.toLowerCase();
    for (const profile of this.profiles.values()) {
      if (profile.username.toLowerCase() === needle) return { ...profile };
    }
    return null;
  }

  async findProfileById(id: number): Promise<FakeProfile | null> {
    const found = this.profiles.get(id);
    return found ? { ...found } : null;
  }

  async updateProfile(id: number, patch: Record<string, unknown>, now: Date): Promise<FakeProfile | null> {
    this.calls.push(`updateProfile:${id}`);
    const existing = this.profiles.get(id);
    if (!existing) return null;
    Object.assign(existing, patch, { updated: now });
    return { ...existing };
  }

  async listPreferenceCatalog() {
    this.calls.push('listPreferenceCatalog');
    return this.catalog.map((item) => ({ ...item }));
  }

  async getMemberPreferences(memberId: number): Promise<Record<string, string | null>> {
    this.calls.push(`getMemberPreferences:${memberId}`);
    const stored = this.prefs.get(memberId) ?? new Map<string, string | null>();
    const result: Record<string, string | null> = {};
    for (const item of this.catalog) {
      result[item.codename] = stored.has(item.codename)
        ? (stored.get(item.codename) ?? null)
        : item.defaultValue;
    }
    return result;
  }

  async setMemberPreferences(
    memberId: number,
    values: Record<string, string | null>,
  ): Promise<void> {
    this.calls.push(`setMemberPreferences:${memberId}`);
    const stored = this.prefs.get(memberId) ?? new Map<string, string | null>();
    for (const [codename, value] of Object.entries(values)) {
      stored.set(codename, value);
    }
    this.prefs.set(memberId, stored);
  }
}

export interface FakeComment {
  id: number;
  toMemberId: number;
  fromMemberId: number;
  fromUsername: string;
  fromDisplayName: string;
  toUsername: string;
  quality: string | null;
  relations: string | null;
  comment: string | null;
  showToOtherMembers: boolean;
  editingAllowed: boolean;
  createdAt: Date;
  updatedAt: Date;
  fromStatus: string;
}

export interface FakeNote {
  id: number;
  ownerMemberId: number;
  memberId: number;
  ownerUsername: string;
  memberUsername: string;
  category: string | null;
  comment: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeFriendship {
  id: number;
  leftId: number;
  rightId: number;
  requesterId: number;
  leftUsername: string;
  rightUsername: string;
  confirmed: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeVisit {
  id: number;
  memberId: number;
  visitorId: number;
  createdAt: Date;
}

export class FakeMemberSocialRepository {
  public comments = new Map<number, FakeComment>();
  public notes = new Map<number, FakeNote>();
  public noteCategories = [
    { id: 1, name: 'General', sortOrder: 1 },
    { id: 2, name: 'Home', sortOrder: 2 },
  ];
  public friendships = new Map<number, FakeFriendship>();
  public visits: FakeVisit[] = [];
  public calls: string[] = [];
  private nextCommentId = 1;
  private nextNoteId = 1;
  private nextFriendshipId = 1;
  private nextVisitId = 1;

  constructor(private readonly profiles: Map<number, FakeProfile> = new Map()) {}

  private memberLite(id: number): FakeProfile | null {
    return this.profiles.get(id) ?? null;
  }

  private profileOf(username: string): FakeProfile | null {
    const needle = username.toLowerCase();
    for (const profile of this.profiles.values()) {
      if (profile.username.toLowerCase() === needle) return profile;
    }
    return null;
  }

  seedComment(overrides: Partial<FakeComment> & { toMemberId: number; fromMemberId: number }): FakeComment {
    const from = this.memberLite(overrides.fromMemberId);
    const to = this.memberLite(overrides.toMemberId);
    const id = overrides.id ?? this.nextCommentId++;
    this.nextCommentId = Math.max(this.nextCommentId, id + 1);
    const now = new Date('2026-12-01T10:00:00.000Z');
    const record: FakeComment = {
      id,
      fromUsername: from?.username ?? `user${overrides.fromMemberId}`,
      fromDisplayName: from ? fakeDisplayName(from) : `user${overrides.fromMemberId}`,
      toUsername: to?.username ?? `user${overrides.toMemberId}`,
      quality: 'positive',
      relations: 'friends',
      comment: 'Great guest',
      showToOtherMembers: true,
      editingAllowed: true,
      createdAt: now,
      updatedAt: now,
      fromStatus: from?.status ?? 'Active',
      ...overrides,
    };
    this.comments.set(id, record);
    return { ...record };
  }

  seedFriendship(overrides: Partial<FakeFriendship> & { leftId: number; rightId: number }): FakeFriendship {
    const left = this.memberLite(overrides.leftId);
    const right = this.memberLite(overrides.rightId);
    const id = overrides.id ?? this.nextFriendshipId++;
    this.nextFriendshipId = Math.max(this.nextFriendshipId, id + 1);
    const now = new Date('2026-12-01T10:00:00.000Z');
    const record: FakeFriendship = {
      id,
      requesterId: overrides.leftId,
      leftUsername: left?.username ?? `user${overrides.leftId}`,
      rightUsername: right?.username ?? `user${overrides.rightId}`,
      confirmed: null,
      createdAt: now,
      updatedAt: now,
      ...overrides,
    };
    this.friendships.set(id, record);
    return { ...record };
  }

  seedVisit(memberId: number, visitorId: number, createdAt = new Date('2026-12-10T10:00:00.000Z')): FakeVisit {
    const visit = { id: this.nextVisitId++, memberId, visitorId, createdAt };
    this.visits.push(visit);
    return visit;
  }

  async listComments(input: { toMemberId: number; page: number; perPage: number }) {
    this.calls.push(`listComments:${input.toMemberId}`);
    const allowed = MEMBER_COMMENT_AUTHOR_STATUSES as readonly string[];
    const items = [...this.comments.values()]
      .filter(
        (c) =>
          c.toMemberId === input.toMemberId &&
          c.showToOtherMembers === true &&
          allowed.includes(c.fromStatus),
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id);
    const start = (input.page - 1) * input.perPage;
    return { items: items.slice(start, start + input.perPage).map((c) => ({ ...c })), total: items.length };
  }

  async findCommentById(id: number): Promise<FakeComment | null> {
    const found = this.comments.get(id);
    return found ? { ...found } : null;
  }

  async createComment(input: {
    toMemberId: number;
    fromMemberId: number;
    quality: string;
    relations: string | null;
    comment: string;
    showToOtherMembers: boolean;
    editingAllowed: boolean;
    now: Date;
  }): Promise<FakeComment> {
    const from = this.memberLite(input.fromMemberId);
    const to = this.memberLite(input.toMemberId);
    const id = this.nextCommentId++;
    const record: FakeComment = {
      id,
      toMemberId: input.toMemberId,
      fromMemberId: input.fromMemberId,
      fromUsername: from?.username ?? `user${input.fromMemberId}`,
      fromDisplayName: from ? fakeDisplayName(from) : `user${input.fromMemberId}`,
      toUsername: to?.username ?? `user${input.toMemberId}`,
      quality: input.quality,
      relations: input.relations,
      comment: input.comment,
      showToOtherMembers: input.showToOtherMembers,
      editingAllowed: input.editingAllowed,
      createdAt: input.now,
      updatedAt: input.now,
      fromStatus: from?.status ?? 'Active',
    };
    this.comments.set(id, record);
    return { ...record };
  }

  async updateComment(
    commentId: number,
    patch: { quality?: string; relations?: string | null; comment?: string; showToOtherMembers?: boolean },
    now: Date,
  ): Promise<FakeComment | null> {
    const existing = this.comments.get(commentId);
    if (!existing) return null;
    if (patch.quality !== undefined) existing.quality = patch.quality;
    if (patch.relations !== undefined) existing.relations = patch.relations;
    if (patch.comment !== undefined) existing.comment = patch.comment;
    if (patch.showToOtherMembers !== undefined) existing.showToOtherMembers = patch.showToOtherMembers;
    existing.updatedAt = now;
    return { ...existing };
  }

  async deleteComment(commentId: number): Promise<boolean> {
    return this.comments.delete(commentId);
  }

  async listNoteCategories() {
    this.calls.push('listNoteCategories');
    return this.noteCategories.map((c) => ({ ...c }));
  }

  async listNotes(input: {
    ownerMemberId: number;
    memberId: number;
    q: string | null;
    category: string | null;
    order: 'newest' | 'oldest';
    page: number;
    perPage: number;
  }) {
    this.calls.push(`listNotes:${input.ownerMemberId}:${input.memberId}`);
    const q = input.q?.toLowerCase() ?? null;
    let items = [...this.notes.values()].filter(
      (n) =>
        n.ownerMemberId === input.ownerMemberId &&
        n.memberId === input.memberId &&
        (input.category === null || n.category === input.category) &&
        (q === null || (n.comment ?? '').toLowerCase().includes(q)),
    );
    items.sort((a, b) =>
      input.order === 'oldest'
        ? a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id
        : b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id,
    );
    const start = (input.page - 1) * input.perPage;
    return { items: items.slice(start, start + input.perPage).map((n) => ({ ...n })), total: items.length };
  }

  async findNoteById(id: number): Promise<FakeNote | null> {
    const found = this.notes.get(id);
    return found ? { ...found } : null;
  }

  async createNote(input: {
    ownerMemberId: number;
    memberId: number;
    category: string | null;
    comment: string;
    now: Date;
  }): Promise<FakeNote> {
    const owner = this.memberLite(input.ownerMemberId);
    const member = this.memberLite(input.memberId);
    const id = this.nextNoteId++;
    const record: FakeNote = {
      id,
      ownerMemberId: input.ownerMemberId,
      memberId: input.memberId,
      ownerUsername: owner?.username ?? `user${input.ownerMemberId}`,
      memberUsername: member?.username ?? `user${input.memberId}`,
      category: input.category,
      comment: input.comment,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.notes.set(id, record);
    return { ...record };
  }

  async updateNote(
    noteId: number,
    patch: { category?: string | null; comment?: string },
    now: Date,
  ): Promise<FakeNote | null> {
    const existing = this.notes.get(noteId);
    if (!existing) return null;
    if (patch.category !== undefined) existing.category = patch.category;
    if (patch.comment !== undefined) existing.comment = patch.comment;
    existing.updatedAt = now;
    return { ...existing };
  }

  async deleteNote(noteId: number): Promise<boolean> {
    return this.notes.delete(noteId);
  }

  async listFriendships(input: {
    memberId: number;
    viewerId: number;
    page: number;
    perPage: number;
  }) {
    this.calls.push(`listFriendships:${input.memberId}:${input.viewerId}`);
    const items = [...this.friendships.values()]
      .filter(
        (f) =>
          (f.leftId === input.memberId || f.rightId === input.memberId) &&
          (input.viewerId === input.memberId ||
            f.confirmed !== null ||
            f.leftId === input.viewerId ||
            f.rightId === input.viewerId),
      )
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || b.id - a.id);
    const start = (input.page - 1) * input.perPage;
    return { items: items.slice(start, start + input.perPage).map((f) => ({ ...f })), total: items.length };
  }

  async findFriendshipById(id: number): Promise<FakeFriendship | null> {
    const found = this.friendships.get(id);
    return found ? { ...found } : null;
  }

  async findFriendshipBetween(aId: number, bId: number): Promise<FakeFriendship | null> {
    for (const f of this.friendships.values()) {
      if ((f.leftId === aId && f.rightId === bId) || (f.leftId === bId && f.rightId === aId)) {
        return { ...f };
      }
    }
    return null;
  }

  async createFriendship(input: { requesterId: number; targetId: number; now: Date }): Promise<FakeFriendship> {
    const left = this.memberLite(input.requesterId);
    const right = this.memberLite(input.targetId);
    const id = this.nextFriendshipId++;
    const record: FakeFriendship = {
      id,
      leftId: input.requesterId,
      rightId: input.targetId,
      requesterId: input.requesterId,
      leftUsername: left?.username ?? `user${input.requesterId}`,
      rightUsername: right?.username ?? `user${input.targetId}`,
      confirmed: null,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.friendships.set(id, record);
    return { ...record };
  }

  async confirmFriendship(id: number, now: Date): Promise<FakeFriendship | null> {
    const existing = this.friendships.get(id);
    if (!existing) return null;
    existing.confirmed = now;
    existing.updatedAt = now;
    return { ...existing };
  }

  async deleteFriendship(id: number): Promise<boolean> {
    return this.friendships.delete(id);
  }

  async listVisitors(input: { memberId: number; page: number; perPage: number }) {
    this.calls.push(`listVisitors:${input.memberId}`);
    const items = this.visits
      .filter((v) => v.memberId === input.memberId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id);
    const start = (input.page - 1) * input.perPage;
    const mapped = items.slice(start, start + input.perPage).map((v) => {
      const visitor = this.memberLite(v.visitorId);
      return {
        id: v.id,
        visitorId: v.visitorId,
        visitorUsername: visitor?.username ?? `user${v.visitorId}`,
        visitorDisplayName: visitor ? fakeDisplayName(visitor) : `user${v.visitorId}`,
        visitedAt: v.createdAt,
      };
    });
    return { items: mapped, total: items.length };
  }
}

export class FakePublicContentRepository {
  public faqCategories: Array<{
    id: string;
    word_code: string | null;
    description: string | null;
    sort_order: number;
  }> = [];
  public faqs: Array<{
    id: string;
    category_id: string;
    word_code: string | null;
    question: string | null;
    answer: string | null;
    active: boolean;
    sort_order: number;
  }> = [];
  public news: Array<{
    id: string;
    title: string | null;
    text: string | null;
    public: boolean;
    created_at: Date;
    updated_at: Date;
    created_by: string | null;
    comments_count: number;
  }> = [];
  public newsComments: Array<{
    id: string;
    community_news_id: string;
    parent_id: string | null;
    author_id: string | null;
    author_username: string | null;
    author_name: string | null;
    title: string | null;
    text: string | null;
    created_at: Date;
    deleted: boolean;
  }> = [];
  public calls: string[] = [];
  private nextCommentId = 1;

  constructor(private readonly profiles: Map<number, FakeProfile> = new Map()) {}

  private memberLite(id: number): FakeProfile | null {
    return this.profiles.get(id) ?? null;
  }

  async getFaqCategory(category: string) {
    this.calls.push(`getFaqCategory:${category}`);
    const needle = category.toLowerCase();
    const found = this.faqCategories.find(
      (c) =>
        c.id === category ||
        (c.word_code ?? '').toLowerCase() === needle ||
        (c.word_code ?? '').toLowerCase() === `faq.${needle}`,
    );
    if (!found) return null;
    return {
      ...found,
      faqs: this.faqs
        .filter((f) => f.category_id === found.id && f.active)
        .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
        .map((f) => ({ ...f })),
    };
  }

  async listFaqCategories() {
    this.calls.push('listFaqCategories');
    return this.faqCategories.map((c) => ({ ...c })).sort((a, b) => a.sort_order - b.sort_order);
  }

  async listCommunityNews(input: { page: number; perPage: number }) {
    this.calls.push('listCommunityNews');
    const items = this.news
      .filter((n) => n.public)
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime() || b.id.localeCompare(a.id));
    const start = (input.page - 1) * input.perPage;
    return {
      items: items.slice(start, start + input.perPage).map((n) => ({ ...n })),
      total: items.length,
    };
  }

  async getCommunityNews(id: number | string) {
    const key = String(id);
    this.calls.push(`getCommunityNews:${key}`);
    const found = this.news.find((n) => String(n.id) === key && n.public);
    return found ? { ...found } : null;
  }

  async listCommunityNewsComments(newsId: number | string) {
    const key = String(newsId);
    this.calls.push(`listCommunityNewsComments:${key}`);
    return this.newsComments
      .filter((c) => c.community_news_id === key && !c.deleted)
      .sort((a, b) => a.created_at.getTime() - b.created_at.getTime() || a.id.localeCompare(b.id))
      .map((c) => ({ ...c }));
  }

  async findCommunityNewsCommentById(commentId: number | string) {
    const key = String(commentId);
    this.calls.push(`findCommunityNewsCommentById:${key}`);
    const found = this.newsComments.find((c) => c.id === key && !c.deleted);
    return found ? { ...found } : null;
  }

  async createCommunityNewsComment(input: {
    newsId: number | string;
    authorId: number;
    title: string | null;
    text: string;
    parentId: number | null;
    now: Date;
  }) {
    const author = this.memberLite(input.authorId);
    const record = {
      id: String(this.nextCommentId++),
      community_news_id: String(input.newsId),
      parent_id: input.parentId === null ? null : String(input.parentId),
      author_id: String(input.authorId),
      author_username: author?.username ?? null,
      author_name: author ? fakeDisplayName(author) : null,
      title: input.title,
      text: input.text,
      created_at: input.now,
      deleted: false,
    };
    this.newsComments.push(record);
    return { ...record };
  }
}
