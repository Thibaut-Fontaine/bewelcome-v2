import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  getCommunityNews,
  getFaqCategory,
  getStaticPage,
  listCommunityNews,
  postCommunityNewsComment,
} from '../../api/client';
import { useSession } from '../../auth/useSession';
import {
  ErrorState,
  FieldError,
  FormAlert,
  FormStatus,
  LoadingState,
  apiErrorMessage,
  controlClass,
  fieldErrorsOf,
  formatDate,
  labelClass,
  linkClass,
  pageWideClass,
  primaryButtonClass,
  secondaryButtonClass,
  sectionClass,
} from './ui';

export function StaticPublicPage({ apiPath }: { apiPath: string }) {
  const query = useQuery({
    queryKey: ['public-page', apiPath],
    queryFn: ({ signal }) => getStaticPage(apiPath, signal),
  });

  if (query.isPending) return <LoadingState label="Loading page…" />;
  if (query.isError) {
    return (
      <ErrorState
        message={apiErrorMessage(query.error, 'Could not load this page.')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const data = query.data;
  const title = data.page.title ?? data.page.slug;
  const sections = data.content.sections ?? [];
  const links = data.navigation?.links ?? [];

  return (
    <article className={pageWideClass} aria-labelledby="static-page-heading">
      <header>
        <h1 id="static-page-heading" className="font-bw-heading text-3xl font-bold text-bw-ink">
          {title}
        </h1>
        {data.page.locale && <p className="mt-1 text-sm text-bw-muted">Language: {data.page.locale}</p>}
      </header>
      {sections.length === 0 && <p className="text-sm text-bw-muted">No content is available yet.</p>}
      <div className="space-y-4">
        {sections.map((section, index) => (
          <section key={`${section.heading}-${index}`} className={sectionClass}>
            <h2 className="font-bw-heading text-xl font-semibold text-bw-ink">{section.heading}</h2>
            <p className="mt-2 whitespace-pre-line text-sm text-bw-ink">{section.body}</p>
          </section>
        ))}
      </div>
      {links.length > 0 && (
        <nav aria-label="Related pages" className="flex flex-wrap gap-3 text-sm">
          {links.map((link) => (
            <a key={link.href} href={link.href} className={linkClass}>
              {link.label}
            </a>
          ))}
        </nav>
      )}
    </article>
  );
}

export function FaqPage({ category }: { category: string }) {
  const query = useQuery({
    queryKey: ['faq', category],
    queryFn: ({ signal }) => getFaqCategory(category, signal),
  });

  if (query.isPending) return <LoadingState label="Loading FAQ…" />;
  if (query.isError) {
    return (
      <ErrorState
        message={apiErrorMessage(query.error, 'Could not load the FAQ.')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const data = query.data;
  const categoryData = data.content.category;
  const categories = data.content.categories ?? [];
  const items = data.items ?? [];
  const title = categoryData.description || 'Frequently asked questions';

  return (
    <article className={pageWideClass} aria-labelledby="faq-heading">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-bw-action">FAQ</p>
        <h1 id="faq-heading" className="mt-1 font-bw-heading text-3xl font-bold text-bw-ink">
          Frequently asked questions
        </h1>
        <p className="mt-1 text-sm text-bw-muted">{title}</p>
      </header>

      {categories.length > 0 && (
        <nav aria-label="FAQ categories" className="flex flex-wrap gap-3 text-sm">
          {categories.map((item) => {
            return (
              <a key={item.id} href={`/faq/${encodeURIComponent(item.id)}`} className={linkClass}>
                {item.description || item.word_code || `Category ${item.id}`}
              </a>
            );
          })}
        </nav>
      )}

      <section className={sectionClass} aria-label="Questions">
        {items.length === 0 && <p className="text-sm text-bw-muted">No questions in this category yet.</p>}
        <div className="space-y-3">
          {items.map((item) => (
            <details key={item.id} className="rounded-bw-6 border border-bw-border p-3">
              <summary className="cursor-pointer font-semibold text-bw-ink">{item.question}</summary>
              <p className="mt-2 whitespace-pre-line text-sm text-bw-ink">{item.answer}</p>
            </details>
          ))}
        </div>
      </section>
    </article>
  );
}

export function CommunityNewsPage() {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['community-news', 'list', page],
    queryFn: ({ signal }) => listCommunityNews(page, 20, signal),
  });

  if (query.isPending) return <LoadingState label="Loading community news…" />;
  if (query.isError) {
    return (
      <ErrorState
        message={apiErrorMessage(query.error, 'Could not load community news.')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const items = query.data.items;
  const pagination = query.data.pagination;

  return (
    <div className={pageWideClass}>
      <header>
        <h1 className="font-bw-heading text-3xl font-bold text-bw-ink">Community news</h1>
        <p className="mt-1 text-sm text-bw-muted">Updates and stories from the BeWelcome community.</p>
      </header>
      {items.length === 0 && <p className="text-sm text-bw-muted">No news yet.</p>}
      <div className="space-y-4">
        {items.map((news) => (
          <article key={news.id} className={sectionClass} aria-labelledby={`news-${news.id}-heading`}>
            <h2 id={`news-${news.id}-heading`} className="font-bw-heading text-xl font-semibold text-bw-ink">
              <Link to="/communitynews/$id" params={{ id: news.id }} className={linkClass}>
                {news.title || `News #${news.id}`}
              </Link>
            </h2>
            <p className="text-xs text-bw-muted">
              {news.created_by ?? 'BeWelcome'} · {formatDate(news.created_at)} · {news.comments_count} comments
            </p>
            <p className="mt-2 whitespace-pre-line text-sm text-bw-ink">{news.text}</p>
          </article>
        ))}
      </div>
      {pagination.total_pages > 1 && (
        <nav aria-label="Community news pagination" className="flex items-center gap-3">
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            Previous
          </button>
          <span className="text-sm text-bw-muted">
            Page {pagination.page} of {pagination.total_pages}
          </span>
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={page >= pagination.total_pages}
            onClick={() => setPage((current) => current + 1)}
          >
            Next
          </button>
        </nav>
      )}
    </div>
  );
}

const newsCommentSchema = z.object({
  title: z.string().max(200, { message: 'Title must be at most 200 characters long.' }),
  comment: z
    .string()
    .trim()
    .min(1, { message: 'Comment is required.' })
    .max(5000, { message: 'Comment must be at most 5000 characters long.' }),
});

type NewsCommentValues = z.infer<typeof newsCommentSchema>;

function NewsCommentForm({ newsId }: { newsId: string }) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | undefined>();
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<NewsCommentValues>({
    resolver: zodResolver(newsCommentSchema),
    defaultValues: { title: '', comment: '' },
  });

  const mutation = useMutation({
    mutationFn: (values: NewsCommentValues) =>
      postCommunityNewsComment(newsId, {
        title: values.title.trim() === '' ? undefined : values.title,
        text: values.comment,
      }),
    onSuccess: async () => {
      reset({ title: '', comment: '' });
      setFormError(undefined);
      setStatusMessage('Comment posted.');
      await queryClient.invalidateQueries({ queryKey: ['community-news', 'detail', newsId] });
    },
    onError: (error) => {
      setStatusMessage(undefined);
      let mapped = false;
      for (const fieldError of fieldErrorsOf(error)) {
        if (fieldError.field === 'text') {
          setError('comment', { type: 'server', message: fieldError.message });
          mapped = true;
        } else if (fieldError.field === 'title') {
          setError('title', { type: 'server', message: fieldError.message });
          mapped = true;
        }
      }
      if (!mapped) setFormError(apiErrorMessage(error, 'We could not post your comment.'));
    },
  });

  return (
    <form
      noValidate
      className={sectionClass}
      onSubmit={handleSubmit((values) => {
        setFormError(undefined);
        setStatusMessage(undefined);
        mutation.mutate(values);
      })}
    >
      <h2 className="font-bw-heading text-lg font-semibold text-bw-ink">Post a comment</h2>
      <FormAlert message={formError} />
      <FormStatus message={statusMessage} />
      <div>
        <label htmlFor="news-comment-title" className={labelClass}>
          Title
        </label>
        <input id="news-comment-title" type="text" {...register('title')} className={controlClass} />
        <FieldError id="news-comment-title-error" message={errors.title?.message} />
      </div>
      <div>
        <label htmlFor="news-comment-text" className={labelClass}>
          Comment
        </label>
        <textarea
          id="news-comment-text"
          rows={4}
          {...register('comment')}
          className={controlClass}
          aria-invalid={errors.comment ? 'true' : undefined}
          aria-describedby={errors.comment ? 'news-comment-text-error' : undefined}
        />
        <FieldError id="news-comment-text-error" message={errors.comment?.message} />
      </div>
      <button type="submit" className={primaryButtonClass} disabled={mutation.isPending}>
        Post comment
      </button>
    </form>
  );
}

export function CommunityNewsDetailPage({ id }: { id: string }) {
  const { status } = useSession();
  const query = useQuery({
    queryKey: ['community-news', 'detail', id],
    queryFn: ({ signal }) => getCommunityNews(id, signal),
  });

  if (query.isPending) return <LoadingState label="Loading article…" />;
  if (query.isError) {
    return (
      <ErrorState
        message={apiErrorMessage(query.error, 'Could not load this article.')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const { news, comments } = query.data;
  const authenticated = status === 'authenticated';

  return (
    <article className={pageWideClass} aria-labelledby="news-detail-heading">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-bw-action">
          <Link to="/communitynews" className={linkClass}>
            Community news
          </Link>
        </p>
        <h1 id="news-detail-heading" className="mt-1 font-bw-heading text-3xl font-bold text-bw-ink">
          {news.title || `News #${news.id}`}
        </h1>
        <p className="mt-1 text-xs text-bw-muted">
          {news.created_by ?? 'BeWelcome'} · {formatDate(news.created_at)}
        </p>
      </header>
      <p className="whitespace-pre-line text-base text-bw-ink">{news.text}</p>

      <section className={sectionClass} aria-labelledby="news-comments-heading">
        <h2 id="news-comments-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
          Comments
        </h2>
        {comments.length === 0 && <p className="text-sm text-bw-muted">No comments yet.</p>}
        {comments.length > 0 && (
          <ul className="space-y-3">
            {comments.map((comment) => (
              <li key={comment.id} className="rounded-bw-6 border border-bw-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <p className="font-semibold text-bw-ink">
                    {comment.author?.name || comment.author?.username || 'Deleted member'}
                  </p>
                  <p className="text-xs text-bw-muted">{formatDate(comment.created_at)}</p>
                </div>
                {comment.title && <p className="mt-1 text-sm font-semibold text-bw-ink">{comment.title}</p>}
                <p className="mt-1 whitespace-pre-line text-sm text-bw-ink">{comment.text}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {authenticated ? (
        <NewsCommentForm newsId={id} />
      ) : (
        <p className="text-sm text-bw-muted">
          <Link to="/login" search={{ returnTo: `/communitynews/${id}` }} className={linkClass}>
            Log in to comment
          </Link>
        </p>
      )}
    </article>
  );
}
