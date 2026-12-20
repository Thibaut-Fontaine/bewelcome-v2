import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AuthConfig } from '../auth/authConfig.js';
import { requireAuth, requireCsrf } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { buildListMeta, buildMeta } from '../http/envelope.js';
import { ERROR_CODES, errorEnvelope, type ErrorItem } from '../http/errors.js';
import type {
  CommunityNewsCommentRecord,
  CommunityNewsRecord,
  FaqItemRecord,
  PublicContentRepository,
} from '../repositories/publicContentRepository.js';
import {
  parseCommunityNewsComment,
  parseFaqCategoryParam,
  parseIdParam,
  parseLocaleParam,
  parsePaginationQuery,
} from '../validation/memberSchemas.js';

export interface PublicContentRouteDeps {
  publicContentRepository: PublicContentRepository;
  authService: AuthService;
  authConfig: AuthConfig;
  now?: () => Date;
}

interface StaticSection {
  heading: string;
  body: string;
}

interface StaticPageDefinition {
  slug: string;
  title: string;
  sections: StaticSection[];
}

/**
 * V1 interim static content. Legal/static copy storage and translation
 * workflow remain open owner decisions (OQ-23 / V1 i18n catalog); these plain
 * text constants provide safe public pages until the content store is chosen.
 * No HTML is returned or rendered.
 */
const STATIC_PAGES: Record<string, StaticPageDefinition> = {
  about: {
    slug: 'about',
    title: 'About BeWelcome',
    sections: [
      {
        heading: 'Hospitality and cultural exchange',
        body: 'BeWelcome is a non-profit community where members host travellers, meet locally and share cultural exchange. It is built by volunteers and governed by its members.',
      },
      {
        heading: 'How it works',
        body: 'Members create a profile, describe the hospitality they can offer, and search for hosts or travellers by place. Requests and messages are arranged directly between members.',
      },
      {
        heading: 'Respect and safety',
        body: 'Members are expected to follow the terms of use, respect privacy and report safety concerns to the volunteer safety team.',
      },
    ],
  },
  commentguidelines: {
    slug: 'commentguidelines',
    title: 'Comment guidelines',
    sections: [
      {
        heading: 'Write about personal experiences',
        body: 'Profile comments describe real experiences between members. Keep comments factual, specific and respectful.',
      },
      {
        heading: 'No personal attacks or private information',
        body: 'Do not publish another person\'s address, contact details, health information or other private data in a comment.',
      },
      {
        heading: 'Moderation',
        body: 'Comments may be hidden or reported when they breach these guidelines or the terms of use.',
      },
    ],
  },
  credits: {
    slug: 'credits',
    title: 'Credits',
    sections: [
      {
        heading: 'Volunteer contributors',
        body: 'BeWelcome is made possible by volunteers who contribute code, translations, support, moderation and community organising.',
      },
      {
        heading: 'Open source',
        body: 'The platform is built on open source software. Individual library and asset licences are recorded in the project repositories.',
      },
    ],
  },
  getactive: {
    slug: 'getactive',
    title: 'Get active',
    sections: [
      {
        heading: 'Volunteer with BeWelcome',
        body: 'Members can contribute as hosts, local guides, translators, moderators or technical volunteers.',
      },
      {
        heading: 'Community teams',
        body: 'Teams coordinate safety, welcome, translation and development work. Contact the volunteer coordinators through the feedback page to get involved.',
      },
    ],
  },
  statistics: {
    slug: 'statistics',
    title: 'Statistics',
    sections: [
      {
        heading: 'Community activity',
        body: 'Public statistics cover member activity, hosting offers, messages and invitations. The live public statistics endpoints are planned with the remaining V1 public-site work.',
      },
    ],
  },
  thepeople: {
    slug: 'thepeople',
    title: 'The people',
    sections: [
      {
        heading: 'Members and volunteers',
        body: 'BeWelcome is its members. Safety team volunteers, translators, developers and coordinators keep the community running.',
      },
      {
        heading: 'Governance',
        body: 'The association is member-led. Decisions are made transparently through the community structures described in the terms of use.',
      },
    ],
  },
  feedback: {
    slug: 'feedback',
    title: 'Feedback and contact',
    sections: [
      {
        heading: 'Contact the team',
        body: 'Use feedback to report problems, suggest improvements or ask questions about BeWelcome. Do not include passwords or other secrets.',
      },
      {
        heading: 'Persistence note',
        body: 'The feedback storage model is an open decision (OQ-13). This V1 page provides static contact information while feedback persistence is decided.',
      },
    ],
  },
  impressum: {
    slug: 'impressum',
    title: 'Imprint',
    sections: [
      {
        heading: 'Publisher',
        body: 'BeWelcome is a non-profit association run by its members. Contact details and the responsible legal representative are published here in the current legal notice.',
      },
      {
        heading: 'Content responsibility',
        body: 'Members are responsible for the content they publish. Platform volunteers moderate reported content under the terms of use.',
      },
    ],
  },
  press: {
    slug: 'press',
    title: 'Press information',
    sections: [
      {
        heading: 'About BeWelcome',
        body: 'BeWelcome is a free, non-profit hospitality exchange network built by a global volunteer community.',
      },
      {
        heading: 'Media enquiries',
        body: 'Journalists can reach the volunteer press coordinators through the feedback contact page. Please cite the platform accurately and respect member privacy.',
      },
    ],
  },
  safety: {
    slug: 'safety',
    title: 'Safety',
    sections: [
      {
        heading: 'Safety first',
        body: 'Trust your judgement, agree expectations before a stay and keep contact details for local emergency services. Read the basics, tips and what-to-do sections before travelling.',
      },
      {
        heading: 'Reporting concerns',
        body: 'Report suspicious messages, profile content or incidents to the volunteer safety team. In an emergency contact local emergency services first.',
      },
    ],
  },
  'safety-basics': {
    slug: 'safety-basics',
    title: 'Safety basics',
    sections: [
      {
        heading: 'Before you travel',
        body: 'Read recent profile comments, exchange messages with your host and share your travel plans with someone you trust.',
      },
      {
        heading: 'During a stay',
        body: 'Agree house rules and arrival times in advance. You can leave at any time if you feel unsafe.',
      },
    ],
  },
  'safety-faq': {
    slug: 'safety-faq',
    title: 'Safety FAQ',
    sections: [
      {
        heading: 'Is staying with a member free?',
        body: 'BeWelcome members do not charge for hospitality. Local cultural exchange is the purpose of the network.',
      },
      {
        heading: 'What if plans change?',
        body: 'Communicate early and politely. Hosts and guests are expected to keep each other informed.',
      },
    ],
  },
  'safety-team': {
    slug: 'safety-team',
    title: 'Safety team',
    sections: [
      {
        heading: 'Volunteer safety team',
        body: 'The safety team handles reports about abusive content and serious incidents. Reports are handled confidentially by trained volunteers.',
      },
    ],
  },
  'safety-tips': {
    slug: 'safety-tips',
    title: 'Safety tips',
    sections: [
      {
        heading: 'Protect your personal data',
        body: 'Do not share your home address or financial details in public profile fields. Use the site privacy controls for age, gender and name.',
      },
      {
        heading: 'Meet safely',
        body: 'Meet in a public place first when meeting a new host or guest and tell a friend where you are staying.',
      },
    ],
  },
  'safety-whattodo': {
    slug: 'safety-whattodo',
    title: 'What to do in an emergency',
    sections: [
      {
        heading: 'Immediate danger',
        body: 'Contact local emergency services immediately. Your safety is more important than any booking or promise.',
      },
      {
        heading: 'Report on BeWelcome',
        body: 'After you are safe, report the incident to the safety team with dates, usernames and relevant messages.',
      },
    ],
  },
};

