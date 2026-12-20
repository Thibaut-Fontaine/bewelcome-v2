import type { QueryClient } from '@tanstack/react-query';
import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
  useParams,
} from '@tanstack/react-router';
import type { RouterHistory } from '@tanstack/react-router';
import { RequireAuth } from './auth/RequireAuth';
import { AppShell } from './components/AppShell';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { LoginPage } from './features/auth/LoginPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { SignupPage } from './features/auth/SignupPage';
import { AccountPage } from './features/members/AccountPage';
import { ChangePasswordPage } from './features/members/ChangePasswordPage';
import { FriendshipsPage } from './features/members/FriendshipsPage';
import { MemberEditPage } from './features/members/MemberEditPage';
import { MemberPreferencesPage } from './features/members/MemberPreferencesPage';
import { MemberProfilePage } from './features/members/MemberProfilePage';
import { ProfileNotesPage } from './features/members/ProfileNotesPage';
import { VisitorsPage } from './features/members/VisitorsPage';
import {
  CommunityNewsDetailPage,
  CommunityNewsPage,
  FaqPage,
  StaticPublicPage,
} from './features/members/PublicPages';
import { SearchLocationsPage } from './features/search/SearchLocationsPage';
import { WikiSearchPage } from './features/search/WikiSearchPage';
import { parseSearchLocationsSearch } from './features/search/searchParams';
import type { SearchLocationsSearch } from './features/search/searchParams';
import { parseAppSearch, stringifyAppSearch } from './lib/searchSerializer';

export interface RouterContext {
  queryClient: QueryClient;
}

function RootLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFoundPage,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomePage,
});

function SearchLocationsRouteComponent() {
  return (
    <RequireAuth>
      <SearchLocationsPage />
    </RequireAuth>
  );
}

const searchLocationsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/search/locations',
  validateSearch: (search: Record<string, unknown>): SearchLocationsSearch =>
    parseSearchLocationsSearch(search),
  component: SearchLocationsRouteComponent,
});

export interface LoginSearch {
  returnTo?: string;
}

function parseLoginSearch(search: Record<string, unknown>): LoginSearch {
  return typeof search.returnTo === 'string' && search.returnTo.length > 0
    ? { returnTo: search.returnTo }
    : {};
}

export interface WikiSearchRouteSearch {
  q?: string;
}

function parseWikiSearch(search: Record<string, unknown>): WikiSearchRouteSearch {
  return typeof search.q === 'string' && search.q.trim().length > 0
    ? { q: search.q.trim() }
    : {};
}

function WikiSearchRouteComponent() {
  return (
    <RequireAuth>
      <WikiSearchPage />
    </RequireAuth>
  );
}

const wikiSearchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/wiki/search',
  validateSearch: (search: Record<string, unknown>): WikiSearchRouteSearch =>
    parseWikiSearch(search),
  component: WikiSearchRouteComponent,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (search: Record<string, unknown>): LoginSearch => parseLoginSearch(search),
  component: LoginPage,
});

const signupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signup',
  component: SignupPage,
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/forgot-password',
  component: ForgotPasswordPage,
});

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password/$username/$token',
  component: ResetPasswordPage,
});

/**
 * Compatibility alias: legacy main `/search/members` was a username lookup
 * (SG-002 open). In this slice it redirects to the canonical Search Locations
 * screen; see README "Routes".
 */
const searchMembersAliasRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/search/members',
  beforeLoad: () => {
    throw redirect({ to: '/search/locations', replace: true });
  },
});

// ---------------------------------------------------------------------------
// M10 member profile / account / preferences / social routes
// ---------------------------------------------------------------------------

function MemberProfileRouteComponent() {
  const { username } = useParams({ from: '/members/$username' });
  return <MemberProfilePage username={username} />;
}

function MemberEditRouteComponent() {
  const { username } = useParams({ from: '/members/$username/edit' });
  return (
    <RequireAuth>
      <MemberEditPage username={username} />
    </RequireAuth>
  );
}

