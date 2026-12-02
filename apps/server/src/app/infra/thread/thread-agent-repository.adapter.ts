import { Injectable } from '@harnesys/brix';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import type { ThreadAgentRecord } from '../../domain/thread/thread.ts';
import { ThreadAgentRepositoryPort } from '../../domain/thread/thread-agent-repository.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB, ThreadAgentsTable } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type ThreadAgentRow = Selectable<ThreadAgentsTable>;

function toRecord(row: ThreadAgentRow): ThreadAgentRecord {
  return {
    threadId: row.thread_id,
    agentId: row.agent_id,
    createdAt: row.created_at,
  };
}

async function listRows(
  executor: OrgExecutor,
  orgId: string,
  threadIds: string[],
): Promise<ThreadAgentRow[]> {
  if (threadIds.length === 0) {
    return [];
  }
  return executor
    .selectFrom('thread_agents')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('thread_id', 'in', threadIds)
    .execute();
}

@Injectable()
export class ThreadAgentRepositoryAdapter extends ThreadAgentRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }

  async listByThread(orgId: string, threadId: string): Promise<ThreadAgentRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await listRows(kyselyExecutorFor(orgId, session), orgId, [threadId]);
    return rows.map(toRecord);
  }

  async listByThreads(orgId: string, threadIds: string[]): Promise<ThreadAgentRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await listRows(kyselyExecutorFor(orgId, session), orgId, threadIds);
    return rows.map(toRecord);
  }

  async ensure(orgId: string, threadId: string, agentId: string): Promise<ThreadAgentRecord> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    await executor
      .insertInto('thread_agents')
      .values({
        org_id: orgId,
        thread_id: threadId,
        agent_id: agentId,
        created_at: new Date().toISOString(),
      })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
    const row = await executor
      .selectFrom('thread_agents')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('agent_id', '=', agentId)
      .executeTakeFirst();
    if (row === undefined) {
      throw new ThreadValidationException(`thread not found: ${threadId}`);
    }
    return toRecord(row);
  }

  async remove(orgId: string, threadId: string, agentId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
      .deleteFrom('thread_agents')
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('agent_id', '=', agentId)
      .execute();
  }

  async listThreadIdsByAgent(orgId: string, agentId: string): Promise<string[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('thread_agents')
      .select('thread_id')
      .where('org_id', '=', orgId)
      .where('agent_id', '=', agentId)
      .execute();
    return rows.map((row) => row.thread_id);
  }
}
