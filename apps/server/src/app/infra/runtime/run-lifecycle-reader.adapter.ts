import { Injectable } from '@harnesys/brix';
import {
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
      .select(['run_id as runId', 'status', 'created_at as createdAt', 'agent_id as agentId'])
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId);
    if (filter?.status !== undefined) {
      query = query.where('status', '=', filter.status);
    }
    return await query.orderBy('created_at', 'desc').execute();
  }
}
