import type { Generated } from 'kysely';

export interface SourcesTable {
  id: string;
  org_id: string;
  name: string;
  description: string | null;
  distribution_json: string;
  ui_visibility: Generated<string>;
  managed: Generated<number>;
  lsp_json: string | null;
  vcs_json: string | null;
  availability_json: Generated<string>;
  created_at: string;
  updated_at: string;
}

export interface SourceMaterializationsTable {
  org_id: string;
  source_id: string;
  host_id: string;
  origin: string;
  local_path: string | null;
  state: string;
  last_error: string | null;
  revision: Generated<number>;
  updated_at: string;
  last_conflict_paths: Generated<string>;
  refresh_required: Generated<number>;
}

export interface SourceMaterializationProjectionsTable {
  org_id: string;
  source_id: string;
  host_id: string;
  state: string;
  revision: number;
  last_confirmed_at: string;
  last_error_code: string | null;
  last_conflict_paths: Generated<string>;
  refresh_required: Generated<number>;
}

export interface RepositoryWorktreesTable {
  id: string;
  org_id: string;
  source_id: string;
  host_id: string;
  branch: string;
  base_commit: string | null;
  state: string;
  active_run_id: string | null;
  operation_id: string;
  issue_id: string | null;
  last_error_code: string | null;
  created_at: string;
  updated_at: string;
}

export interface PermissionRulesTable {
  id: string;
  org_id: string;
  agent_id: string | null;
  host_id: string | null;
  kind: string;
  pattern: string;
  action: string | null;
  effect: string;
  decided_by: string | null;
  created_at: string;
  updated_at: string;
}