function MemberPreferencesRouteComponent() {
  const { username } = useParams({ from: '/members/$username/preferences' });
  return (
    <RequireAuth>
      <MemberPreferencesPage username={username} />
    </RequireAuth>
  );
}

function AccountRouteComponent() {
  const { username } = useParams({ from: '/members/$username/account' });
  return (
    <RequireAuth>
      <AccountPage username={username} />
    </RequireAuth>
  );
}

function ChangePasswordRouteComponent() {
  const { username } = useParams({ from: '/members/$username/password/change' });
  return (
    <RequireAuth>
      <ChangePasswordPage username={username} />
    </RequireAuth>
  );
}

function NotesRouteComponent() {
  const { username } = useParams({ from: '/members/$username/notes' });
  return (
    <RequireAuth>
      <ProfileNotesPage username={username} />
    </RequireAuth>
  );
}

function FriendshipsRouteComponent() {
  const { username } = useParams({ from: '/members/$username/friendships' });
  return (
    <RequireAuth>
      <FriendshipsPage username={username} />
    </RequireAuth>
  );
}

function VisitorsRouteComponent() {
  const { username } = useParams({ from: '/members/$username/visitors' });
  return (
    <RequireAuth>
      <VisitorsPage username={username} />
    </RequireAuth>
  );
}

const memberProfileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/members/$username',
  component: MemberProfileRouteComponent,
});

const memberEditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/members/$username/edit',
  component: MemberEditRouteComponent,
});

const memberPreferencesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/members/$username/preferences',
  component: MemberPreferencesRouteComponent,
});

const memberAccountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/members/$username/account',
  component: AccountRouteComponent,
});

const memberChangePasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/members/$username/password/change',
  component: ChangePasswordRouteComponent,
});

const memberNotesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/members/$username/notes',
  component: NotesRouteComponent,
});

const memberFriendshipsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/members/$username/friendships',
  component: FriendshipsRouteComponent,
});

const memberVisitorsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/members/$username/visitors',
  component: VisitorsRouteComponent,
});

// ---------------------------------------------------------------------------
// M10 public content routes (static/legal pages, FAQ, community news)
// ---------------------------------------------------------------------------

function staticRoute(path: string, apiPath: string) {
  return createRoute({
    getParentRoute: () => rootRoute,
    path,
    component: () => <StaticPublicPage apiPath={apiPath} />,
  });
}

function AboutRouteComponent() {
  return <StaticPublicPage apiPath="/about" />;
}

function SafetyRouteComponent() {
  return <StaticPublicPage apiPath="/safety" />;
}

const aboutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/about',
  component: AboutRouteComponent,
});
const aboutCommentGuidelinesRoute = staticRoute(
  '/about/commentguidelines',
  '/about/commentguidelines',
);
const aboutCreditsRoute = staticRoute('/about/credits', '/about/credits');
const aboutGetActiveRoute = staticRoute('/about/getactive', '/about/getactive');
const aboutStatisticsRoute = staticRoute('/about/statistics', '/about/statistics');
const aboutThePeopleRoute = staticRoute('/about/thepeople', '/about/thepeople');
const aboutFeedbackRoute = staticRoute('/about/feedback', '/about/feedback');
const impressumRoute = staticRoute('/impressum', '/impressum');
const pressInformationRoute = staticRoute('/press-information', '/press-information');
const safetyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/safety',
  component: SafetyRouteComponent,
});
const safetyBasicsRoute = staticRoute('/safety/basics', '/safety/basics');
const safetyFaqRoute = staticRoute('/safety/faq', '/safety/faq');
const safetyTeamRoute = staticRoute('/safety/team', '/safety/team');
const safetyTipsRoute = staticRoute('/safety/tips', '/safety/tips');
const safetyWhatToDoRoute = staticRoute('/safety/whattodo', '/safety/whattodo');

