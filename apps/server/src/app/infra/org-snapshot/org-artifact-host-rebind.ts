import type { Logger } from '@harnesys/brix';
import { sql } from 'kysely';
import type { StorageMode } from '../../domain/persistence/storage-mode.ts';
import type { OrgExecutor } from './org-executor.ts';

export interface RebindImportedRelayInput {
  readonly executor: OrgExecutor;
  readonly orgId: string;
  readonly targetHostId: string;
  readonly targetHostName: string;
  readonly dialect: StorageMode;
  readonly logger: Logger;
}

interface TargetNodeRow {
  readonly id: string;
  readonly role: string;
  readonly name: string;
}

interface RelayNodeRow {
  readonly id: string;
  readonly name: string;
}

const TRANSIENT_NODE_TABLES = [
  ['event_claims', 'node_id'],
  ['source_operation_grants', 'node_id'],
  ['source_write_leases', 'node_id'],
  ['source_path_locks', 'host_id'],
  ['node_commands', 'node_id'],
  ['node_snapshot_acks', 'node_id'],
  ['host_jobs', 'host_id'],
] as const;

export async function rebindImportedRelayNodes(input: RebindImportedRelayInput): Promise<void> {
  const target = await targetNode(input);
  if (target !== null && target.role === 'relay') {
    return;
  }
  const relays = (await relayNodes(input)).filter((node) => node.id !== input.targetHostId);
  for (const relay of relays) {
    await rebindSources(input, relay.id);
    await rebindHostReferences(input, relay.id);
    await deleteTransientNodeRows(input, relay.id);
    await deleteNode(input, relay.id);
  }
  if (target !== null) {
    await promoteTargetNode(input, target);
  }
}

async function targetNode(input: RebindImportedRelayInput): Promise<TargetNodeRow | null> {
  if (input.dialect === 'postgres') {
    const row = await input.executor
      .selectFrom('nodes')
      .select(['id', 'role', 'name'])
      .where('org_id', '=', input.orgId)
      .where('id', '=', input.targetHostId)
      .executeTakeFirst();
    return row ?? null;
  }
  const result = await sql<TargetNodeRow>`
    SELECT id, role, name FROM nodes WHERE id = ${input.targetHostId}
  `.execute(input.executor);
  return result.rows[0] ?? null;
}

async function relayNodes(input: RebindImportedRelayInput): Promise<RelayNodeRow[]> {
  if (input.dialect === 'postgres') {
    return input.executor
      .selectFrom('nodes')
      .select(['id', 'name'])
      .where('org_id', '=', input.orgId)
      .where('role', '=', 'relay')
      .execute();
  }
  const result = await sql<RelayNodeRow>`
    SELECT id, name FROM nodes WHERE role = 'relay'
  `.execute(input.executor);
  return result.rows;
}

async function rebindSources(input: RebindImportedRelayInput, sourceNodeId: string): Promise<void> {
  const sources = await input.executor
    .selectFrom('sources')
    .select(['id', 'distribution_json', 'availability_json'])
    .where('org_id', '=', input.orgId)
    .execute();
  for (const source of sources) {
    const distribution = rebindDistribution(
      source.distribution_json,
      sourceNodeId,
      input.targetHostId,
    );
    const availability = rebindAvailability(
      source.availability_json,
      sourceNodeId,
      input.targetHostId,
    );
    if (distribution === null && availability === null) {
      continue;
    }
    await input.executor
      .updateTable('sources')
      .set({
        ...(distribution === null ? {} : { distribution_json: distribution }),
        ...(availability === null ? {} : { availability_json: availability }),
      })
      .where('org_id', '=', input.orgId)
      .where('id', '=', source.id)
      .execute();
  }
}

async function rebindHostReferences(
  input: RebindImportedRelayInput,
  sourceNodeId: string,
): Promise<void> {
  await rebindHostKeyedTable(input, 'source_materializations', sourceNodeId);
  await rebindHostKeyedTable(input, 'source_materialization_projections', sourceNodeId);
  await input.executor
    .updateTable('repository_worktrees')
    .set({ host_id: input.targetHostId })
    .where('org_id', '=', input.orgId)
    .where('host_id', '=', sourceNodeId)
    .execute();
  await input.executor
    .updateTable('permission_rules')
    .set({ host_id: input.targetHostId })
    .where('org_id', '=', input.orgId)
    .where('host_id', '=', sourceNodeId)
    .execute();
  await rebindProfileNodes(input, sourceNodeId);
}