const LOCALIZED_PAGES: Record<string, { slug: string; title: string; body: string[] }> = {
  privacy: {
    slug: 'privacy',
    title: 'Privacy policy',
    body: [
      'BeWelcome processes personal data to operate member profiles, hospitality exchange, messaging and account security. Email addresses and birthdates are never shown on public profiles.',
      'Members control display of name, age and gender. Data retention, deletion and export rules are tracked under the open privacy-retention decision OQ-06.',
    ],
  },
  terms: {
    slug: 'terms',
    title: 'Terms of use',
    body: [
      'BeWelcome is a non-profit hospitality exchange. Members agree to be respectful, protect other members\' privacy and not charge for hospitality.',
      'Accounts that abuse the community may be restricted. Content published on BeWelcome must comply with the comment guidelines and applicable law.',
    ],
  },
  'terms-new': {
    slug: 'terms-new',
    title: 'Terms of use (updated)',
    body: [
      'These updated terms describe membership, privacy expectations, hosting conduct and moderation processes.',
      'By creating or using an account you agree to these terms and to the privacy policy.',
    ],
  },
  datarights: {
    slug: 'datarights',
    title: 'Data rights',
    body: [
      'Members can request information about their stored personal data and ask for correction, export or deletion where applicable law provides these rights.',
      'The retention matrix and automated export/delete workflow remain tracked under OQ-06.',
    ],
  },
};

