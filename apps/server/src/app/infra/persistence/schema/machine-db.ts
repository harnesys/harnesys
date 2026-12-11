export interface PresetsTable {
  id: string;
  kind: string;
  origin: string;
  version: string;
  name: string;
  description: string | null;
  body: string;
  author: string | null;
  installed_from: string | null;
  tags: string;
  created_at: string;
  updated_at: string;
}

export interface EulaConsentsTable {
  id: string;
  accepted_at: string;
}

export interface PluginRegistriesTable {
  id: string;
  name: string;
  kind: string;
  source: string;
  path: string;
  revision: string | null;
  last_sync_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface PluginCatalogEntriesTable {
  id: string;
  registry_id: string;
  plugin_name: string;
  payload: string;
  updated_at: string;
}

export interface SourcePathOwnersTable {
  host_id: string;
  path_key: string;
  org_id: string;
  source_id: string;
}

export interface MachineDB {
  presets: PresetsTable;
  eula_consents: EulaConsentsTable;
  plugin_registries: PluginRegistriesTable;
  plugin_catalog_entries: PluginCatalogEntriesTable;
  source_path_owners: SourcePathOwnersTable;
}