async function rebindHostKeyedTable(
  input: RebindImportedRelayInput,
  table: 'source_materializations' | 'source_materialization_projections',
  sourceNodeId: string,
): Promise<void> {
  const target = sql.table(table);
  await sql`
    DELETE FROM ${target} AS s
    WHERE s.org_id = ${input.orgId} AND s.host_id = ${sourceNodeId}
      AND EXISTS (
        SELECT 1 FROM ${target} t
        WHERE t.org_id = s.org_id AND t.source_id = s.source_id
          AND t.host_id = ${input.targetHostId}
      )
  `.execute(input.executor);
  await sql`
    UPDATE ${target} SET host_id = ${input.targetHostId}
    WHERE org_id = ${input.orgId} AND host_id = ${sourceNodeId}
  `.execute(input.executor);
}

async function rebindProfileNodes(
  input: RebindImportedRelayInput,
  sourceNodeId: string,
): Promise<void> {
  await sql`
    DELETE FROM execution_profile_nodes AS s
    WHERE s.org_id = ${input.orgId} AND s.node_id = ${sourceNodeId}
      AND EXISTS (
        SELECT 1 FROM execution_profile_nodes t
        WHERE t.org_id = s.org_id AND t.profile_id = s.profile_id
          AND t.node_id = ${input.targetHostId}
      )
  `.execute(input.executor);
  await sql`
    UPDATE execution_profile_nodes SET node_id = ${input.targetHostId}
    WHERE org_id = ${input.orgId} AND node_id = ${sourceNodeId}
  `.execute(input.executor);
}

async function deleteTransientNodeRows(
  input: RebindImportedRelayInput,
  sourceNodeId: string,
): Promise<void> {
  for (const [table, column] of TRANSIENT_NODE_TABLES) {
    const scope =
      input.dialect === 'postgres'
        ? sql`org_id = ${input.orgId} AND ${sql.ref(column)} = ${sourceNodeId}`
        : sql`${sql.ref(column)} = ${sourceNodeId}`;
    await sql`DELETE FROM ${sql.table(table)} WHERE ${scope}`.execute(input.executor);
  }
}

async function deleteNode(input: RebindImportedRelayInput, sourceNodeId: string): Promise<void> {
  if (input.dialect === 'postgres') {
    await input.executor
      .deleteFrom('nodes')
      .where('org_id', '=', input.orgId)
      .where('id', '=', sourceNodeId)
      .execute();
    return;
  }
  await input.executor.deleteFrom('nodes').where('id', '=', sourceNodeId).execute();
}

async function promoteTargetNode(
  input: RebindImportedRelayInput,
  target: TargetNodeRow,
): Promise<void> {
  const nameTaken = await nodeNameTakenByOther(input, input.targetHostName);
  const name = nameTaken ? target.name : input.targetHostName;
  if (input.dialect === 'postgres') {
    await input.executor
      .updateTable('nodes')
      .set({ role: 'relay', name, token_hash: null })
      .where('org_id', '=', input.orgId)
      .where('id', '=', target.id)
      .execute();
  } else {
    await input.executor
      .updateTable('nodes')
      .set({ role: 'relay', name, token_hash: null })
      .where('id', '=', target.id)
      .execute();
  }
  if (nameTaken) {
    input.logger.warn(
      { orgId: input.orgId, nodeId: target.id, hostName: input.targetHostName, nodeName: name },
      'target host node name is taken; keeping the existing node name',
    );
  }
}

async function nodeNameTakenByOther(
  input: RebindImportedRelayInput,
  name: string,
): Promise<boolean> {
  if (input.dialect === 'postgres') {
    const row = await input.executor
      .selectFrom('nodes')
      .select('id')
      .where('org_id', '=', input.orgId)
      .where('name', '=', name)
      .executeTakeFirst();
    return row !== undefined && row.id !== input.targetHostId;
  }
  const result = await sql<{ id: string }>`
    SELECT id FROM nodes WHERE name = ${name}
  `.execute(input.executor);
  const row = result.rows[0];
  return row !== undefined && row.id !== input.targetHostId;
}

function rebindDistribution(
  raw: string,
  sourceNodeId: string,
  targetHostId: string,
): string | null {
  const parsed = jsonObject(raw);
  if (parsed === null || parsed.kind !== 'host-bound' || parsed.hostId !== sourceNodeId) {
    return null;
  }
  return JSON.stringify({ ...parsed, hostId: targetHostId });
}

function rebindAvailability(
  raw: string,
  sourceNodeId: string,
  targetHostId: string,
): string | null {
  const parsed = jsonObject(raw);
  if (parsed === null || !Array.isArray(parsed.hostIds)) {
    return null;
  }
  const hostIds: unknown[] = [];
  let changed = false;
  for (const hostId of parsed.hostIds) {
    if (hostId === sourceNodeId) {
      changed = true;
      if (!hostIds.includes(targetHostId)) {
        hostIds.push(targetHostId);
      }
      continue;
    }
    if (!hostIds.includes(hostId)) {
      hostIds.push(hostId);
    }
  }
  return changed ? JSON.stringify({ ...parsed, hostIds }) : null;
}

function jsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}
