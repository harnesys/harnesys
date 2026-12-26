import { Injectable } from '@harnesys/brix';
import { MEMORY_RECONCILE_FACTS_LIMIT, MEMORY_REFLECT_FACTS_LIMIT } from 'harnesys';
import { sql } from 'kysely';
import type {
  AppliedMemoryFact,
  ConsolidationApplyInput,
  ConsolidationSnapshot,
  MemoryFactWrite,
  ReflectionApplyInput,
  ReflectionSnapshot,
  ThreadRunRatingSignal,
} from '../../domain/agent/agent-memory.port.ts';
import {
  AgentMemoryConsolidationPort,
  AgentMemoryReflectionPort,
} from '../../domain/agent/agent-memory.port.ts';
import type { EmbeddingsPort } from '../../domain/knowledge/embeddings.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  consolidationAlreadyApplied,
  findConsolidationCursor,
  lockConsolidationCursor,
  type OrgExecutor,
  saveConsolidationCursor,
} from '../memory/org-memory-consolidation.store.ts';
import { claimReflection, findReflectedAt } from '../memory/org-memory-reflect.store.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import {
  embeddingErrorMessage,
  factRowsOf,
  type MemoryFactVector,
  writeFact,
} from './agent-memory-fact-write.ts';
import { type PassDedupeOptions, resolvePassFact } from './agent-memory-pass-dedupe.ts';

