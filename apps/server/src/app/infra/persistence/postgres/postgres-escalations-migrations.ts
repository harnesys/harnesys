import type { PostgresMigration } from './postgres-migration-runner.ts';

const ESCALATIONS_MIGRATION: PostgresMigration = {
  version: '0046_escalations',
  statements: [
    `CREATE TABLE IF NOT EXISTS escalation_policies (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  department_id text,
  name text NOT NULL,
  event text NOT NULL,
  enabled integer NOT NULL DEFAULT 1,
  effective_from text NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  UNIQUE (org_id, id),
  CONSTRAINT escalation_policies_department_fkey
    FOREIGN KEY (org_id, department_id)
    REFERENCES departments(org_id, id) ON DELETE CASCADE
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS escalation_policies_org_event
  ON escalation_policies(org_id, event) WHERE department_id IS NULL`,
    `CREATE UNIQUE INDEX IF NOT EXISTS escalation_policies_dept_event
  ON escalation_policies(org_id, department_id, event) WHERE department_id IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS escalation_steps (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  policy_id text NOT NULL,
  position integer NOT NULL,
  after_minutes integer NOT NULL,
  target_kind text NOT NULL,
  target_id text,
  action_kind text NOT NULL,
  action_config text NOT NULL DEFAULT '{}',
  UNIQUE (org_id, policy_id, position),
  CONSTRAINT escalation_steps_policy_fkey
    FOREIGN KEY (org_id, policy_id)
    REFERENCES escalation_policies(org_id, id) ON DELETE CASCADE
)`,
    `CREATE TABLE IF NOT EXISTS escalation_events (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  policy_id text NOT NULL,
  policy_name text NOT NULL,
  step_id text NOT NULL,
  step_position integer NOT NULL,
  subject_kind text NOT NULL,
  subject_id text NOT NULL,
  anchor_at text NOT NULL,
  state text NOT NULL DEFAULT 'claimed'
    CHECK (state IN ('claimed','done','skipped','failed')),
  attempts integer NOT NULL DEFAULT 1,
  action_kind text NOT NULL,
  target_actor_id text,
  detail text,
  last_error text,
  claimed_at text NOT NULL,
  finished_at text,
  CONSTRAINT escalation_events_target_actor_fkey
    FOREIGN KEY (org_id, target_actor_id)
    REFERENCES actors(org_id, id) ON DELETE SET NULL
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS escalation_events_claim
  ON escalation_events(org_id, step_id, subject_kind, subject_id, anchor_at)`,
    `CREATE INDEX IF NOT EXISTS escalation_events_subject_idx
  ON escalation_events(org_id, subject_kind, subject_id, claimed_at)`,
    `CREATE INDEX IF NOT EXISTS escalation_events_stale_idx
  ON escalation_events(state, claimed_at)`,
    `CREATE INDEX IF NOT EXISTS issue_executions_issue_updated_idx
  ON issue_executions(org_id, issue_id, updated_at)`,
    `CREATE INDEX IF NOT EXISTS issues_open_unassigned_idx
  ON issues(org_id, updated_at)
  WHERE assignee_actor_id IS NULL AND closed_at IS NULL AND archived_at IS NULL`,
  ],
};

export const ORG_ESCALATIONS_MIGRATIONS: readonly PostgresMigration[] = [ESCALATIONS_MIGRATION];
