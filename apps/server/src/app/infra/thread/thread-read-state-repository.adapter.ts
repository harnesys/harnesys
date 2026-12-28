import { Injectable } from '@harnesys/brix';
import { type Selectable, sql } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { type ThreadReadStateRecord } from '../../domain/thread/thread.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { ThreadReadStatesTable } from '../persistence/schema/org-db.ts';
import { chunkSqlValues } from '../persistence/sql-in-chunks.ts';

type ThreadReadStateRow = Selectable<ThreadReadStatesTable>;

function toRecord(row: ThreadReadStateRow): ThreadReadStateRecord {
  return {
    orgId: row.org_id,
    threadId: row.thread_id,
    actorId: row.actor_id,
    lastSeenAt: row.last_seen_at,
    mutedAt: row.muted_at ?? null,
  };
}

@Injectable()
export class ThreadReadStateRepositoryAdapter extends ThreadReadStateRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async find(
    orgId: string,
    threadId: string,
    actorId: string,
  ): Promise<ThreadReadStateRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('thread_read_states')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('actor_id', '=', actorId)
      .executeTakeFirst();
    return row === undefined ? undefined : toRecord(row);
  }

  async listByThreads(orgId: string, threadIds: string[]): Promise<ThreadReadStateRecord[]> {
    if (threadIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const rows: ThreadReadStateRow[] = [];
    for (const batch of chunkSqlValues([...new Set(threadIds)])) {
      rows.push(
        ...(await executor
          .selectFrom('thread_read_states')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('thread_id', 'in', batch)
          .execute()),
      );
    }
    return rows.map(toRecord);
  }

  async markRead(
    orgId: string,
    threadId: string,
    actorId: string,
    at: string,
  ): Promise<ThreadReadStateRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .insertInto('thread_read_states')
          .values({
            org_id: orgId,
            thread_id: threadId,
            actor_id: actorId,
            last_seen_at: at,
            muted_at: null,
          })
          .onConflict((conflict) =>
            conflict.columns(['org_id', 'thread_id', 'actor_id']).doUpdateSet({
              last_seen_at: sql<string>`case when thread_read_states.last_seen_at > ${at} then thread_read_states.last_seen_at else ${at} end`,
            }),
          )
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`thread read state was not stored: thread=${threadId} actor=${actorId}`);
        }
        return toRecord(row);
      },
      'thread read state mark',
    );
  }

  async setMuted(
    orgId: string,
    threadId: string,
    actorId: string,
    mutedAt: string | null,
  ): Promise<ThreadReadStateRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const existing = await executor
          .selectFrom('thread_read_states')
          .select('last_seen_at')
          .where('org_id', '=', orgId)
          .where('thread_id', '=', threadId)
          .where('actor_id', '=', actorId)
          .executeTakeFirst();
        const row = await executor
          .insertInto('thread_read_states')
          .values({
            org_id: orgId,
            thread_id: threadId,
            actor_id: actorId,
            last_seen_at: existing?.last_seen_at ?? new Date(0).toISOString(),
            muted_at: mutedAt,
          })
          .onConflict((conflict) =>
            conflict
              .columns(['org_id', 'thread_id', 'actor_id'])
              .doUpdateSet({ muted_at: mutedAt }),
          )
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`thread read state was not stored: thread=${threadId} actor=${actorId}`);
        }
        return toRecord(row);
      },
      'thread read state mute',
    );
  }
}
