import { type Kysely, sql, type Transaction } from 'kysely';
import type {
  RunAdmissionRequest,
  RunAdmissionUsage,
} from '../../domain/fleet/run-admission.port.ts';
import { columnScopeId } from '../../domain/fleet/run-capacity.ts';
import { scopeByOrg } from '../persistence/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export interface RunAdmissionCounts {
  organization: number;
  board: number;
  column: number;
  agent: number;
  queued: number;
}

interface CountRow {
  count: number | string;
}

export async function countAdmissionScopes(
  executor: OrgExecutor,
  session: OrgSession,
  input: RunAdmissionRequest,
): Promise<RunAdmissionCounts> {
  const leaseCount = () =>
    executor
      .selectFrom('run_admission_leases')
      .select(sql<number | string>`count(*)`.as('count'))
      .where('org_id', '=', input.orgId)
      .where('run_id', '<>', input.runId);
  const organization = countOf(await leaseCount().executeTakeFirst());
  const board =
    input.boardId === null
      ? 0
      : countOf(await leaseCount().where('board_id', '=', input.boardId).executeTakeFirst());
  const column =
    input.boardId === null || input.statusKey === null
      ? 0
      : countOf(
          await leaseCount()
            .where('board_id', '=', input.boardId)
            .where('status_key', '=', input.statusKey)
            .executeTakeFirst(),
        );
  const agent = countOf(
    await leaseCount().where('agent_id', '=', input.agentId).executeTakeFirst(),
  );
  return {
    organization,
    board,
    column,
    agent,
    queued: await countQueued(executor, session, input.orgId),
  };
}

export async function readAdmissionUsage(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
): Promise<RunAdmissionUsage> {
  const organization = countOf(
    await executor
      .selectFrom('run_admission_leases')
      .select(sql<number | string>`count(*)`.as('count'))
      .where('org_id', '=', orgId)
      .executeTakeFirst(),
  );
  const agentRows = await executor
    .selectFrom('run_admission_leases')
    .select(['agent_id'])
    .select(sql<number | string>`count(*)`.as('count'))
    .where('org_id', '=', orgId)
    .groupBy('agent_id')
    .execute();
  const scopeRows = await executor
    .selectFrom('run_admission_leases')
    .select(['board_id', 'status_key'])
    .select(sql<number | string>`count(*)`.as('count'))
    .where('org_id', '=', orgId)
    .groupBy(['board_id', 'status_key'])
    .execute();
  const boards = new Map<string, number>();
  const columns = new Map<string, number>();
  for (const row of scopeRows) {
    if (row.board_id === null) {
      continue;
    }
    const count = countOf(row);
    boards.set(row.board_id, (boards.get(row.board_id) ?? 0) + count);
    if (row.status_key !== null) {
      columns.set(columnScopeId(row.board_id, row.status_key), count);
    }
  }
  const agents = new Map<string, number>();
  for (const row of agentRows) {
    agents.set(row.agent_id, countOf(row));
  }
  return {
    organization,
    boards,
    columns,
    agents,
    queued: await countQueued(executor, session, orgId),
  };
}

async function countQueued(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
): Promise<number> {
  const row = await scopeByOrg(
    executor.selectFrom('pending_placements').select(sql<number | string>`count(*)`.as('count')),
    session,
    orgId,
  ).executeTakeFirst();
  return countOf(row);
}

function countOf(row: CountRow | undefined): number {
  return row === undefined ? 0 : Number(row.count);
}
