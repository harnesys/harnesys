import {
  DEFAULT_SANDBOX_POLICY,
  defaultSandboxPolicyForMode,
  type HostSandboxMode,
  parseSandboxPolicy,
  type SandboxPolicy,
} from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { sql } from 'kysely';
import {
  ExecutionProfileNameTakenException,
  ExecutionProfileNodeNotFoundException,
} from '../../domain/execution-profile/execution-profile.error.ts';
import { normalizeProfileName } from '../../domain/execution-profile/execution-profile.rules.ts';
import {
  type ExecutionProfileRecord,
  LOCAL_EXECUTION_PROFILE_ID,
  LOCAL_EXECUTION_PROFILE_NAME,
  type ProfileUsage,
} from '../../domain/execution-profile/execution-profile.ts';
import { isDatabaseBusy, isUniqueViolation } from '../persistence/db-constraint.ts';
import { scopeByOrg } from '../persistence/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { ExecutionProfilesTable, OrgDB } from '../persistence/schema/org-db.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function countUsage(
  executor: OrgExecutor,
  orgId: string,
  profileId: string,
): Promise<ProfileUsage> {
  const defaultProfileId = await defaultProfileIdOf(executor, orgId);
  const agents = await sql<{ count: number | string }>`
    SELECT count(*) AS count FROM agents
    WHERE org_id = ${orgId} AND execution_profile_id = ${profileId}
  `.execute(executor);
  const rules = await sql<{ actions: string }>`
    SELECT actions FROM board_rules WHERE org_id = ${orgId}
  `.execute(executor);
  let boardRules = 0;
  for (const row of rules.rows) {
    if (actionsUseProfile(row.actions, profileId)) {
      boardRules += 1;
    }
  }
  return {
    orgDefault: defaultProfileId === profileId,
    agents: Number(agents.rows[0]?.count ?? 0),
    boardRules,
  };
}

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

export async function defaultHostSandboxModeOf(
  executor: OrgExecutor,
  orgId: string,
): Promise<HostSandboxMode> {
  const row = await executor
    .selectFrom('org_execution_settings')
    .select('default_host_sandbox_mode')
    .where('org_id', '=', orgId)
    .executeTakeFirst();
  return row?.default_host_sandbox_mode === 'os' ? 'os' : 'off';
}

export async function seedLocalProfile(
  executor: OrgExecutor,
  orgId: string,
  relayNodeId: string,
  now: string,
): Promise<void> {
  const sandboxPolicy = defaultSandboxPolicyForMode(
    await defaultHostSandboxModeOf(executor, orgId),
  );
  await executor
    .insertInto('execution_profiles')
    .values({
      org_id: orgId,
      id: LOCAL_EXECUTION_PROFILE_ID,
      name: LOCAL_EXECUTION_PROFILE_NAME,
      system: true,
      normalized_name: normalizeProfileName(LOCAL_EXECUTION_PROFILE_NAME),
      isolation: 'host',
      docker_image: null,
      sandbox_policy: serializeSandboxPolicy(sandboxPolicy),
      created_at: now,
      updated_at: now,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  await executor
    .insertInto('execution_profile_nodes')
    .values({
      org_id: orgId,
      profile_id: LOCAL_EXECUTION_PROFILE_ID,
      node_id: relayNodeId,
      created_at: now,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  await executor
    .insertInto('org_execution_settings')
    .values({
      org_id: orgId,
      default_profile_id: LOCAL_EXECUTION_PROFILE_ID,
      updated_at: now,
    })
    .onConflict((conflict) =>
      conflict.column('org_id').doUpdateSet({
        default_profile_id: sql`coalesce(org_execution_settings.default_profile_id, excluded.default_profile_id)`,
        updated_at: sql`case when org_execution_settings.default_profile_id is null then excluded.updated_at else org_execution_settings.updated_at end`,
      }),
    )
    .execute();
}

export async function upsertDefaultHostSandboxMode(
  executor: OrgExecutor,
  orgId: string,
  mode: HostSandboxMode,
): Promise<void> {
  const now = new Date().toISOString();
  await executor
    .insertInto('org_execution_settings')
    .values({
      org_id: orgId,
      default_profile_id: null,
      default_host_sandbox_mode: mode,
      updated_at: now,
    })
    .onConflict((conflict) =>
      conflict.column('org_id').doUpdateSet({
        default_host_sandbox_mode: mode,
        updated_at: now,
      }),
    )
    .execute();
}

export function serializeSandboxPolicy(policy: SandboxPolicy): string {
  return JSON.stringify(policy);
}

export function deserializeSandboxPolicy(raw: unknown): SandboxPolicy {
  if (raw === null || raw === undefined || raw === '') {
    return DEFAULT_SANDBOX_POLICY;
  }
  if (typeof raw === 'string') {
    try {
      return parseSandboxPolicy(JSON.parse(raw) as unknown);
    } catch {
      return parseSandboxPolicy(raw);
    }
  }
  return parseSandboxPolicy(raw);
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
    sandboxPolicy: deserializeSandboxPolicy(row.sandbox_policy),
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
        (action as { type?: unknown }).type === 'assign' &&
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
  const query = scopeByOrg(
    executor.selectFrom('nodes').select('id').where('id', 'in', nodeIds),
    session,
    orgId,
  );
  const rows = await query.execute();
  const found = new Set(rows.map((row) => row.id));
  for (const nodeId of nodeIds) {
    if (!found.has(nodeId)) {
      throw new ExecutionProfileNodeNotFoundException(nodeId);
    }
  }
}
