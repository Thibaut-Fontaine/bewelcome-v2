import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { clearCsrfToken, isApiError, searchLocationsPlaces, searchMembers } from '../../api/client';
import type { LocationSuggestion, MemberSearchResult } from '../../api/types';
import { AUTH_SESSION_QUERY_KEY, anonymousAuthSession, sanitizeReturnTo } from '../../auth/session';
import { MemberPreviewPanel } from './MemberPreviewPanel';
import { MemberResultCard } from './MemberResultCard';
import { SEARCH_MESSAGES } from './messages';
import {
  AGE_OPTIONS,
  CAN_HOST_OPTIONS,
  DIRECTION_OPTIONS,
  DISTANCE_OPTIONS,
  GENDER_OPTIONS,
  ITEMS_OPTIONS,
  LAST_ACTIVE_OPTIONS,
  ORDER_OPTIONS,
  formatLocationDisplayName,
  locationFirstSegment,
} from './searchOptions';
import { buildMemberSearchQuery, hasSearchableQuery } from './searchParams';
import type { SearchLocationsSearch } from './searchParams';
import {
  DEFAULT_SEARCH_FORM_VALUES,
  formValuesFromSearch,
  searchFromFormValues,
  searchFormSchema,
} from './schema';
import type { SearchFormValues } from './schema';
import { apiErrorMessage, mapApiFieldToFormField } from './serverErrors';

const LOCATION_DEBOUNCE_MS = 250;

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

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-sm font-medium text-bw-danger">
      {message}
    </p>
  );
}

/**
 * Signature of the URL search params that map to form controls. `page` is
 * excluded: pagination only changes results, so it must not reset the form or
 * wipe in-progress typing. Any other URL change (submit, reset, deep link,
 * back/forward, redirect) resets the controls to match the URL.
 */
function formSyncKey(search: SearchLocationsSearch): string {
  return JSON.stringify([
    search.location ?? null,
    search.location_fullname ?? null,
    search.location_name ?? null,
    search.location_geoname_id ?? null,
    search.location_latitude ?? null,
    search.location_longitude ?? null,
    search.location_admin_unit ?? null,
    search.keywords ?? null,
    search.distance ?? null,
    search.accommodation_yes ?? null,
    search.accommodation_no ?? null,
    search.can_host ?? null,
    search.last_active ?? null,
    search.order ?? null,
    search.direction ?? null,
    search.items ?? null,
    search.min_age ?? null,
    search.max_age ?? null,
    search.gender ?? null,
    search.groups ?? null,
    search.languages ?? null,
    search.offers_dinner ?? null,
    search.offers_tour ?? null,
    search.accessible ?? null,
    search.has_profile_picture ?? null,
    search.has_about_me ?? null,
    search.no_smoking ?? null,
    search.no_alcohol ?? null,
    search.no_drugs ?? null,
    search.has_comments ?? null,
    search.show_map ?? null,
    search.show_options ?? null,
  ]);
}

/**
 * Search Locations screen — /search/locations (SCR-SEARCH-002, EP-171/EP-170).
 *
 * Submitted filters live in the URL search params (validated by
 * `validateSearch` in router.tsx). Submitting the form navigates with page 1;
 * pagination navigates with `page ± 1` while preserving every other filter.
 */
