import { Injectable } from '@harnesys/brix';
import type { Selectable } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import type {
  ThreadParticipantInsert,
  ThreadParticipantRecord,
  ThreadParticipantRole,
} from '../../domain/thread/thread.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { ThreadParticipantsTable } from '../persistence/schema/org-db.ts';

type ThreadParticipantRow = Selectable<ThreadParticipantsTable>;

export const THREAD_PARTICIPANT_BATCH_SIZE = 500;

export function chunkThreadIds(threadIds: readonly string[]): string[][] {
  const batches: string[][] = [];
  for (let start = 0; start < threadIds.length; start += THREAD_PARTICIPANT_BATCH_SIZE) {
    batches.push(threadIds.slice(start, start + THREAD_PARTICIPANT_BATCH_SIZE));
  }
  return batches;
}

function toRecord(row: ThreadParticipantRow): ThreadParticipantRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    threadId: row.thread_id,
    provider: row.provider,
    providerUserId: row.provider_user_id,
    displayName: row.display_name,
    username: row.username ?? null,
    role: row.role as ThreadParticipantRole,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class ThreadParticipantRepositoryAdapter extends ThreadParticipantRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listByThread(orgId: string, threadId: string): Promise<ThreadParticipantRecord[]> {
    return this.listByThreads(orgId, [threadId]);
  }

  async listByThreads(orgId: string, threadIds: string[]): Promise<ThreadParticipantRecord[]> {
    if (threadIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const rows: ThreadParticipantRow[] = [];
    for (const batch of chunkThreadIds(threadIds)) {
      rows.push(
        ...(await executor
          .selectFrom('thread_participants')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('thread_id', 'in', batch)
          .execute()),
      );
    }
    return rows.map(toRecord);
  }

  async findById(
    orgId: string,
    threadId: string,
    id: string,
  ): Promise<ThreadParticipantRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('thread_participants')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? undefined : toRecord(row);
  }

  async findByUserId(
    orgId: string,
    threadId: string,
    userId: string,
  ): Promise<ThreadParticipantRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('thread_participants')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('provider', '=', 'app')
      .where('provider_user_id', '=', userId)
      .executeTakeFirst();
    return row === undefined ? undefined : toRecord(row);
  }

  async ensure(rec: ThreadParticipantInsert): Promise<ThreadParticipantRecord> {
    return await orgTransactions().runInTransaction(
      rec.orgId,
      async () => {
        await this.provider.openOrg(rec.orgId);
        const executor = writeExecutorFor(rec.orgId);
        await executor
          .insertInto('thread_participants')
          .values({
            id: rec.id,
            org_id: rec.orgId,
            thread_id: rec.threadId,
            provider: rec.provider,
            provider_user_id: rec.providerUserId,
            display_name: rec.displayName,
            username: rec.username ?? null,
            role: rec.role ?? 'member',
            first_seen_at: rec.firstSeenAt,
            last_seen_at: rec.lastSeenAt ?? null,
            created_at: rec.createdAt,
            updated_at: rec.updatedAt,
          })
          .onConflict((conflict) => conflict.doNothing())
          .execute();
        const row = await executor
          .selectFrom('thread_participants')
          .selectAll()
          .where('org_id', '=', rec.orgId)
          .where('thread_id', '=', rec.threadId)
          .where('provider', '=', rec.provider)
          .where('provider_user_id', '=', rec.providerUserId)
          .executeTakeFirst();
        if (row === undefined) {
          throw new ThreadValidationException(
            `thread participant not stored: ${rec.providerUserId}`,
          );
        }
        return toRecord(row);
      },
      'thread participant ensure',
    );
  }

  async setRole(
    orgId: string,
    threadId: string,
    id: string,
    role: ThreadParticipantRole,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('thread_participants')
          .set({ role, updated_at: new Date().toISOString() })
          .where('org_id', '=', orgId)
          .where('thread_id', '=', threadId)
          .where('id', '=', id)
          .execute();
      },
      'thread participant role set',
    );
  }

  async touchSeen(
    orgId: string,
    threadId: string,
    providerUserId: string,
    at: string,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('thread_participants')
          .set({ last_seen_at: at, updated_at: at })
          .where('org_id', '=', orgId)
          .where('thread_id', '=', threadId)
          .where('provider', '=', 'app')
          .where('provider_user_id', '=', providerUserId)
          .execute();
      },
      'thread participant touch',
    );
  }

  async remove(orgId: string, threadId: string, id: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('thread_participants')
          .where('org_id', '=', orgId)
          .where('thread_id', '=', threadId)
          .where('id', '=', id)
          .execute();
      },
      'thread participant remove',
    );
  }

  async countByThread(orgId: string, threadId: string): Promise<number> {
    return (await this.listByThread(orgId, threadId)).length;
  }

  async requireParticipant(
    orgId: string,
    threadId: string,
    id: string,
  ): Promise<ThreadParticipantRecord | undefined> {
    const found = await this.findById(orgId, threadId, id);
    if (!found) {
      throw new ThreadNotFoundException(`${threadId}:${id}`);
    }
    return found;
  }
}
