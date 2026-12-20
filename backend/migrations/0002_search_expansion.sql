-- ============================================================================
-- BeWelcome migration — additive search delta (PostgreSQL 16+)
-- Target base: 0001_baseline_schema.sql (apply after the baseline migration)
-- Status: ADDITIVE search expansion; apply after the baseline migration.
--         Idempotent DDL wrapped in a transaction.
-- Objects: 2 generated text columns, 9 generated tsvector columns, 2 plain
-- columns (locations.country_code text, profile_note_categories.note_id
-- integer), 52 indexes, 2 widened CHECK constraints (level 0 history),
-- 1 added FK (profile_note_categories.note_id -> profile_notes), 0 destructive
-- changes. Apply after 0001_baseline_schema.sql, in the same database (bw schema required).
-- Requires extensions already declared by the baseline migration: pg_trgm, unaccent,
-- postgis (all CREATE EXTENSION IF NOT EXISTS lines are idempotent here).
-- All objects use IF NOT EXISTS or DROP IF EXISTS + re-add: safe for staged
-- rollout/rollback by dropping only the objects named in this file (no base
-- columns/tables are dropped, and no rows are changed).
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ----------------------------------------------------------------------------
-- 1. Members: full legacy keyword-search surface + filter access paths
--    Legacy sources:
--    - develop MemberRepository::applySearchFilters() searches username/name/
--      aboutMe/hobbies/books/.../houseRules + member_profile_translations.
--    - main SearchModel keyword search uses memberstrads (translations).
--    Existing bw.members.search_vector only covers username/name/about_me/
--    occupation; search_text/search_vector_full add the remaining legacy
--    keyword columns without altering the existing generated column.
-- ----------------------------------------------------------------------------
ALTER TABLE bw.members
  ADD COLUMN IF NOT EXISTS search_text text GENERATED ALWAYS AS (
    coalesce(username::text, '') || ' ' || coalesce(name, '') || ' ' ||
    coalesce(about_me, '') || ' ' || coalesce(occupation, '') || ' ' || coalesce(hobbies, '') || ' ' ||
    coalesce(books, '') || ' ' || coalesce(music, '') || ' ' || coalesce(movies, '') || ' ' ||
    coalesce(past_trips, '') || ' ' || coalesce(planned_trips, '') || ' ' || coalesce(please_bring, '') || ' ' ||
    coalesce(where_you_sleep, '') || ' ' || coalesce(offer_guests, '') || ' ' || coalesce(offer_hosts, '') || ' ' ||
    coalesce(getting_there, '') || ' ' || coalesce(organizations, '') || ' ' || coalesce(additional_accommodation_info, '') || ' ' ||
    coalesce(i_live_with, '') || ' ' || coalesce(max_length_of_stay, '') || ' ' || coalesce(house_rules, '')
  ) STORED;

