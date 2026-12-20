import type {
  CommunityNews,
  CommunityNewsComment,
  FaqCategoryPayload,
  Friendship,
  MemberAccount,
  MemberComment,
  MemberProfile,
  PreferencesResponse,
  ProfileNote,
  StaticPageResponse,
  VisitorEntry,
} from '../api/types';

export const CAMILLE_PROFILE: MemberProfile = {
  id: '7',
  username: 'camille',
  display_name: 'Camille Dupont',
  name: 'Camille Dupont',
  short_name: 'Cam',
  about_me: 'I love hiking and sharing meals.',
  occupation: 'Teacher',
  hobbies: 'Hiking, cooking',
  books: 'Les Misérables',
  music: 'Jazz',
  movies: 'Amélie',
  organizations: 'Local choir',
  past: 'Portugal',
  planned: 'Norway',
  please_bring: 'A good story',
  where_you_sleep: 'Guest room',
  offer_guests: 'Dinner',
  offer_hosts: 'Coffee',
  getting_there: 'Metro line 2',
  house_rules: 'No smoking',
  max_length_of_stay: '3 nights',
  max_guests: 2,
  accommodation: 'yes',
  additional_accommodation_info: 'Sofa bed',
  i_live_with: 'Two cats',
  standard_offers: 'Dinner',
  restrictions: 'No pets',
  profile_language: 'en',
  gender: 'female',
  age: 31,
  show_name: true,
  show_age: true,
  show_gender: true,
  status: 'Active',
  created: '2024-01-01T00:00:00.000Z',
  profile_picture_url: null,
};

export const ALICE_PROFILE: MemberProfile = {
  ...CAMILLE_PROFILE,
  id: '42',
  username: 'alice',
  display_name: 'Ali',
  name: 'Alice Martin',
  short_name: 'Ali',
  about_me: 'Host in Paris.',
};

export const CAMILLE_ACCOUNT: MemberAccount = {
  id: '7',
  username: 'camille',
  email: 'camille@example.test',
  locale: 'en',
  name: 'Camille Dupont',
  short_name: 'Cam',
  birthdate: '1995-04-12',
  gender: 'female',
  show_name: true,
  show_age: true,
  show_gender: true,
  status: 'Active',
  email_confirmed: true,
};

export const PREFERENCES_DATA: PreferencesResponse = {
  preferences: {
    PreferenceShowMap: 'Yes',
    ItemsPerPage: '20',
    PreferenceLocalTime: '0',
  },
  catalog: [
    {
      id: '1',
      codename: 'PreferenceShowMap',
      description: 'Show map',
      code_description: 'PreferenceShowMap',
      default_value: 'Yes',
      possible_values: ['Yes', 'No'],
      status: 'Normal',
      position: 10,
    },
    {
      id: '2',
      codename: 'ItemsPerPage',
      description: 'Items per page',
      code_description: 'PreferenceItemsPerPageDesc',
      default_value: '20',
      possible_values: ['5', '10', '20', '50', '100'],
      status: 'Normal',
      position: 20,
    },
    {
      id: '3',
      codename: 'PreferenceLocalTime',
      description: 'Reference city',
      code_description: 'PreferenceLocalTimeDesc',
      default_value: '0',
      possible_values: [],
      status: 'Normal',
      position: 30,
    },
  ],
};

export const BOB_COMMENT: MemberComment = {
  id: '5',
  from_username: 'bob',
  from_display_name: 'Bob Durand',
  to_username: 'camille',
  quality: 'positive',
  relations: 'hosted_me',
  textfree: 'Wonderful host, highly recommended.',
  comment: 'Wonderful host, highly recommended.',
  show_to_other_members: true,
  editing_allowed: true,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z',
};

export const CAMILLE_NOTE: ProfileNote = {
  id: '9',
  member_username: 'alice',
  owner_username: 'camille',
  category: 'Home',
  comment: 'Vegetarian, loves tea.',
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z',
};

export const PENDING_FRIENDSHIP: Friendship = {
  id: '11',
  requester_username: 'alice',
  target_username: 'camille',
  status: 'pending',
  confirmed: false,
  confirmed_at: null,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z',
};

export const VISITORS: VisitorEntry[] = [
  {
    id: '1',
    visitor_username: 'alice',
    visitor_display_name: 'Ali',
    visited_at: '2026-12-10T10:00:00.000Z',
  },
];

export const ABOUT_PAGE: StaticPageResponse = {
  page: { slug: 'about', title: 'About BeWelcome' },
  content: {
    sections: [
      {
        heading: 'Hospitality and cultural exchange',
        body: 'BeWelcome is a non-profit community.',
      },
    ],
  },
  navigation: { links: [{ href: '/faq/general', label: 'FAQ' }] },
};

export const FAQ_PAYLOAD: {
  page: { slug: string; category: string };
  content: { category: FaqCategoryPayload; categories: FaqCategoryPayload[] };
  items: FaqCategoryPayload['faqs'];
} = {
  page: { slug: 'faq', category: 'general' },
  content: {
    category: {
      id: '1',
      word_code: 'faq.general',
      description: 'General questions',
      sort_order: 1,
      faqs: [
        {
          id: '11',
          category_id: '1',
          word_code: 'faq.how',
          question: 'How do I join?',
          answer: 'Sign up.',
          active: true,
          sort_order: 1,
        },
      ],
    },
    categories: [
      { id: '1', word_code: 'faq.general', description: 'General questions', sort_order: 1 },
      { id: '2', word_code: 'faq.account', description: 'Account questions', sort_order: 2 },
    ],
  },
  items: [
    {
      id: '11',
      category_id: '1',
      word_code: 'faq.how',
      question: 'How do I join?',
      answer: 'Sign up.',
      active: true,
      sort_order: 1,
    },
  ],
};

export const NEWS_LIST: CommunityNews[] = [
  {
    id: '5',
    title: 'Public news',
    text: 'Hello community',
    public: true,
    created_at: '2026-12-10T10:00:00.000Z',
    updated_at: '2026-12-10T10:00:00.000Z',
    created_by: 'Ali',
    comments_count: 1,
  },
];

export const NEWS_DETAIL: CommunityNews = NEWS_LIST[0]!;

export const NEWS_COMMENTS: CommunityNewsComment[] = [
  {
    id: '1',
    community_news_id: '5',
    parent_id: null,
    author: { id: '42', username: 'alice', name: 'Ali' },
    title: 'Nice',
    text: 'Great news',
    created_at: '2026-12-10T11:00:00.000Z',
    deleted: false,
  },
];
