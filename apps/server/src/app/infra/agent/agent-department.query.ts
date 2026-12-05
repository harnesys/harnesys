import type { Kysely, Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function primaryDepartmentIds(
  executor: OrgExecutor,
  orgId: string,
): Promise<Map<string, string>> {
  const rows = await executor
    .selectFrom('department_members')
    .innerJoin('actors', (join) =>
      join
        .onRef('actors.id', '=', 'department_members.actor_id')
        .onRef('actors.org_id', '=', 'department_members.org_id'),
    )
    .select(['actors.ref_id as agent_id', 'department_members.department_id'])
    .where('department_members.org_id', '=', orgId)
    .where('department_members.is_primary', '=', 1)
    .where('actors.kind', '=', 'agent')
    .execute();
  return new Map(rows.map((row) => [row.agent_id, row.department_id]));
}

export async function primaryDepartmentIdOf(
  executor: OrgExecutor,
  orgId: string,
  agentId: string,
): Promise<string | null> {
  const row = await executor
    .selectFrom('department_members')
    .innerJoin('actors', (join) =>
      join
        .onRef('actors.id', '=', 'department_members.actor_id')
        .onRef('actors.org_id', '=', 'department_members.org_id'),
    )
    .select('department_members.department_id')
    .where('department_members.org_id', '=', orgId)
    .where('department_members.is_primary', '=', 1)
    .where('actors.kind', '=', 'agent')
    .where('actors.ref_id', '=', agentId)
    .executeTakeFirst();
  return row?.department_id ?? null;
}