ALTER TABLE bw.members
  ADD COLUMN IF NOT EXISTS search_vector_full tsvector GENERATED ALWAYS AS (
    to_tsvector('simple',
      coalesce(username::text, '') || ' ' || coalesce(name, '') || ' ' ||
      coalesce(about_me, '') || ' ' || coalesce(occupation, '') || ' ' || coalesce(hobbies, '') || ' ' ||
      coalesce(books, '') || ' ' || coalesce(music, '') || ' ' || coalesce(movies, '') || ' ' ||
      coalesce(past_trips, '') || ' ' || coalesce(planned_trips, '') || ' ' || coalesce(please_bring, '') || ' ' ||
      coalesce(where_you_sleep, '') || ' ' || coalesce(offer_guests, '') || ' ' || coalesce(offer_hosts, '') || ' ' ||
      coalesce(getting_there, '') || ' ' || coalesce(organizations, '') || ' ' || coalesce(additional_accommodation_info, '') || ' ' ||
      coalesce(i_live_with, '') || ' ' || coalesce(max_length_of_stay, '') || ' ' || coalesce(house_rules, '')
    )
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_members_search_text_trgm
  ON bw.members USING gin (search_text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_members_search_vector_full_gin
  ON bw.members USING gin (search_vector_full);
CREATE INDEX IF NOT EXISTS idx_members_short_name_trgm
  ON bw.members USING gin (short_name gin_trgm_ops);
-- NOTE: existing idx_members_status_last_active (status, last_active DESC) already covers
-- status+activity filtering; the earlier redundant duplicate was removed from this delta.
CREATE INDEX IF NOT EXISTS idx_members_search_accommodation
  ON bw.members (accommodation, status)
  WHERE status IN ('Active', 'ActiveHidden', 'OutOfRemind', 'Pending');
CREATE INDEX IF NOT EXISTS idx_members_search_birthdate
  ON bw.members (birthdate)
  WHERE birthdate IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_members_search_max_guests
  ON bw.members (max_guests)
  WHERE max_guests > 0;
CREATE INDEX IF NOT EXISTS idx_members_search_gender
  ON bw.members (gender)
  WHERE gender IS NOT NULL;

-- Admin Find User search (username/name/email contains) needs a trigram index on
-- citext email; username/name trigram indexes already exist in the base schema.
CREATE INDEX IF NOT EXISTS idx_members_email_trgm
  ON bw.members USING gin ((email::text) gin_trgm_ops);

-- Membership/language join paths used by member-search filters and group
-- forum visibility checks. Existing indexes (group_id,status) and (language_id)
-- remain; these cover the member-first direction and member+language lookup.
CREATE INDEX IF NOT EXISTS idx_group_memberships_member_status_group
  ON bw.group_memberships (member_id, status, group_id);
CREATE INDEX IF NOT EXISTS idx_member_language_levels_language_member
  ON bw.member_language_levels (language_id, member_id);
CREATE INDEX IF NOT EXISTS idx_member_photos_member
  ON bw.member_photos (member_id);

-- Comments "has comments" filter and visible-comment count path.
CREATE INDEX IF NOT EXISTS idx_comments_visible_to_member
  ON bw.comments (to_member_id)
  WHERE show_to_other_members = true;

-- Active-address location lookup for member search, map points and location
-- suggestion member counts. Existing base idx_member_addresses_member_active is
-- (member_id, active); this is the location-first access path.
CREATE INDEX IF NOT EXISTS idx_member_addresses_active_location_member
  ON bw.member_addresses (location_id, member_id)
  WHERE active;

-- Admin rights member filter (join right_volunteers by member/right).
CREATE INDEX IF NOT EXISTS idx_right_volunteers_member_right
  ON bw.right_volunteers (member_id, right_id);

-- Admin rights/flags history semantics (legacy RightVolunteerRepository.php:73-75,
-- 110-112; FlagMemberRepository.php:66,82): level 0 marks a removed assignment.
-- Baseline schema.sql declares both checks inline/unnamed, so PostgreSQL names
-- them <table>_<column>_check (right_volunteers_level_check,
-- member_flags_level_check) and CHECK (level BETWEEN 1 AND 10) forbids 0.
-- Widen both to 0..10 (idempotent: drops baseline and prior delta names first).
ALTER TABLE bw.right_volunteers
  DROP CONSTRAINT IF EXISTS right_volunteers_level_check,
  DROP CONSTRAINT IF EXISTS ck_right_volunteers_level;
ALTER TABLE bw.right_volunteers
  ADD CONSTRAINT ck_right_volunteers_level CHECK (level BETWEEN 0 AND 10);

ALTER TABLE bw.member_flags
  DROP CONSTRAINT IF EXISTS member_flags_level_check,
  DROP CONSTRAINT IF EXISTS ck_member_flags_level;
ALTER TABLE bw.member_flags
  ADD CONSTRAINT ck_member_flags_level CHECK (level BETWEEN 0 AND 10);

-- Profile notes multi-category (legacy develop note_category: note_id FK + name,
-- unique (note_id,name), ProfileNoteCategory.php:5-11; main mycontacts.Category
-- is the first category). Baseline profile_note_categories was an under-modeled
-- catalog (id,name,sort_order,created_at, no note FK — schema.sql:548-576, OQ-13);
-- add the missing note_id junction column/FK so categories[] filters can use
-- EXISTS over profile_note_categories without touching base tables.
ALTER TABLE bw.profile_note_categories
  ADD COLUMN IF NOT EXISTS note_id integer;
ALTER TABLE bw.profile_note_categories
  DROP CONSTRAINT IF EXISTS fk_bw_profile_note_categories_note_id;
ALTER TABLE bw.profile_note_categories
  ADD CONSTRAINT fk_bw_profile_note_categories_note_id
  FOREIGN KEY (note_id) REFERENCES bw.profile_notes (id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS uq_profile_note_categories_note_name
  ON bw.profile_note_categories (note_id, name)
  WHERE note_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profile_note_categories_name
  ON bw.profile_note_categories (name)
  WHERE note_id IS NOT NULL;

-- Profile notes ?q= search over note comment text (noted username uses
-- idx_members_username_trgm; owner_member_id already indexed).
CREATE INDEX IF NOT EXISTS idx_profile_notes_comment_trgm
  ON bw.profile_notes USING gin (comment gin_trgm_ops);

-- ----------------------------------------------------------------------------
-- 2. Member profile translations (legacy memberstrads.Sentence)
-- ----------------------------------------------------------------------------
ALTER TABLE bw.member_profile_translations
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(profile_text, ''))
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_member_profile_translations_search_vector
  ON bw.member_profile_translations USING gin (search_vector);
CREATE INDEX IF NOT EXISTS idx_member_profile_translations_profile_text_trgm
  ON bw.member_profile_translations USING gin (profile_text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_member_profile_translations_member_language
  ON bw.member_profile_translations (member_id, language_id);

-- ----------------------------------------------------------------------------
-- 3. Locations / GeoNames + translations (replaces Manticore geonames_rt)
--    Existing: locations.coordinates GiST, locations.search_vector GIN,
--    locations.name trgm, location_translations.name trgm + language_id.
-- ----------------------------------------------------------------------------
-- Legacy location.country_id is the 2-letter ISO country code (FR), while the
-- target schema uses locations.country_id as a self-FK to the country row.
-- Add a dedicated additive column and populate it from legacy location.country_id
-- during ETL (also copy to child rows so suggestions can expose countryCode).
ALTER TABLE bw.locations
  ADD COLUMN IF NOT EXISTS country_code text;

ALTER TABLE bw.location_translations
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(name, ''))
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_location_translations_search_vector
  ON bw.location_translations USING gin (search_vector);
CREATE INDEX IF NOT EXISTS idx_location_translations_location_language
  ON bw.location_translations (location_id, language_id);
CREATE INDEX IF NOT EXISTS idx_locations_country_trgm
  ON bw.locations USING gin (country gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_locations_admin1_trgm
  ON bw.locations USING gin (admin1 gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_locations_feature_class_country
  ON bw.locations (feature_class, country_id)
  WHERE feature_class IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_locations_geoname_id_lookup
  ON bw.locations (geoname_id)
  WHERE geoname_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. Forum search translations + supporting indexes
--    Existing forum_posts.search_vector is on post.message; forum_threads
--    search_vector on title; both have GIN indexes and trgm title/name indexes.
-- ----------------------------------------------------------------------------
ALTER TABLE bw.forum_post_translations
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(subject, '') || ' ' || coalesce(message, ''))
  ) STORED;
ALTER TABLE bw.forum_thread_translations
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(content, ''))
  ) STORED;
