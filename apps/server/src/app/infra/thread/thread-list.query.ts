import type { Kysely, Transaction } from 'kysely';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import type { ThreadListFilter } from '../../domain/thread/thread-repository.port.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { toThread } from './thread-row-mapping.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function listFilteredThreads(
  executor: OrgExecutor,
  orgId: string,
  filter: ThreadListFilter,
): Promise<ThreadRecord[]> {
  if (filter.kinds !== undefined && filter.kinds.length === 0) {
    return [];
  }
  let query = executor.selectFrom('threads').selectAll().where('threads.org_id', '=', orgId);
  if (filter.includeArchived !== true) {
    query = query.where('threads.archived_at', 'is', null);
  }
  if (filter.kinds !== undefined) {
    query = query.where('threads.kind', 'in', [...filter.kinds]);
  }
  if (filter.excludeKinds !== undefined && filter.excludeKinds.length > 0) {
    query = query.where('threads.kind', 'not in', [...filter.excludeKinds]);
  }
  if (filter.issueId !== undefined) {
    query = query.where('threads.issue_id', '=', filter.issueId);
  }
  if (filter.issueBoardId !== undefined) {
    const boardId = filter.issueBoardId;
    query = query.where((eb) =>
      eb.or([
        eb('threads.kind', '!=', 'issue'),
        eb.exists(
          eb
            .selectFrom('issues')
            .select('issues.id')
            .where('issues.org_id', '=', orgId)
            .whereRef('issues.id', '=', 'threads.issue_id')
            .where('issues.board_id', '=', boardId),
        ),
      ]),
    );
  }
  query = query.orderBy('threads.updated_at', 'asc');
  if (filter.limit !== undefined) {
    query = query.limit(filter.limit);
  }
  if (filter.offset !== undefined && filter.offset > 0) {
    query = query.offset(filter.offset);
  }
  const rows = await query.execute();
  return rows.map((row) => toThread(row));
}

export async function deleteThreadsByAgent(
  executor: OrgExecutor,
  orgId: string,
  agentId: string,
): Promise<void> {
  await executor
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
    .execute();
}
