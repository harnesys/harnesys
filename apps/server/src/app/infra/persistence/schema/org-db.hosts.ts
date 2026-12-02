export interface HostConnectionsTable {
  id: string;
  org_id: string;
  name: string;
  description: string;
  transport: string;
  config_json: string;
  host_keys_json: string;
  node_id: string | null;
  fleet_json: string | null;
  facts_json: string | null;
  status_json: string;
  created_at: string;
  updated_at: string;
}

export interface HostJobsTable {
  id: string;
  org_id: string;
  host_id: string;
  kind: string;
  state: string;
  steps_json: string;
  log_text: string;
  seq: number;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}