ALTER TABLE bw.group_translations
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(name, '') || ' ' || coalesce(description, ''))
  ) STORED;
ALTER TABLE bw.group_category_translations
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(name, '') || ' ' || coalesce(description, ''))
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_forum_post_translations_search_vector
  ON bw.forum_post_translations USING gin (search_vector);
CREATE INDEX IF NOT EXISTS idx_forum_post_translations_post_language
  ON bw.forum_post_translations (post_id, language_id);
CREATE INDEX IF NOT EXISTS idx_forum_thread_translations_search_vector
  ON bw.forum_thread_translations USING gin (search_vector);
CREATE INDEX IF NOT EXISTS idx_forum_thread_translations_thread_language
  ON bw.forum_thread_translations (thread_id, language_id);
CREATE INDEX IF NOT EXISTS idx_group_translations_search_vector
  ON bw.group_translations USING gin (search_vector);
CREATE INDEX IF NOT EXISTS idx_group_translations_group_language
  ON bw.group_translations (group_id, language_id);
CREATE INDEX IF NOT EXISTS idx_group_category_translations_search_vector
  ON bw.group_category_translations USING gin (search_vector);
CREATE INDEX IF NOT EXISTS idx_group_category_translations_category_language
  ON bw.group_category_translations (group_category_id, language_id);

