import { Injectable } from '@harnesys/brix';
import type { Selectable } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import type {
  ThreadMemberInsert,
  ThreadMemberRecord,
  ThreadMemberRole,
} from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { ThreadMembersTable } from '../persistence/schema/org-db.ts';
import { chunkSqlValues } from '../persistence/sql-in-chunks.ts';

type ThreadMemberRow = Selectable<ThreadMembersTable>;

function toRecord(row: ThreadMemberRow): ThreadMemberRecord {
  return {
    orgId: row.org_id,
    threadId: row.thread_id,
    actorId: row.actor_id,
    role: row.role as ThreadMemberRole,
    joinedAt: row.joined_at,
  };
}

@Injectable()
export class ThreadMemberRepositoryAdapter extends ThreadMemberRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listByThread(orgId: string, threadId: string): Promise<ThreadMemberRecord[]> {
    return this.listByThreads(orgId, [threadId]);
  }

  async listByThreads(orgId: string, threadIds: string[]): Promise<ThreadMemberRecord[]> {
    if (threadIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const rows: ThreadMemberRow[] = [];
    for (const batch of chunkSqlValues([...new Set(threadIds)])) {
      rows.push(
        ...(await executor
          .selectFrom('thread_members')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('thread_id', 'in', batch)
          .orderBy('joined_at', 'asc')
          .execute()),
      );
    }
    rows.sort((left, right) => left.joined_at.localeCompare(right.joined_at));
    return rows.map(toRecord);
  }

  async listThreadIdsByActor(orgId: string, actorId: string): Promise<string[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('thread_members')
      .select('thread_id')
      .where('org_id', '=', orgId)
      .where('actor_id', '=', actorId)
      .execute();
    return rows.map((row) => row.thread_id);
  }

  async find(
    orgId: string,
    threadId: string,
    actorId: string,
  ): Promise<ThreadMemberRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('thread_members')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('actor_id', '=', actorId)
      .executeTakeFirst();
    return row === undefined ? undefined : toRecord(row);
  }

  async ensure(rec: ThreadMemberInsert): Promise<ThreadMemberRecord> {
    return await orgTransactions().runInTransaction(
      rec.orgId,
      async () => {
        await this.provider.openOrg(rec.orgId);
        const executor = writeExecutorFor(rec.orgId);
        await executor
          .insertInto('thread_members')
          .values({
            org_id: rec.orgId,
            thread_id: rec.threadId,
            actor_id: rec.actorId,
            role: rec.role,
            joined_at: rec.joinedAt,
          })
          .onConflict((conflict) => conflict.doNothing())
          .execute();
        const row = await executor
          .selectFrom('thread_members')
          .selectAll()
          .where('org_id', '=', rec.orgId)
          .where('thread_id', '=', rec.threadId)
          .where('actor_id', '=', rec.actorId)
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(
            `thread member was not stored: thread=${rec.threadId} actor=${rec.actorId}`,
          );
        }
        return toRecord(row);
      },
      'thread member ensure',
    );
  }

  async setRole(
    orgId: string,
    threadId: string,
    actorId: string,
    role: ThreadMemberRole,
  ): Promise<ThreadMemberRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('thread_members')
          .set({ role })
          .where('org_id', '=', orgId)
          .where('thread_id', '=', threadId)
          .where('actor_id', '=', actorId)
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`thread member not found: thread=${threadId} actor=${actorId}`);
        }
        return toRecord(row);
      },
      'thread member role set',
    );
  }

  async remove(orgId: string, threadId: string, actorId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('thread_members')
          .where('org_id', '=', orgId)
          .where('thread_id', '=', threadId)
          .where('actor_id', '=', actorId)
          .execute();
      },
      'thread member remove',
    );
  }
}
