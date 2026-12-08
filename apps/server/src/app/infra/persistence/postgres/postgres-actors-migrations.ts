import type { PostgresMigration } from './postgres-migration-runner.ts';

export const SEED_USER_ACTORS_SQL = `DO $do$
BEGIN
  IF to_regclass('memberships') IS NULL OR to_regclass('users') IS NULL THEN
    RETURN;
  END IF;
  EXECUTE $seed$
    INSERT INTO actors
      (org_id, id, kind, ref_id, display_name, handle, avatar, color, status, listed,
       created_at, updated_at)
    SELECT
      m.org_id,
      md5(m.org_id || ':user:' || u.id),
      'user',
      u.id,
      u.name,
      NULLIF(
        btrim(
          lower(
            regexp_replace(
              regexp_replace(u.login, '[[:space:]_]+', '-', 'g'),
              '[^[:alnum:]._-]+', '', 'g'
            )
          ),
          '-'
        ),
        ''
      ),
      u.avatar,
      u.color,
      'active',
      1,
      to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    FROM memberships m
    JOIN users u ON u.id = m.user_id
    ON CONFLICT (org_id, kind, ref_id) DO NOTHING
  $seed$;
END
$do$;`;

const ORG_ACTORS_MIGRATION: PostgresMigration = {
  version: '0042_actors',
  statements: [
    `CREATE TABLE IF NOT EXISTS actors (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  id text NOT NULL,
  kind text NOT NULL,
  ref_id text NOT NULL,
  display_name text NOT NULL,
  handle text,
  avatar text,
  color text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'departed')),
  listed integer NOT NULL DEFAULT 1,
  last_seen_at text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS actors_id_unique
  ON actors(id)`,
    `CREATE INDEX IF NOT EXISTS actors_org_kind_ref_unique
  ON actors(org_id, kind, ref_id)`,
    `CREATE INDEX IF NOT EXISTS actors_org_kind_status_idx
  ON actors(org_id, kind, status)`,
    `CREATE INDEX IF NOT EXISTS actors_org_display_idx
  ON actors(org_id, display_name)`,
    SEED_USER_ACTORS_SQL,
  ],
};

// 0042 declared actors_org_kind_ref_unique as a plain index; every actor upsert
// targets ON CONFLICT (org_id, kind, ref_id), which Postgres rejects without a
// unique index (42P10). Databases migrated before this version carry the wrong one.
const ACTORS_KIND_REF_UNIQUE_MIGRATION: PostgresMigration = {
  version: '0058_actors_org_kind_ref_unique',
  statements: [
    `DROP INDEX IF EXISTS actors_org_kind_ref_unique`,
    `CREATE UNIQUE INDEX IF NOT EXISTS actors_org_kind_ref_unique
  ON actors(org_id, kind, ref_id)`,
  ],
};

const ACTOR_LAST_SEEN_MIGRATION: PostgresMigration = {
  version: '0059_actor_last_seen',
  statements: ['ALTER TABLE actors ADD COLUMN IF NOT EXISTS last_seen_at text'],
};

export const ORG_ACTOR_MIGRATIONS: readonly PostgresMigration[] = [
  ORG_ACTORS_MIGRATION,
  ACTORS_KIND_REF_UNIQUE_MIGRATION,
  ACTOR_LAST_SEEN_MIGRATION,
];
