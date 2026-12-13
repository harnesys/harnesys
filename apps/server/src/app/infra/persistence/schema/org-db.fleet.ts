import type { Generated } from 'kysely';

export interface NodeCommandsTable {
  org_id: string;
  id: string;
  node_id: string;
  command_json: string;
  created_at: string;
  status: Generated<string>;
  claimed_at: string | null;
  claimed_by: string | null;
}

export interface NodeSnapshotAcksTable {
  org_id: string;
  node_id: string;
  revision: number;
  status: string;
  updated_at: string;
}

export interface WorkerOrgOperationReceiptsTable {
  org_id: string;
  run_id: string;
  operation_id: string;
  result_json: string;
  created_at: string;
}

export interface PendingPlacementsTable {
  org_id: string;
  run_id: string;
  thread_id: string;
  profile_id: string;
  config_revision: Generated<number>;
  created_at: string;
  last_reason: string;
  attempt: Generated<number>;
  priority: Generated<number>;
  trigger_kind: string;
  trigger_id: string;
  expires_at: string | null;
  environment: string | null;
  payload_json: string;
  last_candidates_json: Generated<string>;
  claimed_by: string | null;
  claimed_at: string | null;
  claim_expires_at: string | null;
}

export interface RunAdmissionLeasesTable {
  run_id: string;
  org_id: string;
  agent_id: string;
  board_id: string | null;
  status_key: string | null;
  admitted_at: string;
}

export interface OrgExecutionReplicaTable {
  org_id: string;
  revision: number;
  schema_version: number;
  status: string;
  payload_json: string;
  accepted_at: string;
}

export interface PendingRunEventsTable {
  org_id: string;
  run_id: string;
  lease_epoch: number;
  seq: number;
  started_by_user_id: string | null;
  via: Generated<string>;
  on_node_id: string | null;
  payload_json: string;
  created_at: string;
  delivery_owner: string | null;
  delivery_expires_at: string | null;
}

export interface InvitesTable {
  org_id: string;
  id: string;
  code_hash: string;
  node_name: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}
