import type { Database } from 'bun:sqlite';
import { mentionSlug } from '../../domain/thread/responder-policy.ts';
import { backupOrgDatabase, ORG_MIGRATION_BACKUP_KEEP } from './org-migration-backup.ts';
import { CREATE_DEPARTMENT_MEMBERS_SQL } from './org-sql.ts';

export const STRUCTURE_MIGRATION_VERSION = '0043_structure';
export const STRUCTURE_BACKUP_KEEP = ORG_MIGRATION_BACKUP_KEEP;

export interface StructureMigrationCounts {
  actorsCreated: number;
  leadMemberships: number;
  primaryMemberships: number;
  skippedLeadRefs: number;
  skippedPrimaryRefs: number;
}

interface AgentBackfillRow {
  id: string;
  org_id: string;
  name: string;
  status: string;
  parent_id: string | null;
  config: string;
}

interface DepartmentLeadRow {
  id: string;
  org_id: string;
  name: string;
  lead_agent_id: string;
}

interface AgentDepartmentRow {
  id: string;
  org_id: string;
  department_id: string;
}

export function structureMigrationNeedsBackup(sqlite: Database): boolean {
  return (
    hasColumn(sqlite, 'departments', 'lead_agent_id') ||
    hasColumn(sqlite, 'agents', 'department_id')
  );
}

export function prepareStructureMigration(sqlite: Database, orgId: string): void {
  if (!structureMigrationNeedsBackup(sqlite)) {
    return;
  }
  backupOrgDatabase(sqlite, orgId);
}