function PrivacyRouteComponent() {
  const { locale } = useParams({ from: '/privacy/$locale' });
  return <StaticPublicPage apiPath={`/privacy/${encodeURIComponent(locale)}`} />;
}

function TermsRouteComponent() {
  const { locale } = useParams({ from: '/terms/$locale' });
  return <StaticPublicPage apiPath={`/terms/${encodeURIComponent(locale)}`} />;
}

function TermsNewRouteComponent() {
  const { locale } = useParams({ from: '/terms/new/$locale' });
  return <StaticPublicPage apiPath={`/terms/new/${encodeURIComponent(locale)}`} />;
}

function DataRightsRouteComponent() {
  const { locale } = useParams({ from: '/datarights/$locale' });
  return <StaticPublicPage apiPath={`/datarights/${encodeURIComponent(locale)}`} />;
}

const privacyLocaleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy/$locale',
  component: PrivacyRouteComponent,
});
const termsLocaleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/terms/$locale',
  component: TermsRouteComponent,
});
const termsNewLocaleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/terms/new/$locale',
  component: TermsNewRouteComponent,
});
const dataRightsLocaleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/datarights/$locale',
  component: DataRightsRouteComponent,
});

const privacyAliasRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy',
  beforeLoad: () => {
    throw redirect({ to: '/privacy/$locale', params: { locale: 'en' }, replace: true });
  },
});
const termsAliasRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/terms',
  beforeLoad: () => {
    throw redirect({ to: '/terms/$locale', params: { locale: 'en' }, replace: true });
  },
});

function FaqDefaultRouteComponent() {
  return <FaqPage category="general" />;
}

function FaqCategoryRouteComponent() {
  const { category } = useParams({ from: '/faq/$category' });
  return <FaqPage category={category} />;
}

const faqDefaultRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/faq',
  component: FaqDefaultRouteComponent,
});
const faqCategoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/faq/$category',
  component: FaqCategoryRouteComponent,
});

const communityNewsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/communitynews',
  component: CommunityNewsPage,
});

function CommunityNewsDetailRouteComponent() {
  const { id } = useParams({ from: '/communitynews/$id' });
  return <CommunityNewsDetailPage id={id} />;
}

const communityNewsDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/communitynews/$id',
  component: CommunityNewsDetailRouteComponent,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  searchLocationsRoute,
  searchMembersAliasRoute,
  wikiSearchRoute,
  loginRoute,
  signupRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  memberProfileRoute,
  memberEditRoute,
  memberPreferencesRoute,
  memberAccountRoute,
  memberChangePasswordRoute,
  memberNotesRoute,
  memberFriendshipsRoute,
  memberVisitorsRoute,
  aboutRoute,
  aboutCommentGuidelinesRoute,
  aboutCreditsRoute,
  aboutGetActiveRoute,
  aboutStatisticsRoute,
  aboutThePeopleRoute,
  aboutFeedbackRoute,
  impressumRoute,
  pressInformationRoute,
  safetyRoute,
  safetyBasicsRoute,
  safetyFaqRoute,
  safetyTeamRoute,
  safetyTipsRoute,
  safetyWhatToDoRoute,
  privacyAliasRoute,
  privacyLocaleRoute,
  termsAliasRoute,
  termsLocaleRoute,
  termsNewLocaleRoute,
  dataRightsLocaleRoute,
  faqDefaultRoute,
  faqCategoryRoute,
  communityNewsRoute,
  communityNewsDetailRoute,
]);

export interface CreateAppRouterOptions {
  queryClient: QueryClient;
  history?: RouterHistory;
}

export function createAppRouter(options: CreateAppRouterOptions) {
  return createRouter({
    routeTree,
    context: { queryClient: options.queryClient },
    history: options.history,
    // Canonical unquoted flat query strings (see lib/searchSerializer.ts):
    // avoids JSON-parsing/quoting scalar values like geoname ids or numeric keywords.
    parseSearch: parseAppSearch,
    stringifySearch: stringifyAppSearch,
    defaultPreload: 'intent',
    scrollRestoration: true,
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}