export function SearchLocationsPage() {
  const search = useSearch({ from: '/search/locations' });
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    setError,
    clearErrors,
    reset,
    formState: { errors },
  } = useForm<SearchFormValues>({
    resolver: zodResolver(searchFormSchema),
    defaultValues: formValuesFromSearch(search),
  });

  const locationValue = watch('location');
  const selectedFullname = watch('location_fullname') ?? '';
  const selectedGeonameId = watch('location_geoname_id');
  const locationRegistration = register('location');

  const trimmedLocation = locationValue.trim();
  const debouncedTerm = useDebouncedValue(trimmedLocation, LOCATION_DEBOUNCE_MS);
  const isSelectedLocation = Boolean(selectedGeonameId) && trimmedLocation === selectedFullname.trim();

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const suggestionsQuery = useQuery({
    queryKey: ['search', 'locations', 'places', debouncedTerm],
    queryFn: ({ signal }) => searchLocationsPlaces(debouncedTerm, signal),
    enabled: debouncedTerm.length >= 1 && debouncedTerm !== selectedFullname.trim(),
    staleTime: 30_000,
  });
  const suggestions = suggestionsQuery.data ?? [];
  const showListbox = isOpen && debouncedTerm.length >= 1 && !isSelectedLocation && suggestions.length > 0;
  const isExpanded =
    isOpen &&
    debouncedTerm.length >= 1 &&
    !isSelectedLocation &&
    (suggestions.length > 0 || suggestionsQuery.isFetching || suggestionsQuery.isError);
  const isSuggestionsBusy =
    isOpen &&
    !isSelectedLocation &&
    trimmedLocation.length >= 1 &&
    (suggestionsQuery.isFetching || debouncedTerm !== trimmedLocation);
  const showSuggestionsEmpty =
    isOpen &&
    debouncedTerm.length >= 1 &&
    !isSelectedLocation &&
    suggestionsQuery.isSuccess &&
    !suggestionsQuery.isFetching &&
    suggestions.length === 0;
  const activeOptionId =
    showListbox && activeIndex >= 0 && activeIndex < suggestions.length
      ? `location-option-${activeIndex}`
      : undefined;

  const hasQuery = hasSearchableQuery(search);
  const membersQuery = useQuery({
    queryKey: ['search', 'members', search],
    queryFn: ({ signal }) => searchMembers(buildMemberSearchQuery(search), signal),
    enabled: hasQuery,
  });

  const [unmappedErrors, setUnmappedErrors] = useState<string[]>([]);
  const [previewUsername, setPreviewUsername] = useState<string | null>(null);

  // Session expired mid-search (401): clear the cached session and send the
  // visitor to login with a same-origin return path.
  useEffect(() => {
    const error = membersQuery.error;
    if (!isApiError(error) || error.status !== 401) return;
    clearCsrfToken();
    queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, anonymousAuthSession());
    void navigate({
      to: '/login',
      search: { returnTo: sanitizeReturnTo(location.href, '/search/locations') },
      replace: true,
    });
  }, [membersQuery.error, navigate, queryClient, location.href]);

  // Map 422 field errors from the API into RHF field errors (inline display).
  useEffect(() => {
    if (!isApiError(membersQuery.error) || membersQuery.error.status !== 422) {
      if (membersQuery.isSuccess) setUnmappedErrors([]);
      return;
    }
    const unmapped: string[] = [];
    for (const apiError of membersQuery.error.errors) {
      const formField = mapApiFieldToFormField(apiError.field);
      if (formField) {
        setError(formField, { type: 'server', message: apiErrorMessage(apiError) });
      } else {
        unmapped.push(apiErrorMessage(apiError));
      }
    }
    setUnmappedErrors(unmapped);
  }, [membersQuery.error, membersQuery.isSuccess, setError]);

  // Re-sync form controls when URL search params change through navigation,
  // deep links/redirects or browser back/forward. The ref guard ensures we do
  // not reset on unrelated re-renders or clobber typing while the URL is unchanged.
  const currentFormSyncKey = formSyncKey(search);
  const lastSyncedFormKey = useRef(currentFormSyncKey);
  useEffect(() => {
    if (lastSyncedFormKey.current === currentFormSyncKey) return;
    lastSyncedFormKey.current = currentFormSyncKey;
    reset(formValuesFromSearch(search));
    clearErrors();
    setUnmappedErrors([]);
    setIsOpen(false);
    setActiveIndex(-1);
  }, [currentFormSyncKey, search, reset, clearErrors]);

  const clearLocationSelection = () => {
    setValue('location_fullname', '');
    setValue('location_name', '');
    setValue('location_geoname_id', '');
    setValue('location_latitude', '');
    setValue('location_longitude', '');
    setValue('location_admin_unit', '');
  };

  const selectSuggestion = (suggestion: LocationSuggestion) => {
    const displayName = formatLocationDisplayName(suggestion.name);
    setValue('location', displayName, { shouldValidate: true, shouldDirty: true });
    setValue('location_fullname', displayName);
    setValue('location_name', locationFirstSegment(suggestion.name));
    setValue('location_geoname_id', suggestion.id);
    setValue(
      'location_latitude',
      typeof suggestion.latitude === 'number' ? String(suggestion.latitude) : '',
    );
    setValue(
      'location_longitude',
      typeof suggestion.longitude === 'number' ? String(suggestion.longitude) : '',
    );
    setValue('location_admin_unit', suggestion.isAdminUnit ? '1' : '0');
    clearErrors('location');
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleLocationKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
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
        selectSuggestion(active);
      }
    }
  };

  const onSubmit = (values: SearchFormValues) => {
    clearErrors();
    setUnmappedErrors([]);
    setIsOpen(false);
    setActiveIndex(-1);
    void navigate({ to: '/search/locations', search: searchFromFormValues(values, 1) });
  };

  const handleReset = () => {
    reset(DEFAULT_SEARCH_FORM_VALUES);
    clearErrors();
    setUnmappedErrors([]);
    setIsOpen(false);
    setActiveIndex(-1);
    void navigate({ to: '/search/locations', search: {} });
  };

  const goToPage = (nextPage: number) => {
    void navigate({ to: '/search/locations', search: { ...search, page: nextPage } });
  };

  const data = membersQuery.data;
  const pagination = data?.pagination;
  const currentPage = pagination?.page ?? search.page ?? 1;
  const totalPages = Math.max(1, pagination?.total_pages ?? 1);
  const total = pagination?.total ?? data?.items.length ?? 0;
  const perPage = pagination?.per_page ?? search.items ?? 20;
  const rangeFrom =
    data && data.items.length > 0 ? Math.max(1, (currentPage - 1) * perPage + 1) : 0;
  const rangeTo = data && data.items.length > 0 ? rangeFrom + data.items.length - 1 : 0;

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-bw-action">Search</p>
        <h1 id="search-locations-heading" className="font-bw-heading text-3xl font-bold text-bw-ink sm:text-4xl">
          Search locations
        </h1>
        <p className="max-w-2xl text-base text-bw-muted">
          Find BeWelcome members by place. Pick a location from the suggestions, then refine with radius, keywords
          and accommodation options.
        </p>
      </header>

      <form
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        aria-labelledby="search-locations-heading"
        className="space-y-5 rounded-bw-8 border border-bw-border bg-white p-4 shadow-bw-sm sm:p-6"
      >
        {/* Hidden legacy picker fields (search[location_*]). */}
        <input type="hidden" {...register('location_fullname')} />
        <input type="hidden" {...register('location_name')} />
        <input type="hidden" {...register('location_geoname_id')} />
        <input type="hidden" {...register('location_latitude')} />
        <input type="hidden" {...register('location_longitude')} />
        <input type="hidden" {...register('location_admin_unit')} />

        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <label htmlFor="location" className={labelClass}>
              {SEARCH_MESSAGES.locationLabel}
            </label>
            <div className="relative mt-1">
              <input
                {...locationRegistration}
                id="location"
                type="text"
                role="combobox"
                autoComplete="off"
                aria-autocomplete="list"
                aria-expanded={isExpanded}
                aria-controls={showListbox ? 'location-suggestions' : undefined}
                aria-activedescendant={activeOptionId}
                aria-invalid={errors.location ? 'true' : undefined}
                aria-describedby={errors.location ? 'location-help location-error' : 'location-help'}
                placeholder="City, region or country"
                className={controlClass}
                onChange={(event) => {
                  locationRegistration.onChange(event);
                  clearLocationSelection();
                  clearErrors('location');
                  setIsOpen(true);
                  setActiveIndex(-1);
                }}
                onBlur={(event) => {
                  locationRegistration.onBlur(event);
                  setIsOpen(false);
                  setActiveIndex(-1);
                }}
                onFocus={() => {
                  if (!isSelectedLocation && trimmedLocation.length >= 1) setIsOpen(true);
                }}
                onKeyDown={handleLocationKeyDown}
              />

              {showListbox && (
                <ul
                  id="location-suggestions"
                  role="listbox"
                  aria-label={SEARCH_MESSAGES.suggestionsLabel}
                  className="absolute left-0 right-0 z-20 mt-1 max-h-72 overflow-auto rounded-bw-8 border border-bw-input-border bg-white py-1 shadow-bw-md"
                >
                  {suggestions.map((suggestion, index) => {
                    const displayName = formatLocationDisplayName(suggestion.name);
                    const meta = [suggestion.type, suggestion.countryCode].filter(Boolean).join(' · ');
                    return (
                      <li
                        key={`${suggestion.id}-${index}`}
                        id={`location-option-${index}`}
                        role="option"
                        aria-selected={index === activeIndex}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => selectSuggestion(suggestion)}
                        className={`cursor-pointer px-3 py-2 text-sm ${
                          index === activeIndex ? 'bg-bw-notice text-bw-ink' : 'text-bw-ink hover:bg-bw-canvas-warm'
                        }`}
                      >
                        <span className="block font-medium">{displayName}</span>
                        {meta && <span className="block text-xs text-bw-muted">{meta}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <p id="location-help" className="mt-1 text-xs text-bw-muted">
              {SEARCH_MESSAGES.locationHelp}
            </p>
            {isSuggestionsBusy && !showListbox && (
              <p role="status" className="mt-1 text-xs text-bw-muted">
                {SEARCH_MESSAGES.suggestionsLoading}
              </p>
            )}
            {showSuggestionsEmpty && (
              <p role="status" className="mt-1 text-xs text-bw-muted">
                {SEARCH_MESSAGES.suggestionsEmpty}
              </p>
            )}
            {isOpen && suggestionsQuery.isError && (
              <p role="alert" className="mt-1 text-xs font-medium text-bw-danger">
                {SEARCH_MESSAGES.suggestionsError}
              </p>
            )}
            {errors.location && (
              <p id="location-error" className="mt-1 text-sm font-medium text-bw-danger">
                {errors.location.message}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="keywords" className={labelClass}>
              {SEARCH_MESSAGES.keywordsLabel}
            </label>
            <input
              id="keywords"
              type="text"
              {...register('keywords')}
              className={`${controlClass} mt-1`}
              aria-invalid={errors.keywords ? 'true' : undefined}
              aria-describedby={errors.keywords ? 'keywords-error' : undefined}
              placeholder="Languages, interests, city…"
            />
            <FieldError id="keywords-error" message={errors.keywords?.message} />
          </div>

          <div>
            <label htmlFor="distance" className={labelClass}>
              {SEARCH_MESSAGES.distanceLabel}
            </label>
            <select
              id="distance"
              {...register('distance')}
              className={`${controlClass} mt-1`}
              aria-invalid={errors.distance ? 'true' : undefined}
              aria-describedby={errors.distance ? 'distance-help distance-error' : 'distance-help'}
            >
              {DISTANCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p id="distance-help" className="mt-1 text-xs text-bw-muted">
              {SEARCH_MESSAGES.distanceDeferredNote}
            </p>
            <FieldError id="distance-error" message={errors.distance?.message} />
          </div>

          <fieldset
            className="md:col-span-2"
            aria-describedby={errors.accommodation_yes ? 'accommodation-error' : undefined}
          >
            <legend className={labelClass}>{SEARCH_MESSAGES.accommodationLegend}</legend>
            <div className="mt-2 flex flex-wrap gap-6">
              <label htmlFor="accommodation_yes" className="inline-flex items-center gap-2 text-sm text-bw-ink">
                <input
                  id="accommodation_yes"
                  type="checkbox"
                  {...register('accommodation_yes')}
                  className="h-4 w-4 rounded-bw-4 border-bw-input-border accent-bw-action"
                />
                {SEARCH_MESSAGES.accommodationYesLabel}
              </label>
              <label htmlFor="accommodation_no" className="inline-flex items-center gap-2 text-sm text-bw-ink">
                <input
                  id="accommodation_no"
                  type="checkbox"
                  {...register('accommodation_no')}
                  className="h-4 w-4 rounded-bw-4 border-bw-input-border accent-bw-action"
                />
                {SEARCH_MESSAGES.accommodationNoLabel}
              </label>
            </div>
            {errors.accommodation_yes && (
              <p id="accommodation-error" className="mt-1 text-sm font-medium text-bw-danger">
                {errors.accommodation_yes.message}
              </p>
            )}
          </fieldset>

          <div>
            <label htmlFor="can_host" className={labelClass}>
              {SEARCH_MESSAGES.canHostLabel}
            </label>
            <select
              id="can_host"
              {...register('can_host')}
              className={`${controlClass} mt-1`}
              aria-invalid={errors.can_host ? 'true' : undefined}
              aria-describedby={errors.can_host ? 'can_host-error' : undefined}
            >
              {CAN_HOST_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <FieldError id="can_host-error" message={errors.can_host?.message} />
          </div>

          <div>
            <label htmlFor="last_active" className={labelClass}>
              {SEARCH_MESSAGES.lastActiveLabel}
            </label>
            <select
              id="last_active"
              {...register('last_active')}
              className={`${controlClass} mt-1`}
              aria-invalid={errors.last_active ? 'true' : undefined}
              aria-describedby={errors.last_active ? 'last_active-error' : undefined}
            >
              {LAST_ACTIVE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <FieldError id="last_active-error" message={errors.last_active?.message} />
          </div>

          <div>
            <label htmlFor="order" className={labelClass}>
              {SEARCH_MESSAGES.orderLabel}
            </label>
            <select
              id="order"
              {...register('order')}
              className={`${controlClass} mt-1`}
              aria-invalid={errors.order ? 'true' : undefined}
              aria-describedby={errors.order ? 'order-error' : undefined}
            >
              {ORDER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <FieldError id="order-error" message={errors.order?.message} />
          </div>

          <div>
            <label htmlFor="direction" className={labelClass}>
              {SEARCH_MESSAGES.directionLabel}
            </label>
            <select
              id="direction"
              {...register('direction')}
              className={`${controlClass} mt-1`}
              aria-invalid={errors.direction ? 'true' : undefined}
              aria-describedby={errors.direction ? 'direction-error' : undefined}
            >
              {DIRECTION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <FieldError id="direction-error" message={errors.direction?.message} />
          </div>

          <div>
            <label htmlFor="items" className={labelClass}>
              {SEARCH_MESSAGES.itemsLabel}
            </label>
            <select
              id="items"
              {...register('items')}
              className={`${controlClass} mt-1`}
              aria-invalid={errors.items ? 'true' : undefined}
              aria-describedby={errors.items ? 'items-error' : undefined}
            >
              {ITEMS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <FieldError id="items-error" message={errors.items?.message} />
          </div>

          <div>
            <label htmlFor="min_age" className={labelClass}>
              {SEARCH_MESSAGES.minAgeLabel}
            </label>
            <select
              id="min_age"
              {...register('min_age')}
              className={`${controlClass} mt-1`}
              aria-invalid={errors.min_age ? 'true' : undefined}
              aria-describedby={errors.min_age ? 'min_age-error' : undefined}
            >
              <option value="">{SEARCH_MESSAGES.ageAnyLabel}</option>
              {AGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <FieldError id="min_age-error" message={errors.min_age?.message} />
          </div>

          <div>
            <label htmlFor="max_age" className={labelClass}>
              {SEARCH_MESSAGES.maxAgeLabel}
            </label>
            <select
              id="max_age"
              {...register('max_age')}
              className={`${controlClass} mt-1`}
              aria-invalid={errors.max_age ? 'true' : undefined}
              aria-describedby={errors.max_age ? 'max_age-error' : undefined}
            >
              <option value="">{SEARCH_MESSAGES.ageAnyLabel}</option>
              {AGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <FieldError id="max_age-error" message={errors.max_age?.message} />
          </div>

          <fieldset>
            <legend className={labelClass}>{SEARCH_MESSAGES.genderLegend}</legend>
            <div className="mt-2 flex flex-wrap gap-4">
              {GENDER_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  htmlFor={`gender-${option.value}`}
                  className="inline-flex items-center gap-2 text-sm text-bw-ink"
                >
                  <input
                    id={`gender-${option.value}`}
                    type="checkbox"
                    value={option.value}
                    {...register('gender')}
                    className="h-4 w-4 rounded-bw-4 border-bw-input-border accent-bw-action"
                  />
                  {option.label}
                </label>
              ))}
            </div>
            <FieldError id="gender-error" message={errors.gender?.message} />
          </fieldset>

          <div>
            <label htmlFor="groups" className={labelClass}>
              {SEARCH_MESSAGES.groupsLabel}
            </label>
            <input
              id="groups"
              type="text"
              {...register('groups')}
              className={`${controlClass} mt-1`}
              aria-invalid={errors.groups ? 'true' : undefined}
              aria-describedby={errors.groups ? 'groups-help groups-error' : 'groups-help'}
              placeholder="1, 2"
            />
            <p id="groups-help" className="mt-1 text-xs text-bw-muted">
              {SEARCH_MESSAGES.groupsHelp}
            </p>
            <FieldError id="groups-error" message={errors.groups?.message} />
          </div>

          <div>
            <label htmlFor="languages" className={labelClass}>
              {SEARCH_MESSAGES.languagesLabel}
            </label>
            <input
              id="languages"
              type="text"
              {...register('languages')}
              className={`${controlClass} mt-1`}
              aria-invalid={errors.languages ? 'true' : undefined}
              aria-describedby={errors.languages ? 'languages-help languages-error' : 'languages-help'}
              placeholder="en, fr"
            />
            <p id="languages-help" className="mt-1 text-xs text-bw-muted">
              {SEARCH_MESSAGES.languagesHelp}
            </p>
            <FieldError id="languages-error" message={errors.languages?.message} />
          </div>

          <fieldset className="md:col-span-2">
            <legend className={labelClass}>{SEARCH_MESSAGES.filtersLegend}</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  ['offers_dinner', SEARCH_MESSAGES.offersDinnerLabel],
                  ['offers_tour', SEARCH_MESSAGES.offersTourLabel],
                  ['accessible', SEARCH_MESSAGES.accessibleLabel],
                  ['has_profile_picture', SEARCH_MESSAGES.hasProfilePictureLabel],
                  ['has_about_me', SEARCH_MESSAGES.hasAboutMeLabel],
                  ['no_smoking', SEARCH_MESSAGES.noSmokingLabel],
                  ['no_alcohol', SEARCH_MESSAGES.noAlcoholLabel],
                  ['no_drugs', SEARCH_MESSAGES.noDrugsLabel],
                  ['has_comments', SEARCH_MESSAGES.hasCommentsLabel],
                ] as const
              ).map(([name, label]) => (
                <label
                  key={name}
                  htmlFor={name}
                  className="inline-flex items-center gap-2 text-sm text-bw-ink"
                >
                  <input
                    id={name}
                    type="checkbox"
                    {...register(name)}
                    className="h-4 w-4 rounded-bw-4 border-bw-input-border accent-bw-action"
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="md:col-span-2">
            <legend className={labelClass}>{SEARCH_MESSAGES.displayLegend}</legend>
            <div className="mt-2 flex flex-wrap gap-6">
              <label htmlFor="show_map" className="inline-flex items-center gap-2 text-sm text-bw-ink">
                <input
                  id="show_map"
                  type="checkbox"
                  {...register('show_map')}
                  className="h-4 w-4 rounded-bw-4 border-bw-input-border accent-bw-action"
                />
                {SEARCH_MESSAGES.showMapLabel}
              </label>
              <label htmlFor="show_options" className="inline-flex items-center gap-2 text-sm text-bw-ink">
                <input
                  id="show_options"
                  type="checkbox"
                  {...register('show_options')}
                  className="h-4 w-4 rounded-bw-4 border-bw-input-border accent-bw-action"
                />
                {SEARCH_MESSAGES.showOptionsLabel}
              </label>
            </div>
          </fieldset>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={primaryButtonClass}>
            {SEARCH_MESSAGES.submitLabel}
          </button>
          <button type="button" onClick={handleReset} className={secondaryButtonClass}>
            {SEARCH_MESSAGES.resetLabel}
          </button>
        </div>
      </form>

      <section
        aria-label={SEARCH_MESSAGES.resultsRegionLabel}
        aria-busy={membersQuery.isFetching}
        className="space-y-4"
      >
        {!hasQuery ? (
          <div className="rounded-bw-8 border border-bw-border bg-white p-6 shadow-bw-sm">
            <h2 className="font-bw-heading text-xl font-semibold text-bw-ink">{SEARCH_MESSAGES.idleTitle}</h2>
            <p className="mt-1 text-sm text-bw-muted">{SEARCH_MESSAGES.idleBody}</p>
          </div>
        ) : membersQuery.isError ? (
          isApiError(membersQuery.error) && membersQuery.error.status === 422 ? (
            <div
              role="alert"
              className="rounded-bw-8 border border-bw-danger bg-red-50 p-4 text-sm text-bw-danger-dark"
            >
              <p className="font-semibold">{SEARCH_MESSAGES.validationSummary}</p>
              {unmappedErrors.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {unmappedErrors.map((message, index) => (
                    <li key={`${index}-${message}`}>{message}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div
              role="alert"
              className="rounded-bw-8 border border-bw-danger bg-red-50 p-4 text-sm text-bw-danger-dark"
            >
              <p className="font-semibold">{SEARCH_MESSAGES.errorTitle}</p>
              <p className="mt-1">
                {membersQuery.error instanceof Error && membersQuery.error.message
                  ? membersQuery.error.message
                  : 'Please try again.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  void membersQuery.refetch();
                }}
                disabled={membersQuery.isFetching}
                className={`${secondaryButtonClass} mt-3`}
              >
                {SEARCH_MESSAGES.errorRetry}
              </button>
            </div>
          )
        ) : membersQuery.isLoading || !data ? (
          <div
            role="status"
            className="space-y-3 rounded-bw-8 border border-bw-border bg-white p-6 shadow-bw-sm"
          >
            <p className="text-sm font-medium text-bw-ink">{SEARCH_MESSAGES.loadingLabel}</p>
            <div aria-hidden="true" className="space-y-2">
              <div className="h-4 w-2/3 animate-pulse rounded-bw-4 bg-bw-canvas-warm" />
              <div className="h-4 w-1/2 animate-pulse rounded-bw-4 bg-bw-canvas-warm" />
              <div className="h-4 w-3/4 animate-pulse rounded-bw-4 bg-bw-canvas-warm" />
            </div>
          </div>
        ) : data.items.length === 0 ? (
          <div role="status" className="rounded-bw-8 border border-bw-border bg-white p-6 shadow-bw-sm">
            <h2 className="font-bw-heading text-xl font-semibold text-bw-ink">{SEARCH_MESSAGES.emptyTitle}</h2>
            <p className="mt-1 text-sm text-bw-muted">{SEARCH_MESSAGES.emptyBody}</p>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-bw-muted">
              {SEARCH_MESSAGES.resultsCount(rangeFrom, rangeTo, total)}
            </p>
            <ul className="space-y-3">
              {data.items.map((member: MemberSearchResult) => (
                <MemberResultCard
                  key={member.member_id}
                  member={member}
                  onPreview={setPreviewUsername}
                />
              ))}
            </ul>
            <nav
              aria-label="Search results pagination"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-bw-border pt-4"
            >
              <button
                type="button"
                aria-label={SEARCH_MESSAGES.previousPage}
                onClick={() => goToPage(currentPage - 1)}
                disabled={currentPage <= 1 || membersQuery.isFetching}
                className={secondaryButtonClass}
              >
                {SEARCH_MESSAGES.previousPageShort}
              </button>
              <p className="text-sm font-medium text-bw-ink">
                {SEARCH_MESSAGES.pageSummary(currentPage, totalPages)}
              </p>
              <button
                type="button"
                aria-label={SEARCH_MESSAGES.nextPage}
                onClick={() => goToPage(currentPage + 1)}
                disabled={currentPage >= totalPages || membersQuery.isFetching}
                className={secondaryButtonClass}
              >
                {SEARCH_MESSAGES.nextPageShort}
              </button>
            </nav>
          </div>
        )}

        {previewUsername && (
          <MemberPreviewPanel
            username={previewUsername}
            onClose={() => setPreviewUsername(null)}
          />
        )}
      </section>
    </div>
  );
}

export default SearchLocationsPage;
