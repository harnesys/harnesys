export interface PluginsTable {
  id: string;
  org_id: string;
  name: string;
  source: string;
  revision: string;
  path: string;
  data_path: string;
  format: string | null;
  grants: string;
  options: string;
  registry_id: string | null;
  catalog_plugin_name: string | null;
  installed_at: string;
  updated_at: string;
}

export interface PluginApprovalsTable {
  org_id: string;
  plugin_name: string;
  server_id: string;
  approved_at: string;
}

export interface PluginServerStateTable {
  plugin_name: string;
  server_id: string;
  org_id: string;
  disabled_at: string;
}
