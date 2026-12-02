import type { Generated } from 'kysely';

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
