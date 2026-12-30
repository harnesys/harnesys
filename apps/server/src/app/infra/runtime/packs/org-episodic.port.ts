import type { EpisodicHit, EpisodicIndexInput, EpisodicPort, EpisodicSearchInput } from 'harnesys';
import { kyselyExecutorFor } from '../../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import { searchThreadEvents } from '../../persistence/thread/thread-search.ts';

const DEFAULT_SEARCH_LIMIT = 20;

export class OrgEpisodicPort implements EpisodicPort {
  constructor(private readonly provider: PersistenceProvider) {}

  index(_input: EpisodicIndexInput): Promise<void> {
    return Promise.resolve();
  }

  async search(input: EpisodicSearchInput): Promise<EpisodicHit[]> {
    const session = await this.provider.openOrg(input.orgId);
    const result = await searchThreadEvents({
      orgId: input.orgId,
      query: input.query,
      ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
      ...(input.agentId === undefined ? {} : { agentId: input.agentId }),
      limit: input.limit ?? DEFAULT_SEARCH_LIMIT,
      ...(input.conversationalOnly === undefined
        ? {}
        : { conversationalOnly: input.conversationalOnly }),
      matchAllOnEmpty: true,
      executor: kyselyExecutorFor(input.orgId, session),
      session,
    });
    return result.hits.map((hit) => ({
      threadId: hit.threadId,
      threadSeq: hit.threadSeq,
      ...(hit.runId === undefined ? {} : { entryId: hit.runId }),
      ...(hit.seq === undefined ? {} : { seq: hit.seq }),
      role: hit.role,
      ...(hit.author === undefined ? {} : { author: hit.author }),
      text: hit.text,
    }));
  }
}