function serializeFaq(faq: FaqItemRecord) {
  return {
    id: String(faq.id),
    category_id: String(faq.category_id),
    word_code: faq.word_code,
    question: faq.question ?? '',
    answer: faq.answer ?? '',
    active: faq.active,
    sort_order: faq.sort_order,
  };
}

function serializeNews(news: CommunityNewsRecord) {
  return {
    id: String(news.id),
    title: news.title ?? '',
    text: news.text ?? '',
    public: news.public,
    created_at: news.created_at.toISOString(),
    updated_at: news.updated_at.toISOString(),
    created_by: news.created_by,
    comments_count: news.comments_count,
  };
}

function serializeNewsComment(comment: CommunityNewsCommentRecord) {
  const hasAuthor = comment.author_id !== null || comment.author_username !== null;
  const username = comment.author_username ?? '';
  return {
    id: String(comment.id),
    community_news_id: String(comment.community_news_id),
    parent_id: comment.parent_id,
    author: hasAuthor
      ? {
          id: String(comment.author_id ?? ''),
          username,
          name: comment.author_name ?? username,
        }
      : null,
    title: comment.title,
    text: comment.text ?? '',
    created_at: comment.created_at.toISOString(),
    deleted: comment.deleted,
  };
}

function sendValidation(reply: FastifyReply, errors: ErrorItem[]) {
  return reply.code(422).send(errorEnvelope(...errors));
}

