import type { Kysely, Selectable, Transaction } from 'kysely';
import {
  ExecutionProfileNameTakenException,
  ExecutionProfileNodeNotFoundException,
} from '../../domain/execution-profile/execution-profile.error.ts';
import type { ExecutionProfileRecord } from '../../domain/execution-profile/execution-profile.ts';
import { isDatabaseBusy, isUniqueViolation } from '../persistence/db-constraint.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { ExecutionProfilesTable, OrgDB } from '../persistence/schema/org-db.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function findProfile(
  executor: OrgExecutor,
  orgId: string,
  profileId: string,
): Promise<ExecutionProfileRecord | undefined> {
  const row = await executor
    .selectFrom('execution_profiles')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', profileId)
    .executeTakeFirst();
  return row === undefined
    ? undefined
    : toProfile(row, await nodeIdsOf(executor, orgId, profileId));
}

export async function nodeIdsOf(
  executor: OrgExecutor,
  orgId: string,
  profileId: string,
): Promise<string[]> {
  const rows = await executor
    .selectFrom('execution_profile_nodes')
    .select('node_id')
    .where('org_id', '=', orgId)
    .where('profile_id', '=', profileId)
    .orderBy('node_id', 'asc')
    .execute();
  return rows.map((row) => row.node_id);
}

export async function nodeIdsByProfile(
  executor: OrgExecutor,
  orgId: string,
): Promise<Map<string, string[]>> {
  const rows = await executor
    .selectFrom('execution_profile_nodes')
    .select(['profile_id', 'node_id'])
    .where('org_id', '=', orgId)
    .orderBy('node_id', 'asc')
    .execute();
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    const list = grouped.get(row.profile_id) ?? [];
    list.push(row.node_id);
    grouped.set(row.profile_id, list);
  }
  return grouped;
}

export async function defaultProfileIdOf(
  executor: OrgExecutor,
  orgId: string,
): Promise<string | undefined> {
  const row = await executor
    .selectFrom('org_execution_settings')
    .select('default_profile_id')
    .where('org_id', '=', orgId)
    .executeTakeFirst();
  return row?.default_profile_id ?? undefined;
}

export function toProfile(
  row: Selectable<ExecutionProfilesTable>,
  nodeIds: string[],
): ExecutionProfileRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    system: Boolean(row.system),
    nodeIds,
    isolation: row.isolation === 'container' ? 'container' : 'host',
    dockerImage: row.docker_image,
  };
}

export function mapProfileError(err: unknown, name: string): never {
  if (isUniqueViolation(err)) {
    throw new ExecutionProfileNameTakenException(name);
  }
  if (isDatabaseBusy(err)) {
    throw new ExecutionProfileNameTakenException('database busy, retry');
  }
  throw err;
}

export function actionsUseProfile(raw: string, profileId: string): boolean {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return false;
    }
    return parsed.some(
      (action) =>
        typeof action === 'object' &&
        action !== null &&
        (action as { type?: unknown }).type === 'assign_agent' &&
        (action as { executionProfileId?: unknown }).executionProfileId === profileId,
    );
  } catch {
    return false;
  }
}

export async function validateNodes(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
  nodeIds: string[],
): Promise<void> {
  if (nodeIds.length === 0) {
    return;
  }
  const rows =
    session.dialect === 'postgres'
      ? await executor
          .selectFrom('nodes')
          .select('id')
          .where('org_id', '=', orgId)
          .where('id', 'in', nodeIds)
          .execute()
      : await executor.selectFrom('nodes').select('id').where('id', 'in', nodeIds).execute();
  const found = new Set(rows.map((row) => row.id));
  for (const nodeId of nodeIds) {
    if (!found.has(nodeId)) {
      throw new ExecutionProfileNodeNotFoundException(nodeId);
    }
  }
}
