import { Injectable } from '@harnesys/brix';
import type { ThreadMessageRatingValue } from '@harnesys/contracts';
import { type Kysely, type Selectable, type Transaction } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import type {
  ThreadMessageRatingMessage,
  ThreadMessageRatingRecord,
  ThreadMessageRatingUpsert,
} from '../../domain/thread/thread-message-rating.ts';
import { ThreadMessageRatingRepositoryPort } from '../../domain/thread/thread-message-rating-repository.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { ThreadMessageRatingsTable } from '../persistence/schema/org-db.thread-message-ratings.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type RatingRow = Selectable<ThreadMessageRatingsTable>;

function ratingValueOf(value: number): ThreadMessageRatingValue {
  return value === 1 ? 1 : 0;
}

function metadataAgentIdOf(raw: string | null): string | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    const meta = JSON.parse(raw) as unknown;
    if (
      typeof meta === 'object' &&
      meta !== null &&
      'agentId' in meta &&
      typeof (meta as { agentId?: unknown }).agentId === 'string'
    ) {
      return (meta as { agentId: string }).agentId;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function toRecord(row: RatingRow): ThreadMessageRatingRecord {
  return {
    orgId: row.org_id,
    threadId: row.thread_id,
    threadSeq: row.thread_seq,
    actorId: row.actor_id,
    value: ratingValueOf(row.value),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class ThreadMessageRatingRepositoryAdapter extends ThreadMessageRatingRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  async listByActor(
    orgId: string,
    threadId: string,
    actorId: string,
  ): Promise<ThreadMessageRatingRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('thread_message_ratings')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('actor_id', '=', actorId)
      .orderBy('thread_seq', 'asc')
      .execute();
    return rows.map(toRecord);
  }

  async listByThread(orgId: string, threadId: string): Promise<ThreadMessageRatingRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('thread_message_ratings')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .orderBy('thread_seq', 'asc')
      .orderBy('actor_id', 'asc')
      .execute();
    return rows.map(toRecord);
  }

  async findMessages(
    orgId: string,
    threadId: string,
    threadSeqs: readonly number[],
  ): Promise<ThreadMessageRatingMessage[]> {
    if (threadSeqs.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('run_events')
      .select(['thread_seq', 'type', 'metadata'])
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('thread_seq', 'in', [...threadSeqs])
      .execute();
    return rows.map((row) => {
      const agentId = metadataAgentIdOf(row.metadata);
      return {
        threadSeq: row.thread_seq,
        type: row.type,
        ...(agentId === undefined ? {} : { agentId }),
      };
    });
  }

  async findEventType(orgId: string, threadId: string, threadSeq: number): Promise<string | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('run_events')
      .select('type')
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('thread_seq', '=', threadSeq)
      .executeTakeFirst();
    return row?.type ?? null;
  }

  async upsert(input: ThreadMessageRatingUpsert): Promise<ThreadMessageRatingRecord> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        const row = await writeExecutorFor(input.orgId)
          .insertInto('thread_message_ratings')
          .values({
            org_id: input.orgId,
            thread_id: input.threadId,
            thread_seq: input.threadSeq,
            actor_id: input.actorId,
            value: input.value,
            created_at: input.at,
            updated_at: input.at,
          })
          .onConflict((conflict) =>
            conflict
              .columns(['org_id', 'thread_id', 'thread_seq', 'actor_id'])
              .doUpdateSet({ value: input.value, updated_at: input.at }),
          )
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(
            `thread message rating was not stored: thread=${input.threadId} seq=${input.threadSeq} actor=${input.actorId}`,
          );
        }
        return toRecord(row);
      },
      'thread message rating upsert',
    );
  }

  async delete(
    orgId: string,
    threadId: string,
    threadSeq: number,
    actorId: string,
  ): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .deleteFrom('thread_message_ratings')
          .where('org_id', '=', orgId)
          .where('thread_id', '=', threadId)
          .where('thread_seq', '=', threadSeq)
          .where('actor_id', '=', actorId)
          .returning('thread_seq')
          .executeTakeFirst();
        return row !== undefined;
      },
      'thread message rating delete',
    );
  }
}
