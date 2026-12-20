import { useEffect, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isApiError, quicksearchMembers, suggestMembers } from '../../api/client';
import { useSession } from '../../auth/useSession';
import { HOME_MESSAGES } from './messages';
import { MemberPreviewPanel } from './MemberPreviewPanel';

const SUGGEST_DEBOUNCE_MS = 250;
const labelClass = 'block text-sm font-medium text-bw-ink';
const controlClass =
  'block w-full rounded-bw-6 border border-bw-input-border bg-white px-3 py-2 text-sm text-bw-ink shadow-bw-sm focus:border-bw-link focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';
const primaryButtonClass =
  'inline-flex items-center justify-center rounded-bw-6 bg-bw-action px-4 py-2 text-sm font-semibold text-white hover:bg-bw-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link disabled:cursor-not-allowed disabled:opacity-60';

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/**
 * Home member finder: EP-182 member suggestions for authenticated members,
 * public EP-178 quicksearch compatibility for visitors, and EP-177 preview.
 */
export function HomeMemberSearch() {
  const { status, isAuthenticated } = useSession();
  const [term, setTerm] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [selectedUsername, setSelectedUsername] = useState<string | null>(null);

  const trimmedTerm = term.trim();
  const debouncedTerm = useDebouncedValue(trimmedTerm, SUGGEST_DEBOUNCE_MS);
  const queryEnabled = debouncedTerm.length >= 1 && status !== 'loading';

  const suggestionsQuery = useQuery({
    queryKey: ['search', 'home', 'member-suggestions', isAuthenticated ? 'auth' : 'public', debouncedTerm],
    queryFn: ({ signal }) =>
      isAuthenticated
        ? suggestMembers(debouncedTerm, 'starts_with', signal)
        : quicksearchMembers(debouncedTerm, signal),
    enabled: queryEnabled,
    staleTime: 30_000,
  });

  const suggestions = suggestionsQuery.data ?? [];
  const isBusy =
    isOpen &&
    trimmedTerm.length >= 1 &&
    (suggestionsQuery.isFetching || debouncedTerm !== trimmedTerm);
  const showListbox = isOpen && debouncedTerm.length >= 1 && suggestions.length > 0;
  const showEmpty =
    isOpen &&
    debouncedTerm.length >= 1 &&
    suggestionsQuery.isSuccess &&
    !suggestionsQuery.isFetching &&
    suggestions.length === 0;
  const showError = isOpen && suggestionsQuery.isError;
  const unauthorizedError =
    isApiError(suggestionsQuery.error) && suggestionsQuery.error.status === 401;
  const activeOptionId =
    showListbox && activeIndex >= 0 && activeIndex < suggestions.length
      ? `member-option-${activeIndex}`
      : undefined;

  const selectSuggestion = (value: string, label: string) => {
    setTerm(label);
    setSelectedUsername(value);
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (isOpen) {
        event.preventDefault();
        setIsOpen(false);
        setActiveIndex(-1);
      }
      return;
    }
    if (!showListbox) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => (current <= 0 ? suggestions.length - 1 : current - 1));
    } else if (event.key === 'Enter') {
      const active = activeIndex >= 0 ? suggestions[activeIndex] : undefined;
      if (active) {
        event.preventDefault();
        selectSuggestion(active.value, active.label);
      }
    }
  };

  return (
    <section
      aria-labelledby="home-member-search-heading"
      className="rounded-bw-8 border border-bw-border bg-white p-4 shadow-bw-sm sm:p-6"
    >
      <h2 id="home-member-search-heading" className="font-bw-heading text-xl font-semibold text-bw-ink">
        {HOME_MESSAGES.memberSearchHeading}
      </h2>
      <p className="mt-1 max-w-2xl text-sm text-bw-muted">{HOME_MESSAGES.memberSearchIntro}</p>

      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmedTerm === '') return;
          const active = activeIndex >= 0 ? suggestions[activeIndex] : undefined;
          const username =
            active?.value ??
            (suggestions.length === 1 ? suggestions[0]!.value : trimmedTerm);
          setSelectedUsername(username);
          setIsOpen(false);
          setActiveIndex(-1);
        }}
      >
        <div className="min-w-[16rem] flex-1">
          <label htmlFor="home-member-username" className={labelClass}>
            {HOME_MESSAGES.usernameLabel}
          </label>
          <div className="relative mt-1">
            <input
              id="home-member-username"
              type="text"
              role="combobox"
              autoComplete="off"
              aria-autocomplete="list"
              aria-expanded={isOpen && (showListbox || isBusy || showEmpty || showError)}
              aria-controls={showListbox ? 'member-suggestions' : undefined}
              aria-activedescendant={activeOptionId}
              placeholder={HOME_MESSAGES.usernamePlaceholder}
              className={controlClass}
              value={term}
              onChange={(event) => {
                setTerm(event.target.value);
                setSelectedUsername(null);
                setIsOpen(true);
                setActiveIndex(-1);
              }}
              onBlur={() => {
                setIsOpen(false);
                setActiveIndex(-1);
              }}
              onFocus={() => {
                if (trimmedTerm.length >= 1) setIsOpen(true);
              }}
              onKeyDown={handleKeyDown}
            />

            {showListbox && (
              <ul
                id="member-suggestions"
                role="listbox"
                aria-label={HOME_MESSAGES.suggestionsLabel}
                className="absolute left-0 right-0 z-20 mt-1 max-h-72 overflow-auto rounded-bw-8 border border-bw-input-border bg-white py-1 shadow-bw-md"
              >
                {suggestions.map((suggestion, index) => (
                  <li
                    key={`${suggestion.id}-${index}`}
                    id={`member-option-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectSuggestion(suggestion.value, suggestion.label)}
                    className={`cursor-pointer px-3 py-2 text-sm ${
                      index === activeIndex ? 'bg-bw-notice text-bw-ink' : 'text-bw-ink hover:bg-bw-canvas-warm'
                    }`}
                  >
                    {suggestion.label}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {isBusy && !showListbox && (
            <p role="status" className="mt-1 text-xs text-bw-muted">
              {HOME_MESSAGES.suggestionsLoading}
            </p>
          )}
          {showEmpty && (
            <p role="status" className="mt-1 text-xs text-bw-muted">
              {HOME_MESSAGES.suggestionsEmpty}
            </p>
          )}
          {showError && (
            <p role="alert" className="mt-1 text-xs font-medium text-bw-danger">
              {unauthorizedError
                ? HOME_MESSAGES.suggestionsUnauthorized
                : HOME_MESSAGES.suggestionsError}
            </p>
          )}
        </div>

        <button type="submit" className={primaryButtonClass}>
          {HOME_MESSAGES.submitLabel}
        </button>
      </form>

      {selectedUsername && (
        <MemberPreviewPanel
          username={selectedUsername}
          onClose={() => setSelectedUsername(null)}
        />
      )}
    </section>
  );
}

export default HomeMemberSearch;
