import { Injectable } from '@harnesys/brix';
import type { Kysely, Selectable, Transaction } from 'kysely';
import type {
  ThreadMemberInsert,
  ThreadMemberRecord,
  ThreadMemberRole,
} from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB, ThreadMembersTable } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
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

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return writeExecutorFor(orgId, session);
  }

  async listByThread(orgId: string, threadId: string): Promise<ThreadMemberRecord[]> {
    return this.listByThreads(orgId, [threadId]);
  }

  async listByThreads(orgId: string, threadIds: string[]): Promise<ThreadMemberRecord[]> {
    if (threadIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('thread_members')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', 'in', threadIds)
      .orderBy('joined_at', 'asc')
      .execute();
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
    const session = await this.provider.openOrg(rec.orgId);
    const executor = this.writeExecutor(rec.orgId, session);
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
      throw new Error(`thread member was not stored: thread=${rec.threadId} actor=${rec.actorId}`);
    }
    return toRecord(row);
  }

  async setRole(
    orgId: string,
    threadId: string,
    actorId: string,
    role: ThreadMemberRole,
  ): Promise<ThreadMemberRecord> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.writeExecutor(orgId, session)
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
  }

  async remove(orgId: string, threadId: string, actorId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
      .deleteFrom('thread_members')
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('actor_id', '=', actorId)
      .execute();
  }
}
