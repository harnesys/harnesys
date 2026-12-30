import { Injectable } from '@harnesys/brix';
import {
  ThreadSearchPort,
  type ThreadSearchRequest,
  type ThreadSearchResult,
} from '../../domain/thread/thread-search.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { searchThreadEvents } from '../persistence/thread/thread-search.ts';

@Injectable()
export class ThreadSearchAdapter extends ThreadSearchPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async search(request: ThreadSearchRequest): Promise<ThreadSearchResult> {
    const session = await this.provider.openOrg(request.orgId);
    return await searchThreadEvents({
      ...request,
      executor: kyselyExecutorFor(request.orgId, session),
      session,
    });
  }
}
