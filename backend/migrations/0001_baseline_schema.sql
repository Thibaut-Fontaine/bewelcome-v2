-- BeWelcome — PostgreSQL 16+ baseline schema (migration 0001).
-- Target: PostgreSQL 16 or newer with PostGIS.
-- Security: no seed data, no secrets, no credentials. Extensions below require CREATE EXTENSION privilege.
-- If postgis/citext/pg_trgm/unaccent are unavailable, install them before applying this migration.

-- ============================================================================
-- 1. Extensions (require superuser / rds_superuser or managed-PG extension allowlist)
--    pgcrypto: gen_random_uuid() also core in PG13+; kept for digest() helpers in app/ops queries.
--    citext: case-insensitive username/email/short_code/name columns (fallback: text + lower() unique indexes).
--    pg_trgm: trigram GIN indexes for autocomplete/fuzzy search (members, locations, titles, names).
--    unaccent: optional query-time normalization; not used inside generated columns (not IMMUTABLE by default).
--    postgis: geography(Point,4326) for bw.locations.coordinates and GiST index; fallback: numeric lat/lon columns.
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS postgis;

-- ============================================================================
-- 2. Schemas
--    bw         : canonical, Node additions, read-model projections, junctions, ops/infra tables exposed to the app.
--    bw_archive : legacy_only_archive entities retained for migration/reference; read-only, never exposed by API.
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS bw;
CREATE SCHEMA IF NOT EXISTS bw_archive;
SET search_path = bw, public;

-- ============================================================================
-- 3. Enum types (closed value sets confirmed from legacy Doctrine types / M5 model).
--    Legacy enum fields with unverified or branch-divergent value sets use text + comments (see architecture doc).
-- ============================================================================
CREATE TYPE bw.member_status AS ENUM ('MailToConfirm', 'MailConfirmed', 'Pending', 'DuplicateSigned', 'NeedMore', 'Rejected', 'CompletedPending', 'Active', 'Activated', 'TakenOut', 'Banned', 'Sleeper', 'ChoiceInactive', 'OutOfRemind', 'Renamed', 'ActiveHidden', 'SuspendedBeta', 'AskToLeave', 'StopBoringMe', 'PassedAway', 'Buggy');
COMMENT ON TYPE bw.member_status IS 'Legacy MemberStatusType (develop Doctrine enum); 21 values. Search/visibility groupings must be ported from MemberStatusType constants (OQ-13).';
CREATE TYPE bw.accommodation_type AS ENUM ('yes', 'no');
COMMENT ON TYPE bw.accommodation_type IS 'Legacy AccommodationType.';
CREATE TYPE bw.gender_type AS ENUM ('male', 'female', 'other');
COMMENT ON TYPE bw.gender_type IS 'Legacy GenderType.';
CREATE TYPE bw.language_level AS ENUM ('mother.tongue', 'expert', 'fluent', 'intermediate', 'beginner', 'hello.only');
COMMENT ON TYPE bw.language_level IS 'Legacy LanguageLevelType.';
CREATE TYPE bw.comment_quality AS ENUM ('positive', 'neutral', 'negative');
COMMENT ON TYPE bw.comment_quality IS 'Develop CommentQualityType; main legacy values Good/Neutral/Bad map at ETL.';
CREATE TYPE bw.comment_relation AS ENUM ('was_my_guest', 'hosted_me', 'only_once', 'family', 'close_friend', 'travelled_Together', 'friends', 'chatted');
COMMENT ON TYPE bw.comment_relation IS 'Develop CommentRelationsType; main legacy variants map at ETL.';
CREATE TYPE bw.comment_admin_action AS ENUM ('NothingNeeded', 'AdminCommentMustCheck', 'AdminAbuserMustCheck', 'Checked');
COMMENT ON TYPE bw.comment_admin_action IS 'Legacy CommentAdminActionType.';
CREATE TYPE bw.group_type AS ENUM ('Public', 'NeedAcceptance', 'NeedInvitation');
COMMENT ON TYPE bw.group_type IS 'Legacy GroupType.';
CREATE TYPE bw.group_membership_status AS ENUM ('In', 'WantToBeIn', 'Kicked', 'Invited');
COMMENT ON TYPE bw.group_membership_status IS 'Legacy GroupMembershipStatusType.';
CREATE TYPE bw.forum_visibility AS ENUM ('NoRestriction', 'MembersOnly', 'GroupOnly', 'ModeratorOnly');
COMMENT ON TYPE bw.forum_visibility IS 'Legacy ForumVisibilityType; used on forum_threads.visibility and forum_posts.postvisibility.';
CREATE TYPE bw.forum_delete_status AS ENUM ('NotDeleted', 'Deleted');
COMMENT ON TYPE bw.forum_delete_status IS 'Legacy ForumDeleteStatusType; soft-delete states.';
CREATE TYPE bw.post_can_still_edit AS ENUM ('Yes', 'No');
COMMENT ON TYPE bw.post_can_still_edit IS 'Legacy PostCanStillEditType (Yes/No).';
CREATE TYPE bw.message_status AS ENUM ('Draft', 'ToCheck', 'Checked', 'ToSend', 'Sent', 'Freeze');
COMMENT ON TYPE bw.message_status IS 'Legacy MessageStatusType.';
CREATE TYPE bw.message_folder AS ENUM ('Normal', 'junk', 'Spam', 'Draft', 'requests');
COMMENT ON TYPE bw.message_folder IS 'Legacy InFolderType.';
CREATE TYPE bw.delete_request_type AS ENUM ('senderdeleted', 'receiverdeleted', 'senderpurged', 'receiverpurged');
COMMENT ON TYPE bw.delete_request_type IS 'Legacy DeleteRequestType.';
CREATE TYPE bw.leg_options AS ENUM ('Private', 'MeetLocals', 'LookingForHosts');
COMMENT ON TYPE bw.leg_options IS 'Legacy LegOptionsType.';
CREATE TYPE bw.report_status AS ENUM ('Open', 'OnDiscussion', 'Closed');
COMMENT ON TYPE bw.report_status IS 'Legacy ReportStatusType.';
CREATE TYPE bw.report_type AS ENUM ('SeeText', 'AllowMeToEdit', 'Insults');
COMMENT ON TYPE bw.report_type IS 'Legacy ReportTypeType.';
CREATE TYPE bw.oauth_client_status AS ENUM ('active', 'disabled');
COMMENT ON TYPE bw.oauth_client_status IS 'Node addition OAuth client lifecycle.';
CREATE TYPE bw.wiki_scope AS ENUM ('global', 'group');
COMMENT ON TYPE bw.wiki_scope IS 'Target wiki scope global/group (Node addition on wiki_page).';
CREATE TYPE bw.wiki_status AS ENUM ('published', 'deleted');
COMMENT ON TYPE bw.wiki_status IS 'Target wiki page soft-delete state.';
CREATE TYPE bw.stay_status AS ENUM ('planned', 'active', 'cancelled', 'past');
COMMENT ON TYPE bw.stay_status IS 'Derived stays read model status.';
CREATE TYPE bw.media_storage_driver AS ENUM ('s3', 'local');
COMMENT ON TYPE bw.media_storage_driver IS 'Node media storage backend.';
CREATE TYPE bw.media_purpose AS ENUM ('avatar', 'gallery', 'group_picture', 'newsletter', 'editor_upload', 'activity', 'message', 'other');
COMMENT ON TYPE bw.media_purpose IS 'Node media purpose categories.';
CREATE TYPE bw.media_visibility AS ENUM ('public', 'members', 'private');
COMMENT ON TYPE bw.media_visibility IS 'Node media access visibility.';
CREATE TYPE bw.media_scan_status AS ENUM ('pending', 'clean', 'infected', 'failed', 'skipped');
COMMENT ON TYPE bw.media_scan_status IS 'Node malware-scan lifecycle; public serve only after clean.';
CREATE TYPE bw.email_outbox_status AS ENUM ('queued', 'sending', 'sent', 'failed', 'dead');
COMMENT ON TYPE bw.email_outbox_status IS 'Node transactional email outbox lifecycle.';
CREATE TYPE bw.background_job_status AS ENUM ('queued', 'running', 'succeeded', 'failed', 'dead', 'cancelled');
COMMENT ON TYPE bw.background_job_status IS 'Node durable job/outbox fallback lifecycle.';
CREATE TYPE bw.action_token_purpose AS ENUM ('email_confirm', 'email_change', 'password_reset', 'invitation_reply', 'request_reply', 'friendship_reply', 'unsubscribe', 'notifications_off', 'personal_data_export', 'other');
COMMENT ON TYPE bw.action_token_purpose IS 'Node signed single-use action-token purposes (MailLinkSigner replacement).';

-- ============================================================================
-- 4. Tables (all tables first without FKs; FKs added in section 6 to avoid ordering problems).
-- ============================================================================
-- E-001 member [canonical] bw.members
CREATE TABLE bw.members (
  id integer NOT NULL,
  username citext NOT NULL UNIQUE CHECK (char_length(username::text) > 0),
  email citext NOT NULL UNIQUE CHECK (char_length(email::text) > 0),
  new_email citext,
  locale text,
  last_active timestamptz,
  password text NOT NULL,
  status bw.member_status NOT NULL,
  reminders_with_out_login integer,
  name text,
  short_name text,
  hide_attribute integer,
  show_name boolean,
  show_age boolean,
  show_gender boolean,
  firstname text,
  secondname text,
  lastname text,
  profile_language text,
  accommodation bw.accommodation_type,
  additional_accommodation_info text,
  i_live_with text,
  standard_offers text,
  max_guests integer CHECK (max_guests >= 0),
  max_length_of_stay text,
  organizations text,
  restrictions text,
  house_rules text,
  created timestamptz NOT NULL DEFAULT now(),
  updated timestamptz NOT NULL DEFAULT now(),
  about_me text,
  occupation text,
  gender bw.gender_type,
  birthdate date,
  birthyear integer CHECK (birthyear IS NULL OR birthyear >= 0),
  birthmonth integer CHECK (birthmonth IS NULL OR birthmonth BETWEEN 1 AND 12),
  birthday integer CHECK (birthday IS NULL OR birthday BETWEEN 1 AND 31),
  past_trips text,
  planned_trips text,
  hobbies text,
  books text,
  music text,
  movies text,
  please_bring text,
  where_you_sleep text,
  offer_guests text,
  offer_hosts text,
  getting_there text,
  last_switch_to_active timestamptz,
  be_welcomed boolean DEFAULT false,
  registration_key text,
  hosting_interest integer,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(username::text,'') || ' ' || coalesce(name,'') || ' ' || coalesce(about_me,'') || ' ' || coalesce(occupation,''))) STORED,
  PRIMARY KEY (id)
);
ALTER TABLE bw.members ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.members IS 'E-001: Canonical member aggregate; develop Entity\Member preferred with main legacy columns mapped during migration. Status lifecycle (MailToConfirm/MailConfirmed/Pending/DuplicateSigned/NeedMore/Rejected/CompletedPending/Active/Activated/TakenOut/Banned/Sleeper/ChoiceInactive/OutOfRemind/Renamed/ActiveHidden/SuspendedBeta/AskToLeave/StopBoringMe/PassedAway/Buggy from MemberStatusType) and retention tables require lifecycle policy (data-model.md). Password hash write-only, upgraded on login. Also carries OpenAPI/M6 account/profile fields beyond M5 E-001: show_name/show_age/show_gender, firstname/secondname/lastname, birthyear/birthmonth/birthday; main-only phone/website/chat columns remain out of scope pending OQ-13. [canonical]';
COMMENT ON COLUMN bw.members.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.members.show_name IS 'Display flag from OpenAPI AccountUpdateRequest/MemberAccount/MemberProfile and FRM-DEVELOP-080; map from legacy hide_attribute at ETL where possible (OQ-13)';
COMMENT ON COLUMN bw.members.show_age IS 'Display flag from OpenAPI AccountUpdateRequest/MemberAccount/MemberProfile and FRM-DEVELOP-080; map from legacy hide_attribute at ETL where possible (OQ-13)';
COMMENT ON COLUMN bw.members.show_gender IS 'Display flag from OpenAPI AccountUpdateRequest/MemberAccount/MemberProfile and FRM-DEVELOP-080; map from legacy hide_attribute at ETL where possible (OQ-13)';
COMMENT ON COLUMN bw.members.firstname IS 'Legacy-only given name from FRM-MAIN-066 geo-form-js / OpenAPI MemberProfileUpdateRequest; not in M5 E-001 canonical fields (OQ-13 mapping)';
COMMENT ON COLUMN bw.members.secondname IS 'Legacy-only middle name from FRM-MAIN-066 geo-form-js / OpenAPI MemberProfileUpdateRequest; not in M5 E-001 canonical fields (OQ-13 mapping)';
COMMENT ON COLUMN bw.members.lastname IS 'Legacy-only family name from FRM-MAIN-066 geo-form-js / OpenAPI MemberProfileUpdateRequest; not in M5 E-001 canonical fields (OQ-13 mapping)';
COMMENT ON COLUMN bw.members.birthyear IS 'Legacy-only birth year from FRM-MAIN-066 geo-form-js / OpenAPI MemberProfileUpdateRequest; verify against legacy birthdate (OQ-13)';
COMMENT ON COLUMN bw.members.birthmonth IS 'Legacy-only birth month (1-12) from FRM-MAIN-066 geo-form-js / OpenAPI MemberProfileUpdateRequest (OQ-13)';
COMMENT ON COLUMN bw.members.birthday IS 'Legacy-only birth day (1-31) from FRM-MAIN-066 geo-form-js / OpenAPI MemberProfileUpdateRequest (OQ-13)';
COMMENT ON COLUMN bw.members.profile_language IS 'Profile language code; cross-check with bw.languages.short_code (OQ-13)';
COMMENT ON COLUMN bw.members.additional_accommodation_info IS 'Legacy enum-typed string; value set unverified (OQ-13)';
COMMENT ON COLUMN bw.members.standard_offers IS 'Legacy standard_offers enum; value set unverified (OQ-13)';
COMMENT ON COLUMN bw.members.restrictions IS 'Legacy host_restrictions; multi-value serialization needs verification (OQ-13)';

