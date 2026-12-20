import { useEffect, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { isApiError, searchWiki, suggestWiki } from '../../api/client';
import { WIKI_MESSAGES } from './messages';

const SUGGEST_DEBOUNCE_MS = 200;
const labelClass = 'block text-sm font-medium text-bw-ink';
const controlClass =
  'block w-full rounded-bw-6 border border-bw-input-border bg-white px-3 py-2 text-sm text-bw-ink shadow-bw-sm focus:border-bw-link focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';
const primaryButtonClass =
  'inline-flex items-center justify-center rounded-bw-6 bg-bw-action px-4 py-2 text-sm font-semibold text-white hover:bg-bw-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link disabled:cursor-not-allowed disabled:opacity-60';
const secondaryButtonClass =
  'inline-flex items-center justify-center rounded-bw-6 border border-bw-input-border bg-white px-4 py-2 text-sm font-semibold text-bw-ink hover:bg-bw-canvas-warm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link disabled:cursor-not-allowed disabled:opacity-60';

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/** Minimal wiki search page (EP-183 + ADD-WIKI-SUGGEST). */
export function WikiSearchPage() {
  const search = useSearch({ from: '/wiki/search' }) as { q?: string };
  const navigate = useNavigate();
  const searchQuery = search.q ?? '';
  const [input, setInput] = useState(searchQuery);
  const [showSuggestions, setShowSuggestions] = useState(false);

  useEffect(() => {
    setInput(searchQuery);
  }, [searchQuery]);

  const trimmedInput = input.trim();
  const debouncedInput = useDebouncedValue(trimmedInput, SUGGEST_DEBOUNCE_MS);

  const suggestQuery = useQuery({
    queryKey: ['search', 'wiki', 'suggest', debouncedInput],
    queryFn: ({ signal }) => suggestWiki(debouncedInput, signal),
    enabled: showSuggestions && debouncedInput.length >= 1,
    staleTime: 30_000,
  });
  const suggestions = suggestQuery.data?.results ?? [];

  const resultsQuery = useQuery({
    queryKey: ['search', 'wiki', searchQuery],
    queryFn: ({ signal }) => searchWiki(searchQuery, signal),
    enabled: searchQuery.length > 0,
  });
  const data = resultsQuery.data;
  const unauthorized =
    isApiError(resultsQuery.error) && resultsQuery.error.status === 401;

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-bw-action">Wiki</p>
        <h1 className="font-bw-heading text-3xl font-bold text-bw-ink sm:text-4xl">
          {WIKI_MESSAGES.title}
        </h1>
        <p className="max-w-2xl text-base text-bw-muted">{WIKI_MESSAGES.intro}</p>
      </header>

      <form
        noValidate
        className="space-y-4 rounded-bw-8 border border-bw-border bg-white p-4 shadow-bw-sm sm:p-6"
        onSubmit={(event) => {
          event.preventDefault();
          setShowSuggestions(false);
          void navigate({
            to: '/wiki/search',
            search: trimmedInput ? { q: trimmedInput } : {},
          });
        }}
      >
        <div className="relative">
          <label htmlFor="wiki-search-q" className={labelClass}>
            {WIKI_MESSAGES.queryLabel}
          </label>
          <input
            id="wiki-search-q"
            type="text"
            role="combobox"
            autoComplete="off"
            aria-autocomplete="list"
            aria-expanded={showSuggestions && suggestions.length > 0}
            aria-controls={showSuggestions && suggestions.length > 0 ? 'wiki-suggestions' : undefined}
            className={`${controlClass} mt-1`}
            placeholder={WIKI_MESSAGES.queryPlaceholder}
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              setShowSuggestions(true);
            }}
            onBlur={() => setShowSuggestions(false)}
          />
          {showSuggestions && suggestions.length > 0 && (
            <ul
              id="wiki-suggestions"
              role="listbox"
              aria-label={WIKI_MESSAGES.suggestionsLabel}
              className="absolute left-0 right-0 z-20 mt-1 max-h-72 overflow-auto rounded-bw-8 border border-bw-input-border bg-white py-1 shadow-bw-md"
            >
              {suggestions.map((suggestion) => (
                <li
                  key={`${suggestion.url}-${suggestion.title}`}
                  role="option"
                  aria-selected={false}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setInput(suggestion.title);
                    setShowSuggestions(false);
                    void navigate({
                      to: '/wiki/search',
                      search: { q: suggestion.title },
                    });
                  }}
                  className="cursor-pointer px-3 py-2 text-sm text-bw-ink hover:bg-bw-canvas-warm"
                >
                  <span className="block font-medium">{suggestion.title}</span>
                  <span className="block text-xs text-bw-muted">{suggestion.snippet}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button type="submit" className={primaryButtonClass}>
          {WIKI_MESSAGES.submitLabel}
        </button>
      </form>

      {searchQuery.length > 0 && (
        <section aria-label="Wiki search results" className="space-y-4">
          {resultsQuery.isLoading ? (
            <p role="status" className="text-sm text-bw-muted">
              {WIKI_MESSAGES.loading}
            </p>
          ) : resultsQuery.isError ? (
            <div
              role="alert"
              className="rounded-bw-8 border border-bw-danger bg-red-50 p-4 text-sm text-bw-danger-dark"
            >
              {unauthorized ? (
                <p>
                  Please{' '}
                  <a href="/login" className="underline">
                    log in
                  </a>{' '}
                  to search the wiki.
                </p>
              ) : (
                <>
                  <p className="font-semibold">{WIKI_MESSAGES.error}</p>
                  <button
                    type="button"
                    onClick={() => {
                      void resultsQuery.refetch();
                    }}
                    disabled={resultsQuery.isFetching}
                    className={`${secondaryButtonClass} mt-3`}
                  >
                    {WIKI_MESSAGES.retry}
                  </button>
                </>
              )}
            </div>
          ) : data && data.items.length === 0 ? (
            <div role="status" className="rounded-bw-8 border border-bw-border bg-white p-6 shadow-bw-sm">
              <p className="text-sm text-bw-muted">{WIKI_MESSAGES.empty}</p>
              {data.create_url && (
                <a
                  href={data.create_url}
                  className="mt-2 inline-block text-sm font-semibold text-bw-link underline-offset-2 hover:underline"
                >
                  {WIKI_MESSAGES.createPage(searchQuery)}
                </a>
              )}
            </div>
          ) : data ? (
            <div className="space-y-3">
              <ul className="space-y-3">
                {data.items.map((item) => (
                  <li key={item.url} className="rounded-bw-8 border border-bw-border bg-white p-4 shadow-bw-sm">
                    <a
                      href={item.url}
                      className="font-bw-heading text-lg font-semibold text-bw-link underline-offset-2 hover:underline"
                    >
                      {item.title || item.url}
                    </a>
                    <p className="mt-1 text-sm text-bw-muted">{item.snippet}</p>
                  </li>
                ))}
              </ul>
              {data.create_url && (
                <a
                  href={data.create_url}
                  className="inline-block text-sm font-semibold text-bw-link underline-offset-2 hover:underline"
                >
                  {WIKI_MESSAGES.createPage(searchQuery)}
                </a>
              )}
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}

export default WikiSearchPage;
