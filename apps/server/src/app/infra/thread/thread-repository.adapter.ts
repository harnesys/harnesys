import { Injectable } from '@harnesys/brix';
import type { WorkspaceRef } from '@harnesys/contracts';
import { type Kysely, type Transaction } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import type {
  ThreadActiveRun,
  ThreadInsert,
  ThreadPatch,
  ThreadRecord,
} from '../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { sourceRootsOf } from '../persistence/source-roots.query.ts';
import { projectLegacyRunDirectory } from './legacy-workspace-ref.ts';
import { mapThreadConstraintError } from './thread-constraint-error.ts';
import { lockThreadRowsForDeletion } from './thread-deletion-lock.query.ts';
import { findLatestChatWithAgentRow, findThreadByDmKeyRow } from './thread-lookup.queries.ts';
import { threadPatchUpdates } from './thread-patch-updates.ts';
import { toThread } from './thread-row-mapping.ts';
import { threadHasRunsRow } from './thread-run-existence.query.ts';
import { findActiveRun, listActiveRuns, threadIdsWithRuns } from './thread-run-lookup.query.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class ThreadRepositoryAdapter extends ThreadRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private async write<T>(
    orgId: string,
    label: string,
    work: (executor: OrgExecutor) => Promise<T>,
  ): Promise<T> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await work(writeExecutorFor(orgId));
      },
      label,
    );
  }

  async findByDmKey(orgId: string, dmKey: string): Promise<ThreadRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const row = await findThreadByDmKeyRow(executor, orgId, dmKey);
    if (row === undefined) {
      return undefined;
    }
    return toThread(row, await sourceRootsOf(executor, orgId));
  }

  async findLatestChatWithAgent(
    orgId: string,
    userActorId: string,
    agentId: string,
  ): Promise<ThreadRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const row = await findLatestChatWithAgentRow(executor, orgId, userActorId, agentId);
    if (row === undefined) {
      return undefined;
    }
    return toThread(row, await sourceRootsOf(executor, orgId));
  }

  async listByOrg(orgId: string): Promise<ThreadRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const sourceRoots = await sourceRootsOf(executor, orgId);
    const rows = await executor
      .selectFrom('threads')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('updated_at', 'asc')
      .execute();
    return rows.map((row) => toThread(row, sourceRoots));
  }

  async findById(orgId: string, id: string): Promise<ThreadRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const row = await executor
      .selectFrom('threads')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    if (row === undefined) {
      return undefined;
    }
    return toThread(row, await sourceRootsOf(executor, orgId));
  }

  async insert(rec: ThreadInsert): Promise<ThreadRecord> {
    return await this.write(rec.orgId, 'thread insert', (executor) =>
      this.insertWithin(executor, rec),
    );
  }

  private async insertWithin(executor: OrgExecutor, rec: ThreadInsert): Promise<ThreadRecord> {
    try {
      const sourceRoots = await sourceRootsOf(executor, rec.orgId);
      const workspaceRef = rec.workspaceRef ?? null;
      const row = await executor
        .insertInto('threads')
        .values({
          id: rec.id,
          org_id: rec.orgId,
          title: rec.title,
          kind: rec.kind,
          visibility: rec.visibility ?? 'org',
          dm_key: rec.dmKey ?? null,
          auto_reply_agent_id: rec.autoReplyAgentId,
          policy: rec.policy === undefined ? undefined : JSON.stringify(rec.policy),
          last_thread_seq: rec.lastThreadSeq,
          conversation_count: rec.conversationCount,
          parent_thread_id: rec.parentThreadId,
          fork_at: rec.forkAt,
          inherited_event_count: String(rec.inheritedEventCount),
          metadata: JSON.stringify(rec.metadata ?? {}),
          issue_id: rec.issueId ?? null,
          run_profile_id: rec.runProfileId ?? null,
          run_directory:
            workspaceRef === null
              ? (rec.runDirectory ?? null)
              : projectLegacyRunDirectory(workspaceRef, sourceRoots),
          workspace_ref: workspaceRef === null ? null : JSON.stringify(workspaceRef),
          created_at: rec.createdAt,
          updated_at: rec.updatedAt,
        })
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        throw new Error(`thread ${rec.id} was not stored`);
      }
      return toThread(row, sourceRoots);
    } catch (err) {
      throw mapThreadConstraintError(err);
    }
  }

  async patch(orgId: string, id: string, patch: ThreadPatch): Promise<ThreadRecord> {
    return await this.write(orgId, 'thread patch', (executor) =>
      this.patchWithin(executor, orgId, id, patch),
    );
  }

  private async patchWithin(
    executor: OrgExecutor,
    orgId: string,
    id: string,
    patch: ThreadPatch,
  ): Promise<ThreadRecord> {
    const sourceRoots = await sourceRootsOf(executor, orgId);
    const row = await executor
      .updateTable('threads')
      .set(threadPatchUpdates(patch, sourceRoots))
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new ThreadNotFoundException(id);
    }
    return toThread(row, sourceRoots);
  }

  override async setWorkspaceRef(
    orgId: string,
    id: string,
    workspaceRef: WorkspaceRef | null,
  ): Promise<ThreadRecord> {
    return await this.write(orgId, 'thread workspace ref set', (executor) =>
      this.setWorkspaceRefWithin(executor, orgId, id, workspaceRef),
    );
  }

  private async setWorkspaceRefWithin(
    executor: OrgExecutor,
    orgId: string,
    id: string,
    workspaceRef: WorkspaceRef | null,
  ): Promise<ThreadRecord> {
    const sourceRoots = await sourceRootsOf(executor, orgId);
    const legacy = projectLegacyRunDirectory(workspaceRef, sourceRoots);
    const row = await executor
      .updateTable('threads')
      .set({
        workspace_ref: workspaceRef === null ? null : JSON.stringify(workspaceRef),
        ...(legacy !== null ? { run_directory: legacy } : {}),
      })
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new ThreadNotFoundException(id);
    }
    return toThread(row, sourceRoots);
  }

  async updateTitle(orgId: string, id: string, title: string): Promise<ThreadRecord> {
    return this.patch(orgId, id, { title });
  }

  async touch(orgId: string, id: string): Promise<void> {
    await this.write(orgId, 'thread touch', (executor) =>
      executor
        .updateTable('threads')
        .set({ updated_at: new Date().toISOString() })
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .execute(),
    );
  }

  async delete(orgId: string, id: string): Promise<void> {
    await this.write(orgId, 'thread delete', (executor) =>
      executor.deleteFrom('threads').where('org_id', '=', orgId).where('id', '=', id).execute(),
    );
  }

  override async deleteMany(orgId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.write(orgId, 'thread delete many', (executor) =>
      executor.deleteFrom('threads').where('org_id', '=', orgId).where('id', 'in', ids).execute(),
    );
  }

  async deleteByAgent(orgId: string, agentId: string): Promise<void> {
    await this.write(orgId, 'thread delete by agent', (executor) =>
      executor
        .deleteFrom('threads')
        .where('org_id', '=', orgId)
        .where('kind', '!=', 'group')
        .where('id', 'in', (eb) =>
          eb
            .selectFrom('thread_members')
            .innerJoin('actors', (join) =>
              join
                .onRef('actors.id', '=', 'thread_members.actor_id')
                .onRef('actors.org_id', '=', 'thread_members.org_id'),
            )
            .innerJoin('threads as memberThread', (join) =>
              join
                .onRef('memberThread.id', '=', 'thread_members.thread_id')
                .onRef('memberThread.org_id', '=', 'thread_members.org_id'),
            )
            .select('thread_members.thread_id')
            .where('thread_members.org_id', '=', orgId)
            .where('actors.kind', '=', 'agent')
            .where('actors.ref_id', '=', agentId)
            .where('memberThread.org_id', '=', orgId)
            .where('memberThread.kind', '!=', 'group'),
        )
        .execute(),
    );
  }

  async listByIssue(orgId: string, issueId: string): Promise<ThreadRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const sourceRoots = await sourceRootsOf(executor, orgId);
    const rows = await executor
      .selectFrom('threads')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .execute();
    return rows.map((row) => toThread(row, sourceRoots));
  }

  async findByIssueAndAgent(
    orgId: string,
    issueId: string,
    agentId: string,
  ): Promise<ThreadRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const row = await executor
      .selectFrom('threads')
      .innerJoin('thread_members', (join) =>
        join
          .onRef('thread_members.thread_id', '=', 'threads.id')
          .onRef('thread_members.org_id', '=', 'threads.org_id'),
      )
      .innerJoin('actors', (join) =>
        join
          .onRef('actors.id', '=', 'thread_members.actor_id')
          .onRef('actors.org_id', '=', 'thread_members.org_id'),
      )
      .selectAll('threads')
      .where('threads.org_id', '=', orgId)
      .where('threads.issue_id', '=', issueId)
      .where('actors.kind', '=', 'agent')
      .where('actors.ref_id', '=', agentId)
      .executeTakeFirst();
    if (row === undefined) {
      return undefined;
    }
    return toThread(row, await sourceRootsOf(executor, orgId));
  }

  async threadIdsWithRuns(orgId: string): Promise<Set<string>> {
    const session = await this.provider.openOrg(orgId);
    return threadIdsWithRuns(this.readExecutor(orgId, session), orgId);
  }

  async threadHasRuns(orgId: string, threadId: string): Promise<boolean> {
    const session = await this.provider.openOrg(orgId);
    return threadHasRunsRow(this.readExecutor(orgId, session), orgId, threadId);
  }

  async lockForDeletion(orgId: string, agentId: string, ids: readonly string[]): Promise<void> {
    await lockThreadRowsForDeletion(this.provider, orgId, agentId, ids);
  }

  async listActiveRuns(orgId: string): Promise<ThreadActiveRun[]> {
    const session = await this.provider.openOrg(orgId);
    return listActiveRuns(this.readExecutor(orgId, session), orgId);
  }

  async findActiveRun(orgId: string, threadId: string): Promise<ThreadActiveRun | undefined> {
    const session = await this.provider.openOrg(orgId);
    return findActiveRun(this.readExecutor(orgId, session), orgId, threadId);
  }
}
