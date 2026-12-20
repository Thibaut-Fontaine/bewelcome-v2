# BeWelcome backend — database migrations

This directory contains the PostgreSQL migration files for the BeWelcome v2
backend schema and search expansion, plus the runner documentation
(`npm run migrate`).

| Order | File | Lines | SHA-256 |
|---|---|---|---|
| 1 | `0001_baseline_schema.sql` | 2902 | `1c76b652bf475c3bcfd884f42031cf26d6afb302785bda5acf3f2c2cd1f7cf29` |
| 2 | `0002_search_expansion.sql` | 330 | `58be7433522f67aaa5a50f7856c8cbde82c8a5ba6617b1484f73cda0e3afd8da` |

The static Vitest test `tests/migrations.test.ts` asserts file existence,
marker objects and these checksums. Re-check manually with:

```bash
sha256sum migrations/0001_baseline_schema.sql migrations/0002_search_expansion.sql
```

## Requirements

- **PostgreSQL 16+** (16 baseline, 17-compatible; no PostgreSQL-17-only syntax).
- Required extensions: `pgcrypto`, `citext`, `pg_trgm`, `unaccent`, **PostGIS
  (`postgis`)**. Extension creation requires `CREATE EXTENSION` privilege
  (superuser or a trusted extension setup by the DBA). `0002` also calls
  `CREATE EXTENSION IF NOT EXISTS pg_trgm` idempotently.
- Target database: a **fresh, dedicated database** (the baseline creates
  schemas `bw` and `bw_archive`).

## Apply order (PostgreSQL 16+, one database)

Apply both files in order, inside the same target database, as a role with
DDL/extension privileges. `0001` is the full baseline schema; `0002` is
additive (`BEGIN; ... COMMIT;`, idempotent DDL) and must run after `0001`.

```bash
export PGOPTIONS='-c client_min_messages=warning'
psql "postgresql://DB_USER@DB_HOST:5432/bewelcome" \
  -v ON_ERROR_STOP=1 -f migrations/0001_baseline_schema.sql
psql "postgresql://DB_USER@DB_HOST:5432/bewelcome" \
  -v ON_ERROR_STOP=1 -f migrations/0002_search_expansion.sql
```

Use your own connection details via libpq env vars or a URL; never commit
credentials. Do not run these files against existing or production databases
without an explicit backup and maintenance plan.

## Migration runner

The backend ships an ordered, checksummed, transactional migration runner:

```bash
export DATABASE_URL='postgresql://DB_USER:DB_PASSWORD@DB_HOST:5432/bewelcome'
npm run migrate            # from backend/
```

- Runs `migrations/*.sql` in lexical order (one transaction per migration;
  rollback on failure).
- Tracks applied files and SHA-256 checksums in **`bw_meta.schema_migrations`**
  (a dedicated metadata schema, separate from `bw` and `bw_archive`).
- Re-running skips already-applied migrations and refuses to continue if a
  previously applied file's checksum changed.
- `0002_search_expansion.sql` wraps itself in `BEGIN; ... COMMIT;`; the runner
  strips that outer pair (documented in `src/db/migrate.ts`) so the embedded
  COMMIT cannot commit the runner-owned transaction early.
- Uses a PostgreSQL session advisory lock so two migration jobs cannot run
  concurrently. `DATABASE_URL` is read from the process environment; the CLI
  never prints credentials.

### Docker Compose

`docker compose up --build` starts PostgreSQL 16/PostGIS, runs
`node dist/db/migrateCli.js` before the backend starts, and then launches the
backend and frontend. Migrations are idempotent, so restarts and re-runs skip
already-applied files.

## Notes on the search expansion (`0002`)

- Adds generated search columns (`bw.members.search_text`,
  `search_vector_full`, `search_vector` on translation tables, etc.),
  `bw.locations.country_code text` (ISO alpha-2 code used by location
  suggestions), additive indexes, widened `0..10` level checks on
  `right_volunteers`/`member_flags`, and the
  `profile_note_categories.note_id` FK/junction.
- The backend SQL builders in `src/repositories/` assume **both** migrations
  are applied (for example `m.search_text`, `m.search_vector_full`,
  `t.search_vector`, `l.country_code`).
- Generated `tsvector` columns use the `simple` configuration; `unaccent()`
  is applied query-side only (not in generated columns).

## Rollback

`0002` is additive and idempotent; dropping only the objects it adds is
possible but is a manual DBA operation. `0001` creates the entire schema —
rollback means dropping the dedicated database (and its volume when using
Docker Compose). No rollback scripts are provided.
