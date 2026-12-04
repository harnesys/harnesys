import { SEED_USER_ACTORS_SQL } from './postgres-actors-migrations.ts';
import type { PostgresMigration } from './postgres-migration-runner.ts';

const ASSIGNMENTS_MIGRATION: PostgresMigration = {
  version: '0045_assignments',
  statements: [
    SEED_USER_ACTORS_SQL,
    `CREATE TABLE IF NOT EXISTS issue_assignments (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  issue_id text NOT NULL,
  from_actor_id text,
  to_actor_id text,
  by_actor_id text,
  reason text NOT NULL,
  rule_id text,
  escalation_event_id text,
  note text,
  created_at text NOT NULL,
  CONSTRAINT issue_assignments_issue_fkey
    FOREIGN KEY (org_id, issue_id) REFERENCES issues(org_id, id) ON DELETE CASCADE,
  CONSTRAINT issue_assignments_from_actor_fkey
    FOREIGN KEY (org_id, from_actor_id) REFERENCES actors(org_id, id) ON DELETE SET NULL,
  CONSTRAINT issue_assignments_to_actor_fkey
    FOREIGN KEY (org_id, to_actor_id) REFERENCES actors(org_id, id) ON DELETE SET NULL,
  CONSTRAINT issue_assignments_by_actor_fkey
    FOREIGN KEY (org_id, by_actor_id) REFERENCES actors(org_id, id) ON DELETE SET NULL
)`,
    `ALTER TABLE issues ADD COLUMN IF NOT EXISTS assignee_actor_id text
  REFERENCES actors(org_id, id) ON DELETE SET NULL`,
    `ALTER TABLE issues ADD COLUMN IF NOT EXISTS assigned_by_actor_id text
  REFERENCES actors(org_id, id) ON DELETE SET NULL`,
    `ALTER TABLE issues ADD COLUMN IF NOT EXISTS assigned_at text`,
    `ALTER TABLE issues ADD COLUMN IF NOT EXISTS created_by_actor_id text
  REFERENCES actors(org_id, id) ON DELETE SET NULL`,
    `UPDATE issues i
  SET assignee_actor_id = a.id,
      assigned_at = i.updated_at
  FROM actors a
  WHERE a.org_id = i.org_id
    AND a.kind = 'agent'
    AND a.ref_id = i.assignee_agent_id
    AND i.assignee_agent_id IS NOT NULL
    AND i.assignee_actor_id IS NULL`,
    `INSERT INTO issue_assignments
  (id, org_id, issue_id, from_actor_id, to_actor_id, by_actor_id, reason, rule_id,
   escalation_event_id, note, created_at)
SELECT gen_random_uuid()::text, i.org_id, i.id, NULL, a.id, NULL, 'manual', NULL, NULL,
       'backfilled', i.updated_at
FROM issues i
JOIN actors a
  ON a.org_id = i.org_id AND a.kind = 'agent' AND a.ref_id = i.assignee_agent_id
WHERE i.assignee_agent_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM issue_assignments ia
    WHERE ia.org_id = i.org_id AND ia.issue_id = i.id
      AND ia.reason = 'manual' AND ia.note = 'backfilled'
  )`,
    `CREATE INDEX IF NOT EXISTS issues_assignee_actor_idx
  ON issues(org_id, assignee_actor_id)`,
    `DROP INDEX IF EXISTS issues_assignee_idx`,
    `ALTER TABLE issues DROP COLUMN IF EXISTS assignee_agent_id`,
    `CREATE INDEX IF NOT EXISTS issue_assignments_issue_idx
  ON issue_assignments(org_id, issue_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS issue_assignments_to_actor_idx
  ON issue_assignments(org_id, to_actor_id, created_at)`,
    `ALTER TABLE board_rules ADD COLUMN IF NOT EXISTS created_by_actor_id text
  REFERENCES actors(org_id, id) ON DELETE SET NULL`,
    `UPDATE board_rules r
  SET created_by_actor_id = a.id
  FROM actors a
  WHERE a.org_id = r.org_id
    AND a.kind = 'user'
    AND a.ref_id = r.created_by_user_id
    AND r.created_by_user_id IS NOT NULL
    AND r.created_by_actor_id IS NULL`,
  ],
};

export const ORG_ASSIGNMENTS_MIGRATIONS: readonly PostgresMigration[] = [ASSIGNMENTS_MIGRATION];
