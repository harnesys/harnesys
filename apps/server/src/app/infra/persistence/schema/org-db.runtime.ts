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
  start_thread_seq: Generated<number>;
  end_thread_seq: number | null;
  root_run_id: string | null;
  started_by_user_id: string | null;
  via: Generated<string>;
  on_node_id: string | null;
  environment: string | null;
  purpose: string | null;
  trigger_instance_id: string | null;
  stop_reason: string | null;
  started_at: string | null;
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
  org_id: string;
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
  visibility: Generated<string>;
  dm_key: string | null;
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
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ThreadMembersTable {
  org_id: string;
  thread_id: string;
  actor_id: string;
  role: Generated<string>;
  joined_at: string;
}

export interface ThreadReadStatesTable {
  org_id: string;
  thread_id: string;
  actor_id: string;
  last_seen_at: string;
  muted_at: string | null;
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
  mentioned_actor_ids: string | null;
  target_run_id: string | null;
  queued_at: string;
  delivered_at: string | null;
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

export interface OrgAuditTable {
  org_id: string;
  id: string;
  at: string;
  actor_kind: string;
  actor_id: string;
  via_node_id: string | null;
  action: string;
  resource: string;
  result: string;
}

export interface SignalsTable {
  org_id: string;
  key: string;
  fired_at: string;
}

export interface CompactionRequestsTable {
  org_id: string;
  request_id: string;
  thread_id: string;
  target_run_id: string;
  status: string;
  outcome_json: string | null;
  queued_at: string;
  settled_at: string | null;
}

export interface SourceOperationGrantsTable {
  org_id: string;
  operation_id: string;
  node_id: string;
  source_id: string;
  cred_ref: string;
  expires_at: string;
  consumed_at: string | null;
}

export interface SourceWriteLeasesTable {
  org_id: string;
  source_id: string;
  run_id: string;
  node_id: string;
  lease_epoch: Generated<number>;
  expires_at: string;
}

export interface OrgConfigRevisionsTable {
  org_id: string;
  revision: Generated<number>;
  content_hash: Generated<string>;
  updated_at: string;
}

export interface ModelUsageTables {
  model_concurrency_leases: ModelConcurrencyLeasesTable;
  model_quota_windows: ModelQuotaWindowsTable;
  model_quota_reservations: ModelQuotaReservationsTable;
}

export interface ModelConcurrencyLeasesTable {
  org_id: string;
  owner_id: string;
  lease_id: string;
  provider_key: string;
  model_key: string;
  expires_at: string;
}

export interface ModelQuotaWindowsTable {
  org_id: string;
  model_key: string;
  bucket: string;
  window_start: number;
  requests: Generated<number>;
  tokens: Generated<number>;
  reserved_requests: Generated<number>;
  reserved_tokens: Generated<number>;
}

export interface ModelQuotaReservationsTable {
  org_id: string;
  reservation_id: string;
  model_key: string;
  est_tokens: number;
  buckets: string;
  created_at: string;
}
