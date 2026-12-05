import { Injectable } from '@harnesys/brix';
import type { Selectable } from 'kysely';
import {
  AgentOwnerBackfillStatePort,
  type AgentOwnerBackfillStateRecord,
} from '../../domain/agent/agent-owner-backfill-state.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { AgentOwnerBackfillStateTable } from '../persistence/schema/org-db.ts';

type StateRow = Selectable<AgentOwnerBackfillStateTable>;

@Injectable()
export class AgentOwnerBackfillStateStore extends AgentOwnerBackfillStatePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async find(orgId: string): Promise<AgentOwnerBackfillStateRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('agent_owner_backfill_state')
      .selectAll()
      .where('org_id', '=', orgId)
      .executeTakeFirst();
    return row === undefined ? null : toRecord(row);
  }

  async record(state: AgentOwnerBackfillStateRecord): Promise<void> {
    await orgTransactions().runInTransaction(
      state.orgId,
      async () => {
        await this.provider.openOrg(state.orgId);
        await writeExecutorFor(state.orgId)
          .insertInto('agent_owner_backfill_state')
          .values({
            org_id: state.orgId,
            status: state.status,
            reason: state.reason,
            active_people: state.activePeople,
            owner_candidates: state.ownerCandidates,
            updated_agents: state.updatedAgents,
            decided_at: state.decidedAt,
          })
          .onConflict((conflict) => conflict.column('org_id').doNothing())
          .execute();
      },
      'agent owner backfill record',
    );
  }
}

function toRecord(row: StateRow): AgentOwnerBackfillStateRecord {
  return {
    orgId: row.org_id,
    status: row.status === 'applied' ? 'applied' : 'skipped',
    reason: row.reason,
    activePeople: row.active_people,
    ownerCandidates: row.owner_candidates,
    updatedAgents: row.updated_agents,
    decidedAt: row.decided_at,
  };
}
