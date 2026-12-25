import type { Kysely, Selectable, Transaction } from 'kysely';
import type { OrgDB, ThreadsTable } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export function findThreadByDmKeyRow(
  executor: OrgExecutor,
  orgId: string,
  dmKey: string,
): Promise<Selectable<ThreadsTable> | undefined> {
  return executor
    .selectFrom('threads')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('dm_key', '=', dmKey)
    .executeTakeFirst();
}

export function findLatestChatWithAgentRow(
  executor: OrgExecutor,
  orgId: string,
  userActorId: string,
  agentId: string,
): Promise<Selectable<ThreadsTable> | undefined> {
  return executor
    .selectFrom('threads')
    .innerJoin('thread_members as agentMember', (join) =>
      join
        .onRef('agentMember.thread_id', '=', 'threads.id')
        .onRef('agentMember.org_id', '=', 'threads.org_id'),
    )
    .innerJoin('actors as agentActor', (join) =>
      join
        .onRef('agentActor.id', '=', 'agentMember.actor_id')
        .onRef('agentActor.org_id', '=', 'agentMember.org_id'),
    )
    .innerJoin('thread_members as userMember', (join) =>
      join
        .onRef('userMember.thread_id', '=', 'threads.id')
        .onRef('userMember.org_id', '=', 'threads.org_id'),
    )
    .selectAll('threads')
    .where('threads.org_id', '=', orgId)
    .where('threads.kind', '=', 'chat')
    .where('threads.archived_at', 'is', null)
    .where('agentActor.kind', '=', 'agent')
    .where('agentActor.ref_id', '=', agentId)
    .where('userMember.actor_id', '=', userActorId)
    .orderBy('threads.updated_at', 'desc')
    .limit(1)
    .executeTakeFirst();
}
