import type { Generated } from 'kysely';

export interface RunsTable {
  run_id: string;
  org_id: string;
  thread_id: string;
  agent_id: string | null;
  agent_name: string;
  status: string;
  interrupt_id: string | null;
  wait_fire_at: number | null;
  wake_key: string | null;
  parent_run_id: string | null;
  attempt: Generated<number>;
  lease_instance_id: string | null;
  lease_expires_at: number | null;
  lease_epoch: Generated<number>;
  last_seq: Generated<number>;
  started_by_user_id: string | null;
  via: Generated<string>;
  on_node_id: string | null;
  environment: string | null;
  purpose: string | null;
  created_at: string;
  updated_at: string;
}

export interface RunEventsTable {
  org_id: string;
  thread_id: string;
  thread_seq: number;
  run_id: string | null;
  seq: number | null;
  type: string;
  timestamp: number;
  metadata: string | null;
  client_event_id: string | null;
  conversational: Generated<number>;
}

export interface RunSnapshotsTable {
  run_id: string;
  session_id: string;
  snapshot: string;
  status: string;
  runtime_version: string;
  updated_at: number;
}

export interface EventClaimsTable {
  run_id: string;
  org_id: string;
  node_id: string;
  lease_epoch: Generated<number>;
  lease_until: string;
  token: string;
  done_at: string | null;
}

export interface ThreadsTable {
  id: string;
  org_id: string;
  title: string;
  kind: Generated<string>;
  auto_reply_agent_id: string | null;
  policy: Generated<string>;
  last_thread_seq: Generated<number>;
  conversation_count: Generated<number>;
  parent_thread_id: string | null;
  fork_at: string | null;
  inherited_event_count: Generated<string>;
  metadata: Generated<string>;
  issue_id: string | null;
  run_profile_id: string | null;
  run_directory: string | null;
  workspace_ref: string | null;
  created_at: string;
  updated_at: string;
  last_read_at: string;
}

export interface AttachmentsTable {
  id: string;
  org_id: string;
  thread_id: string;
  name: string;
  media_type: string;
  kind: Generated<string>;
  size_bytes: Generated<number>;
  path: string | null;
  created_at: string;
}

export interface ThreadLogDeletionsTable {
  org_id: string;
  thread_id: string;
  from_thread_seq: number;
  to_thread_seq: number;
  deleted_at: number;
}

export interface ThreadMessageQueueTable {
  item_id: string;
  org_id: string;
  thread_id: string;
  thread_seq: number | null;
  target_agent_id: string | null;
  text: string | null;
  attachments: string | null;
  origin: string | null;
  client_event_id: string | null;
  mode: string | null;
  quote: string | null;
  target_run_id: string | null;
  queued_at: string;
  delivered_at: string | null;
}

export interface ThreadAgentsTable {
  org_id: string;
  thread_id: string;
  agent_id: string;
  created_at: string;
}

export interface ThreadParticipantsTable {
  id: string;
  org_id: string;
  thread_id: string;
  provider: string;
  provider_user_id: string;
  display_name: string;
  username: string | null;
  role: Generated<string>;
  first_seen_at: string;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ThreadPlansTable {
  org_id: string;
  thread_id: string;
  snapshot_json: Generated<string>;
  created_at: Generated<string>;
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

export interface SecretsTable {
  org_id: string;
  key: string;
  ciphertext: Uint8Array;
  iv: Uint8Array;
  tag: Uint8Array;
  key_version: Generated<number>;
  created_at: string;
  updated_at: string;
}

export interface UsageTable {
  id: string;
  org_id: string;
  ts: string;
  project_id: string | null;
  agent_id: string | null;
  run_id: string;
  model: string;
  model_id: string | null;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  reasoning_tokens: number | null;
  images: number | null;
  cost_usd: Generated<number>;
  pricing_source: Generated<string>;
}

export interface BudgetMarksTable {
  org_id: string;
  entity_id: string;
  scope: string;
  percent: number;
  marked_at: string;
}

export interface PriceOverridesTable {
  org_id: string;
  model_id: string;
  input_per_1m: number;
  output_per_1m: number;
}

export interface NotificationsTable {
  id: string;
  org_id: string;
  channel: string;
  title: string;
  text: string;
  fields_json: Generated<string>;
  read_at: string | null;
  created_at: string;
  source_instance_id: string | null;
}

export interface LlmProvidersTable {
  org_id: string;
  id: string;
  name: string;
  driver: string;
  api_url: string | null;
  api_key: string | null;
  headers: Generated<string>;
  enabled: boolean;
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
  updated_at: string;
}

export interface OrgTicketKeysTable {
  org_id: string;
  key: string;
  created_at: string;
  rotated_at: string | null;
}

export interface OrgsTable {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface NodesTable {
  org_id: string;
  id: string;
  name: string;
  role: string;
  token_hash: string | null;
  last_seen_at: string | null;
  status: Generated<string>;
  enrolled_at: string;
  disk_free_bytes: number | null;
  disk_total_bytes: number | null;
  docker_available: boolean | null;
}

export interface OrgDB {
  runs: RunsTable;
  run_events: RunEventsTable;
  event_claims: EventClaimsTable;
  run_snapshots: RunSnapshotsTable;
  threads: ThreadsTable;
  attachments: AttachmentsTable;
  thread_agents: ThreadAgentsTable;
  thread_participants: ThreadParticipantsTable;
  thread_plans: ThreadPlansTable;
  thread_log_deletions: ThreadLogDeletionsTable;
  thread_message_queue: ThreadMessageQueueTable;
  source_materializations: SourceMaterializationsTable;
  secrets: SecretsTable;
  usage: UsageTable;
  budget_marks: BudgetMarksTable;
  price_overrides: PriceOverridesTable;
  notifications: NotificationsTable;
  org_ticket_keys: OrgTicketKeysTable;
  llm_providers: LlmProvidersTable;
  llm_models: LlmModelsTable;
  execution_profiles: ExecutionProfilesTable;
  execution_profile_nodes: ExecutionProfileNodesTable;
  org_execution_settings: OrgExecutionSettingsTable;
  orgs: OrgsTable;
  nodes: NodesTable;
}
