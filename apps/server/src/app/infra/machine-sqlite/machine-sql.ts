export const CREATE_PRESETS_SQL = `
CREATE TABLE IF NOT EXISTS presets (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  origin TEXT NOT NULL,
  version TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  body TEXT NOT NULL,
  author TEXT,
  installed_from TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export const CREATE_EULA_CONSENTS_SQL = `
CREATE TABLE IF NOT EXISTS eula_consents (
  id TEXT PRIMARY KEY NOT NULL,
  accepted_at TEXT NOT NULL
);
`;

export const CREATE_PLUGIN_REGISTRIES_SQL = `
CREATE TABLE IF NOT EXISTS plugin_registries (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  source TEXT NOT NULL,
  path TEXT NOT NULL,
  revision TEXT,
  last_sync_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS plugin_registries_name_unique ON plugin_registries(name);
`;

export const CREATE_PLUGIN_CATALOG_ENTRIES_SQL = `
CREATE TABLE IF NOT EXISTS plugin_catalog_entries (
  id TEXT PRIMARY KEY NOT NULL,
  registry_id TEXT NOT NULL REFERENCES plugin_registries(id) ON DELETE CASCADE,
  plugin_name TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS plugin_catalog_entries_registry_plugin_unique
  ON plugin_catalog_entries(registry_id, plugin_name);
`;

export const CREATE_SOURCE_PATH_OWNERS_SQL = `
CREATE TABLE IF NOT EXISTS source_path_owners (
  host_id TEXT NOT NULL,
  path_key TEXT NOT NULL,
  org_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  PRIMARY KEY (host_id, path_key)
);
CREATE INDEX IF NOT EXISTS source_path_owners_org_idx ON source_path_owners(org_id);
`;

export function ensureMachineSchema(exec: (sql: string) => void): void {
  exec('PRAGMA foreign_keys = ON;');
  exec(CREATE_PRESETS_SQL);
  exec(CREATE_EULA_CONSENTS_SQL);
  exec(CREATE_PLUGIN_REGISTRIES_SQL);
  exec(CREATE_PLUGIN_CATALOG_ENTRIES_SQL);
  exec(CREATE_SOURCE_PATH_OWNERS_SQL);
}