export function registerPublicContentRoutes(
  app: FastifyInstance,
  deps: PublicContentRouteDeps,
): void {
  const currentTime = (): Date => (deps.now ? deps.now() : new Date());
  const guardDeps = {
    authService: deps.authService,
    authConfig: deps.authConfig,
    now: deps.now,
  };
  const auth = requireAuth(guardDeps);
  const csrf = requireCsrf(guardDeps);

  function sendStatic(request: { id: string }, reply: FastifyReply, page: StaticPageDefinition) {
    return reply.code(200).send({
      data: {
        page: { slug: page.slug, title: page.title },
        content: { sections: page.sections },
        navigation: { links: [
          { href: '/about', label: 'About' },
          { href: '/faq/general', label: 'FAQ' },
          { href: '/safety', label: 'Safety' },
          { href: '/communitynews', label: 'Community news' },
        ] },
      },
      meta: buildMeta(request.id, currentTime()),
    });
  }

  function staticHandler(slug: string) {
    return async (
      request: { id: string },
      reply: FastifyReply,
    ) => sendStatic(request, reply, STATIC_PAGES[slug]!);
  }

  app.get('/api/v1/about', staticHandler('about'));
  app.get('/api/v1/about/commentguidelines', staticHandler('commentguidelines'));
  app.get('/api/v1/about/credits', staticHandler('credits'));
  app.get('/api/v1/about/getactive', staticHandler('getactive'));
  app.get('/api/v1/about/statistics', staticHandler('statistics'));
  app.get('/api/v1/about/thepeople', staticHandler('thepeople'));
  app.get('/api/v1/about/feedback', staticHandler('feedback'));
  app.get('/api/v1/impressum', staticHandler('impressum'));
  app.get('/api/v1/press-information', staticHandler('press'));
  app.get('/api/v1/safety', staticHandler('safety'));
  app.get('/api/v1/safety/basics', staticHandler('safety-basics'));
  app.get('/api/v1/safety/faq', staticHandler('safety-faq'));
  app.get('/api/v1/safety/team', staticHandler('safety-team'));
  app.get('/api/v1/safety/tips', staticHandler('safety-tips'));
  app.get('/api/v1/safety/whattodo', staticHandler('safety-whattodo'));

  function localizedHandler(kind: keyof typeof LOCALIZED_PAGES) {
    return async (
      request: { id: string; params: unknown },
      reply: FastifyReply,
    ) => {
      const parsed = parseLocaleParam(request.params);
      if (!parsed.ok) return sendValidation(reply, parsed.errors);
      const rawLocale = (parsed.value as Record<string, string>).locale ?? 'en';
      const locale = rawLocale.toLowerCase();
      const definition = LOCALIZED_PAGES[kind]!;
      return reply.code(200).send({
        data: {
          page: { slug: definition.slug, title: definition.title, locale },
          content: {
            sections: definition.body.map((body, index) => ({
              heading: index === 0 ? definition.title : `Section ${index + 1}`,
              body,
            })),
          },
          navigation: {
            links: [
              { href: `/privacy/${locale}`, label: 'Privacy' },
              { href: `/terms/${locale}`, label: 'Terms' },
              { href: `/datarights/${locale}`, label: 'Data rights' },
            ],
          },
        },
        meta: buildMeta(request.id, currentTime()),
      });
    };
  }

  app.get('/api/v1/privacy/:locale', localizedHandler('privacy'));
  app.get('/api/v1/terms/new/:locale', localizedHandler('terms-new'));
  app.get('/api/v1/terms/:locale', localizedHandler('terms'));
  app.get('/api/v1/datarights/:locale', localizedHandler('datarights'));

  // GET /api/v1/faq/{category}
  app.get('/api/v1/faq/:category', async (request, reply) => {
    const params = parseFaqCategoryParam(request.params);
    if (!params.ok) return sendValidation(reply, params.errors);
    const category = await deps.publicContentRepository.getFaqCategory(
      params.value.category,
    );
    if (!category) {
      return reply.code(404).send(
        errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message: 'FAQ category not found.' }),
      );
    }
    const categories = await deps.publicContentRepository.listFaqCategories();
    const items = category.faqs.map(serializeFaq);
    return reply.code(200).send({
      data: {
        page: { slug: 'faq', category: params.value.category },
        content: {
          category: {
            id: category.id,
            word_code: category.word_code,
            description: category.description,
            sort_order: category.sort_order,
            faqs: items,
          },
          categories: categories.map((item) => ({
            id: item.id,
            word_code: item.word_code,
            description: item.description,
            sort_order: item.sort_order,
          })),
        },
        items,
        navigation: { links: [{ href: '/about', label: 'About' }, { href: '/safety', label: 'Safety' }] },
      },
      meta: buildMeta(request.id, currentTime()),
    });
  });

  // GET /api/v1/community-news
  app.get('/api/v1/community-news', async (request, reply) => {
    const pagination = parsePaginationQuery(request.query);
    if (!pagination.ok) return sendValidation(reply, pagination.errors);
    const { page, perPage } = pagination.value;
    const result = await deps.publicContentRepository.listCommunityNews({ page, perPage });
    const meta = buildListMeta(page, perPage, result.total);
    return reply.code(200).send({
      data: {
        page: { slug: 'communitynews' },
        content: {},
        items: result.items.map(serializeNews),
        navigation: { links: [{ href: '/about', label: 'About' }] },
        pagination: meta,
      },
      meta: buildMeta(request.id, currentTime(), meta),
    });
  });

  // GET /api/v1/community-news/{id}
  app.get('/api/v1/community-news/:id', async (request, reply) => {
    const idParsed = parseIdParam(request.params, 'id');
    if (!idParsed.ok) return sendValidation(reply, idParsed.errors);
    const news = await deps.publicContentRepository.getCommunityNews(idParsed.value);
    if (!news) {
      return reply.code(404).send(
        errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message: 'Community news article not found.' }),
      );
    }
    const comments = await deps.publicContentRepository.listCommunityNewsComments(idParsed.value);
    return reply.code(200).send({
      data: {
        page: { slug: 'communitynews', id: String(idParsed.value) },
        content: { news: serializeNews(news) },
        items: comments.map(serializeNewsComment),
        navigation: { links: [{ href: '/communitynews', label: 'Community news' }] },
      },
      meta: buildMeta(request.id, currentTime()),
    });
  });

  // POST /api/v1/community-news/{id}/comments
  app.post(
    '/api/v1/community-news/:id/comments',
    { preHandler: [auth, csrf] },
    async (request, reply) => {
      const idParsed = parseIdParam(request.params, 'id');
      if (!idParsed.ok) return sendValidation(reply, idParsed.errors);
      const parsed = parseCommunityNewsComment(request.body);
      if (!parsed.ok) return sendValidation(reply, parsed.errors);
      const news = await deps.publicContentRepository.getCommunityNews(idParsed.value);
      if (!news) {
        return reply.code(404).send(
          errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message: 'Community news article not found.' }),
        );
      }
      const viewer = request.auth!.member;
      const rawParent = parsed.value.parent_id;
      const parentId =
        rawParent === undefined || rawParent === null ? null : Number(rawParent);
      if (parentId !== null) {
        const parent = await deps.publicContentRepository.findCommunityNewsCommentById(parentId);
        if (
          !parent ||
          String(parent.community_news_id) !== String(idParsed.value)
        ) {
          return sendValidation(reply, [
            {
              code: ERROR_CODES.VALIDATION_FAILED,
              message: 'parent_id must reference a comment on the same article.',
              field: 'parent_id',
            },
          ]);
        }
      }
      const created = await deps.publicContentRepository.createCommunityNewsComment({
        newsId: idParsed.value,
        authorId: viewer.id,
        title: parsed.value.title ?? null,
        text: parsed.value.text,
        parentId,
        now: currentTime(),
      });
      return reply.code(200).send({
        data: serializeNewsComment(created),
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );
}
