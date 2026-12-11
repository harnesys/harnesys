import type { Kysely } from 'kysely';
import type { MachineDB } from '../schema/machine-db.ts';
import { type PostgresMigration, runPostgresMigrations } from './postgres-migration-runner.ts';

const MACHINE_MIGRATION_LOCK_NAME = 'harnesys_machine_schema_migrations';

const MACHINE_GLOBAL_MIGRATION: PostgresMigration = {
  version: '0012_machine_global',
  statements: [
    `CREATE TABLE IF NOT EXISTS presets (
  id text PRIMARY KEY,
  kind text NOT NULL,
  origin text NOT NULL,
  version text NOT NULL,
  name text NOT NULL,
  description text,
  body text NOT NULL,
  author text,
  installed_from text,
  tags text NOT NULL DEFAULT '[]',
  created_at text NOT NULL,
  updated_at text NOT NULL
)`,
    `CREATE TABLE IF NOT EXISTS eula_consents (
  id text PRIMARY KEY,
  accepted_at text NOT NULL
)`,
    `CREATE TABLE IF NOT EXISTS plugin_registries (
  id text PRIMARY KEY,
  name text NOT NULL,
  kind text NOT NULL,
  source text NOT NULL,
  path text NOT NULL,
  revision text,
  last_sync_at text,
  last_error text,
  created_at text NOT NULL,
  updated_at text NOT NULL
)`,
    'CREATE UNIQUE INDEX IF NOT EXISTS plugin_registries_name_unique ON plugin_registries(name)',
    `CREATE TABLE IF NOT EXISTS plugin_catalog_entries (
  id text PRIMARY KEY,
  registry_id text NOT NULL REFERENCES plugin_registries(id) ON DELETE CASCADE,
  plugin_name text NOT NULL,
  payload text NOT NULL,
  updated_at text NOT NULL
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS plugin_catalog_entries_registry_plugin_unique
  ON plugin_catalog_entries(registry_id, plugin_name)`,
  ],
};

const MACHINE_SOURCE_PATH_OWNERS_MIGRATION: PostgresMigration = {
  version: '0013_source_path_owners',
  statements: [
    `CREATE TABLE IF NOT EXISTS source_path_owners (
  host_id text NOT NULL,
  path_key text NOT NULL,
  org_id text NOT NULL,
  source_id text NOT NULL,
  PRIMARY KEY (host_id, path_key)
)`,
    'CREATE INDEX IF NOT EXISTS source_path_owners_org_idx ON source_path_owners(org_id)',
  ],
};

const MACHINE_SCHEMA_MIGRATIONS: readonly PostgresMigration[] = [
  MACHINE_GLOBAL_MIGRATION,
  MACHINE_SOURCE_PATH_OWNERS_MIGRATION,
];

export async function migrateMachineSchema(database: Kysely<MachineDB>): Promise<void> {
  await runPostgresMigrations(
    database,
    'machine_schema_migrations',
    MACHINE_MIGRATION_LOCK_NAME,
    MACHINE_SCHEMA_MIGRATIONS,
  );
}
