import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const MIGRATIONS_DIR = new URL('../migrations/', import.meta.url);

function readBytes(url: URL): Buffer {
  return readFileSync(url);
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

describe('database migrations (static)', () => {
  it('0001_baseline_schema.sql matches its published SHA-256 checksum', () => {
    const migration = readBytes(new URL('0001_baseline_schema.sql', MIGRATIONS_DIR));

    expect(sha256(migration)).toBe(
      '1c76b652bf475c3bcfd884f42031cf26d6afb302785bda5acf3f2c2cd1f7cf29',
    );
    expect(migration.length).toBe(170910);
  });

  it('0002_search_expansion.sql matches its published SHA-256 checksum', () => {
    const migration = readBytes(new URL('0002_search_expansion.sql', MIGRATIONS_DIR));

    expect(sha256(migration)).toBe(
      '58be7433522f67aaa5a50f7856c8cbde82c8a5ba6617b1484f73cda0e3afd8da',
    );
    expect(migration.length).toBe(18461);
  });

  it('contains the expected baseline marker objects', () => {
    const sql = readBytes(new URL('0001_baseline_schema.sql', MIGRATIONS_DIR)).toString('utf8');

    for (const marker of [
      'CREATE EXTENSION IF NOT EXISTS pgcrypto;',
      'CREATE EXTENSION IF NOT EXISTS citext;',
      'CREATE EXTENSION IF NOT EXISTS pg_trgm;',
      'CREATE EXTENSION IF NOT EXISTS unaccent;',
      'CREATE EXTENSION IF NOT EXISTS postgis;',
      'CREATE SCHEMA IF NOT EXISTS bw;',
      'CREATE TABLE bw.members (',
      'CREATE TABLE bw.locations (',
      'coordinates geography(Point,4326)',
      'CREATE TABLE bw.member_addresses (',
      'CREATE TABLE bw.member_profile_translations (',
      'CREATE TABLE bw.location_translations (',
      'CREATE TABLE bw.comments (',
      'CREATE TABLE bw.group_memberships (',
      'CREATE TABLE bw.member_language_levels (',
      'CREATE TABLE bw.member_photos (',
    ]) {
      expect(sql, `missing baseline marker: ${marker}`).toContain(marker);
    }
  });

  it('contains the expected search expansion marker objects', () => {
    const sql = readBytes(new URL('0002_search_expansion.sql', MIGRATIONS_DIR)).toString('utf8');

    for (const marker of [
      'CREATE EXTENSION IF NOT EXISTS pg_trgm;',
      'ADD COLUMN IF NOT EXISTS search_text text GENERATED ALWAYS AS',
      'ADD COLUMN IF NOT EXISTS search_vector_full tsvector GENERATED ALWAYS AS',
      'idx_members_search_text_trgm',
      'idx_members_search_vector_full_gin',
      'idx_member_addresses_active_location_member',
      'ADD COLUMN IF NOT EXISTS country_code text',
      'idx_location_translations_location_language',
      'ck_right_volunteers_level CHECK (level BETWEEN 0 AND 10)',
      'ck_member_flags_level CHECK (level BETWEEN 0 AND 10)',
      'fk_bw_profile_note_categories_note_id',
      'ADD COLUMN IF NOT EXISTS note_id integer',
      'BEGIN;',
      'COMMIT;',
    ]) {
      expect(sql, `missing search delta marker: ${marker}`).toContain(marker);
    }
  });

  it('documents apply order, PostgreSQL 16+/PostGIS requirement and published checksums', () => {
    const readme = readFileSync(new URL('README.md', MIGRATIONS_DIR), 'utf8');

    expect(readme).toMatch(/0001_baseline_schema\.sql/);
    expect(readme).toMatch(/0002_search_expansion\.sql/);
    expect(readme).toMatch(/PostgreSQL 16\+/);
    expect(readme).toMatch(/PostGIS/);
    expect(readme).toMatch(/postgis/i);
    expect(readme).toContain(
      '1c76b652bf475c3bcfd884f42031cf26d6afb302785bda5acf3f2c2cd1f7cf29',
    );
    expect(readme).toContain(
      '58be7433522f67aaa5a50f7856c8cbde82c8a5ba6617b1484f73cda0e3afd8da',
    );
  });

  it('resolves migration paths on disk', () => {
    expect(fileURLToPath(MIGRATIONS_DIR).endsWith('/backend/migrations/')).toBe(true);
  });
});
