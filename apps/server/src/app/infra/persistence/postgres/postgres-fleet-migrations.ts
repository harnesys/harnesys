import type { PostgresMigration } from './postgres-migration-runner.ts';

const ORG_FLEET_NODE_COMMANDS_MIGRATION: PostgresMigration = {
  version: '0030_node_commands_acks',
  statements: [
    `CREATE TABLE IF NOT EXISTS node_commands (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  id text NOT NULL,
  node_id text NOT NULL,
  command_json text NOT NULL,
  created_at text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  claimed_at text,
  claimed_by text,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS node_commands_node_idx
  ON node_commands(org_id, node_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS node_commands_status_idx
  ON node_commands(org_id, node_id, status, created_at)`,
    `CREATE TABLE IF NOT EXISTS node_snapshot_acks (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  node_id text NOT NULL,
  revision integer NOT NULL,
  status text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, node_id)
)`,
  ],
};

const ORG_FLEET_PLACEMENTS_EVENTS_MIGRATION: PostgresMigration = {
  version: '0031_pending_placement_run_events',
  statements: [
    `CREATE TABLE IF NOT EXISTS pending_placements (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  run_id text NOT NULL,
  thread_id text NOT NULL,
  profile_id text NOT NULL,
  config_revision integer NOT NULL DEFAULT 0,
  created_at text NOT NULL,
  last_reason text NOT NULL,
  attempt integer NOT NULL DEFAULT 0,
  priority integer NOT NULL DEFAULT 3,
  trigger_kind text NOT NULL,
  trigger_id text NOT NULL,
  expires_at text,
  environment text,
  payload_json text NOT NULL,
  last_candidates_json text NOT NULL DEFAULT '[]',
  claimed_by text,
  claimed_at text,
  claim_expires_at text,
  PRIMARY KEY (org_id, run_id)
)`,
    `CREATE INDEX IF NOT EXISTS pending_placements_profile_idx
  ON pending_placements(org_id, profile_id, created_at, run_id)`,
    `CREATE TABLE IF NOT EXISTS pending_run_events (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  run_id text NOT NULL,
  lease_epoch integer NOT NULL,
  seq integer NOT NULL,
  started_by_user_id text,
  via text NOT NULL DEFAULT 'direct',
  on_node_id text,
  payload_json text NOT NULL,
  created_at text NOT NULL,
  delivery_owner text,
  delivery_expires_at text,
  PRIMARY KEY (org_id, run_id, lease_epoch, seq)
)`,
    `CREATE INDEX IF NOT EXISTS pending_run_events_run_idx
  ON pending_run_events(org_id, run_id, lease_epoch, seq)`,
    `CREATE INDEX IF NOT EXISTS pending_run_events_delivery_idx
  ON pending_run_events(org_id, delivery_expires_at)`,
  ],
};

const ORG_FLEET_REPLICA_INVITES_MIGRATION: PostgresMigration = {
  version: '0032_execution_replica_invites',
  statements: [
    `CREATE TABLE IF NOT EXISTS org_execution_replica (
  org_id text PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  schema_version integer NOT NULL,
  status text NOT NULL,
  payload_json text NOT NULL,
  accepted_at text NOT NULL
)`,
    `CREATE TABLE IF NOT EXISTS invites (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  id text NOT NULL,
  code_hash text NOT NULL,
  node_name text NOT NULL,
  expires_at text NOT NULL,
  used_at text,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS invites_code_hash_unique
  ON invites(org_id, code_hash)`,
  ],
};

const ORG_FLEET_WORKER_RECEIPTS_MIGRATION: PostgresMigration = {
  version: '0034_worker_operation_receipts',
  statements: [
    `CREATE TABLE IF NOT EXISTS worker_org_operation_receipts (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  run_id text NOT NULL,
  operation_id text NOT NULL,
  result_json text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, run_id, operation_id)
)`,
  ],
};

const ORG_FLEET_MANAGER_TAIL_MIGRATION: PostgresMigration = {
  version: '0033_manager_tail',
  statements: [
    `CREATE INDEX IF NOT EXISTS run_events_tail_idx
  ON run_events(org_id, thread_id, timestamp DESC, seq DESC)`,
  ],
};

export const ORG_FLEET_MIGRATIONS: readonly PostgresMigration[] = [
  ORG_FLEET_NODE_COMMANDS_MIGRATION,
  ORG_FLEET_PLACEMENTS_EVENTS_MIGRATION,
  ORG_FLEET_REPLICA_INVITES_MIGRATION,
  ORG_FLEET_MANAGER_TAIL_MIGRATION,
  ORG_FLEET_WORKER_RECEIPTS_MIGRATION,
];
