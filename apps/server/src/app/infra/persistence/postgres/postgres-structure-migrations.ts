import type { PostgresMigration } from './postgres-migration-runner.ts';

const NOW_SQL = `to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const STRUCTURE_MIGRATION: PostgresMigration = {
  version: '0043_structure',
  statements: [
    `ALTER TABLE departments ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'department'`,
    `ALTER TABLE departments ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT ''`,
    `CREATE TABLE IF NOT EXISTS department_members (
  org_id text NOT NULL,
  department_id text NOT NULL,
  actor_id text NOT NULL,
  role text NOT NULL,
  is_primary integer NOT NULL DEFAULT 0,
  joined_at text NOT NULL,
  PRIMARY KEY (org_id, department_id, actor_id),
  CONSTRAINT department_members_role_check CHECK (role IN ('lead', 'deputy', 'member')),
  CONSTRAINT department_members_department_fkey
    FOREIGN KEY (org_id, department_id)
    REFERENCES departments(org_id, id) ON DELETE CASCADE,
  CONSTRAINT department_members_actor_fkey
    FOREIGN KEY (org_id, actor_id)
    REFERENCES actors(org_id, id) ON DELETE CASCADE
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS department_members_one_lead
  ON department_members(org_id, department_id) WHERE role = 'lead'`,
    `CREATE UNIQUE INDEX IF NOT EXISTS department_members_one_primary
  ON department_members(org_id, actor_id) WHERE is_primary = 1`,
    `CREATE INDEX IF NOT EXISTS department_members_actor_idx
  ON department_members(org_id, actor_id)`,
    `ALTER TABLE agents ADD COLUMN IF NOT EXISTS owner_actor_id text
  REFERENCES actors(org_id, id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS agents_owner_actor_idx
  ON agents(org_id, owner_actor_id)`,
    `ALTER TABLE issue_boards ADD COLUMN IF NOT EXISTS department_id text
  REFERENCES departments(org_id, id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS issue_boards_department_idx
  ON issue_boards(org_id, department_id)`,
    `INSERT INTO actors
  (id, org_id, kind, ref_id, display_name, handle, avatar, color, status, listed, created_at, updated_at)
SELECT
  gen_random_uuid()::text,
  a.org_id,
  'agent',
  a.id,
  a.name,
  NULLIF(
    regexp_replace(
      regexp_replace(lower(btrim(a.name)), '[[:space:]_]+', '-', 'g'),
      '[^[:alnum:]._-]',
      '',
      'g'
    ),
    ''
  ),
  NULL,
  NULL,
  CASE WHEN a.status = 'archived' THEN 'inactive' ELSE 'active' END,
  CASE WHEN a.parent_id IS NULL THEN 1 ELSE 0 END,
  ${NOW_SQL},
  ${NOW_SQL}
FROM agents a
LEFT JOIN actors act
  ON act.org_id = a.org_id AND act.kind = 'agent' AND act.ref_id = a.id
WHERE act.id IS NULL`,
    `INSERT INTO department_members (org_id, department_id, actor_id, role, is_primary, joined_at)
SELECT d.org_id, d.id, act.id, 'lead', 0, ${NOW_SQL}
FROM departments d
JOIN actors act
  ON act.org_id = d.org_id AND act.kind = 'agent' AND act.ref_id = d.lead_agent_id
WHERE d.lead_agent_id IS NOT NULL AND d.lead_agent_id <> ''
ON CONFLICT (org_id, department_id, actor_id) DO UPDATE SET role = 'lead'`,
    `INSERT INTO department_members (org_id, department_id, actor_id, role, is_primary, joined_at)
SELECT a.org_id, a.department_id, act.id, 'member', 1, ${NOW_SQL}
FROM agents a
JOIN actors act
  ON act.org_id = a.org_id AND act.kind = 'agent' AND act.ref_id = a.id
JOIN departments d
  ON d.org_id = a.org_id AND d.id = a.department_id
WHERE a.department_id IS NOT NULL AND a.department_id <> ''
ON CONFLICT (org_id, department_id, actor_id) DO UPDATE SET is_primary = 1`,
    `ALTER TABLE departments DROP COLUMN IF EXISTS lead_agent_id`,
    `ALTER TABLE agents DROP COLUMN IF EXISTS department_id`,
  ],
};

export const ORG_STRUCTURE_MIGRATIONS: readonly PostgresMigration[] = [STRUCTURE_MIGRATION];
