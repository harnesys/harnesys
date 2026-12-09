import { Injectable } from '@harnesys/brix';
import { RUN_NON_TERMINAL } from 'harnesys';
import {
  type RunAttributionRecord,
  RunLifecycleReaderPort,
  type RunListFilter,
  type RunSummaryRecord,
} from '../../domain/thread/run-lifecycle-reader.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';

@Injectable()
export class RunLifecycleReaderAdapter extends RunLifecycleReaderPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override async listByThread(
    orgId: string,
    threadId: string,
    filter?: RunListFilter,
  ): Promise<RunSummaryRecord[]> {
    const session = await this.provider.openOrg(orgId);
    let query = kyselyExecutorFor(orgId, session)
      .selectFrom('runs')
      .select([
        'run_id as runId',
        'status',
        'created_at as createdAt',
        'agent_id as agentId',
        'stop_reason as stopReason',
      ])
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId);
    if (filter?.status !== undefined) {
      query = query.where('status', '=', filter.status);
    }
    return await query.orderBy('created_at', 'desc').execute();
  }

  override async listActiveByThreads(
    orgId: string,
    threadIds: readonly string[],
  ): Promise<RunSummaryRecord[]> {
    if (threadIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    return await kyselyExecutorFor(orgId, session)
      .selectFrom('runs')
      .select([
        'run_id as runId',
        'status',
        'created_at as createdAt',
        'agent_id as agentId',
        'stop_reason as stopReason',
      ])
      .where('org_id', '=', orgId)
      .where('thread_id', 'in', [...threadIds])
      .where('status', 'in', [...RUN_NON_TERMINAL])
      .orderBy('created_at', 'asc')
      .execute();
  }

  override async findAttribution(
    orgId: string,
    runId: string,
  ): Promise<RunAttributionRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('runs')
      .select(['run_id as runId', 'agent_id as agentId', 'started_by_user_id as startedByUserId'])
      .where('org_id', '=', orgId)
      .where('run_id', '=', runId)
      .executeTakeFirst();
    return row ?? null;
  }
}
