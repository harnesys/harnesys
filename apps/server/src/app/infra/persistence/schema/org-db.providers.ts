import type { Generated } from 'kysely';

export interface LlmProvidersTable {
  org_id: string;
  id: string;
  name: string;
  driver: string;
  api_url: string | null;
  api_key: string | null;
  headers: Generated<string>;
  enabled: boolean;
  max_concurrent: number | null;
  rate_limits: Generated<string>;
  created_at: string;
  updated_at: string;
}

export interface LlmModelsTable {
  org_id: string;
  id: string;
  provider_id: string;
  name: string;
  kind: string;
  metadata: Generated<string>;
  created_at: string;
  updated_at: string;
}

export interface ExecutionProfilesTable {
  org_id: string;
  id: string;
  name: string;
  system: Generated<boolean>;
  normalized_name: string;
  isolation: Generated<string>;
  docker_image: string | null;
  sandbox_policy: Generated<string>;
  created_at: string;
  updated_at: string;
}

export interface ExecutionProfileNodesTable {
  org_id: string;
  profile_id: string;
  node_id: string;
  created_at: string;
}

export interface OrgExecutionSettingsTable {
  org_id: string;
  default_profile_id: string | null;
  default_host_sandbox_mode: Generated<string>;
  updated_at: string;
}