-- E-002 member_profile_translation [canonical] bw.member_profile_translations
CREATE TABLE bw.member_profile_translations (
  id integer NOT NULL,
  member_id integer NOT NULL,
  language_id integer NOT NULL,
  profile_text text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.member_profile_translations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.member_profile_translations IS 'E-002: Per-language profile text/translation (legacy member_translation; main memberstrads). Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.member_profile_translations.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.member_profile_translations.member_id IS 'FK to member (target member_id)';
COMMENT ON COLUMN bw.member_profile_translations.language_id IS 'FK to language';
COMMENT ON COLUMN bw.member_profile_translations.profile_text IS 'Translated profile/about text; under-modeled in mapper — verify legacy columns OQ-13';

-- E-003 member_address [canonical] bw.member_addresses
CREATE TABLE bw.member_addresses (
  id integer NOT NULL,
  member_id integer NOT NULL,
  house_number text,
  street_name text,
  zip text,
  is_wheel_chair_accessible boolean,
  location_id integer,
  country_code text,
  region_code text,
  latitude numeric(9,6) CHECK (latitude BETWEEN -90 AND 90),
  longitude numeric(9,6) CHECK (longitude BETWEEN -180 AND 180),
  active boolean DEFAULT true,
  PRIMARY KEY (id)
);
ALTER TABLE bw.member_addresses ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.member_addresses IS 'E-003: Address and translations; spatial coordinates/latitude/longitude legacy fields preserved or derived from location. [canonical]';
COMMENT ON COLUMN bw.member_addresses.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-004 member_language_level [canonical] bw.member_language_levels
CREATE TABLE bw.member_language_levels (
  id integer NOT NULL,
  member_id integer NOT NULL,
  language_id integer NOT NULL,
  level bw.language_level,
  PRIMARY KEY (id)
);
ALTER TABLE bw.member_language_levels ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.member_language_levels IS 'E-004: Language proficiency level enum (mother.tongue/expert/fluent/intermediate/beginner/hello.only from legacy LanguageLevelType). Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.member_language_levels.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-005 member_preference [canonical] bw.member_preferences
CREATE TABLE bw.member_preferences (
  id integer NOT NULL,
  member_id integer NOT NULL,
  preference_id integer NOT NULL,
  value text,
  updated timestamptz DEFAULT now(),
  created timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.member_preferences ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.member_preferences IS 'E-005: Per-member preference value; joins Preference catalog. 25+ legacy codenames in fixtures/preferences.yml; values stored as text and validated per codename. [canonical]';
COMMENT ON COLUMN bw.member_preferences.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-006 preference_catalog [canonical] bw.preference_catalog
CREATE TABLE bw.preference_catalog (
  id integer NOT NULL,
  position integer,
  codename citext NOT NULL UNIQUE,
  codedescription text,
  description text,
  created timestamptz DEFAULT now(),
  default_value text,
  possible_values text,
  status text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.preference_catalog ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.preference_catalog IS 'E-006: Preference definitions (codename, defaults, possible values, description). [canonical]';
COMMENT ON COLUMN bw.preference_catalog.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-007 member_photo [canonical] bw.member_photos
CREATE TABLE bw.member_photos (
  id integer NOT NULL,
  filepath text,
  member_id integer NOT NULL,
  created timestamptz DEFAULT now(),
  media_file_id integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw.member_photos ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.member_photos IS 'E-007: Legacy avatar/photo path; Node stores media_file + variants and exposes owner/size URLs. [canonical]';
COMMENT ON COLUMN bw.member_photos.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.member_photos.media_file_id IS 'Node media_file backing the avatar (relation media_file_id)';

-- E-008 auth_session [node_addition] bw.auth_sessions
CREATE TABLE bw.auth_sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  member_id integer NOT NULL,
  token_hash text NOT NULL UNIQUE,
  csrf_token_hash text,
  ip_hash text,
  user_agent text CHECK (char_length(user_agent) <= 512),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  metadata jsonb,
  PRIMARY KEY (id)
);
COMMENT ON TABLE bw.auth_sessions IS 'E-008: Server-side sessions for web cookie auth (legacy PdoSessionHandler 7-day sessions; main legacy table MembersSessions). [node_addition]';

-- E-009 remember_me_token [node_addition] bw.remember_me_tokens
CREATE TABLE bw.remember_me_tokens (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  member_id integer NOT NULL,
  selector text NOT NULL UNIQUE,
  validator_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  device_info text,
  PRIMARY KEY (id)
);
COMMENT ON TABLE bw.remember_me_tokens IS 'E-009: Legacy Symfony remember_me lifetime 1 year with Doctrine token provider; Node rotates selector/validator on use and revokes on logout/password/status change. [node_addition]';

-- E-010 auth_refresh_token [node_addition] bw.auth_refresh_tokens
CREATE TABLE bw.auth_refresh_tokens (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  member_id integer NOT NULL,
  client_id text,
  token_hash text NOT NULL UNIQUE,
  family_id uuid NOT NULL,
  scopes jsonb DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_by_id uuid,
  last_used_at timestamptz,
  device_info jsonb,
  PRIMARY KEY (id)
);
COMMENT ON TABLE bw.auth_refresh_tokens IS 'E-010: Rotating opaque refresh tokens for mobile/OAuth2; legacy main RefreshToken table (ENT-MAIN-117) to reconcile during migration; access tokens are stateless short-lived JWTs not persisted. [node_addition]';
COMMENT ON COLUMN bw.auth_refresh_tokens.scopes IS 'JSON array of granted scopes';

-- E-011 oauth_client [node_addition] bw.oauth_clients
CREATE TABLE bw.oauth_clients (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  client_id text NOT NULL UNIQUE,
  name text NOT NULL,
  secret_hash text,
  redirect_uris jsonb NOT NULL DEFAULT '[]',
  grant_types jsonb NOT NULL DEFAULT '["authorization_code","refresh_token"]',
  scopes jsonb NOT NULL DEFAULT '["openid","profile"]',
  is_first_party boolean NOT NULL DEFAULT false,
  status bw.oauth_client_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
COMMENT ON TABLE bw.oauth_clients IS 'E-011: OAuth2 client registry for mobile/third-party clients; no legacy entity mapped. [node_addition]';

-- E-012 password_reset [canonical] bw.password_resets
CREATE TABLE bw.password_resets (
  id integer NOT NULL,
  member_id integer NOT NULL,
  generated timestamptz DEFAULT now(),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz,
  used_at timestamptz,
  PRIMARY KEY (id)
);
ALTER TABLE bw.password_resets ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.password_resets IS 'E-012: Legacy passwordreset token/generated; Node stores hashed single-use token + expiry; rate-limited 1/hour/member legacy. [canonical]';
COMMENT ON COLUMN bw.password_resets.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.password_resets.token_hash IS 'Store only a hash of the single-use reset token (legacy token column migrated hashed); never plaintext';
COMMENT ON COLUMN bw.password_resets.expires_at IS 'Node single-use token expiry';
COMMENT ON COLUMN bw.password_resets.used_at IS 'Node single-use consumption time';

-- E-013 login_message [canonical] bw.login_messages
CREATE TABLE bw.login_messages (
  id integer NOT NULL,
  message text,
  created timestamptz DEFAULT now(),
  expires timestamptz,
  PRIMARY KEY (id)
);
ALTER TABLE bw.login_messages ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.login_messages IS 'E-013: Admin-authored login announcements with expiry. [canonical]';
COMMENT ON COLUMN bw.login_messages.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-014 login_message_ack [canonical] bw.login_message_acks
CREATE TABLE bw.login_message_acks (
  id integer NOT NULL,
  acknowledged boolean DEFAULT true,
  message_id integer NOT NULL,
  member_id integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.login_message_acks ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.login_message_acks IS 'E-014: Acknowledgement per member/message. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.login_message_acks.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-015 right [canonical] bw.rights
CREATE TABLE bw.rights (
  id integer NOT NULL,
  created timestamptz DEFAULT now(),
  name citext NOT NULL UNIQUE,
  description text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.rights ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.rights IS 'E-015: Volunteer right catalog (fixtures/rights.yml 21 examples: Admin, Words, Group, Rights, Checker, Logs, Comments, Faq, Flags, MassMail, Treasurer, ForumModerator, SafetyTeam, Poll, wiki, Profile, CommunityNews, NewMembersBeWelcome, ManageSubscriptions, Accepter, SqlForVolunteers). [canonical]';
COMMENT ON COLUMN bw.rights.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-016 right_volunteer [canonical] bw.right_volunteers
CREATE TABLE bw.right_volunteers (
  id integer NOT NULL,
  member_id integer NOT NULL,
  right_id integer NOT NULL,
  level smallint CHECK (level BETWEEN 1 AND 10),
  scope text,
  comment text,
  updated timestamptz DEFAULT now(),
  created timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.right_volunteers ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.right_volunteers IS 'E-016: Right grant with level (1-10) and scope text; drives ROLE_ADMIN_<RIGHT> and ROLE_ADMIN in legacy. [canonical]';
COMMENT ON COLUMN bw.right_volunteers.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.right_volunteers.scope IS 'Parsed per right (languages/group/log types/countries/scopes; fixtures/rights.yml)';

-- E-017 privilege [canonical] bw.privileges
CREATE TABLE bw.privileges (
  id integer NOT NULL,
  controller text,
  method text,
  type text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.privileges ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.privileges IS 'E-017: Legacy controller/method privilege definitions (admin/tools privilege system; requires verification OQ-13). [canonical]';
COMMENT ON COLUMN bw.privileges.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-018 role [canonical] bw.roles
CREATE TABLE bw.roles (
  id integer NOT NULL,
  name citext NOT NULL UNIQUE,
  description text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.roles ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.roles IS 'E-018: Legacy admin roles (fixtures: SysAdmin, GroupOwner, GroupsAdmin). [canonical]';
COMMENT ON COLUMN bw.roles.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-019 privilege_scope [canonical] bw.privilege_scopes
CREATE TABLE bw.privilege_scopes (
  id integer NOT NULL,
  updated timestamptz DEFAULT now(),
  member_id integer,
  role_id integer,
  privilege_id integer,
  type text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.privilege_scopes ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.privilege_scopes IS 'E-019: Assignment of privilege to member/role with scope/type. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.privilege_scopes.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-020 role_privilege [legacy_only_archive] bw_archive.role_privileges
CREATE TABLE bw_archive.role_privileges (
  id integer NOT NULL,
  updated timestamptz DEFAULT now(),
  idrole integer,
  idprivilege integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.role_privileges ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.role_privileges IS 'E-020: Main-only role-to-privilege join table; inspect and fold into role/privilege policy if legacy admin tools remain. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.role_privileges.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-021 audit_log [canonical] bw.audit_logs
CREATE TABLE bw.audit_logs (
  id integer NOT NULL,
  member_id integer,
  type text,
  log_message text,
  created timestamptz DEFAULT now(),
  action text,
  target_type text,
  target_id text,
  old_values jsonb,
  new_values jsonb,
  ip_hash text,
  request_id text,
  job_id text,
  metadata jsonb,
  PRIMARY KEY (id)
);
ALTER TABLE bw.audit_logs ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.audit_logs IS 'E-021: Legacy logs table (develop log, main logs plus read-only Logs entity); Node adds append-only audit_log semantics and redaction; admin log views scoped by ROLE_ADMIN_LOGS/Log types. [canonical]';
COMMENT ON COLUMN bw.audit_logs.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.audit_logs.type IS 'Legacy log type (string enum unverified); Node also writes action column';
COMMENT ON COLUMN bw.audit_logs.action IS 'Node audit action code';
COMMENT ON COLUMN bw.audit_logs.target_type IS 'Node audit target entity type';
COMMENT ON COLUMN bw.audit_logs.target_id IS 'Node audit target id serialized as text';
COMMENT ON COLUMN bw.audit_logs.old_values IS 'Redacted old-value summary';
COMMENT ON COLUMN bw.audit_logs.new_values IS 'Redacted new-value summary';
COMMENT ON COLUMN bw.audit_logs.ip_hash IS 'Privacy-preserving IP hash';
COMMENT ON COLUMN bw.audit_logs.request_id IS 'Request correlation id';
COMMENT ON COLUMN bw.audit_logs.job_id IS 'Background job correlation id';
COMMENT ON COLUMN bw.audit_logs.metadata IS 'Additional redacted context';

-- E-022 system_parameter [canonical] bw.system_parameters
CREATE TABLE bw.system_parameters (
  id integer NOT NULL,
  updated timestamptz DEFAULT now(),
  isrealproductiondatabase text,
  recordonline integer,
  toggledonatebar integer,
  neededperyear integer,
  campaignstartdate date,
  mailtonotifywhen_membersignup text,
  featureforumclosed text,
  featureajaxchatclosed text,
  featuresignupclose text,
  featuresearchpageisclosed text,
  featurequicksearchisclosed text,
  ajaxchatspecialallowedlist text,
  ajaxchatdebulevel text,
  reloadrightsandflags text,
  logs_id_midnight integer,
  previous_logs_id_midnight integer,
  memcache text,
  daylightoffset integer,
  nbcommentsinlastcomments integer,
  idcommentofthemoment integer,
  mailbotmode text,
  togglestatsforwordsusage text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.system_parameters ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.system_parameters IS 'E-022: Legacy singleton params row (feature toggles, donation campaign, mailbot mode, new-member limits, etc.) and hcvol_config; migrate only active settings into typed config/feature flags (OQ-12/OQ-24). [canonical]';
COMMENT ON COLUMN bw.system_parameters.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-023 comment [canonical] bw.comments
CREATE TABLE bw.comments (
  id integer NOT NULL,
  relations bw.comment_relation,
  quality bw.comment_quality,
  comment text,
  updated timestamptz DEFAULT now(),
  created timestamptz DEFAULT now(),
  admin_action bw.comment_admin_action,
  show_to_other_members boolean,
  editing_allowed boolean,
  to_member_id integer NOT NULL,
  from_member_id integer NOT NULL,
  PRIMARY KEY (id)
);
ALTER TABLE bw.comments ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.comments IS 'E-023: Member-to-member comments with quality/relations/adminAction enums; main legacy Comments table has textfree/textwhere; develop Comment uses comment text. Admin moderation/abuse flags mapped in permissions. [canonical]';
COMMENT ON COLUMN bw.comments.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-024 comment_report [canonical] bw.comment_reports
CREATE TABLE bw.comment_reports (
  id integer NOT NULL,
  created timestamptz DEFAULT now(),
  comment_id integer NOT NULL,
  PRIMARY KEY (id)
);
ALTER TABLE bw.comment_reports ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.comment_reports IS 'E-024: Report stub entity in develop (id, created only); full report relations/fields need verification (OQ-13). [canonical]';
COMMENT ON COLUMN bw.comment_reports.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.comment_reports.comment_id IS 'Node addition relation comment_id (OQ-13 legacy schema unverified)';

-- E-025 profile_note [canonical] bw.profile_notes
CREATE TABLE bw.profile_notes (
  id integer NOT NULL,
  owner_member_id integer NOT NULL,
  member_id integer NOT NULL,
  created timestamptz DEFAULT now(),
  updated timestamptz DEFAULT now(),
  category text,
  comment text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.profile_notes ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.profile_notes IS 'E-025: Member notes (legacy mycontacts); privacy: owner-only notes about another member. [canonical]';
COMMENT ON COLUMN bw.profile_notes.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.profile_notes.category IS 'Legacy category string/id; profile_note_categories is under-modeled (OQ-13)';

-- E-026 profile_note_category [canonical] bw.profile_note_categories
CREATE TABLE bw.profile_note_categories (
  id integer NOT NULL,
  name text NOT NULL,
  sort_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.profile_note_categories ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.profile_note_categories IS 'E-026: Legacy category table is under-modeled (id only) — inspect legacy schema/data (OQ-13). [canonical]';
COMMENT ON COLUMN bw.profile_note_categories.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.profile_note_categories.name IS 'Under-modeled legacy note_category; name inferred for API — verify OQ-13';
COMMENT ON COLUMN bw.profile_note_categories.sort_order IS 'Display order';

-- E-027 profile_visit [canonical] bw.profile_visits
CREATE TABLE bw.profile_visits (
  id integer NOT NULL,
  created timestamptz DEFAULT now(),
  updated timestamptz DEFAULT now(),
  member_id integer,
  visitor_member_id integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw.profile_visits ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.profile_visits IS 'E-027: ProfileVisit entity under-modeled in mapper (created/updated only); main Recentvisits has idmember/idvisitor/created; reconcile real columns from DB migration. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.profile_visits.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.profile_visits.member_id IS 'Visited profile member (legacy Recentvisits.idmember — inferred; OQ-13)';
COMMENT ON COLUMN bw.profile_visits.visitor_member_id IS 'Visiting member (legacy Recentvisits.idvisitor — inferred; OQ-13)';

-- E-028 friendship [canonical] bw.friendships
CREATE TABLE bw.friendships (
  id integer NOT NULL,
  created timestamptz DEFAULT now(),
  updated timestamptz DEFAULT now(),
  left_id integer,
  right_id integer,
  requester_id integer,
  confirmed timestamptz,
  PRIMARY KEY (id)
);
ALTER TABLE bw.friendships ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.friendships IS 'E-028: Develop friendship model with requester/confirmed/left; email+push notification mapped (NTF-DEVELOP-057/058). Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.friendships.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-029 member_relation [legacy_only_archive] bw_archive.member_relations
CREATE TABLE bw_archive.member_relations (
  id integer NOT NULL,
  comment integer,
  created timestamptz DEFAULT now(),
  updated timestamptz DEFAULT now(),
  owner_id integer,
  receiver_id integer,
  confirmed text,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.member_relations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.member_relations IS 'E-029: Main-only specialrelations table with comment/confirmed; reconcile with develop Friendship model (unmerged concept pairing PC-MEMBER-005/035 etc.). [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.member_relations.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-030 message [canonical] bw.messages
CREATE TABLE bw.messages (
  id integer NOT NULL,
  created timestamptz DEFAULT now(),
  delete_request bw.delete_request_type,
  parent_id integer,
  initiator_id integer,
  receiver_id integer,
  sender_id integer,
  spam_info text,
  status bw.message_status,
  message text,
  folder bw.message_folder,
  first_read timestamptz,
  checker_comment text,
  subject_id integer,
  request_id integer,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(message,''))) STORED,
  PRIMARY KEY (id)
);
ALTER TABLE bw.messages ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.messages IS 'E-030: Legacy message table with folders (Normal/junk/Spam/Draft/requests), status enum (Draft/ToCheck/Checked/ToSend/Sent/Freeze), deleteRequest, spamInfo, checkerComment. Conversations threaded via parent/subject/request (see conversation read model). [canonical]';
COMMENT ON COLUMN bw.messages.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.messages.spam_info IS 'Legacy SpamInfoType enum; value set unverified (OQ-13)';

-- E-031 conversation [read_model] bw.conversations
CREATE TABLE bw.conversations (
  id text NOT NULL,
  participant_member_ids jsonb NOT NULL,
  subject_id integer,
  subject_text text,
  hosting_request_id integer,
  root_message_id integer,
  folder bw.message_folder,
  unread_count integer NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_message_at timestamptz,
  message_count integer NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
COMMENT ON TABLE bw.conversations IS 'E-031: Node/API projection required by conversation endpoints (legacy conversation pages group Message threads via Subject/HostingRequest/parent; verify ConversationModel/ConversationsModel grouping — OQ-13). Columns follow M5 E-031 (created_at only; no updated_at column). [read_model]';
COMMENT ON COLUMN bw.conversations.id IS 'Opaque stable key (read model / legacy string id); API serializes as string';

-- E-032 subject [canonical] bw.subjects
CREATE TABLE bw.subjects (
  id integer NOT NULL,
  subject text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.subjects ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.subjects IS 'E-032: Message subject catalog. [canonical]';
COMMENT ON COLUMN bw.subjects.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-033 hosting_request [canonical] bw.hosting_requests
CREATE TABLE bw.hosting_requests (
  id integer NOT NULL,
  arrival timestamptz,
  departure timestamptz,
  flexible boolean,
  number_of_travellers integer,
  status text,
  invite_for_leg_id integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw.hosting_requests ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.hosting_requests IS 'E-033: Hosting request/invitation (table request); arrival/departure/flexible/numberOfTravellers/status; linked via Message.request and Leg invitations. Guest/host ownership via message thread. [canonical]';
COMMENT ON COLUMN bw.hosting_requests.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.hosting_requests.status IS 'Legacy status value (mapper integer/enum; value set unverified OQ-13) stored as text per unverified-enum policy';

-- E-034 notification [canonical] bw.notifications
CREATE TABLE bw.notifications (
  id integer NOT NULL,
  member_id integer NOT NULL,
  rel_member_id integer,
  type text,
  link text,
  wordcode text,
  checked boolean DEFAULT false,
  sendmail boolean DEFAULT false,
  created timestamptz DEFAULT now(),
  translationparams text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.notifications ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.notifications IS 'E-034: In-app notification inbox (legacy main notes table fields: member/relMember/type/link/wordcode/checked/sendmail/translationparams; develop has notification controllers/widgets but no Notification entity). [canonical]';
COMMENT ON COLUMN bw.notifications.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-035 browser_push_subscription [canonical] bw.browser_push_subscriptions
CREATE TABLE bw.browser_push_subscriptions (
  id integer NOT NULL,
  member_id integer NOT NULL,
  endpoint_hash text UNIQUE,
  endpoint text CHECK (endpoint IS NULL OR endpoint ~ '^https://'),
  public_key text,
  auth_token text,
  content_encoding text CHECK (content_encoding IN ('aes128gcm','aesgcm')),
  user_agent text,
  last_seen timestamptz DEFAULT now(),
  last_error text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.browser_push_subscriptions ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.browser_push_subscriptions IS 'E-035: Web Push subscription per browser; endpoint validated HTTPS public host (SSRF protection), publicKey/authToken sensitive; never log. Canonical API paths: POST /api/v1/push/subscriptions and DELETE /api/v1/push/subscriptions/{id} (Web Push VAPID for browsers only; native mobile push device API is proposed-open OQ-18/RN-OQ-05 and not in this contract). [canonical]';
COMMENT ON COLUMN bw.browser_push_subscriptions.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.browser_push_subscriptions.public_key IS 'Sensitive Web Push key material; never log/return in list endpoints';
COMMENT ON COLUMN bw.browser_push_subscriptions.auth_token IS 'Sensitive Web Push auth secret; never log/return in list endpoints';

-- E-036 browser_push_notification [canonical] bw.browser_push_notifications
CREATE TABLE bw.browser_push_notifications (
  id integer NOT NULL,
  receiver_id integer NOT NULL,
  status text,
  type text,
  sender_username text,
  url text CHECK (url IS NULL OR url ~ '^https?://'),
  last_error text,
  attempts integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw.browser_push_notifications ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.browser_push_notifications IS 'E-036: Queued browser push notification with status/type/senderUsername/url/lastError/attempts. [canonical]';
COMMENT ON COLUMN bw.browser_push_notifications.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-037 browser_push_delivery [canonical] bw.browser_push_notification_deliveries
CREATE TABLE bw.browser_push_notification_deliveries (
  id integer NOT NULL,
  notification_id integer NOT NULL,
  subscription_id integer,
  status text,
  attempts integer,
  last_error text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.browser_push_notification_deliveries ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.browser_push_notification_deliveries IS 'E-037: Per-subscription delivery record with attempts/status/error. [canonical]';
COMMENT ON COLUMN bw.browser_push_notification_deliveries.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-038 newsletter [canonical] bw.newsletters
CREATE TABLE bw.newsletters (
  id integer NOT NULL,
  created_by_member_id integer,
  name text,
  subject text,
  body text,
  description text,
  stage text,
  created timestamptz DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  status text,
  type text,
  email_from text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.newsletters ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.newsletters IS 'E-038: Newsletter/broadcast (table broadcast). Newsletter.createdBy references Member despite mapper string type; verify relation. Extended with OpenAPI Massmail/FRM-MAIN-013/FRM-DEVELOP-090 content and state columns (subject/body/description/stage/updated_at); API created_at maps to legacy created. [canonical]';
COMMENT ON COLUMN bw.newsletters.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.newsletters.subject IS 'Massmail subject (OpenAPI Massmail/MassmailRequest, FRM-MAIN-013, FRM-DEVELOP-090); legacy broadcast column verify OQ-13';
COMMENT ON COLUMN bw.newsletters.body IS 'Massmail body content (OpenAPI Massmail/MassmailRequest, FRM-MAIN-013, FRM-DEVELOP-090); campaign HTML/text, sanitize app-side';
COMMENT ON COLUMN bw.newsletters.description IS 'Massmail description (OpenAPI Massmail/MassmailRequest, FRM-MAIN-013, FRM-DEVELOP-090); legacy broadcast column verify OQ-13';
COMMENT ON COLUMN bw.newsletters.stage IS 'Massmail lifecycle stage (OpenAPI Massmail.stage); value set unverified (OQ-13), keep text';
COMMENT ON COLUMN bw.newsletters.updated_at IS 'Last update timestamp (OpenAPI Massmail.updated_at); maintained by trigger unless ETL preserves legacy timestamps via bw.preserve_timestamps';

-- E-039 newsletter_recipient [canonical] bw.newsletter_recipients
CREATE TABLE bw.newsletter_recipients (
  id integer NOT NULL,
  newsletter_id integer,
  receiver_id integer,
  enqueued_by_id integer,
  status text,
  updated timestamptz DEFAULT now(),
  unsubscribe_key text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.newsletter_recipients ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.newsletter_recipients IS 'E-039: Recipient queue/status/unsubscribe key; BroadcastMessage legacy alias fields include enqueuedBy/status/updated/unsubscribeKey. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.newsletter_recipients.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.newsletter_recipients.newsletter_id IS 'FK newsletter; kept nullable because M5 E-039 is under-modeled — verify legacy orphan rows and whether NOT NULL can be enforced after ETL quarantine (OQ-13)';

-- E-040 newsletter_statistics [canonical] bw.newsletter_statistics
CREATE TABLE bw.newsletter_statistics (
  id integer NOT NULL,
  newsletter_id integer NOT NULL UNIQUE,
  enqueued integer DEFAULT 0 CHECK (enqueued >= 0),
  triggered integer DEFAULT 0 CHECK (triggered >= 0),
  sent integer DEFAULT 0 CHECK (sent >= 0),
  failed integer DEFAULT 0 CHECK (failed >= 0),
  updated timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.newsletter_statistics ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.newsletter_statistics IS 'E-040: Counters enqueued/triggered/sent/failed per newsletter. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.newsletter_statistics.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-041 member_activity_notification_sent [canonical] bw.member_activity_notifications_sent
CREATE TABLE bw.member_activity_notifications_sent (
  id integer NOT NULL,
  member_id integer NOT NULL,
  activity_id integer NOT NULL,
  created timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.member_activity_notifications_sent ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.member_activity_notifications_sent IS 'E-041: Idempotency marker preventing duplicate activity notifications per member/activity. [canonical]';
COMMENT ON COLUMN bw.member_activity_notifications_sent.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-042 member_leg_notification_sent [canonical] bw.member_leg_notifications_sent
CREATE TABLE bw.member_leg_notifications_sent (
  id integer NOT NULL,
  member_id integer NOT NULL,
  leg_id integer NOT NULL,
  created timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.member_leg_notifications_sent ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.member_leg_notifications_sent IS 'E-042: Idempotency marker for trip/leg host notifications. [canonical]';
COMMENT ON COLUMN bw.member_leg_notifications_sent.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-043 member_leg_hidden [canonical] bw.member_leg_hidden
CREATE TABLE bw.member_leg_hidden (
  id integer NOT NULL,
  member_id integer NOT NULL,
  leg_id integer NOT NULL,
  created timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.member_leg_hidden ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.member_leg_hidden IS 'E-043: Per-member hidden leg rows (trip leg panel/lists). [canonical]';
COMMENT ON COLUMN bw.member_leg_hidden.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-044 group [canonical] bw.groups
CREATE TABLE bw.groups (
  id integer NOT NULL,
  name text NOT NULL,
  type bw.group_type,
  created timestamptz DEFAULT now(),
  picture text,
  members_only boolean DEFAULT false,
  visible_posts boolean NOT NULL DEFAULT true,
  approved smallint DEFAULT 0 CHECK (approved >= 0),
  location_id integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(name,''))) STORED,
  PRIMARY KEY (id)
);
ALTER TABLE bw.groups ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.groups IS 'E-044: Group aggregate (table `group`; main legacy groups). Approved flag, membersOnly, type enum Public/NeedAcceptance/NeedInvitation; picture media; translations. Extended with OpenAPI Group/GroupUpdateRequest and FRM-DEVELOP-112 visible_posts/updated_at; API created_at maps to legacy created. BeWelcome/agora special-cased. [canonical]';
COMMENT ON COLUMN bw.groups.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.groups.picture IS 'Legacy picture path; Node media_file migration pending';
COMMENT ON COLUMN bw.groups.visible_posts IS 'Group setting visiblePosts from OpenAPI Group/GroupUpdateRequest and FRM-DEVELOP-112; default true assumption pending legacy semantics verification (OQ-13)';
COMMENT ON COLUMN bw.groups.updated_at IS 'Last update timestamp (OpenAPI Group.updated_at); maintained by trigger unless ETL preserves legacy timestamps via bw.preserve_timestamps';

-- E-045 group_translation [canonical] bw.group_translations
CREATE TABLE bw.group_translations (
  id integer NOT NULL,
  translator_id integer,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  group_id integer NOT NULL,
  language_id integer NOT NULL,
  name text,
  description text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.group_translations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.group_translations IS 'E-045: Per-language group description translation with translator/timestamps. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.group_translations.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.group_translations.group_id IS 'FK group';
COMMENT ON COLUMN bw.group_translations.language_id IS 'FK language';
COMMENT ON COLUMN bw.group_translations.name IS 'Translated group name (under-modeled legacy content column — verify OQ-13)';
COMMENT ON COLUMN bw.group_translations.description IS 'Translated group description (under-modeled — verify OQ-13)';

-- E-046 group_category [canonical] bw.group_categories
CREATE TABLE bw.group_categories (
  id integer NOT NULL,
  created timestamptz DEFAULT now(),
  icon text,
  keywords jsonb,
  PRIMARY KEY (id)
);
ALTER TABLE bw.group_categories ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.group_categories IS 'E-046: Group categories with icon/keywords/translations; admin category management pages develop-only. [canonical]';
COMMENT ON COLUMN bw.group_categories.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.group_categories.keywords IS 'JSON array of keywords (legacy json)';

-- E-047 group_category_translation [canonical] bw.group_category_translations
CREATE TABLE bw.group_category_translations (
  id integer NOT NULL,
  group_category_id integer NOT NULL,
  language_id integer NOT NULL,
  name text,
  description text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.group_category_translations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.group_category_translations IS 'E-047: Category translation row. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.group_category_translations.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.group_category_translations.group_category_id IS 'FK group_category';
COMMENT ON COLUMN bw.group_category_translations.language_id IS 'FK language';
COMMENT ON COLUMN bw.group_category_translations.name IS 'Translated category name';
COMMENT ON COLUMN bw.group_category_translations.description IS 'Translated category description';

-- E-048 group_membership [canonical] bw.group_memberships
CREATE TABLE bw.group_memberships (
  id integer NOT NULL,
  member_id integer NOT NULL,
  group_id integer NOT NULL,
  status bw.group_membership_status,
  role text NOT NULL DEFAULT 'member',
  comment text,
  notifications_enabled boolean DEFAULT true,
  shown_on_profile boolean DEFAULT true,
  welcome_notice_sent boolean DEFAULT false,
  created timestamptz DEFAULT now(),
  updated timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.group_memberships ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.group_memberships IS 'E-048: Membership status enum In/WantToBeIn/Kicked/Invited with notificationsEnabled/shownOnProfile/welcomeNoticeSent; main MembersGroupsSubscribed holds subscription fields. Adds per-membership role (OpenAPI GroupMembership.role/GroupMemberUpdateRequest.role, EP-247/EP-230); legacy group admin grants in right_volunteers must be mapped at ETL (OQ-13). [canonical]';
COMMENT ON COLUMN bw.group_memberships.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.group_memberships.role IS 'Per-membership group role (e.g. admin/member; value set unverified OQ-13); legacy admins derived from right_volunteers scope mapped at ETL';

-- E-049 group_message [legacy_only_archive] bw_archive.group_messages
CREATE TABLE bw_archive.group_messages (
  id integer NOT NULL,
  created timestamptz DEFAULT now(),
  title text,
  message text,
  idsender integer,
  idgroup integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.group_messages ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.group_messages IS 'E-049: Main-only group messaging table; develop replaced group messaging with group forum threads. Determine if any mapped page exposes legacy group messages (OQ-05). [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.group_messages.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-050 related_group [canonical] bw.related_groups
CREATE TABLE bw.related_groups (
  id integer NOT NULL,
  group_id integer,
  related_group_id integer,
  added_by_id integer,
  deleted_by_id integer,
  updated timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.related_groups ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.related_groups IS 'E-050: Related group links with soft delete by deletedBy/updated. [canonical]';
COMMENT ON COLUMN bw.related_groups.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-051 forum_thread [canonical] bw.forum_threads
CREATE TABLE bw.forum_threads (
  id integer NOT NULL,
  expiry_date timestamptz,
  id_title integer,
  title text,
  replies integer DEFAULT 0 CHECK (replies >= 0),
  views integer DEFAULT 0 CHECK (views >= 0),
  sticky_value integer DEFAULT 0,
  language_id integer,
  group_id integer,
  visibility bw.forum_visibility,
  who_can_reply text,
  deleted bw.forum_delete_status NOT NULL DEFAULT 'NotDeleted',
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(title,''))) STORED,
  PRIMARY KEY (id)
);
ALTER TABLE bw.forum_threads ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.forum_threads IS 'E-051: Forum thread (develop forum_thread; main read-only forums_threads). Visibility/deleted/whoCanReply enums; sticky/expiry/replies/views; group null/agora special case. ForumThreadTranslation separate entity below. [canonical]';
COMMENT ON COLUMN bw.forum_threads.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.forum_threads.who_can_reply IS 'Legacy ThreadReplyType; value set unverified (OQ-13)';

-- E-052 forum_post [canonical] bw.forum_posts
CREATE TABLE bw.forum_posts (
  id integer NOT NULL,
  thread_id integer NOT NULL,
  postvisibility bw.forum_visibility,
  author_id integer,
  created timestamptz DEFAULT now(),
  message text,
  idcontent integer,
  owner_can_still_edit bw.post_can_still_edit,
  updated timestamptz DEFAULT now(),
  last_editorid_id integer,
  edit_count integer DEFAULT 0 CHECK (edit_count >= 0),
  language_id integer,
  deleted bw.forum_delete_status NOT NULL DEFAULT 'NotDeleted',
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(message,''))) STORED,
  PRIMARY KEY (id)
);
ALTER TABLE bw.forum_posts ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.forum_posts IS 'E-052: Forum post (develop forum_post; main forums_posts). ownerCanStillEdit/editCount/lastEditorid; deleted enum; postvisibility; language. Legacy ForumsPostsVotes main relation folded/verify; content is rich text requiring sanitization. [canonical]';
COMMENT ON COLUMN bw.forum_posts.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.forum_posts.message IS 'Rich text; sanitize with server allowlist before write';
COMMENT ON COLUMN bw.forum_posts.edit_count IS 'Legacy mapper typed this boolean; expected an edit counter — verify OQ-13';

-- E-053 forum_post_translation [canonical] bw.forum_post_translations
CREATE TABLE bw.forum_post_translations (
  id integer NOT NULL,
  translator_id integer,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  post_id integer NOT NULL,
  language_id integer NOT NULL,
  subject text,
  message text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.forum_post_translations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.forum_post_translations IS 'E-053: Per-post translations (mapper fields object/translator/createdAt/updatedAt; content columns under-modeled — inspect DB/source). Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.forum_post_translations.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.forum_post_translations.post_id IS 'FK forum_post';
COMMENT ON COLUMN bw.forum_post_translations.language_id IS 'FK language';
COMMENT ON COLUMN bw.forum_post_translations.subject IS 'Translated post subject (under-modeled — verify OQ-13)';
COMMENT ON COLUMN bw.forum_post_translations.message IS 'Translated post content (under-modeled — verify OQ-13)';

-- E-054 forum_thread_translation [canonical] bw.forum_thread_translations
CREATE TABLE bw.forum_thread_translations (
  id integer NOT NULL,
  translator_id integer,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  thread_id integer NOT NULL,
  language_id integer NOT NULL,
  title text,
  content text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.forum_thread_translations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.forum_thread_translations IS 'E-054: Per-thread translations (object/translator/createdAt/updatedAt; content columns under-modeled — verify). Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.forum_thread_translations.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.forum_thread_translations.thread_id IS 'FK forum_thread';
COMMENT ON COLUMN bw.forum_thread_translations.language_id IS 'FK language';
COMMENT ON COLUMN bw.forum_thread_translations.title IS 'Translated thread title (under-modeled — verify OQ-13)';
COMMENT ON COLUMN bw.forum_thread_translations.content IS 'Translated thread intro/content (under-modeled — verify OQ-13)';

-- E-055 forum_thread_subscription [canonical] bw.forum_thread_subscriptions
CREATE TABLE bw.forum_thread_subscriptions (
  id integer NOT NULL,
  subscriber_id integer NOT NULL,
  subscribed timestamptz DEFAULT now(),
  thread_id integer NOT NULL,
  action_to_watch text,
  unsubscribe_key text,
  notifications_enabled boolean DEFAULT true,
  last_read timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.forum_thread_subscriptions ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.forum_thread_subscriptions IS 'E-055: Thread subscription (table members_threads_subscribed) with actionToWatch (replies/updates), unsubscribeKey, notificationsEnabled, lastRead. Main MembersTagsSubscribed/MembersGroupsSubscribed subscription tables also map here/legacy archives. [canonical]';
COMMENT ON COLUMN bw.forum_thread_subscriptions.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.forum_thread_subscriptions.action_to_watch IS 'Legacy ActionToWatchType (replies/updates)';

-- E-056 forum_tag [legacy_only_archive] bw_archive.forum_tags
CREATE TABLE bw_archive.forum_tags (
  id integer NOT NULL,
  name text UNIQUE,
  description text,
  type text,
  position integer,
  created timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.forum_tags ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.forum_tags IS 'E-056: Main-only forum tag catalog (name/description/type/position). name/description stored as text (corrected from M5 mapper integer typing — verify legacy DDL/types in Phase 0, D-08). Main-only tag page /forums/t{tag} (PC-FORUM-016) may need API resource. [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.forum_tags.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw_archive.forum_tags.name IS 'Tag label/name; typed text instead of M5 mapper integer (verify real legacy column type Phase 0, D-08)';
COMMENT ON COLUMN bw_archive.forum_tags.description IS 'Tag description; typed text instead of M5 mapper integer (verify real legacy column type Phase 0, D-08)';

-- E-057 forum_tag_subscription [legacy_only_archive] bw_archive.forum_tag_subscriptions
CREATE TABLE bw_archive.forum_tag_subscriptions (
  id integer NOT NULL,
  idsubscriber integer,
  idtag integer,
  actiontowatch text,
  unsubscribekey text,
  created timestamptz DEFAULT now(),
  notificationsenabled boolean,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.forum_tag_subscriptions ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.forum_tag_subscriptions IS 'E-057: Main-only per-member tag subscriptions; reconcile with forum_thread_subscription design. [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.forum_tag_subscriptions.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-058 forum_post_notification [canonical] bw.forum_post_notifications
CREATE TABLE bw.forum_post_notifications (
  id integer NOT NULL,
  status text,
  receiver_id integer NOT NULL,
  post_id integer NOT NULL,
  type text,
  subscription integer,
  table_subscription text,
  message_id text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.forum_post_notifications ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.forum_post_notifications IS 'E-058: Notification queue row (table forum_post_notification develop; main posts_notificationqueue PostNotification); processed by send:notifications worker into email/push. [canonical]';
COMMENT ON COLUMN bw.forum_post_notifications.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-059 moderation_report [canonical] bw.moderation_reports
CREATE TABLE bw.moderation_reports (
  id integer NOT NULL,
  post_comment text,
  reporter_id integer,
  moderator_comment text,
  moderator_id integer,
  status bw.report_status DEFAULT 'Open',
  post_id integer,
  thread_id integer,
  type bw.report_type,
  last_who_spoke text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.moderation_reports ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.moderation_reports IS 'E-059: Forum/member moderation reports (develop ModeratorReport + ReportToModerator; main reports_to_moderators). Status Open/OnDiscussion/Closed; report type enum; postComment/moderatorComment; reconcile two develop entities. [canonical]';
COMMENT ON COLUMN bw.moderation_reports.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-060 wiki_page [canonical] bw.wiki_pages
CREATE TABLE bw.wiki_pages (
  id integer NOT NULL,
  content text,
  author_member_id integer,
  created timestamptz DEFAULT now(),
  lastmodified timestamptz,
  pagename text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  group_id integer,
  scope bw.wiki_scope NOT NULL DEFAULT 'global',
  namespace text,
  slug text,
  status bw.wiki_status NOT NULL DEFAULT 'published',
  updated_by_member_id integer,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(pagename,'') || ' ' || coalesce(content,''))) STORED,
  PRIMARY KEY (id)
);
ALTER TABLE bw.wiki_pages ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.wiki_pages IS 'E-060: Wiki pages with version history (ewiki: pagename/version/content/author/created/lastmodified). Develop adds wiki search/history/changes/category pages and GroupWikiController scope; category has no clear entity in mapper (OQ-13). Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.wiki_pages.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.wiki_pages.content IS 'Wiki markup/HTML; sanitize rendering per OQ-14';
COMMENT ON COLUMN bw.wiki_pages.author_member_id IS 'Legacy author string resolved to member where possible';
COMMENT ON COLUMN bw.wiki_pages.created IS 'Legacy ewiki unix epoch integer converted to timestamptz at ETL';
COMMENT ON COLUMN bw.wiki_pages.lastmodified IS 'Legacy unix epoch integer converted at ETL';

-- E-061 wiki_category [node_addition] bw.wiki_categories
CREATE TABLE bw.wiki_categories (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name citext NOT NULL UNIQUE,
  slug citext NOT NULL UNIQUE,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
COMMENT ON TABLE bw.wiki_categories IS 'E-061: Develop-only wiki category page (PC-DEVELOP-WIKI-002); no mapper entity identified — inspect legacy wiki index/source to determine storage (OQ-13). [node_addition]';

-- E-062 poll [canonical] bw.polls
CREATE TABLE bw.polls (
  id integer NOT NULL,
  creator_id integer,
  title text,
  description text,
  status text,
  choice_type text,
  results_visibility text,
  anonymous boolean DEFAULT false,
  allow_comments boolean DEFAULT false,
  can_change_vote boolean DEFAULT false,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.polls ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.polls IS 'E-062: Canonical poll model from develop Poll; main legacy Polls has extra fields (type/visibility/groups/restriction/locations). Branch parity/migration mapping need reconciliation; anonymous/choiceType/resultsVisibility/canChangeVote/allowComments flags preserved. [canonical]';
COMMENT ON COLUMN bw.polls.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.polls.status IS 'Legacy Poll status string enum; values unverified (OQ-13)';
COMMENT ON COLUMN bw.polls.choice_type IS 'Legacy Poll choiceType; values unverified (OQ-13)';
COMMENT ON COLUMN bw.polls.results_visibility IS 'Legacy resultsVisibility; values unverified (OQ-13)';

-- E-063 poll_choice [canonical] bw.poll_choices
CREATE TABLE bw.poll_choices (
  id integer NOT NULL,
  poll_id integer NOT NULL,
  text text,
  votes integer DEFAULT 0 CHECK (votes >= 0),
  created_at timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.poll_choices ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.poll_choices IS 'E-063: Poll choice with votes counter/created; PollChoiceTranslation folded into legacy sources (content columns under-modeled; verify). [canonical]';
COMMENT ON COLUMN bw.poll_choices.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-064 poll_vote [canonical] bw.poll_votes
CREATE TABLE bw.poll_votes (
  id integer NOT NULL,
  poll_id integer NOT NULL,
  member_id integer NOT NULL,
  comment text,
  created_at timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.poll_votes ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.poll_votes IS 'E-064: Per-member vote (once while open); choice relation many-to-many; main PollsRecordOfChoice legacy table; anonymous polls must not store per-choice link (PollVoter comment). [canonical]';
COMMENT ON COLUMN bw.poll_votes.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-065 poll_contribution [canonical] bw.poll_contributions
CREATE TABLE bw.poll_contributions (
  id integer NOT NULL,
  email citext,
  email_is_confirmed boolean DEFAULT false,
  updated timestamptz DEFAULT now(),
  created timestamptz DEFAULT now(),
  comment text,
  poll_id integer,
  member_id integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw.poll_contributions ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.poll_contributions IS 'E-065: Legacy poll contribution with email/emailIsConfirmed/comment; privacy-sensitive. [canonical]';
COMMENT ON COLUMN bw.poll_contributions.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.poll_contributions.email_is_confirmed IS 'Legacy string field normalized to boolean at ETL; verify values OQ-13';

-- E-066 poll_translation [canonical] bw.poll_translations
CREATE TABLE bw.poll_translations (
  id integer NOT NULL,
  poll_id integer,
  poll_choice_id integer,
  language_id integer NOT NULL,
  title text,
  description text,
  choice_text text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.poll_translations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.poll_translations IS 'E-066: Poll/choice translation rows (develop PollTranslation + PollChoiceTranslation; content columns under-modeled — inspect schema). Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.poll_translations.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.poll_translations.poll_id IS 'FK poll (poll-level translation)';
COMMENT ON COLUMN bw.poll_translations.poll_choice_id IS 'FK poll_choice (choice-level translation)';
COMMENT ON COLUMN bw.poll_translations.language_id IS 'FK language';
COMMENT ON COLUMN bw.poll_translations.title IS 'Translated poll title';
COMMENT ON COLUMN bw.poll_translations.description IS 'Translated poll description';
COMMENT ON COLUMN bw.poll_translations.choice_text IS 'Translated choice text';

-- E-067 trip [canonical] bw.trips
CREATE TABLE bw.trips (
  id integer NOT NULL,
  summary text,
  description text,
  count_of_travellers integer CHECK (count_of_travellers >= 0),
  invitation_radius integer CHECK (invitation_radius >= 0),
  created timestamptz DEFAULT now(),
  updated timestamptz DEFAULT now(),
  deleted timestamptz,
  additional_info text,
  creator_id integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw.trips ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.trips IS 'E-067: Trip aggregate (develop trip; main trips/trip_data/trip_old); deleted timestamp soft delete; creator/visibility; TripToGallery main relation folded; legacy TripData/TripOld migration dispositions flagged. [canonical]';
COMMENT ON COLUMN bw.trips.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.trips.deleted IS 'Legacy soft-delete timestamp (mapper typed enum); converted to timestamptz';
COMMENT ON COLUMN bw.trips.additional_info IS 'Legacy TripAdditionalInfoType; value set unverified (OQ-13)';

-- E-068 trip_leg [canonical] bw.trip_legs
CREATE TABLE bw.trip_legs (
  id integer NOT NULL,
  location_id integer,
  arrival date,
  departure date,
  options bw.leg_options,
  removed timestamptz,
  invited_by_id integer,
  trip_id integer NOT NULL,
  PRIMARY KEY (id)
);
ALTER TABLE bw.trip_legs ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.trip_legs IS 'E-068: Trip leg/subtrip (develop leg; legacy Subtrips/Subtrips sub_trips). options enum Private/MeetLocals/LookingForHosts; removed soft delete; location/arrival/departure; invites hosting requests. [canonical]';
COMMENT ON COLUMN bw.trip_legs.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-069 stay [read_model] bw.stays
CREATE TABLE bw.stays (
  id text NOT NULL,
  member_id integer NOT NULL,
  trip_id integer,
  leg_id integer,
  host_member_id integer,
  location_id integer,
  arrival date NOT NULL,
  departure date NOT NULL,
  status bw.stay_status NOT NULL,
  invitation_id integer,
  PRIMARY KEY (id)
);
COMMENT ON TABLE bw.stays IS 'E-069: Develop-only stays UI/API (PC-STAYS-001, StaysController calendar/navigation/exportStay; UpcomingStays, StaysIcal). Derived from trips/legs/hosting requests; exact model confirm from StaysController/models (OQ-13). [read_model]';
COMMENT ON COLUMN bw.stays.id IS 'Opaque stable key (read model / legacy string id); API serializes as string';

-- E-070 activity [canonical] bw.activities
CREATE TABLE bw.activities (
  id integer NOT NULL,
  created_by_id integer,
  starts timestamptz,
  ends timestamptz,
  location_id integer,
  address text,
  title text,
  description text,
  status smallint,
  online smallint,
  public boolean,
  category text,
  created timestamptz DEFAULT now(),
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(description,'') || ' ' || coalesce(address,'') || ' ' || coalesce(category,''))) STORED,
  PRIMARY KEY (id)
);
ALTER TABLE bw.activities ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.activities IS 'E-070: Activity with starts/ends/title/description/address/status/online; spatial location; main legacy table activities. Extended with ActivityRequest/FRM-MAIN-002 public and category inputs; Activity response schema in M5 omits them (contract note). ActivityVoter state rules (edit/cancel/attend). [canonical]';
COMMENT ON COLUMN bw.activities.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.activities.public IS 'ActivityRequest.public and FRM-MAIN-002 activity-public checkbox; distinct from online flag, semantics/default verify OQ-13';
COMMENT ON COLUMN bw.activities.category IS 'ActivityRequest.category text; value set unverified (OQ-13)';

-- E-071 activity_attendee [canonical] bw.activity_attendees
CREATE TABLE bw.activity_attendees (
  id integer NOT NULL,
  activity_id integer NOT NULL,
  attendee_member_id integer NOT NULL,
  organizer smallint DEFAULT 0,
  status smallint,
  comment text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.activity_attendees ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.activity_attendees IS 'E-071: Attendee response/status/comment/organizer flag; answer yes/maybe/no while open per ActivityVoter. [canonical]';
COMMENT ON COLUMN bw.activity_attendees.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-072 gallery [canonical] bw.galleries
CREATE TABLE bw.galleries (
  id integer NOT NULL,
  owner_member_id integer,
  flags bytea,
  title text,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.galleries ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.galleries IS 'E-072: Gallery/album (owner member; legacy flags blob; images array); develop member gallery and gallery manage album pages. [canonical]';
COMMENT ON COLUMN bw.galleries.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-073 gallery_image [canonical] bw.gallery_images
CREATE TABLE bw.gallery_images (
  id integer NOT NULL,
  owner_member_id integer,
  media_file_id integer,
  file text UNIQUE,
  original text,
  flags bytea,
  mimetype text,
  width integer CHECK (width >= 0),
  height integer CHECK (height >= 0),
  title text,
  created timestamptz DEFAULT now(),
  description text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.gallery_images ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.gallery_images IS 'E-073: Gallery image metadata (file/original/mimetype/width/height/description); media_file_id FK links the Node media_files object-storage record; legacy flags blob/ordering mapped. [canonical]';
COMMENT ON COLUMN bw.gallery_images.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.gallery_images.media_file_id IS 'Node media_file backing this gallery image (E-073 relation media_file_id); nullable until legacy files are migrated to object storage';

-- E-074 gallery_comment [canonical] bw.gallery_comments
CREATE TABLE bw.gallery_comments (
  id integer NOT NULL,
  gallery_id integer,
  image_id integer NOT NULL,
  member_id integer,
  created timestamptz DEFAULT now(),
  title text,
  text text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.gallery_comments ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.gallery_comments IS 'E-074: Per-image comments (gallery legacy integer). [canonical]';
COMMENT ON COLUMN bw.gallery_comments.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-075 media_file [canonical] bw.media_files
CREATE TABLE bw.media_files (
  id integer NOT NULL,
  filename text,
  mime_type text,
  size bigint CHECK (size >= 0),
  width integer CHECK (width >= 0),
  height integer CHECK (height >= 0),
  created timestamptz DEFAULT now(),
  file_info text,
  file_hash text,
  storage_key text NOT NULL UNIQUE CHECK (char_length(storage_key) > 0),
  storage_driver bw.media_storage_driver NOT NULL DEFAULT 's3',
  owner_member_id integer,
  purpose bw.media_purpose NOT NULL,
  visibility bw.media_visibility NOT NULL DEFAULT 'private',
  scan_status bw.media_scan_status NOT NULL DEFAULT 'pending',
  variants jsonb,
  deleted_at timestamptz,
  PRIMARY KEY (id)
);
ALTER TABLE bw.media_files ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.media_files IS 'E-075: Node media metadata built on legacy UploadedImage + MemberPhoto/GalleryImage/group picture/newsletter uploads; adds object storage/scanning/variants fields. [canonical]';
COMMENT ON COLUMN bw.media_files.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-076 uploaded_image_legacy [legacy_only_archive] bw_archive.uploaded_images_legacy
CREATE TABLE bw_archive.uploaded_images_legacy (
  id integer NOT NULL,
  filename text,
  mime_type text,
  size integer,
  width integer,
  height integer,
  created timestamptz DEFAULT now(),
  file_info text,
  file_hash text,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.uploaded_images_legacy ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.uploaded_images_legacy IS 'E-076: Legacy UploadedImage rows used by CKEditor upload routes; served via media_file migration/compatibility route. [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.uploaded_images_legacy.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-077 donation [canonical] bw.donations
CREATE TABLE bw.donations (
  id integer NOT NULL,
  donor_id integer,
  email citext,
  status_private text,
  created timestamptz DEFAULT now(),
  amount numeric(12,2) CHECK (amount >= 0),
  money text,
  country_id integer,
  name_given text,
  reference_paypal text,
  member_comment text,
  system_comment text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.donations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.donations IS 'E-077: Donation record (develop Donation + legacy Donations; verify current table vs mapper table). PayPal IPN reference/status/amount/currency/country; admin treasurer views/details; privacy-sensitive. [canonical]';
COMMENT ON COLUMN bw.donations.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.donations.money IS 'Legacy currency/raw money string; exact semantics need verification (OQ-13)';

-- E-078 faq [canonical] bw.faqs
CREATE TABLE bw.faqs (
  id integer NOT NULL,
  word_code text,
  question text,
  answer text,
  q_and_a text,
  updated timestamptz DEFAULT now(),
  created timestamptz DEFAULT now(),
  active boolean DEFAULT true,
  sort_order integer DEFAULT 0,
  category_id integer,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(question,'') || ' ' || coalesce(answer,'') || ' ' || coalesce(q_and_a,''))) STORED,
  PRIMARY KEY (id)
);
ALTER TABLE bw.faqs ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.faqs IS 'E-078: FAQ entry with legacy Q&A text (q_and_a), explicit OpenAPI/FRM-MAIN-100/FRM-DEVELOP-104 question/answer/word_code columns, active, sortOrder, category; admin FAQ editing requires FAQ right. [canonical]';
COMMENT ON COLUMN bw.faqs.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.faqs.word_code IS 'FAQ translation/lookup word code (OpenAPI Faq/FaqRequest, FRM-MAIN-100, FRM-DEVELOP-104); unique partial index where not null; legacy storage/translation key linkage OQ-13';
COMMENT ON COLUMN bw.faqs.question IS 'Explicit FAQ question (OpenAPI Faq/FaqRequest and FAQ forms); ETL derives from legacy q_and_a where separate legacy column is absent (OQ-13)';
COMMENT ON COLUMN bw.faqs.answer IS 'Explicit FAQ answer (OpenAPI Faq/FaqRequest and FAQ forms); ETL derives from legacy q_and_a where separate legacy column is absent (OQ-13)';
COMMENT ON COLUMN bw.faqs.q_and_a IS 'Legacy combined Q&A storage retained for fidelity; API uses question/answer (ETL split/mapping verify OQ-13)';
COMMENT ON COLUMN bw.faqs.active IS 'Legacy string active flag normalized to boolean at ETL; verify OQ-13';

-- E-079 faq_category [canonical] bw.faq_categories
CREATE TABLE bw.faq_categories (
  id integer NOT NULL,
  word_code text,
  description text,
  sort_order integer DEFAULT 0,
  updated timestamptz DEFAULT now(),
  created timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.faq_categories ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.faq_categories IS 'E-079: FAQ category with word_code/description/sort_order; OpenAPI/FAQ forms expose word_code + description only (display name resolved via translation word_code; no separate name column in contract). [canonical]';
COMMENT ON COLUMN bw.faq_categories.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.faq_categories.word_code IS 'FAQ category translation word code (OpenAPI FaqCategory/FaqCategoryRequest, FRM-MAIN-099, FRM-DEVELOP-103); unique partial index where not null; legacy storage OQ-13';

-- E-080 feedback_category [canonical] bw.feedback_categories
CREATE TABLE bw.feedback_categories (
  id integer NOT NULL,
  name text,
  description text,
  created timestamptz DEFAULT now(),
  email_to_notify text,
  volunteer_member_id integer,
  sort_order integer DEFAULT 0,
  visible boolean DEFAULT true,
  PRIMARY KEY (id)
);
ALTER TABLE bw.feedback_categories ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.feedback_categories IS 'E-080: Feedback categories with notification email/volunteer/sort/visible. [canonical]';
COMMENT ON COLUMN bw.feedback_categories.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-081 feedback [legacy_only_archive] bw_archive.feedbacks
CREATE TABLE bw_archive.feedbacks (
  id integer NOT NULL,
  updated timestamptz DEFAULT now(),
  created timestamptz DEFAULT now(),
  author text,
  discussion text,
  language text,
  category text,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.feedbacks ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.feedbacks IS 'E-081: Main-only feedback table (author/discussion/language/category); develop uses FeedbackController + categories; reconcile storage (OQ-13). [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.feedbacks.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-082 community_news [canonical] bw.community_news
CREATE TABLE bw.community_news (
  id integer NOT NULL,
  title text,
  text text,
  public boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  created_by_member_id integer,
  updated_at timestamptz DEFAULT now(),
  updated_by_member_id integer,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(text,''))) STORED,
  PRIMARY KEY (id)
);
ALTER TABLE bw.community_news ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.community_news IS 'E-082: Community news article with public flag, timestamps, author; comments; admin right ROLE_ADMIN_COMMUNITYNEWS. [canonical]';
COMMENT ON COLUMN bw.community_news.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-083 community_news_comment [canonical] bw.community_news_comments
CREATE TABLE bw.community_news_comments (
  id integer NOT NULL,
  community_news_id integer NOT NULL,
  author_member_id integer,
  created timestamptz DEFAULT now(),
  title text,
  text text,
  parent_id integer,
  deleted timestamptz,
  PRIMARY KEY (id)
);
ALTER TABLE bw.community_news_comments ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.community_news_comments IS 'E-083: Community news comment with parent/replies/deleted report model. [canonical]';
COMMENT ON COLUMN bw.community_news_comments.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-084 community_news_comment_report [canonical] bw.community_news_comment_reports
CREATE TABLE bw.community_news_comment_reports (
  id integer NOT NULL,
  created timestamptz DEFAULT now(),
  note text,
  comment_id integer NOT NULL,
  PRIMARY KEY (id)
);
ALTER TABLE bw.community_news_comment_reports ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.community_news_comment_reports IS 'E-084: Report record for community news comments (id/created/note under-modeled; verify columns). [canonical]';
COMMENT ON COLUMN bw.community_news_comment_reports.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.community_news_comment_reports.comment_id IS 'Target community news comment (relation note_id; OQ-13 legacy columns under-modeled)';

-- E-085 blog_post [legacy_only_archive] bw_archive.blog_posts
CREATE TABLE bw_archive.blog_posts (
  id integer NOT NULL,
  flags bytea,
  blog_created timestamptz,
  country_id_foreign integer,
  trip_id_foreign integer,
  idmember integer,
  blog_id integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.blog_posts ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.blog_posts IS 'E-085: Main-only blog tables (blogs/categories/tags/comments/data). /blog unresolved on main (UNRES-MAIN-448); decision OQ-05. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.blog_posts.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-086 link [legacy_only_archive] bw_archive.links
CREATE TABLE bw_archive.links (
  id integer NOT NULL,
  fromid_id integer,
  toid_id integer,
  degree boolean,
  rank boolean,
  path text,
  updated timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.links ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.links IS 'E-086: Main-only linklist table for /link page; simple link resource if main page retained (OQ-05). [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.links.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-087 shout [legacy_only_archive] bw_archive.shouts
CREATE TABLE bw_archive.shouts (
  id integer NOT NULL,
  member text,
  table_name text,
  table_id integer,
  created timestamptz DEFAULT now(),
  title text,
  text text,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.shouts ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.shouts IS 'E-087: Main-only shoutbox table; verify mapped pages/admin shout tools. [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.shouts.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw_archive.shouts.table_name IS 'Legacy shout.target table name (renamed from reserved keyword table)';

-- E-088 suggestion [legacy_only_archive] bw_archive.suggestions
CREATE TABLE bw_archive.suggestions (
  id integer NOT NULL,
  summary text,
  description text,
  salt text,
  state integer,
  flags integer,
  threadid_id integer,
  created date,
  createdby integer,
  modified date,
  modifiedby integer,
  laststatechanged date,
  votingend date,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.suggestions ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.suggestions IS 'E-088: Main-only suggestions system; /suggestions link unresolved UNRES-MAIN-461; decision OQ-05. [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.suggestions.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-089 suggestion_option [legacy_only_archive] bw_archive.suggestion_options
CREATE TABLE bw_archive.suggestion_options (
  id integer NOT NULL,
  suggestionid_id integer,
  state integer,
  summary text,
  description text,
  created date,
  createdby integer,
  modified date,
  modifiedby integer,
  deleted text,
  deletedby text,
  mutuallyexclusivewith text,
  rank boolean,
  orderhint integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.suggestion_options ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.suggestion_options IS 'E-089: Main-only suggestion options (ranked choice). [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.suggestion_options.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-090 suggestion_vote [legacy_only_archive] bw_archive.suggestion_votes
CREATE TABLE bw_archive.suggestion_votes (
  id integer NOT NULL,
  suggestionid_id integer,
  optionid_id integer,
  rank integer,
  memberhash text,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.suggestion_votes ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.suggestion_votes IS 'E-090: Main-only suggestion votes. [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.suggestion_votes.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-091 online_presence [legacy_only_archive] bw_archive.online_presence
CREATE TABLE bw_archive.online_presence (
  id integer NOT NULL,
  updated timestamptz DEFAULT now(),
  appearance text,
  lastactivity text,
  status text,
  idmember integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.online_presence ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.online_presence IS 'E-091: Main-only online user/guest presence tables; if online stats retained implement via cache presence not persistent table (OQ-05). Target model adds an explicit id primary key; mapper entity fields were under-modeled. [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.online_presence.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-092 location [canonical] bw.locations
CREATE TABLE bw.locations (
  id integer NOT NULL,
  name text,
  coordinates geography(Point,4326),
  feature_class text,
  feature_code text,
  country_id integer,
  admin1_id integer,
  admin2_id integer,
  admin3_id integer,
  admin4_id integer,
  country text,
  admin1 text,
  admin2 text,
  admin3 text,
  admin4 text,
  population bigint CHECK (population >= 0),
  modification_date date,
  geoname_id integer,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(country,'') || ' ' || coalesce(admin1,''))) STORED,
  PRIMARY KEY (id)
);
ALTER TABLE bw.locations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.locations IS 'E-092: Geo locations from GeoNames (location + location_translation; spatial POINT coordinates, geonameId, hierarchy). Main legacy geo tables/read-only entities map here/external geonames dump caches; Manticore places indices built from this data. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.locations.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-093 location_translation [canonical] bw.location_translations
CREATE TABLE bw.location_translations (
  id integer NOT NULL,
  location_id integer NOT NULL,
  language_id integer NOT NULL,
  name text NOT NULL,
  is_preferred boolean DEFAULT false,
  is_short boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.location_translations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.location_translations IS 'E-093: Localized place names (object + under-modeled columns; inspect schema). Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.location_translations.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.location_translations.location_id IS 'FK location';
COMMENT ON COLUMN bw.location_translations.language_id IS 'FK language';
COMMENT ON COLUMN bw.location_translations.name IS 'Localized place name';
COMMENT ON COLUMN bw.location_translations.is_preferred IS 'Preferred name for language';
COMMENT ON COLUMN bw.location_translations.is_short IS 'Short/abbreviated name';

-- E-094 language [canonical] bw.languages
CREATE TABLE bw.languages (
  id integer NOT NULL,
  name text,
  short_code citext UNIQUE,
  is_written_language boolean DEFAULT false,
  is_spoken_language boolean DEFAULT false,
  is_sign_language boolean DEFAULT false,
  PRIMARY KEY (id)
);
ALTER TABLE bw.languages ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.languages IS 'E-094: Language catalog (name, shortCode, written/spoken/sign flags). Preserve codes/locales during migration. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.languages.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-095 translation_string [canonical] bw.translation_strings
CREATE TABLE bw.translation_strings (
  id integer NOT NULL,
  code text NOT NULL,
  language_id integer,
  domain text,
  sentence text,
  created timestamptz DEFAULT now(),
  updated timestamptz DEFAULT now(),
  major_update timestamptz,
  translation_allowed text,
  author_id integer,
  description text,
  translation_priority integer,
  is_archived boolean,
  previous_sentence text,
  sentence_changed timestamptz,
  format text,
  PRIMARY KEY (id)
);
ALTER TABLE bw.translation_strings ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.translation_strings IS 'E-095: UI strings from word table (code, language/locale, domain, sentence, majorUpdate, translationAllowed, author, previousSentence, isArchived, format). Admin translation/word tools and in-place translation write here. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [canonical]';
COMMENT ON COLUMN bw.translation_strings.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.translation_strings.domain IS 'Legacy DomainType; values unverified (OQ-13)';
COMMENT ON COLUMN bw.translation_strings.translation_allowed IS 'Legacy TranslationAllowedType; values unverified (OQ-13)';
COMMENT ON COLUMN bw.translation_strings.format IS 'Legacy TranslationFormat; values unverified (OQ-13)';

-- E-096 translation_legacy [legacy_only_archive] bw_archive.translation_legacy
CREATE TABLE bw_archive.translation_legacy (
  id integer NOT NULL,
  language_id integer,
  owner_id integer,
  id_trad integer,
  translator_id integer,
  created timestamptz DEFAULT now(),
  updated timestamptz DEFAULT now(),
  type text,
  sentence text,
  idrecord integer,
  tablecolumn text,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.translation_legacy ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.translation_legacy IS 'E-096: Legacy translations table (sentence/type/idrecord/tablecolumn/idTrad) distinct from word table; understand usage before porting (OQ-23). [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.translation_legacy.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-097 translation_usage [legacy_only_archive] bw_archive.translation_usage
CREATE TABLE bw_archive.translation_usage (
  id integer NOT NULL,
  nbuse integer,
  code text,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.translation_usage ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.translation_usage IS 'E-097: Main-only word usage counter table (nbuse/code); statistics for translation/words admin. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.translation_usage.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-098 statistic [canonical] bw.statistics
CREATE TABLE bw.statistics (
  id integer NOT NULL,
  created timestamptz DEFAULT now(),
  active_members integer,
  messages_sent integer,
  messages_read integer,
  requests_sent integer,
  requests_accepted integer,
  members_with_positive_comment integer,
  members_who_logged_in_today integer,
  legs_created integer,
  invitations_sent integer,
  invitations_accepted integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw.statistics ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.statistics IS 'E-098: Daily statistics snapshot (active members/messages/requests/comments/logins/legs/invitations). Public stats pages and AJAX stats endpoints read this/aggregates. [canonical]';
COMMENT ON COLUMN bw.statistics.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-099 volunteer_team [canonical] bw.volunteer_teams
CREATE TABLE bw.volunteer_teams (
  id integer NOT NULL,
  name text,
  purpose text,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.volunteer_teams ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.volunteer_teams IS 'E-099: Develop TeamCoordinator empty entity + main VolunteerBoards (name/purpose/text); team coordinator admin page develop-only; schema under-modeled (OQ-13). [canonical]';
COMMENT ON COLUMN bw.volunteer_teams.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw.volunteer_teams.name IS 'Under-modeled TeamCoordinator/VolunteerBoards: name from main volunteer_boards (OQ-13)';
COMMENT ON COLUMN bw.volunteer_teams.purpose IS 'Under-modeled (main volunteer_boards.purpose; OQ-13)';
COMMENT ON COLUMN bw.volunteer_teams.description IS 'Under-modeled (main volunteer_boards.text; OQ-13)';

-- E-100 volunteer_sql_query [legacy_only_archive] bw_archive.volunteer_sql_queries
CREATE TABLE bw_archive.volunteer_sql_queries (
  id integer NOT NULL,
  name text,
  query text,
  updated timestamptz DEFAULT now(),
  param1 text,
  param2 text,
  logme text,
  defvalueparam1 text,
  defvalueparam2 text,
  param1type text,
  param2type text,
  param3 text,
  defvalueparam3 text,
  param3type text,
  param4 text,
  defvalueparam4 text,
  param4type text,
  param5 text,
  defvalueparam5 text,
  param5type text,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.volunteer_sql_queries ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.volunteer_sql_queries IS 'E-100: Main-only curated SQL query tool (raw SQL names/queries/params). Do NOT expose raw SQL execution in Node; replace with curated reports/remove (OQ-24). [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.volunteer_sql_queries.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-101 member_pending_data [legacy_only_archive] bw_archive.member_pending_data
CREATE TABLE bw_archive.member_pending_data (
  id integer NOT NULL,
  idmember integer,
  created timestamptz DEFAULT now(),
  firstname text,
  secondname text,
  lastname text,
  housenumber text,
  streetname text,
  zip text,
  idcity integer,
  comment text,
  status text,
  idaddress integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.member_pending_data ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.member_pending_data IS 'E-101: Main-only pending mandatory profile/address changes and crypted fields; safety/admin workflows need mapping before migration (OQ-13). [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.member_pending_data.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-102 data_retention_archive [legacy_only_archive] bw_archive.data_retention_archives
CREATE TABLE bw_archive.data_retention_archives (
  id integer NOT NULL,
  ex_user_id integer,
  username text,
  status text,
  changedid_id integer,
  email text,
  idcity integer,
  nbremindwithoutlogingin integer,
  homephonenumber text,
  cellphonenumber text,
  workphonenumber text,
  secemail text,
  firstname text,
  secondname text,
  lastname text,
  accomodation text,
  additionalaccomodationinfo text,
  ilivewith text,
  identitychecklevel text,
  informationtoguest text,
  typicoffer text,
  offer integer,
  maxguest integer,
  maxlenghtofstay text,
  organizations text,
  restrictions text,
  otherrestrictions text,
  bday integer,
  bmonth integer,
  byear integer,
  updated timestamptz DEFAULT now(),
  created timestamptz DEFAULT now(),
  lastlogin timestamptz,
  securityflag integer,
  quality text,
  profilesummary text,
  occupation text,
  counterguests integer,
  counterhosts integer,
  countertrusts integer,
  password text,
  gender text,
  hidegender text,
  genderofguest text,
  motivationforhospitality text,
  hidebirthdate text,
  birthdate date,
  adresshidden text,
  website text,
  chat_skype text,
  chat_icq text,
  chat_aol text,
  chat_msn text,
  chat_yahoo text,
  chat_others text,
  id4city integer,
  futuretrips text,
  oldtrips text,
  logcount integer,
  hobbies text,
  books text,
  music text,
  pasttrips text,
  plannedtrips text,
  pleasebring text,
  offerguests text,
  offerhosts text,
  publictransport text,
  movies text,
  chat_google text,
  lastswitchtoactive timestamptz,
  bewelcomed integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.data_retention_archives ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.data_retention_archives IS 'E-102: Legacy pre-retention/backup archive tables + previousversion; implement retention/export policy, do not blindly copy archives to API (OQ-06). Suspicious M5 mapper integer types corrected to text for member string columns (email/secemail, phone numbers, names, organizations, maxlenghtofstay, profilesummary, occupation, motivationforhospitality, futuretrips/oldtrips, hobbies/books/music/pasttrips/plannedtrips/pleasebring/offerguests/offerhosts/publictransport/movies, chat_google) — verify real legacy DDL/types in Phase 0 (D-08). [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.data_retention_archives.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';
COMMENT ON COLUMN bw_archive.data_retention_archives.email IS 'Email historically stored here; text per legacy member semantics instead of M5 mapper integer (verify Phase 0, D-08)';

-- E-103 legacy_auth_user [legacy_only_archive] bw_archive.legacy_auth_users
CREATE TABLE bw_archive.legacy_auth_users (
  id integer NOT NULL,
  handle text,
  email text,
  lastlogin timestamptz,
  password text,
  location integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.legacy_auth_users ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.legacy_auth_users IS 'E-103: Main-only legacy user/auth app tables (user, mod_user_*). Reconcile with Member auth or confirm obsolete before migration (OQ-09). [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.legacy_auth_users.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-104 flag [canonical] bw.flags
CREATE TABLE bw.flags (
  id integer NOT NULL,
  name citext NOT NULL UNIQUE,
  description text,
  relevance integer,
  PRIMARY KEY (id)
);
ALTER TABLE bw.flags ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.flags IS 'E-104: Admin/member flag catalog (flags table): name/description/relevance; ForumVoter uses NotAllowedToPostInForum flag; admin flags management pages mapped. [canonical]';
COMMENT ON COLUMN bw.flags.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-105 member_flag [canonical] bw.member_flags
CREATE TABLE bw.member_flags (
  id integer NOT NULL,
  member_id integer,
  flag_id integer,
  level smallint CHECK (level BETWEEN 1 AND 10),
  scope text,
  comment text,
  created timestamptz DEFAULT now(),
  updated timestamptz DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE bw.member_flags ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw.member_flags IS 'E-105: Flag assignment to member with level 1-10 and scope text/comment; ROLE_ADMIN_FLAGS tooling and Flag checks (e.g. not allowed to post in forum). [canonical]';
COMMENT ON COLUMN bw.member_flags.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-106 legacy_schema_metadata [legacy_only_archive] bw_archive.legacy_schema_metadata
CREATE TABLE bw_archive.legacy_schema_metadata (
  id integer NOT NULL,
  created timestamptz DEFAULT now(),
  active integer,
  version integer,
  migration_name text,
  PRIMARY KEY (id)
);
ALTER TABLE bw_archive.legacy_schema_metadata ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
COMMENT ON TABLE bw_archive.legacy_schema_metadata IS 'E-106: Main-only legacy schema/migration bookkeeping tables (dbversion, phinxlog); never exposed by API; migration tooling reference only. Target model adds an explicit id primary key; mapper entity fields were under-modeled. [legacy_only_archive]';
COMMENT ON COLUMN bw_archive.legacy_schema_metadata.id IS 'Legacy integer PK preserved through ETL; API serializes as opaque string';

-- E-107 email_outbox [node_addition] bw.email_outbox
CREATE TABLE bw.email_outbox (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  template_key text NOT NULL,
  recipient_member_id integer,
  to_email citext NOT NULL,
  locale text NOT NULL DEFAULT 'en',
  payload jsonb NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  status bw.email_outbox_status NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text,
  scheduled_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
COMMENT ON TABLE bw.email_outbox IS 'E-107: Transactional/bulk email outbox for worker delivery, retries, idempotency and audit; complements Notification and push tables. Legacy email callers map to template_key per integrations-notifications.md. [Node/API addition; required by notification/email architecture] [node_addition]';

-- E-108 background_job [node_addition] bw.background_jobs
CREATE TABLE bw.background_jobs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  queue text NOT NULL,
  job_type text NOT NULL,
  payload jsonb,
  status bw.background_job_status NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  run_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  last_error text,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
COMMENT ON TABLE bw.background_jobs IS 'E-108: Durable job/outbox fallback state for background workers (if Redis/BullMQ unavailable or for DB-outbox poller/audit); mirrors legacy DB-table queue + external scheduler console commands. [Node/API addition; required for jobs/outbox design] [node_addition]';

-- E-109 action_token [node_addition] bw.action_tokens
CREATE TABLE bw.action_tokens (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  member_id integer,
  purpose bw.action_token_purpose NOT NULL,
  token_hash text NOT NULL UNIQUE,
  payload jsonb,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
COMMENT ON TABLE bw.action_tokens IS 'E-109: Signed/single-use expiring action tokens backing legacy MailLinkSigner email links (accept invitation/join request/friendship, unsubscribe, notifications off, email confirm) without unauthenticated GET state changes. [Node/API addition; required by mail-link security design] [node_addition]';

-- addition [node_addition] bw.group_group_categories
CREATE TABLE bw.group_group_categories (
  group_id integer NOT NULL,
  group_category_id integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, group_category_id)
);
COMMENT ON TABLE bw.group_group_categories IS 'addition: group <-> group_category join (group categories; legacy relation many-to-many) [node_addition]';

-- addition [node_addition] bw.poll_groups
CREATE TABLE bw.poll_groups (
  poll_id integer NOT NULL,
  group_id integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (poll_id, group_id)
);
COMMENT ON TABLE bw.poll_groups IS 'addition: poll <-> group restriction join (main Polls groups/restriction/locations parity) [node_addition]';

-- addition [node_addition] bw.poll_vote_choices
CREATE TABLE bw.poll_vote_choices (
  vote_id integer NOT NULL,
  choice_id integer NOT NULL,
  PRIMARY KEY (vote_id, choice_id)
);
COMMENT ON TABLE bw.poll_vote_choices IS 'addition: poll_vote <-> poll_choice join (legacy PollsRecordOfChoice / PollVote::choices) [node_addition]';

-- addition [node_addition] bw.gallery_items_to_galleries
CREATE TABLE bw.gallery_items_to_galleries (
  gallery_id integer NOT NULL,
  gallery_image_id integer NOT NULL,
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (gallery_id, gallery_image_id)
);
COMMENT ON TABLE bw.gallery_items_to_galleries IS 'addition: gallery <-> gallery_image join with order (legacy gallery_items_to_gallery + gallery_seq) [node_addition]';

-- addition [node_addition] bw.trip_galleries
CREATE TABLE bw.trip_galleries (
  trip_id integer NOT NULL,
  gallery_id integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, gallery_id)
);
COMMENT ON TABLE bw.trip_galleries IS 'addition: trip <-> gallery join (legacy TripToGallery main) [node_addition]';

-- addition [node_addition] bw.conversation_participants
CREATE TABLE bw.conversation_participants (
  conversation_id text NOT NULL,
  member_id integer NOT NULL,
  role text,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, member_id)
);
COMMENT ON TABLE bw.conversation_participants IS 'addition: conversation <-> member participants (normalized from conversation.participant_member_ids read model) [node_addition]';

-- addition [node_addition] bw.address_translations
CREATE TABLE bw.address_translations (
  address_id integer NOT NULL,
  language_id integer NOT NULL,
  street_name text,
  house_number text,
  zip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (address_id, language_id)
);
COMMENT ON TABLE bw.address_translations IS 'addition: address display-text translations (legacy address_translation folded into E-003) [node_addition]';

-- addition [node_addition] bw.wiki_page_categories
CREATE TABLE bw.wiki_page_categories (
  pagename text NOT NULL,
  category_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (pagename, category_id)
);
COMMENT ON TABLE bw.wiki_page_categories IS 'addition: wiki page title <-> wiki category join (wiki category page; OQ-13 storage unverified) [node_addition]';

-- addition [node_addition] bw.mobile_push_devices
CREATE TABLE bw.mobile_push_devices (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  member_id integer NOT NULL,
  platform text NOT NULL CHECK (platform IN ('android','ios')),
  device_token text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  locale text,
  app_version text,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY (id)
);
COMMENT ON TABLE bw.mobile_push_devices IS 'addition: PROPOSED-OPEN native mobile push devices (OQ-18/RN-OQ-05, Phase 2; NOT in the 563-op M5 contract) [node_addition]';
COMMENT ON COLUMN bw.mobile_push_devices.device_token IS 'Encrypted at rest; never logged or returned raw';
COMMENT ON COLUMN bw.mobile_push_devices.token_hash IS 'SHA-256 lookup hash of device token';

-- addition [node_addition] bw.rate_limit_counters
CREATE TABLE bw.rate_limit_counters (
  bucket_key text NOT NULL,
  window_start timestamptz NOT NULL,
  counter integer NOT NULL DEFAULT 0 CHECK (counter >= 0),
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket_key)
);
COMMENT ON TABLE bw.rate_limit_counters IS 'addition: OPTIONAL DB fallback for API/auth rate limits (primary design: Redis/BullMQ token buckets; no mapped M5 entity) [node_addition]';

-- ============================================================================
-- 5. Indexes, unique constraints and CHECK constraints (curated + automatic FK indexes)
-- ============================================================================
CREATE INDEX idx_members_status_last_active ON bw.members (status, last_active DESC);
CREATE INDEX idx_members_username_trgm ON bw.members USING gin ((username::text) gin_trgm_ops);
CREATE INDEX idx_members_name_trgm ON bw.members USING gin (name gin_trgm_ops);
CREATE INDEX idx_members_search_vector ON bw.members USING gin (search_vector);
CREATE INDEX idx_members_active_status ON bw.members (status, last_active DESC) WHERE status IN ('Active','Activated','ActiveHidden');

ALTER TABLE bw.member_profile_translations ADD CONSTRAINT uq_member_profile_translations UNIQUE (member_id, language_id);
CREATE INDEX idx_member_profile_translations_language_id ON bw.member_profile_translations (language_id);

CREATE INDEX idx_member_addresses_member_active ON bw.member_addresses (member_id, active);
CREATE INDEX idx_member_addresses_location ON bw.member_addresses (location_id);

ALTER TABLE bw.member_language_levels ADD CONSTRAINT uq_member_language_levels UNIQUE (member_id, language_id);
CREATE INDEX idx_member_language_levels_language_id ON bw.member_language_levels (language_id);

ALTER TABLE bw.member_preferences ADD CONSTRAINT uq_member_preferences UNIQUE (member_id, preference_id);
CREATE INDEX idx_member_preferences_preference_id ON bw.member_preferences (preference_id);


ALTER TABLE bw.member_photos ADD CONSTRAINT uq_member_photos_member UNIQUE (member_id);
CREATE INDEX idx_member_photos_media_file ON bw.member_photos (media_file_id);

CREATE INDEX idx_auth_sessions_member_expires ON bw.auth_sessions (member_id, expires_at);
CREATE INDEX idx_auth_sessions_active ON bw.auth_sessions (expires_at) WHERE revoked_at IS NULL;

CREATE INDEX idx_remember_me_tokens_member ON bw.remember_me_tokens (member_id) WHERE revoked_at IS NULL;

CREATE INDEX idx_auth_refresh_tokens_family ON bw.auth_refresh_tokens (family_id);
CREATE INDEX idx_auth_refresh_tokens_client ON bw.auth_refresh_tokens (client_id);
CREATE INDEX idx_auth_refresh_tokens_member_id ON bw.auth_refresh_tokens (member_id);
CREATE INDEX idx_auth_refresh_tokens_replaced_by_id ON bw.auth_refresh_tokens (replaced_by_id);


CREATE INDEX idx_password_resets_member_generated ON bw.password_resets (member_id, generated DESC);

CREATE INDEX idx_login_messages_expires ON bw.login_messages (expires);

ALTER TABLE bw.login_message_acks ADD CONSTRAINT uq_login_message_acks UNIQUE (message_id, member_id);
CREATE INDEX idx_login_message_acks_member_id ON bw.login_message_acks (member_id);


ALTER TABLE bw.right_volunteers ADD CONSTRAINT uq_right_volunteers_member_right UNIQUE (member_id, right_id);
CREATE INDEX idx_right_volunteers_right ON bw.right_volunteers (right_id);



CREATE INDEX idx_privilege_scopes_member_id ON bw.privilege_scopes (member_id);
CREATE INDEX idx_privilege_scopes_role_id ON bw.privilege_scopes (role_id);
CREATE INDEX idx_privilege_scopes_privilege_id ON bw.privilege_scopes (privilege_id);

CREATE INDEX idx_archive_role_privileges_roles ON bw_archive.role_privileges (idrole, idprivilege);

CREATE INDEX idx_audit_logs_created ON bw.audit_logs (created DESC);
CREATE INDEX idx_audit_logs_member_created ON bw.audit_logs (member_id, created DESC);
CREATE INDEX idx_audit_logs_type_created ON bw.audit_logs (type, created DESC);
CREATE INDEX idx_audit_logs_target ON bw.audit_logs (target_type, target_id);


CREATE INDEX idx_comments_to_created ON bw.comments (to_member_id, created DESC);
CREATE INDEX idx_comments_from_created ON bw.comments (from_member_id, created DESC);
CREATE INDEX idx_comments_admin_action ON bw.comments (admin_action);

CREATE INDEX idx_comment_reports_comment_id ON bw.comment_reports (comment_id);

CREATE INDEX idx_profile_notes_owner_member ON bw.profile_notes (owner_member_id, member_id);
CREATE INDEX idx_profile_notes_member_id ON bw.profile_notes (member_id);


CREATE INDEX idx_profile_visits_member_created ON bw.profile_visits (member_id, created DESC);
CREATE INDEX idx_profile_visits_visitor_created ON bw.profile_visits (visitor_member_id, created DESC);

CREATE UNIQUE INDEX uq_friendships_pair ON bw.friendships (least(left_id, right_id), greatest(left_id, right_id)) WHERE left_id IS NOT NULL AND right_id IS NOT NULL;
ALTER TABLE bw.friendships ADD CONSTRAINT ck_friendships_not_self CHECK (left_id IS NULL OR right_id IS NULL OR left_id <> right_id);
CREATE INDEX idx_friendships_left_id ON bw.friendships (left_id);
CREATE INDEX idx_friendships_right_id ON bw.friendships (right_id);
CREATE INDEX idx_friendships_requester_id ON bw.friendships (requester_id);


CREATE INDEX idx_messages_sender_folder ON bw.messages (sender_id, folder, status, created DESC);
CREATE INDEX idx_messages_receiver_folder ON bw.messages (receiver_id, folder, status, created DESC);
CREATE INDEX idx_messages_search_vector ON bw.messages USING gin (search_vector);
CREATE INDEX idx_messages_request ON bw.messages (request_id);
CREATE INDEX idx_messages_parent_id ON bw.messages (parent_id);
CREATE INDEX idx_messages_initiator_id ON bw.messages (initiator_id);
CREATE INDEX idx_messages_subject_id ON bw.messages (subject_id);

CREATE INDEX idx_conversations_last_message ON bw.conversations (last_message_at DESC);
CREATE INDEX idx_conversations_participants_gin ON bw.conversations USING gin (participant_member_ids jsonb_path_ops);
CREATE INDEX idx_conversations_subject_id ON bw.conversations (subject_id);
CREATE INDEX idx_conversations_hosting_request_id ON bw.conversations (hosting_request_id);
CREATE INDEX idx_conversations_root_message_id ON bw.conversations (root_message_id);

CREATE UNIQUE INDEX uq_subjects_subject ON bw.subjects (subject) WHERE subject IS NOT NULL;

CREATE INDEX idx_hosting_requests_dates ON bw.hosting_requests (arrival, departure);
ALTER TABLE bw.hosting_requests ADD CONSTRAINT ck_hosting_requests_dates CHECK (arrival IS NULL OR departure IS NULL OR departure >= arrival);
ALTER TABLE bw.hosting_requests ADD CONSTRAINT ck_hosting_requests_travellers CHECK (number_of_travellers IS NULL OR number_of_travellers > 0);
CREATE INDEX idx_hosting_requests_invite_for_leg_id ON bw.hosting_requests (invite_for_leg_id);

CREATE INDEX idx_notifications_member_unread ON bw.notifications (member_id, created DESC) WHERE checked = false;
CREATE INDEX idx_notifications_rel_member_id ON bw.notifications (rel_member_id);

CREATE INDEX idx_browser_push_subscriptions_member ON bw.browser_push_subscriptions (member_id);

CREATE INDEX idx_browser_push_notifications_receiver_status ON bw.browser_push_notifications (receiver_id, status);

CREATE INDEX idx_browser_push_delivery_notification ON bw.browser_push_notification_deliveries (notification_id, status);
CREATE INDEX idx_browser_push_notification_deliveries_subscription_id ON bw.browser_push_notification_deliveries (subscription_id);

CREATE INDEX idx_newsletters_created_by_member_id ON bw.newsletters (created_by_member_id);
CREATE INDEX idx_newsletters_status_created ON bw.newsletters (status, created DESC);

ALTER TABLE bw.newsletter_recipients ADD CONSTRAINT uq_newsletter_recipients UNIQUE (newsletter_id, receiver_id);
CREATE UNIQUE INDEX uq_newsletter_recipients_unsubscribe_key ON bw.newsletter_recipients (unsubscribe_key) WHERE unsubscribe_key IS NOT NULL;
CREATE INDEX idx_newsletter_recipients_receiver_id ON bw.newsletter_recipients (receiver_id);
CREATE INDEX idx_newsletter_recipients_enqueued_by_id ON bw.newsletter_recipients (enqueued_by_id);


ALTER TABLE bw.member_activity_notifications_sent ADD CONSTRAINT uq_member_activity_notifications_sent UNIQUE (member_id, activity_id);
CREATE INDEX idx_member_activity_notifications_sent_activity_id ON bw.member_activity_notifications_sent (activity_id);

ALTER TABLE bw.member_leg_notifications_sent ADD CONSTRAINT uq_member_leg_notifications_sent UNIQUE (member_id, leg_id);
CREATE INDEX idx_member_leg_notifications_sent_leg_id ON bw.member_leg_notifications_sent (leg_id);

ALTER TABLE bw.member_leg_hidden ADD CONSTRAINT uq_member_leg_hidden UNIQUE (member_id, leg_id);
CREATE INDEX idx_member_leg_hidden_leg_id ON bw.member_leg_hidden (leg_id);

CREATE INDEX idx_groups_approved_type ON bw.groups (approved, type);
CREATE INDEX idx_groups_name_trgm ON bw.groups USING gin (name gin_trgm_ops);
CREATE INDEX idx_groups_search_vector ON bw.groups USING gin (search_vector);
CREATE INDEX idx_groups_location_id ON bw.groups (location_id);

ALTER TABLE bw.group_translations ADD CONSTRAINT uq_group_translations UNIQUE (group_id, language_id);
CREATE INDEX idx_group_translations_translator_id ON bw.group_translations (translator_id);
CREATE INDEX idx_group_translations_language_id ON bw.group_translations (language_id);


ALTER TABLE bw.group_category_translations ADD CONSTRAINT uq_group_category_translations UNIQUE (group_category_id, language_id);
CREATE INDEX idx_group_category_translations_language_id ON bw.group_category_translations (language_id);

ALTER TABLE bw.group_memberships ADD CONSTRAINT uq_group_memberships_member_group UNIQUE (member_id, group_id);
CREATE INDEX idx_group_memberships_group_status ON bw.group_memberships (group_id, status);


CREATE UNIQUE INDEX uq_related_groups_active_pair ON bw.related_groups (least(group_id, related_group_id), greatest(group_id, related_group_id)) WHERE deleted_by_id IS NULL AND group_id IS NOT NULL AND related_group_id IS NOT NULL;
ALTER TABLE bw.related_groups ADD CONSTRAINT ck_related_groups_not_self CHECK (group_id IS NULL OR related_group_id IS NULL OR group_id <> related_group_id);
CREATE INDEX idx_related_groups_group_id ON bw.related_groups (group_id);
CREATE INDEX idx_related_groups_related_group_id ON bw.related_groups (related_group_id);
CREATE INDEX idx_related_groups_added_by_id ON bw.related_groups (added_by_id);
CREATE INDEX idx_related_groups_deleted_by_id ON bw.related_groups (deleted_by_id);

CREATE INDEX idx_forum_threads_listing ON bw.forum_threads (group_id, deleted, visibility, sticky_value DESC, expiry_date);
CREATE INDEX idx_forum_threads_title_trgm ON bw.forum_threads USING gin (title gin_trgm_ops);
CREATE INDEX idx_forum_threads_search_vector ON bw.forum_threads USING gin (search_vector);
CREATE INDEX idx_forum_threads_language_id ON bw.forum_threads (language_id);

CREATE INDEX idx_forum_posts_thread_created ON bw.forum_posts (thread_id, created);
CREATE INDEX idx_forum_posts_author_created ON bw.forum_posts (author_id, created DESC);
CREATE INDEX idx_forum_posts_search_vector ON bw.forum_posts USING gin (search_vector);
CREATE INDEX idx_forum_posts_not_deleted ON bw.forum_posts (thread_id, created) WHERE deleted = 'NotDeleted';
CREATE INDEX idx_forum_posts_last_editorid_id ON bw.forum_posts (last_editorid_id);
CREATE INDEX idx_forum_posts_language_id ON bw.forum_posts (language_id);

ALTER TABLE bw.forum_post_translations ADD CONSTRAINT uq_forum_post_translations UNIQUE (post_id, language_id);
CREATE INDEX idx_forum_post_translations_translator_id ON bw.forum_post_translations (translator_id);
CREATE INDEX idx_forum_post_translations_language_id ON bw.forum_post_translations (language_id);

ALTER TABLE bw.forum_thread_translations ADD CONSTRAINT uq_forum_thread_translations UNIQUE (thread_id, language_id);
CREATE INDEX idx_forum_thread_translations_translator_id ON bw.forum_thread_translations (translator_id);
CREATE INDEX idx_forum_thread_translations_language_id ON bw.forum_thread_translations (language_id);

ALTER TABLE bw.forum_thread_subscriptions ADD CONSTRAINT uq_forum_thread_subscriptions UNIQUE (subscriber_id, thread_id);
CREATE UNIQUE INDEX uq_forum_thread_subscriptions_unsubscribe_key ON bw.forum_thread_subscriptions (unsubscribe_key) WHERE unsubscribe_key IS NOT NULL;
CREATE INDEX idx_forum_thread_subscriptions_thread_id ON bw.forum_thread_subscriptions (thread_id);



CREATE INDEX idx_forum_post_notifications_receiver_status ON bw.forum_post_notifications (receiver_id, status);
CREATE INDEX idx_forum_post_notifications_post_id ON bw.forum_post_notifications (post_id);

CREATE INDEX idx_moderation_reports_status_type ON bw.moderation_reports (status, type);
CREATE INDEX idx_moderation_reports_reporter_id ON bw.moderation_reports (reporter_id);
CREATE INDEX idx_moderation_reports_moderator_id ON bw.moderation_reports (moderator_id);
CREATE INDEX idx_moderation_reports_post_id ON bw.moderation_reports (post_id);
CREATE INDEX idx_moderation_reports_thread_id ON bw.moderation_reports (thread_id);

ALTER TABLE bw.wiki_pages ADD CONSTRAINT ck_wiki_pages_scope_group CHECK ((scope = 'global' AND group_id IS NULL) OR (scope = 'group' AND group_id IS NOT NULL));
CREATE UNIQUE INDEX uq_wiki_pages_global_title_version ON bw.wiki_pages (pagename, version) WHERE group_id IS NULL;
CREATE UNIQUE INDEX uq_wiki_pages_group_title_version ON bw.wiki_pages (group_id, pagename, version) WHERE group_id IS NOT NULL;
CREATE INDEX idx_wiki_pages_slug ON bw.wiki_pages (slug);
CREATE INDEX idx_wiki_pages_pagename_trgm ON bw.wiki_pages USING gin (pagename gin_trgm_ops);
CREATE INDEX idx_wiki_pages_search_vector ON bw.wiki_pages USING gin (search_vector);
CREATE INDEX idx_wiki_pages_author_member_id ON bw.wiki_pages (author_member_id);
CREATE INDEX idx_wiki_pages_updated_by_member_id ON bw.wiki_pages (updated_by_member_id);


CREATE INDEX idx_polls_status_ends ON bw.polls (status, ends_at);
ALTER TABLE bw.polls ADD CONSTRAINT ck_polls_window CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
CREATE INDEX idx_polls_creator_id ON bw.polls (creator_id);

CREATE INDEX idx_poll_choices_poll_id ON bw.poll_choices (poll_id);

ALTER TABLE bw.poll_votes ADD CONSTRAINT uq_poll_votes_poll_member UNIQUE (poll_id, member_id);
CREATE INDEX idx_poll_votes_member_id ON bw.poll_votes (member_id);

CREATE INDEX idx_poll_contributions_poll_email ON bw.poll_contributions (poll_id, email);
CREATE INDEX idx_poll_contributions_member_id ON bw.poll_contributions (member_id);

ALTER TABLE bw.poll_translations ADD CONSTRAINT ck_poll_translations_target CHECK ((poll_id IS NOT NULL) <> (poll_choice_id IS NOT NULL));
CREATE UNIQUE INDEX uq_poll_translations_poll_lang ON bw.poll_translations (poll_id, language_id) WHERE poll_id IS NOT NULL;
CREATE UNIQUE INDEX uq_poll_translations_choice_lang ON bw.poll_translations (poll_choice_id, language_id) WHERE poll_choice_id IS NOT NULL;
CREATE INDEX idx_poll_translations_language_id ON bw.poll_translations (language_id);

CREATE INDEX idx_trips_creator_deleted ON bw.trips (creator_id, deleted);

CREATE INDEX idx_trip_legs_trip ON bw.trip_legs (trip_id);
CREATE INDEX idx_trip_legs_location_arrival ON bw.trip_legs (location_id, arrival, departure) WHERE removed IS NULL;
ALTER TABLE bw.trip_legs ADD CONSTRAINT ck_trip_legs_dates CHECK (arrival IS NULL OR departure IS NULL OR departure >= arrival);
CREATE INDEX idx_trip_legs_invited_by_id ON bw.trip_legs (invited_by_id);

CREATE INDEX idx_stays_member_arrival ON bw.stays (member_id, arrival, departure);
CREATE INDEX idx_stays_host_arrival ON bw.stays (host_member_id, arrival, departure);
ALTER TABLE bw.stays ADD CONSTRAINT ck_stays_dates CHECK (departure >= arrival);
CREATE INDEX idx_stays_trip_id ON bw.stays (trip_id);
CREATE INDEX idx_stays_leg_id ON bw.stays (leg_id);
CREATE INDEX idx_stays_location_id ON bw.stays (location_id);
CREATE INDEX idx_stays_invitation_id ON bw.stays (invitation_id);

CREATE INDEX idx_activities_starts_status ON bw.activities (starts, status);
CREATE INDEX idx_activities_location ON bw.activities (location_id);
CREATE INDEX idx_activities_search_vector ON bw.activities USING gin (search_vector);
ALTER TABLE bw.activities ADD CONSTRAINT ck_activities_window CHECK (ends IS NULL OR starts IS NULL OR ends >= starts);
CREATE INDEX idx_activities_created_by_id ON bw.activities (created_by_id);

ALTER TABLE bw.activity_attendees ADD CONSTRAINT uq_activity_attendees UNIQUE (activity_id, attendee_member_id);
CREATE INDEX idx_activity_attendees_member ON bw.activity_attendees (attendee_member_id);

CREATE INDEX idx_galleries_owner ON bw.galleries (owner_member_id);

CREATE INDEX idx_gallery_images_owner ON bw.gallery_images (owner_member_id);
CREATE INDEX idx_gallery_images_media_file_id ON bw.gallery_images (media_file_id);

CREATE INDEX idx_gallery_comments_image_created ON bw.gallery_comments (image_id, created DESC);
CREATE INDEX idx_gallery_comments_gallery_id ON bw.gallery_comments (gallery_id);
CREATE INDEX idx_gallery_comments_member_id ON bw.gallery_comments (member_id);

CREATE INDEX idx_media_files_owner_purpose ON bw.media_files (owner_member_id, purpose);
CREATE INDEX idx_media_files_scan_pending ON bw.media_files (scan_status, created) WHERE scan_status IN ('pending','failed');
CREATE INDEX idx_media_files_file_hash ON bw.media_files (file_hash);


CREATE INDEX idx_donations_donor_created ON bw.donations (donor_id, created DESC);
CREATE UNIQUE INDEX uq_donations_reference_paypal ON bw.donations (reference_paypal) WHERE reference_paypal IS NOT NULL AND reference_paypal <> '';
CREATE INDEX idx_donations_country_id ON bw.donations (country_id);

CREATE INDEX idx_faqs_category_sort ON bw.faqs (category_id, sort_order);
CREATE INDEX idx_faqs_search_vector ON bw.faqs USING gin (search_vector);
CREATE UNIQUE INDEX uq_faqs_word_code ON bw.faqs (word_code) WHERE word_code IS NOT NULL;

CREATE INDEX idx_faq_categories_sort ON bw.faq_categories (sort_order);
CREATE UNIQUE INDEX uq_faq_categories_word_code ON bw.faq_categories (word_code) WHERE word_code IS NOT NULL;

CREATE INDEX idx_feedback_categories_volunteer_member_id ON bw.feedback_categories (volunteer_member_id);

CREATE INDEX idx_archive_feedbacks_created ON bw_archive.feedbacks (created);

CREATE INDEX idx_community_news_public_created ON bw.community_news (public, created_at DESC);
CREATE INDEX idx_community_news_search_vector ON bw.community_news USING gin (search_vector);
CREATE INDEX idx_community_news_created_by_member_id ON bw.community_news (created_by_member_id);
CREATE INDEX idx_community_news_updated_by_member_id ON bw.community_news (updated_by_member_id);

CREATE INDEX idx_community_news_comments_news_created ON bw.community_news_comments (community_news_id, created);
CREATE INDEX idx_community_news_comments_author_member_id ON bw.community_news_comments (author_member_id);
CREATE INDEX idx_community_news_comments_parent_id ON bw.community_news_comments (parent_id);

CREATE INDEX idx_cncr_comment ON bw.community_news_comment_reports (comment_id);




CREATE INDEX idx_archive_suggestions_state ON bw_archive.suggestions (state);




CREATE INDEX idx_locations_coordinates ON bw.locations USING gist (coordinates);
CREATE INDEX idx_locations_name_trgm ON bw.locations USING gin (name gin_trgm_ops);
CREATE INDEX idx_locations_search_vector ON bw.locations USING gin (search_vector);
CREATE INDEX idx_locations_country_admin1 ON bw.locations (country_id, admin1_id);
CREATE INDEX idx_locations_feature_class_code ON bw.locations (feature_class, feature_code);
CREATE UNIQUE INDEX uq_locations_geoname_id ON bw.locations (geoname_id) WHERE geoname_id IS NOT NULL;
CREATE INDEX idx_locations_admin1_id ON bw.locations (admin1_id);
CREATE INDEX idx_locations_admin2_id ON bw.locations (admin2_id);
CREATE INDEX idx_locations_admin3_id ON bw.locations (admin3_id);
CREATE INDEX idx_locations_admin4_id ON bw.locations (admin4_id);

ALTER TABLE bw.location_translations ADD CONSTRAINT uq_location_translations UNIQUE (location_id, language_id, name);
CREATE INDEX idx_location_translations_name_trgm ON bw.location_translations USING gin (name gin_trgm_ops);
CREATE INDEX idx_location_translations_language_id ON bw.location_translations (language_id);


CREATE INDEX idx_translation_strings_code_lang_domain ON bw.translation_strings (code, language_id, domain);
CREATE INDEX idx_translation_strings_lang_archived ON bw.translation_strings (language_id, is_archived);
CREATE INDEX idx_translation_strings_major_update ON bw.translation_strings (major_update DESC NULLS LAST);
CREATE INDEX idx_translation_strings_author_id ON bw.translation_strings (author_id);



CREATE INDEX idx_statistics_created ON bw.statistics (created DESC);



CREATE INDEX idx_archive_member_pending_data_member ON bw_archive.member_pending_data (idmember);

CREATE INDEX idx_archive_data_retention_archives_username ON bw_archive.data_retention_archives (username);

CREATE INDEX idx_archive_legacy_auth_users_email ON bw_archive.legacy_auth_users ((email::text));

CREATE INDEX idx_flags_relevance ON bw.flags (relevance);

CREATE INDEX idx_member_flags_member_flag ON bw.member_flags (member_id, flag_id);
CREATE INDEX idx_member_flags_flag ON bw.member_flags (flag_id);


CREATE INDEX idx_email_outbox_pending ON bw.email_outbox (status, scheduled_at) WHERE status IN ('queued','failed');
CREATE INDEX idx_email_outbox_recipient ON bw.email_outbox (recipient_member_id, created_at DESC);

CREATE INDEX idx_background_jobs_pending ON bw.background_jobs (queue, status, run_at) WHERE status IN ('queued','failed');
CREATE INDEX idx_background_jobs_job_type ON bw.background_jobs (job_type, created_at DESC);

CREATE INDEX idx_action_tokens_active ON bw.action_tokens (expires_at) WHERE used_at IS NULL AND revoked_at IS NULL;
CREATE INDEX idx_action_tokens_member ON bw.action_tokens (member_id);

CREATE INDEX idx_group_group_categories_category ON bw.group_group_categories (group_category_id);
CREATE INDEX idx_group_group_categories_group_id ON bw.group_group_categories (group_id);

CREATE INDEX idx_poll_groups_group ON bw.poll_groups (group_id);
CREATE INDEX idx_poll_groups_poll_id ON bw.poll_groups (poll_id);

CREATE INDEX idx_poll_vote_choices_choice ON bw.poll_vote_choices (choice_id);
CREATE INDEX idx_poll_vote_choices_vote_id ON bw.poll_vote_choices (vote_id);

CREATE INDEX idx_gallery_items_to_galleries_image ON bw.gallery_items_to_galleries (gallery_image_id);
CREATE INDEX idx_gallery_items_to_galleries_gallery_id ON bw.gallery_items_to_galleries (gallery_id);

CREATE INDEX idx_trip_galleries_gallery ON bw.trip_galleries (gallery_id);
CREATE INDEX idx_trip_galleries_trip_id ON bw.trip_galleries (trip_id);

CREATE INDEX idx_conversation_participants_member ON bw.conversation_participants (member_id);
CREATE INDEX idx_conversation_participants_conversation_id ON bw.conversation_participants (conversation_id);

CREATE INDEX idx_address_translations_lang ON bw.address_translations (language_id);
CREATE INDEX idx_address_translations_address_id ON bw.address_translations (address_id);

CREATE INDEX idx_wiki_page_categories_category ON bw.wiki_page_categories (category_id);

CREATE INDEX idx_mobile_push_devices_member ON bw.mobile_push_devices (member_id) WHERE revoked_at IS NULL;

CREATE INDEX idx_rate_limit_counters_expires ON bw.rate_limit_counters (expires_at);

-- ============================================================================
-- 6. Foreign keys, triggers and functions
--    All FKs use PostgreSQL defaults: ON DELETE NO ACTION, ON UPDATE NO ACTION, non-deferrable.
--    Hard-delete/purge jobs must delete child rows before parents (see architecture §7.4);
--    no cross-schema FKs from bw_archive into bw. Every FK column has an explicit index in §5.
-- ============================================================================
ALTER TABLE bw.member_profile_translations ADD CONSTRAINT fk_bw_member_profile_translations_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.member_profile_translations ADD CONSTRAINT fk_bw_member_profile_translations_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.member_addresses ADD CONSTRAINT fk_bw_member_addresses_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.member_addresses ADD CONSTRAINT fk_bw_member_addresses_location_id FOREIGN KEY (location_id) REFERENCES bw.locations (id);
ALTER TABLE bw.member_language_levels ADD CONSTRAINT fk_bw_member_language_levels_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.member_language_levels ADD CONSTRAINT fk_bw_member_language_levels_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.member_preferences ADD CONSTRAINT fk_bw_member_preferences_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.member_preferences ADD CONSTRAINT fk_bw_member_preferences_preference_id FOREIGN KEY (preference_id) REFERENCES bw.preference_catalog (id);
ALTER TABLE bw.member_photos ADD CONSTRAINT fk_bw_member_photos_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.member_photos ADD CONSTRAINT fk_bw_member_photos_media_file_id FOREIGN KEY (media_file_id) REFERENCES bw.media_files (id);
ALTER TABLE bw.auth_sessions ADD CONSTRAINT fk_bw_auth_sessions_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.remember_me_tokens ADD CONSTRAINT fk_bw_remember_me_tokens_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.auth_refresh_tokens ADD CONSTRAINT fk_bw_auth_refresh_tokens_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.auth_refresh_tokens ADD CONSTRAINT fk_bw_auth_refresh_tokens_replaced_by_id FOREIGN KEY (replaced_by_id) REFERENCES bw.auth_refresh_tokens (id);
ALTER TABLE bw.password_resets ADD CONSTRAINT fk_bw_password_resets_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.login_message_acks ADD CONSTRAINT fk_bw_login_message_acks_message_id FOREIGN KEY (message_id) REFERENCES bw.login_messages (id);
ALTER TABLE bw.login_message_acks ADD CONSTRAINT fk_bw_login_message_acks_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.right_volunteers ADD CONSTRAINT fk_bw_right_volunteers_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.right_volunteers ADD CONSTRAINT fk_bw_right_volunteers_right_id FOREIGN KEY (right_id) REFERENCES bw.rights (id);
ALTER TABLE bw.privilege_scopes ADD CONSTRAINT fk_bw_privilege_scopes_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.privilege_scopes ADD CONSTRAINT fk_bw_privilege_scopes_role_id FOREIGN KEY (role_id) REFERENCES bw.roles (id);
ALTER TABLE bw.privilege_scopes ADD CONSTRAINT fk_bw_privilege_scopes_privilege_id FOREIGN KEY (privilege_id) REFERENCES bw.privileges (id);
ALTER TABLE bw.audit_logs ADD CONSTRAINT fk_bw_audit_logs_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.comments ADD CONSTRAINT fk_bw_comments_to_member_id FOREIGN KEY (to_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.comments ADD CONSTRAINT fk_bw_comments_from_member_id FOREIGN KEY (from_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.comment_reports ADD CONSTRAINT fk_bw_comment_reports_comment_id FOREIGN KEY (comment_id) REFERENCES bw.comments (id);
ALTER TABLE bw.profile_notes ADD CONSTRAINT fk_bw_profile_notes_owner_member_id FOREIGN KEY (owner_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.profile_notes ADD CONSTRAINT fk_bw_profile_notes_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.profile_visits ADD CONSTRAINT fk_bw_profile_visits_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.profile_visits ADD CONSTRAINT fk_bw_profile_visits_visitor_member_id FOREIGN KEY (visitor_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.friendships ADD CONSTRAINT fk_bw_friendships_left_id FOREIGN KEY (left_id) REFERENCES bw.members (id);
ALTER TABLE bw.friendships ADD CONSTRAINT fk_bw_friendships_right_id FOREIGN KEY (right_id) REFERENCES bw.members (id);
ALTER TABLE bw.friendships ADD CONSTRAINT fk_bw_friendships_requester_id FOREIGN KEY (requester_id) REFERENCES bw.members (id);
ALTER TABLE bw.messages ADD CONSTRAINT fk_bw_messages_parent_id FOREIGN KEY (parent_id) REFERENCES bw.messages (id);
ALTER TABLE bw.messages ADD CONSTRAINT fk_bw_messages_initiator_id FOREIGN KEY (initiator_id) REFERENCES bw.members (id);
ALTER TABLE bw.messages ADD CONSTRAINT fk_bw_messages_receiver_id FOREIGN KEY (receiver_id) REFERENCES bw.members (id);
ALTER TABLE bw.messages ADD CONSTRAINT fk_bw_messages_sender_id FOREIGN KEY (sender_id) REFERENCES bw.members (id);
ALTER TABLE bw.messages ADD CONSTRAINT fk_bw_messages_subject_id FOREIGN KEY (subject_id) REFERENCES bw.subjects (id);
ALTER TABLE bw.messages ADD CONSTRAINT fk_bw_messages_request_id FOREIGN KEY (request_id) REFERENCES bw.hosting_requests (id);
ALTER TABLE bw.conversations ADD CONSTRAINT fk_bw_conversations_subject_id FOREIGN KEY (subject_id) REFERENCES bw.subjects (id);
ALTER TABLE bw.conversations ADD CONSTRAINT fk_bw_conversations_hosting_request_id FOREIGN KEY (hosting_request_id) REFERENCES bw.hosting_requests (id);
ALTER TABLE bw.conversations ADD CONSTRAINT fk_bw_conversations_root_message_id FOREIGN KEY (root_message_id) REFERENCES bw.messages (id);
ALTER TABLE bw.hosting_requests ADD CONSTRAINT fk_bw_hosting_requests_invite_for_leg_id FOREIGN KEY (invite_for_leg_id) REFERENCES bw.trip_legs (id);
ALTER TABLE bw.notifications ADD CONSTRAINT fk_bw_notifications_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.notifications ADD CONSTRAINT fk_bw_notifications_rel_member_id FOREIGN KEY (rel_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.browser_push_subscriptions ADD CONSTRAINT fk_bw_browser_push_subscriptions_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.browser_push_notifications ADD CONSTRAINT fk_bw_browser_push_notifications_receiver_id FOREIGN KEY (receiver_id) REFERENCES bw.members (id);
ALTER TABLE bw.browser_push_notification_deliveries ADD CONSTRAINT fk_bw_browser_push_notification_deliveries_notification_id FOREIGN KEY (notification_id) REFERENCES bw.browser_push_notifications (id);
ALTER TABLE bw.browser_push_notification_deliveries ADD CONSTRAINT fk_bw_browser_push_notification_deliveries_subscription_id FOREIGN KEY (subscription_id) REFERENCES bw.browser_push_subscriptions (id);
ALTER TABLE bw.newsletters ADD CONSTRAINT fk_bw_newsletters_created_by_member_id FOREIGN KEY (created_by_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.newsletter_recipients ADD CONSTRAINT fk_bw_newsletter_recipients_newsletter_id FOREIGN KEY (newsletter_id) REFERENCES bw.newsletters (id);
ALTER TABLE bw.newsletter_recipients ADD CONSTRAINT fk_bw_newsletter_recipients_receiver_id FOREIGN KEY (receiver_id) REFERENCES bw.members (id);
ALTER TABLE bw.newsletter_recipients ADD CONSTRAINT fk_bw_newsletter_recipients_enqueued_by_id FOREIGN KEY (enqueued_by_id) REFERENCES bw.members (id);
ALTER TABLE bw.newsletter_statistics ADD CONSTRAINT fk_bw_newsletter_statistics_newsletter_id FOREIGN KEY (newsletter_id) REFERENCES bw.newsletters (id);
ALTER TABLE bw.member_activity_notifications_sent ADD CONSTRAINT fk_bw_member_activity_notifications_sent_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.member_activity_notifications_sent ADD CONSTRAINT fk_bw_member_activity_notifications_sent_activity_id FOREIGN KEY (activity_id) REFERENCES bw.activities (id);
ALTER TABLE bw.member_leg_notifications_sent ADD CONSTRAINT fk_bw_member_leg_notifications_sent_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.member_leg_notifications_sent ADD CONSTRAINT fk_bw_member_leg_notifications_sent_leg_id FOREIGN KEY (leg_id) REFERENCES bw.trip_legs (id);
ALTER TABLE bw.member_leg_hidden ADD CONSTRAINT fk_bw_member_leg_hidden_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.member_leg_hidden ADD CONSTRAINT fk_bw_member_leg_hidden_leg_id FOREIGN KEY (leg_id) REFERENCES bw.trip_legs (id);
ALTER TABLE bw.groups ADD CONSTRAINT fk_bw_groups_location_id FOREIGN KEY (location_id) REFERENCES bw.locations (id);
ALTER TABLE bw.group_translations ADD CONSTRAINT fk_bw_group_translations_translator_id FOREIGN KEY (translator_id) REFERENCES bw.members (id);
ALTER TABLE bw.group_translations ADD CONSTRAINT fk_bw_group_translations_group_id FOREIGN KEY (group_id) REFERENCES bw.groups (id);
ALTER TABLE bw.group_translations ADD CONSTRAINT fk_bw_group_translations_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.group_category_translations ADD CONSTRAINT fk_bw_group_category_translations_group_category_id FOREIGN KEY (group_category_id) REFERENCES bw.group_categories (id);
ALTER TABLE bw.group_category_translations ADD CONSTRAINT fk_bw_group_category_translations_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.group_memberships ADD CONSTRAINT fk_bw_group_memberships_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.group_memberships ADD CONSTRAINT fk_bw_group_memberships_group_id FOREIGN KEY (group_id) REFERENCES bw.groups (id);
ALTER TABLE bw.related_groups ADD CONSTRAINT fk_bw_related_groups_group_id FOREIGN KEY (group_id) REFERENCES bw.groups (id);
ALTER TABLE bw.related_groups ADD CONSTRAINT fk_bw_related_groups_related_group_id FOREIGN KEY (related_group_id) REFERENCES bw.groups (id);
ALTER TABLE bw.related_groups ADD CONSTRAINT fk_bw_related_groups_added_by_id FOREIGN KEY (added_by_id) REFERENCES bw.members (id);
ALTER TABLE bw.related_groups ADD CONSTRAINT fk_bw_related_groups_deleted_by_id FOREIGN KEY (deleted_by_id) REFERENCES bw.members (id);
ALTER TABLE bw.forum_threads ADD CONSTRAINT fk_bw_forum_threads_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.forum_threads ADD CONSTRAINT fk_bw_forum_threads_group_id FOREIGN KEY (group_id) REFERENCES bw.groups (id);
ALTER TABLE bw.forum_posts ADD CONSTRAINT fk_bw_forum_posts_thread_id FOREIGN KEY (thread_id) REFERENCES bw.forum_threads (id);
ALTER TABLE bw.forum_posts ADD CONSTRAINT fk_bw_forum_posts_author_id FOREIGN KEY (author_id) REFERENCES bw.members (id);
ALTER TABLE bw.forum_posts ADD CONSTRAINT fk_bw_forum_posts_last_editorid_id FOREIGN KEY (last_editorid_id) REFERENCES bw.members (id);
ALTER TABLE bw.forum_posts ADD CONSTRAINT fk_bw_forum_posts_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.forum_post_translations ADD CONSTRAINT fk_bw_forum_post_translations_translator_id FOREIGN KEY (translator_id) REFERENCES bw.members (id);
ALTER TABLE bw.forum_post_translations ADD CONSTRAINT fk_bw_forum_post_translations_post_id FOREIGN KEY (post_id) REFERENCES bw.forum_posts (id);
ALTER TABLE bw.forum_post_translations ADD CONSTRAINT fk_bw_forum_post_translations_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.forum_thread_translations ADD CONSTRAINT fk_bw_forum_thread_translations_translator_id FOREIGN KEY (translator_id) REFERENCES bw.members (id);
ALTER TABLE bw.forum_thread_translations ADD CONSTRAINT fk_bw_forum_thread_translations_thread_id FOREIGN KEY (thread_id) REFERENCES bw.forum_threads (id);
ALTER TABLE bw.forum_thread_translations ADD CONSTRAINT fk_bw_forum_thread_translations_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.forum_thread_subscriptions ADD CONSTRAINT fk_bw_forum_thread_subscriptions_subscriber_id FOREIGN KEY (subscriber_id) REFERENCES bw.members (id);
ALTER TABLE bw.forum_thread_subscriptions ADD CONSTRAINT fk_bw_forum_thread_subscriptions_thread_id FOREIGN KEY (thread_id) REFERENCES bw.forum_threads (id);
ALTER TABLE bw.forum_post_notifications ADD CONSTRAINT fk_bw_forum_post_notifications_receiver_id FOREIGN KEY (receiver_id) REFERENCES bw.members (id);
ALTER TABLE bw.forum_post_notifications ADD CONSTRAINT fk_bw_forum_post_notifications_post_id FOREIGN KEY (post_id) REFERENCES bw.forum_posts (id);
ALTER TABLE bw.moderation_reports ADD CONSTRAINT fk_bw_moderation_reports_reporter_id FOREIGN KEY (reporter_id) REFERENCES bw.members (id);
ALTER TABLE bw.moderation_reports ADD CONSTRAINT fk_bw_moderation_reports_moderator_id FOREIGN KEY (moderator_id) REFERENCES bw.members (id);
ALTER TABLE bw.moderation_reports ADD CONSTRAINT fk_bw_moderation_reports_post_id FOREIGN KEY (post_id) REFERENCES bw.forum_posts (id);
ALTER TABLE bw.moderation_reports ADD CONSTRAINT fk_bw_moderation_reports_thread_id FOREIGN KEY (thread_id) REFERENCES bw.forum_threads (id);
ALTER TABLE bw.wiki_pages ADD CONSTRAINT fk_bw_wiki_pages_author_member_id FOREIGN KEY (author_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.wiki_pages ADD CONSTRAINT fk_bw_wiki_pages_group_id FOREIGN KEY (group_id) REFERENCES bw.groups (id);
ALTER TABLE bw.wiki_pages ADD CONSTRAINT fk_bw_wiki_pages_updated_by_member_id FOREIGN KEY (updated_by_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.polls ADD CONSTRAINT fk_bw_polls_creator_id FOREIGN KEY (creator_id) REFERENCES bw.members (id);
ALTER TABLE bw.poll_choices ADD CONSTRAINT fk_bw_poll_choices_poll_id FOREIGN KEY (poll_id) REFERENCES bw.polls (id);
ALTER TABLE bw.poll_votes ADD CONSTRAINT fk_bw_poll_votes_poll_id FOREIGN KEY (poll_id) REFERENCES bw.polls (id);
ALTER TABLE bw.poll_votes ADD CONSTRAINT fk_bw_poll_votes_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.poll_contributions ADD CONSTRAINT fk_bw_poll_contributions_poll_id FOREIGN KEY (poll_id) REFERENCES bw.polls (id);
ALTER TABLE bw.poll_contributions ADD CONSTRAINT fk_bw_poll_contributions_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.poll_translations ADD CONSTRAINT fk_bw_poll_translations_poll_id FOREIGN KEY (poll_id) REFERENCES bw.polls (id);
ALTER TABLE bw.poll_translations ADD CONSTRAINT fk_bw_poll_translations_poll_choice_id FOREIGN KEY (poll_choice_id) REFERENCES bw.poll_choices (id);
ALTER TABLE bw.poll_translations ADD CONSTRAINT fk_bw_poll_translations_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.trips ADD CONSTRAINT fk_bw_trips_creator_id FOREIGN KEY (creator_id) REFERENCES bw.members (id);
ALTER TABLE bw.trip_legs ADD CONSTRAINT fk_bw_trip_legs_location_id FOREIGN KEY (location_id) REFERENCES bw.locations (id);
ALTER TABLE bw.trip_legs ADD CONSTRAINT fk_bw_trip_legs_invited_by_id FOREIGN KEY (invited_by_id) REFERENCES bw.members (id);
ALTER TABLE bw.trip_legs ADD CONSTRAINT fk_bw_trip_legs_trip_id FOREIGN KEY (trip_id) REFERENCES bw.trips (id);
ALTER TABLE bw.stays ADD CONSTRAINT fk_bw_stays_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.stays ADD CONSTRAINT fk_bw_stays_trip_id FOREIGN KEY (trip_id) REFERENCES bw.trips (id);
ALTER TABLE bw.stays ADD CONSTRAINT fk_bw_stays_leg_id FOREIGN KEY (leg_id) REFERENCES bw.trip_legs (id);
ALTER TABLE bw.stays ADD CONSTRAINT fk_bw_stays_host_member_id FOREIGN KEY (host_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.stays ADD CONSTRAINT fk_bw_stays_location_id FOREIGN KEY (location_id) REFERENCES bw.locations (id);
ALTER TABLE bw.stays ADD CONSTRAINT fk_bw_stays_invitation_id FOREIGN KEY (invitation_id) REFERENCES bw.hosting_requests (id);
ALTER TABLE bw.activities ADD CONSTRAINT fk_bw_activities_created_by_id FOREIGN KEY (created_by_id) REFERENCES bw.members (id);
ALTER TABLE bw.activities ADD CONSTRAINT fk_bw_activities_location_id FOREIGN KEY (location_id) REFERENCES bw.locations (id);
ALTER TABLE bw.activity_attendees ADD CONSTRAINT fk_bw_activity_attendees_activity_id FOREIGN KEY (activity_id) REFERENCES bw.activities (id);
ALTER TABLE bw.activity_attendees ADD CONSTRAINT fk_bw_activity_attendees_attendee_member_id FOREIGN KEY (attendee_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.galleries ADD CONSTRAINT fk_bw_galleries_owner_member_id FOREIGN KEY (owner_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.gallery_images ADD CONSTRAINT fk_bw_gallery_images_owner_member_id FOREIGN KEY (owner_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.gallery_images ADD CONSTRAINT fk_bw_gallery_images_media_file_id FOREIGN KEY (media_file_id) REFERENCES bw.media_files (id);
ALTER TABLE bw.gallery_comments ADD CONSTRAINT fk_bw_gallery_comments_gallery_id FOREIGN KEY (gallery_id) REFERENCES bw.galleries (id);
ALTER TABLE bw.gallery_comments ADD CONSTRAINT fk_bw_gallery_comments_image_id FOREIGN KEY (image_id) REFERENCES bw.gallery_images (id);
ALTER TABLE bw.gallery_comments ADD CONSTRAINT fk_bw_gallery_comments_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.media_files ADD CONSTRAINT fk_bw_media_files_owner_member_id FOREIGN KEY (owner_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.donations ADD CONSTRAINT fk_bw_donations_donor_id FOREIGN KEY (donor_id) REFERENCES bw.members (id);
ALTER TABLE bw.donations ADD CONSTRAINT fk_bw_donations_country_id FOREIGN KEY (country_id) REFERENCES bw.locations (id);
ALTER TABLE bw.faqs ADD CONSTRAINT fk_bw_faqs_category_id FOREIGN KEY (category_id) REFERENCES bw.faq_categories (id);
ALTER TABLE bw.feedback_categories ADD CONSTRAINT fk_bw_feedback_categories_volunteer_member_id FOREIGN KEY (volunteer_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.community_news ADD CONSTRAINT fk_bw_community_news_created_by_member_id FOREIGN KEY (created_by_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.community_news ADD CONSTRAINT fk_bw_community_news_updated_by_member_id FOREIGN KEY (updated_by_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.community_news_comments ADD CONSTRAINT fk_bw_community_news_comments_community_news_id FOREIGN KEY (community_news_id) REFERENCES bw.community_news (id);
ALTER TABLE bw.community_news_comments ADD CONSTRAINT fk_bw_community_news_comments_author_member_id FOREIGN KEY (author_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.community_news_comments ADD CONSTRAINT fk_bw_community_news_comments_parent_id FOREIGN KEY (parent_id) REFERENCES bw.community_news_comments (id);
ALTER TABLE bw.community_news_comment_reports ADD CONSTRAINT fk_bw_community_news_comment_reports_comment_id FOREIGN KEY (comment_id) REFERENCES bw.community_news_comments (id);
ALTER TABLE bw.locations ADD CONSTRAINT fk_bw_locations_country_id FOREIGN KEY (country_id) REFERENCES bw.locations (id);
ALTER TABLE bw.locations ADD CONSTRAINT fk_bw_locations_admin1_id FOREIGN KEY (admin1_id) REFERENCES bw.locations (id);
ALTER TABLE bw.locations ADD CONSTRAINT fk_bw_locations_admin2_id FOREIGN KEY (admin2_id) REFERENCES bw.locations (id);
ALTER TABLE bw.locations ADD CONSTRAINT fk_bw_locations_admin3_id FOREIGN KEY (admin3_id) REFERENCES bw.locations (id);
ALTER TABLE bw.locations ADD CONSTRAINT fk_bw_locations_admin4_id FOREIGN KEY (admin4_id) REFERENCES bw.locations (id);
ALTER TABLE bw.location_translations ADD CONSTRAINT fk_bw_location_translations_location_id FOREIGN KEY (location_id) REFERENCES bw.locations (id);
ALTER TABLE bw.location_translations ADD CONSTRAINT fk_bw_location_translations_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.translation_strings ADD CONSTRAINT fk_bw_translation_strings_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.translation_strings ADD CONSTRAINT fk_bw_translation_strings_author_id FOREIGN KEY (author_id) REFERENCES bw.members (id);
ALTER TABLE bw.member_flags ADD CONSTRAINT fk_bw_member_flags_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.member_flags ADD CONSTRAINT fk_bw_member_flags_flag_id FOREIGN KEY (flag_id) REFERENCES bw.flags (id);
ALTER TABLE bw.email_outbox ADD CONSTRAINT fk_bw_email_outbox_recipient_member_id FOREIGN KEY (recipient_member_id) REFERENCES bw.members (id);
ALTER TABLE bw.action_tokens ADD CONSTRAINT fk_bw_action_tokens_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.group_group_categories ADD CONSTRAINT fk_bw_group_group_categories_group_id FOREIGN KEY (group_id) REFERENCES bw.groups (id);
ALTER TABLE bw.group_group_categories ADD CONSTRAINT fk_bw_group_group_categories_group_category_id FOREIGN KEY (group_category_id) REFERENCES bw.group_categories (id);
ALTER TABLE bw.poll_groups ADD CONSTRAINT fk_bw_poll_groups_poll_id FOREIGN KEY (poll_id) REFERENCES bw.polls (id);
ALTER TABLE bw.poll_groups ADD CONSTRAINT fk_bw_poll_groups_group_id FOREIGN KEY (group_id) REFERENCES bw.groups (id);
ALTER TABLE bw.poll_vote_choices ADD CONSTRAINT fk_bw_poll_vote_choices_vote_id FOREIGN KEY (vote_id) REFERENCES bw.poll_votes (id);
ALTER TABLE bw.poll_vote_choices ADD CONSTRAINT fk_bw_poll_vote_choices_choice_id FOREIGN KEY (choice_id) REFERENCES bw.poll_choices (id);
ALTER TABLE bw.gallery_items_to_galleries ADD CONSTRAINT fk_bw_gallery_items_to_galleries_gallery_id FOREIGN KEY (gallery_id) REFERENCES bw.galleries (id);
ALTER TABLE bw.gallery_items_to_galleries ADD CONSTRAINT fk_bw_gallery_items_to_galleries_gallery_image_id FOREIGN KEY (gallery_image_id) REFERENCES bw.gallery_images (id);
ALTER TABLE bw.trip_galleries ADD CONSTRAINT fk_bw_trip_galleries_trip_id FOREIGN KEY (trip_id) REFERENCES bw.trips (id);
ALTER TABLE bw.trip_galleries ADD CONSTRAINT fk_bw_trip_galleries_gallery_id FOREIGN KEY (gallery_id) REFERENCES bw.galleries (id);
ALTER TABLE bw.conversation_participants ADD CONSTRAINT fk_bw_conversation_participants_conversation_id FOREIGN KEY (conversation_id) REFERENCES bw.conversations (id);
ALTER TABLE bw.conversation_participants ADD CONSTRAINT fk_bw_conversation_participants_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);
ALTER TABLE bw.address_translations ADD CONSTRAINT fk_bw_address_translations_address_id FOREIGN KEY (address_id) REFERENCES bw.member_addresses (id);
ALTER TABLE bw.address_translations ADD CONSTRAINT fk_bw_address_translations_language_id FOREIGN KEY (language_id) REFERENCES bw.languages (id);
ALTER TABLE bw.wiki_page_categories ADD CONSTRAINT fk_bw_wiki_page_categories_category_id FOREIGN KEY (category_id) REFERENCES bw.wiki_categories (id);
ALTER TABLE bw.mobile_push_devices ADD CONSTRAINT fk_bw_mobile_push_devices_member_id FOREIGN KEY (member_id) REFERENCES bw.members (id);

-- Timestamp triggers overwrite updated/updated_at with now() on UPDATE unless the transaction sets
-- bw.preserve_timestamps = 'on' (SET LOCAL) for ETL timestamp preservation. Alternatively table owners can
-- ALTER TABLE ... DISABLE TRIGGER (re-enable after) or superuser/privileged roles can use
-- SET session_replication_role = 'replica'; session_replication_role is not assumed for app/ETL roles.
-- Audit triggers block row UPDATE/DELETE and statement TRUNCATE for ordinary roles; table owners/superusers
-- can still disable triggers or alter/drop the table (privileged retention only, OQ-DB-17).
CREATE FUNCTION bw.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('bw.preserve_timestamps', true) = 'on' THEN
    RETURN NEW;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE FUNCTION bw.set_updated() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('bw.preserve_timestamps', true) = 'on' THEN
    RETURN NEW;
  END IF;
  NEW.updated := now();
  RETURN NEW;
END;
$$;

CREATE FUNCTION bw.audit_logs_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'bw.audit_logs is append-only; % is not allowed', TG_OP;
END;
$$;

CREATE TRIGGER trg_members_set_updated BEFORE UPDATE ON bw.members FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_member_profile_translations_set_updated_at BEFORE UPDATE ON bw.member_profile_translations FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_member_preferences_set_updated BEFORE UPDATE ON bw.member_preferences FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_oauth_clients_set_updated_at BEFORE UPDATE ON bw.oauth_clients FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_right_volunteers_set_updated BEFORE UPDATE ON bw.right_volunteers FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_privilege_scopes_set_updated BEFORE UPDATE ON bw.privilege_scopes FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_audit_logs_immutable BEFORE UPDATE OR DELETE ON bw.audit_logs FOR EACH ROW EXECUTE FUNCTION bw.audit_logs_immutable();
CREATE TRIGGER trg_audit_logs_no_truncate BEFORE TRUNCATE ON bw.audit_logs FOR EACH STATEMENT EXECUTE FUNCTION bw.audit_logs_immutable();
CREATE TRIGGER trg_system_parameters_set_updated BEFORE UPDATE ON bw.system_parameters FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_comments_set_updated BEFORE UPDATE ON bw.comments FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_profile_notes_set_updated BEFORE UPDATE ON bw.profile_notes FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_profile_visits_set_updated BEFORE UPDATE ON bw.profile_visits FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_friendships_set_updated BEFORE UPDATE ON bw.friendships FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_newsletters_set_updated_at BEFORE UPDATE ON bw.newsletters FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_newsletter_recipients_set_updated BEFORE UPDATE ON bw.newsletter_recipients FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_newsletter_statistics_set_updated BEFORE UPDATE ON bw.newsletter_statistics FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_groups_set_updated_at BEFORE UPDATE ON bw.groups FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_group_translations_set_updated_at BEFORE UPDATE ON bw.group_translations FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_group_category_translations_set_updated_at BEFORE UPDATE ON bw.group_category_translations FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_group_memberships_set_updated BEFORE UPDATE ON bw.group_memberships FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_related_groups_set_updated BEFORE UPDATE ON bw.related_groups FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_forum_posts_set_updated BEFORE UPDATE ON bw.forum_posts FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_forum_post_translations_set_updated_at BEFORE UPDATE ON bw.forum_post_translations FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_forum_thread_translations_set_updated_at BEFORE UPDATE ON bw.forum_thread_translations FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_moderation_reports_set_updated_at BEFORE UPDATE ON bw.moderation_reports FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_wiki_categories_set_updated_at BEFORE UPDATE ON bw.wiki_categories FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_polls_set_updated_at BEFORE UPDATE ON bw.polls FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_poll_contributions_set_updated BEFORE UPDATE ON bw.poll_contributions FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_poll_translations_set_updated_at BEFORE UPDATE ON bw.poll_translations FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_trips_set_updated BEFORE UPDATE ON bw.trips FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_faqs_set_updated BEFORE UPDATE ON bw.faqs FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_faq_categories_set_updated BEFORE UPDATE ON bw.faq_categories FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_community_news_set_updated_at BEFORE UPDATE ON bw.community_news FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_location_translations_set_updated_at BEFORE UPDATE ON bw.location_translations FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_translation_strings_set_updated BEFORE UPDATE ON bw.translation_strings FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_volunteer_teams_set_updated_at BEFORE UPDATE ON bw.volunteer_teams FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_member_flags_set_updated BEFORE UPDATE ON bw.member_flags FOR EACH ROW EXECUTE FUNCTION bw.set_updated();
CREATE TRIGGER trg_email_outbox_set_updated_at BEFORE UPDATE ON bw.email_outbox FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_background_jobs_set_updated_at BEFORE UPDATE ON bw.background_jobs FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_address_translations_set_updated_at BEFORE UPDATE ON bw.address_translations FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_mobile_push_devices_set_updated_at BEFORE UPDATE ON bw.mobile_push_devices FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();
CREATE TRIGGER trg_rate_limit_counters_set_updated_at BEFORE UPDATE ON bw.rate_limit_counters FOR EACH ROW EXECUTE FUNCTION bw.set_updated_at();

-- ============================================================================
-- 7. Views and materialized read models (optional app read models; policy checks stay in the app layer)
-- ============================================================================
-- Public member profile projection: returns profile columns only; row visibility and field hiding
-- (hide_attribute, status groups, privacy preferences) MUST still be enforced by the API policy layer.
CREATE VIEW bw.v_member_public_profiles AS
SELECT m.id,
       m.username,
       m.name,
       m.short_name,
       m.locale,
       m.profile_language,
       m.last_active,
       m.accommodation,
       m.max_guests,
       m.max_length_of_stay,
       m.about_me,
       m.occupation,
       m.gender,
       m.birthdate,
       m.hobbies,
       m.books,
       m.music,
       m.movies,
       m.past_trips,
       m.planned_trips,
       m.status,
       a.location_id,
       l.name AS location_name,
       l.country AS location_country
FROM bw.members m
LEFT JOIN LATERAL (
  SELECT ma.location_id
  FROM bw.member_addresses ma
  WHERE ma.member_id = m.id AND ma.active IS NOT FALSE
  ORDER BY ma.id
  LIMIT 1
) a ON true
LEFT JOIN bw.locations l ON l.id = a.location_id;

-- Forum listing projection with first/last non-deleted post timestamps.
CREATE VIEW bw.v_forum_thread_listing AS
SELECT t.id,
       t.group_id,
       g.name AS group_name,
       t.title,
       t.language_id,
       t.visibility,
       t.who_can_reply,
       t.deleted,
       t.sticky_value,
       t.replies,
       t.views,
       t.expiry_date,
       p.first_post_at,
       p.last_post_at,
       COALESCE(p.post_count, 0) AS post_count
FROM bw.forum_threads t
LEFT JOIN bw.groups g ON g.id = t.group_id
LEFT JOIN LATERAL (
  SELECT min(fp.created) AS first_post_at,
         max(fp.created) AS last_post_at,
         count(*) AS post_count
  FROM bw.forum_posts fp
  WHERE fp.thread_id = t.id AND fp.deleted = 'NotDeleted'
) p ON true;

-- Latest public statistics snapshot; created WITH NO DATA (unpopulated).
-- After initial data load, run one non-concurrent REFRESH MATERIALIZED VIEW bw.mv_public_statistics_latest;
-- only after it is populated may ops use REFRESH MATERIALIZED VIEW CONCURRENTLY (unique index on id).
CREATE MATERIALIZED VIEW bw.mv_public_statistics_latest AS
SELECT q.*
FROM (
  SELECT s.*
  FROM bw.statistics s
  ORDER BY s.created DESC NULLS LAST, s.id DESC
  LIMIT 1
) q
WITH NO DATA;
CREATE UNIQUE INDEX uq_mv_public_statistics_latest_id ON bw.mv_public_statistics_latest (id);

-- ============================================================================
-- 8. End of draft schema
-- ============================================================================