-- Forum visibility/deleted hot path (existing listing index already covers
-- group_id, deleted, visibility, sticky, expiry; search joins need id/thread).
CREATE INDEX IF NOT EXISTS idx_forum_threads_id_group_deleted
  ON bw.forum_threads (id, group_id, deleted);
CREATE INDEX IF NOT EXISTS idx_forum_posts_thread_deleted_id
  ON bw.forum_posts (thread_id, id DESC)
  WHERE deleted = 'NotDeleted';

-- Profile forum-post search filters author_id (existing idx_forum_posts_author_created)
-- and matches each word with a case-insensitive substring on post message.
CREATE INDEX IF NOT EXISTS idx_forum_posts_message_trgm
  ON bw.forum_posts USING gin (message gin_trgm_ops);

-- ----------------------------------------------------------------------------
-- 5. Inbox/message search (develop MessageSearch / message_rt replacement)
--    Existing messages.search_vector covers message only. Subjets carry the
--    subject text (indexed content included subject + message); add subject
--    vector/trigram and participant/thread access paths.
-- ----------------------------------------------------------------------------
ALTER TABLE bw.subjects
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(subject, ''))
  ) STORED;
CREATE INDEX IF NOT EXISTS idx_subjects_search_vector
  ON bw.subjects USING gin (search_vector);
CREATE INDEX IF NOT EXISTS idx_subjects_subject_trgm
  ON bw.subjects USING gin (subject gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_messages_sender_receiver_id
  ON bw.messages (sender_id, receiver_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_receiver_sender_id
  ON bw.messages (receiver_id, sender_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_subject_id_desc
  ON bw.messages (subject_id, id DESC)
  WHERE subject_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_content_trgm
  ON bw.messages USING gin (message gin_trgm_ops);

ALTER TABLE bw.conversations
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(subject_text, ''))
  ) STORED;
CREATE INDEX IF NOT EXISTS idx_conversations_search_vector
  ON bw.conversations USING gin (search_vector);
CREATE INDEX IF NOT EXISTS idx_conversations_subject_text_trgm
  ON bw.conversations USING gin (subject_text gin_trgm_ops);

-- ----------------------------------------------------------------------------
-- 5b. Admin translation/word code search (develop TranslationTool q/code;
--     main AdminWordFind EngCode/EngDesc/Sentence/lang). Legacy searches
--     words.code LIKE, words.description LIKE, translated sentence LIKE;
--     baseline only has btree idx_translation_strings_code_lang_domain.
--     Add trigram access paths for code and description; sentence trigram is
--     deliberately not added (large column; measure in V-05), query uses ILIKE.
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_translation_strings_code_trgm
  ON bw.translation_strings USING gin (code gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_translation_strings_description_trgm
  ON bw.translation_strings USING gin (description gin_trgm_ops);

-- ----------------------------------------------------------------------------
-- 6. Activities: legacy keyword search covers title/address/description plus
--    location/country name; add substring search text + active-date partial index.
--    Activity::STATUS_ACTIVE = 0 in develop entity (activities.status smallint; ETL maps legacy status to 0 active).
-- ----------------------------------------------------------------------------
ALTER TABLE bw.activities
  ADD COLUMN IF NOT EXISTS search_text text GENERATED ALWAYS AS (
    coalesce(title, '') || ' ' || coalesce(description, '') || ' ' || coalesce(address, '') || ' ' || coalesce(category, '')
  ) STORED;
CREATE INDEX IF NOT EXISTS idx_activities_search_text_trgm
  ON bw.activities USING gin (search_text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_activities_active_starts_ends
  ON bw.activities (starts, ends, id)
  WHERE status = 0;

-- ----------------------------------------------------------------------------
-- 7. Wiki search: legacy LIKE over latest scoped page pagename/content.
--    Existing wiki_pages.search_vector + pagename trgm; add content trgm and
--    scope/latest lookup. Optional for large content tables; measure size first.
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_wiki_pages_content_trgm
  ON bw.wiki_pages USING gin (content gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_wiki_pages_scope_pagename_version
  ON bw.wiki_pages (scope, pagename, version DESC);

-- ----------------------------------------------------------------------------
-- 8. Groups search: case-insensitive name substring uses existing
--    idx_groups_name_trgm; add approved+name ordering support.
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_groups_approved_name
  ON bw.groups (name)
  WHERE approved = 1;

COMMIT;