@Injectable()
export class AgentMemoryPassAdapter
  extends AgentMemoryConsolidationPort
  implements AgentMemoryReflectionPort
{
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly embeddings?: EmbeddingsPort,
  ) {
    super();
  }

  async threadAgentId(orgId: string, threadId: string): Promise<string | undefined> {
    const session = await this.provider.openOrg(orgId);
    const member = await this.readerOf(orgId, session)
      .selectFrom('thread_members')
      .innerJoin('actors', (join) =>
        join
          .onRef('actors.id', '=', 'thread_members.actor_id')
          .onRef('actors.org_id', '=', 'thread_members.org_id'),
      )
      .select('actors.ref_id as agent_id')
      .where('thread_members.org_id', '=', orgId)
      .where('thread_members.thread_id', '=', threadId)
      .where('actors.kind', '=', 'agent')
      .limit(1)
      .executeTakeFirst();
    return member?.agent_id;
  }

  async threadRunRatings(
    orgId: string,
    threadId: string,
    agentId: string,
  ): Promise<ThreadRunRatingSignal[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readerOf(orgId, session)
      .selectFrom('thread_message_ratings')
      .innerJoin('run_events', (join) =>
        join
          .onRef('run_events.org_id', '=', 'thread_message_ratings.org_id')
          .onRef('run_events.thread_id', '=', 'thread_message_ratings.thread_id')
          .onRef('run_events.thread_seq', '=', 'thread_message_ratings.thread_seq'),
      )
      .innerJoin('runs', (join) =>
        join
          .onRef('runs.org_id', '=', 'run_events.org_id')
          .onRef('runs.run_id', '=', 'run_events.run_id'),
      )
      .select([
        'runs.run_id as run_id',
        sql<number | string>`sum(case when thread_message_ratings.value = 1 then 1 else 0 end)`.as(
          'likes',
        ),
        sql<number | string>`sum(case when thread_message_ratings.value = 0 then 1 else 0 end)`.as(
          'dislikes',
        ),
      ])
      .where('thread_message_ratings.org_id', '=', orgId)
      .where('thread_message_ratings.thread_id', '=', threadId)
      .where('runs.agent_id', '=', agentId)
      .groupBy('runs.run_id')
      .execute();
    return rows.map((row) => ({
      runId: row.run_id,
      likes: Number(row.likes),
      dislikes: Number(row.dislikes),
    }));
  }

  async snapshot(
    orgId: string,
    agentName: string,
    threadId: string,
    factLimit = MEMORY_RECONCILE_FACTS_LIMIT,
  ): Promise<ConsolidationSnapshot> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readerOf(orgId, session);
    const cursor = await findConsolidationCursor(executor, orgId, agentName, threadId);
    const presentedFacts = await executor
      .selectFrom('memory_facts')
      .select(['id', 'text', 'key', 'importance'])
      .where('org_id', '=', orgId)
      .where('agent_name', '=', agentName)
      .where('scope', '=', 'long')
      .where('superseded_by', 'is', null)
      .where('archived_at', 'is', null)
      .orderBy('updated_at', 'desc')
      .limit(factLimit)
      .execute();
    return {
      ...(cursor === undefined
        ? {}
        : { cursor: { lastRunId: cursor.lastRunId, lastSeq: cursor.lastSeq } }),
      presentedFacts: presentedFacts.map((row) => ({
        id: row.id,
        text: row.text,
        key: row.key,
        importance: row.importance,
      })),
    };
  }

  async snapshotReflection(
    orgId: string,
    agentName: string,
    factLimit = MEMORY_REFLECT_FACTS_LIMIT,
  ): Promise<ReflectionSnapshot> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readerOf(orgId, session);
    const lastReflectedAt = await findReflectedAt(executor, orgId, agentName);
    return {
      ...(lastReflectedAt === undefined ? {} : { lastReflectedAt }),
      sessionFacts: await factRowsOf(executor, orgId, agentName, 'session', factLimit),
      longFacts: await factRowsOf(executor, orgId, agentName, 'long', factLimit),
    };
  }

  async apply(input: ConsolidationApplyInput): Promise<AppliedMemoryFact[]> {
    const vectors = await this.vectorsOf(input.facts);
    const session = await this.provider.openOrg(input.orgId);
    return this.transactions.runInTransaction(input.orgId, async () => {
      const executor = this.writerOf(input.orgId);
      const cursor = await lockConsolidationCursor(executor, session, {
        orgId: input.orgId,
        agentName: input.agentName,
        threadId: input.threadId,
        lastRunId: input.cursor.lastRunId,
        lastSeq: input.cursor.lastSeq,
        updatedAt: input.cursor.updatedAt,
      });
      if (consolidationAlreadyApplied(cursor, cursorOf(input))) {
        return [];
      }
      const wrote = await this.writeFactsOf(executor, input, vectors);
      await saveConsolidationCursor(executor, cursorOf(input));
      const afterCommit = input.afterCommit;
      if (afterCommit !== undefined) {
        this.transactions.afterCommit(input.orgId, () => afterCommit(wrote));
      }
      return wrote;
    });
  }

  async applyReflection(input: ReflectionApplyInput): Promise<AppliedMemoryFact[]> {
    const vectors = await this.vectorsOf(input.facts);
    return this.transactions.runInTransaction(input.orgId, async () => {
      const executor = this.writerOf(input.orgId);
      const claimed = await claimReflection(executor, {
        orgId: input.orgId,
        agentName: input.agentName,
        ...(input.expectedLastReflectedAt === undefined
          ? {}
          : { expectedLastReflectedAt: input.expectedLastReflectedAt }),
        reflectedAt: input.reflectedAt,
      });
      if (!claimed) {
        return [];
      }
      const wrote = await this.writeFactsOf(executor, input, vectors);
      const afterCommit = input.afterCommit;
      if (afterCommit !== undefined) {
        this.transactions.afterCommit(input.orgId, () => afterCommit(wrote));
      }
      return wrote;
    });
  }

  private async writeFactsOf(
    executor: OrgExecutor,
    input: {
      orgId: string;
      agentName: string;
      threadId?: string;
      facts: MemoryFactWrite[];
      dedupe?: PassDedupeOptions;
    },
    vectors: Array<MemoryFactVector | undefined>,
  ): Promise<AppliedMemoryFact[]> {
    const wrote: AppliedMemoryFact[] = [];
    for (const [index, fact] of input.facts.entries()) {
      const vector = vectors[index];
      const effective = await resolvePassFact(
        executor,
        {
          orgId: input.orgId,
          agentName: input.agentName,
          ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
        },
        fact,
        vector === undefined || 'error' in vector
          ? vector
          : { vector: vector.vector, model: vector.model },
        input.dedupe,
      );
      wrote.push(await writeFact(executor, input.orgId, input.agentName, effective, vector));
    }
    return wrote;
  }

  private async vectorsOf(facts: MemoryFactWrite[]): Promise<Array<MemoryFactVector | undefined>> {
    const vectors: Array<MemoryFactVector | undefined> = [];
    for (const fact of facts) {
      vectors.push(await this.vectorOf(fact.text));
    }
    return vectors;
  }

  private async vectorOf(text: string): Promise<MemoryFactVector | undefined> {
    const embeddings = this.embeddings;
    const model =
      embeddings !== undefined && (await embeddings.available())
        ? (await embeddings.resolvedModel?.())?.model
        : undefined;
    if (embeddings === undefined || model === undefined) {
      return undefined;
    }
    try {
      const [vector] = await embeddings.embed([text]);
      if (vector === undefined) {
        return { error: 'no embedding returned' };
      }
      return { vector, model };
    } catch (error) {
      return { error: embeddingErrorMessage(error) };
    }
  }

  private readerOf(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writerOf(orgId: string): OrgExecutor {
    const executor = transactionExecutorOf(orgId);
    if (executor === undefined) {
      throw new Error(`memory write outside a transaction for org ${orgId}`);
    }
    return executor;
  }
}

function cursorOf(input: ConsolidationApplyInput) {
  return {
    orgId: input.orgId,
    agentName: input.agentName,
    threadId: input.threadId,
    lastRunId: input.cursor.lastRunId,
    lastSeq: input.cursor.lastSeq,
    updatedAt: input.cursor.updatedAt,
  };
}
