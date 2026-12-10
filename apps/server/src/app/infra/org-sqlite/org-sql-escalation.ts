export { CREATE_ISSUE_EXECUTIONS_ISSUE_UPDATED_INDEX_SQL } from './org-sql.ts';
export { CREATE_ISSUES_OPEN_UNASSIGNED_INDEX_SQL } from './org-sql-issues.ts';

export const CREATE_ESCALATION_POLICIES_SQL = `
CREATE TABLE IF NOT EXISTS escalation_policies (
  id             TEXT PRIMARY KEY,
  org_id         TEXT NOT NULL,
  department_id  TEXT REFERENCES departments(id) ON DELETE CASCADE,
  board_id       TEXT REFERENCES issue_boards(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  event          TEXT NOT NULL,
  status_keys    TEXT,
  enabled        INTEGER NOT NULL DEFAULT 1,
  effective_from TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS escalation_policies_org_event
  ON escalation_policies(org_id, event) WHERE department_id IS NULL AND event != 'issue.status_aged';
CREATE UNIQUE INDEX IF NOT EXISTS escalation_policies_dept_event
  ON escalation_policies(org_id, department_id, event) WHERE department_id IS NOT NULL AND event != 'issue.status_aged';
`;

export const CREATE_ESCALATION_STEPS_SQL = `
CREATE TABLE IF NOT EXISTS escalation_steps (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL,
  policy_id     TEXT NOT NULL REFERENCES escalation_policies(id) ON DELETE CASCADE,
  position      INTEGER NOT NULL,
  after_minutes INTEGER NOT NULL,
  target_kind   TEXT NOT NULL,
  target_id     TEXT,
  action_kind   TEXT NOT NULL,
  action_config TEXT NOT NULL DEFAULT '{}',
  UNIQUE (org_id, policy_id, position)
);
`;

export const CREATE_ESCALATION_EVENTS_SQL = `
CREATE TABLE IF NOT EXISTS escalation_events (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  policy_id       TEXT NOT NULL,
  policy_name     TEXT NOT NULL,
  step_id         TEXT NOT NULL,
  step_position   INTEGER NOT NULL,
  subject_kind    TEXT NOT NULL,
  subject_id      TEXT NOT NULL,
  anchor_at       TEXT NOT NULL,
  state           TEXT NOT NULL DEFAULT 'claimed'
                  CHECK (state IN ('claimed','done','skipped','failed')),
  attempts        INTEGER NOT NULL DEFAULT 1,
  action_kind     TEXT NOT NULL,
  target_actor_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
  detail          TEXT,
  last_error      TEXT,
  claimed_at      TEXT NOT NULL,
  finished_at     TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS escalation_events_claim
  ON escalation_events(org_id, step_id, subject_kind, subject_id, anchor_at);
CREATE INDEX IF NOT EXISTS escalation_events_subject_idx
  ON escalation_events(org_id, subject_kind, subject_id, claimed_at);
CREATE INDEX IF NOT EXISTS escalation_events_stale_idx ON escalation_events(state, claimed_at);
`;

export const CREATE_ESCALATION_SEED_STATE_SQL = `
CREATE TABLE IF NOT EXISTS escalation_seed_state (
  org_id    TEXT PRIMARY KEY,
  seeded_at TEXT NOT NULL
);
`;

export const CREATE_ESCALATION_SCHEMA_SQL = `
${CREATE_ESCALATION_POLICIES_SQL}
${CREATE_ESCALATION_STEPS_SQL}
${CREATE_ESCALATION_EVENTS_SQL}
${CREATE_ESCALATION_SEED_STATE_SQL}
`;