export function applyStructureMigration(sqlite: Database): StructureMigrationCounts {
  sqlite.exec(CREATE_DEPARTMENT_MEMBERS_SQL);
  addColumnIfMissing(sqlite, 'departments', 'kind', `TEXT NOT NULL DEFAULT 'department'`);
  addColumnIfMissing(sqlite, 'departments', 'description', `TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(
    sqlite,
    'agents',
    'owner_actor_id',
    'TEXT REFERENCES actors(id) ON DELETE SET NULL',
  );
  addColumnIfMissing(
    sqlite,
    'issue_boards',
    'department_id',
    'TEXT REFERENCES departments(id) ON DELETE SET NULL',
  );
  sqlite.exec(
    'CREATE INDEX IF NOT EXISTS agents_owner_actor_idx ON agents(org_id, owner_actor_id)',
  );
  sqlite.exec(
    'CREATE INDEX IF NOT EXISTS issue_boards_department_idx ON issue_boards(org_id, department_id)',
  );
  const counts: StructureMigrationCounts = {
    actorsCreated: backfillActors(sqlite),
    leadMemberships: 0,
    primaryMemberships: 0,
    skippedLeadRefs: 0,
    skippedPrimaryRefs: 0,
  };
  if (hasColumn(sqlite, 'departments', 'lead_agent_id')) {
    backfillLeadMemberships(sqlite, counts);
  }
  if (hasColumn(sqlite, 'agents', 'department_id')) {
    backfillPrimaryMemberships(sqlite, counts);
  }
  assertSingleRow(sqlite, 'lead');
  assertSingleRow(sqlite, 'primary');
  dropColumnIfPresent(sqlite, 'departments', 'lead_agent_id');
  dropColumnIfPresent(sqlite, 'agents', 'department_id');
  return counts;
}

function backfillActors(sqlite: Database): number {
  const rows = sqlite
    .query(
      `SELECT a.id, a.org_id, a.name, a.status, a.parent_id, a.config
       FROM agents a
       LEFT JOIN actors act
         ON act.org_id = a.org_id AND act.kind = 'agent' AND act.ref_id = a.id
       WHERE act.id IS NULL`,
    )
    .all() as AgentBackfillRow[];
  const now = new Date().toISOString();
  const insert = sqlite.prepare(
    `INSERT INTO actors
       (id, org_id, kind, ref_id, display_name, handle, avatar, color, status, listed, created_at, updated_at)
     VALUES (?, ?, 'agent', ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
  );
  let created = 0;
  for (const row of rows) {
    const color = colorOf(row.config);
    const handle = mentionSlug(row.name);
    insert.run(
      crypto.randomUUID(),
      row.org_id,
      row.id,
      row.name,
      handle.length === 0 ? null : handle,
      color,
      row.status === 'archived' ? 'inactive' : 'active',
      row.parent_id === null ? 1 : 0,
      now,
      now,
    );
    created += 1;
  }
  return created;
}

function backfillLeadMemberships(sqlite: Database, counts: StructureMigrationCounts): void {
  const rows = sqlite
    .query(
      `SELECT id, org_id, name, lead_agent_id
       FROM departments
       WHERE lead_agent_id IS NOT NULL AND lead_agent_id <> ''`,
    )
    .all() as DepartmentLeadRow[];
  const findActor = sqlite.prepare(
    `SELECT id FROM actors WHERE org_id = ? AND kind = 'agent' AND ref_id = ?`,
  );
  const upsert = sqlite.prepare(
    `INSERT INTO department_members
       (org_id, department_id, actor_id, role, is_primary, joined_at)
     VALUES (?, ?, ?, 'lead', 0, ?)
     ON CONFLICT (org_id, department_id, actor_id)
     DO UPDATE SET role = 'lead'`,
  );
  const now = new Date().toISOString();
  for (const row of rows) {
    const actor = findActor.get(row.org_id, row.lead_agent_id) as { id: string } | null;
    if (actor === null) {
      counts.skippedLeadRefs += 1;
      continue;
    }
    upsert.run(row.org_id, row.id, actor.id, now);
    counts.leadMemberships += 1;
  }
}

function backfillPrimaryMemberships(sqlite: Database, counts: StructureMigrationCounts): void {
  const rows = sqlite
    .query(
      `SELECT id, org_id, department_id
       FROM agents
       WHERE department_id IS NOT NULL AND department_id <> ''`,
    )
    .all() as AgentDepartmentRow[];
  const findActor = sqlite.prepare(
    `SELECT id FROM actors WHERE org_id = ? AND kind = 'agent' AND ref_id = ?`,
  );
  const findDepartment = sqlite.prepare('SELECT id FROM departments WHERE org_id = ? AND id = ?');
  const upsert = sqlite.prepare(
    `INSERT INTO department_members
       (org_id, department_id, actor_id, role, is_primary, joined_at)
     VALUES (?, ?, ?, 'member', 1, ?)
     ON CONFLICT (org_id, department_id, actor_id)
     DO UPDATE SET is_primary = 1`,
  );
  const now = new Date().toISOString();
  for (const row of rows) {
    const department = findDepartment.get(row.org_id, row.department_id) as { id: string } | null;
    const actor = findActor.get(row.org_id, row.id) as { id: string } | null;
    if (department === null || actor === null) {
      counts.skippedPrimaryRefs += 1;
      continue;
    }
    upsert.run(row.org_id, department.id, actor.id, now);
    counts.primaryMemberships += 1;
  }
}

function assertSingleRow(sqlite: Database, kind: 'lead' | 'primary'): void {
  const column = kind === 'lead' ? `department_id` : `actor_id`;
  const predicate = kind === 'lead' ? `role = 'lead'` : 'is_primary = 1';
  const duplicates = sqlite
    .query(
      `SELECT org_id, ${column} AS entity_id, COUNT(*) AS count
       FROM department_members
       WHERE ${predicate}
       GROUP BY org_id, ${column}
       HAVING COUNT(*) > 1
       LIMIT 1`,
    )
    .get() as { org_id: string; entity_id: string; count: number } | null;
  if (duplicates !== null) {
    throw new Error(
      `structure migration found ${duplicates.count} ${kind} memberships for ${duplicates.entity_id} in org ${duplicates.org_id}`,
    );
  }
}

function addColumnIfMissing(
  sqlite: Database,
  table: string,
  column: string,
  definition: string,
): void {
  if (!hasColumn(sqlite, table, column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function dropColumnIfPresent(sqlite: Database, table: string, column: string): void {
  if (hasColumn(sqlite, table, column)) {
    sqlite.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }
}

function hasColumn(sqlite: Database, table: string, column: string): boolean {
  const rows = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}

function colorOf(configJson: string): string | null {
  try {
    const parsed: unknown = JSON.parse(configJson);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const color = (parsed as Record<string, unknown>).color;
    return typeof color === 'string' ? color : null;
  } catch {
    return null;
  }
}
