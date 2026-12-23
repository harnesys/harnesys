import { Injectable } from '@harnesys/brix';
import type {
  ListThreadsResponse,
  ThreadMemberPublic,
  ThreadParticipant,
} from '@harnesys/contracts';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { ThreadMemberRecord, ThreadRecord } from '../../domain/thread/thread.ts';
import { canReadThread, hasActiveOwner } from '../../domain/thread/thread-access.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { buildThreadListFilter, type ListThreadsFilterInput } from './list-threads.filters.ts';
import { runAttributionNamesOf } from './run-attribution.ts';
import { type RunAttributionNames, toThreadSummary, unreadOf } from './thread.helpers.ts';

export interface ListThreadsRequest extends ListThreadsFilterInput {
  orgId: string;
  principal: Principal;
}

interface ThreadListSnapshot {
  rows: ThreadRecord[];
  memberMap: Map<string, ThreadMemberRecord[]>;
  readStateMap: Map<string, { lastSeenAt: string; mutedAt: string | null }>;
  activeByThread: Map<string, { runId: string; status: string; threadId: string }>;
  ranThreadIds: Set<string>;
}

@Injectable()
export class ListThreadsUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly readStates: ThreadReadStateRepositoryPort,
    private readonly participants: ThreadParticipantRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly users: UserRepository,
    private readonly nodes: NodeRepository,
    private readonly transactions: OrgTransactionPort,
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
  ) {}

  async execute(request: ListThreadsRequest): Promise<ListThreadsResponse> {
    const [allActors, viewerActor] = await Promise.all([
      this.actors.listAll(request.orgId),
      request.principal.kind === 'user'
        ? this.actors.findByRef(request.orgId, 'user', request.principal.userId)
        : Promise.resolve(null),
    ]);
    const activeActorIds = new Set(
      allActors.filter((actor) => actor.status === 'active').map((actor) => actor.id),
    );
    const actorById = new Map(allActors.map((actor) => [actor.id, actor] as const));
    const capabilities = request.principal.kind === 'user' ? request.principal.capabilities : [];
    const snapshot = await this.transactions.runInTransaction(request.orgId, async () => {
      const activeByThread = new Map(
        (await this.threads.listActiveRuns(request.orgId)).map(
          (run) => [run.threadId, run] as const,
        ),
      );
      const hasIssueFilter =
        request.issueBoardId !== undefined ||
        request.excludeIssueStatusKeys !== undefined ||
        request.excludeFinished === true;
      const issueById = hasIssueFilter
        ? new Map(
            (await this.issues.listByOrg(request.orgId)).map((issue) => [issue.id, issue] as const),
          )
        : null;
      const boardById =
        request.issueBoardId !== undefined || request.excludeFinished === true
          ? new Map(
              (await this.boards.listByOrg(request.orgId)).map(
                (board) => [board.id, board] as const,
              ),
            )
          : null;
      const excludedStatusKeys =
        request.excludeIssueStatusKeys === undefined
          ? null
          : new Set(request.excludeIssueStatusKeys);
      const filter = buildThreadListFilter(request, {
        activeByThread,
        issueById,
        boardById,
        excludedStatusKeys,
      });
      const rows = (await this.threads.listByOrg(request.orgId)).filter(filter);
      const threadIds = rows.map((thread) => thread.id);
      const memberRows = await this.members.listByThreads(request.orgId, threadIds);
      const memberMap = new Map<string, ThreadMemberRecord[]>();
      for (const row of memberRows) {
        const list = memberMap.get(row.threadId) ?? [];
        list.push(row);
        memberMap.set(row.threadId, list);
      }
      const readStateMap = new Map(
        (await this.readStates.listByThreads(request.orgId, threadIds)).map(
          (row) => [`${row.threadId}:${row.actorId}`, row] as const,
        ),
      );
      const ranThreadIds = await this.threads.threadIdsWithRuns(request.orgId);
      return {
        rows,
        memberMap,
        readStateMap,
        activeByThread,
        ranThreadIds,
      } satisfies ThreadListSnapshot;
    });
    const names: RunAttributionNames = await runAttributionNamesOf(
      this.users,
      this.nodes,
      request.orgId,
      [...snapshot.activeByThread.values()],
    );
    const participantsByThread = new Map<string, ThreadParticipant[]>();
    for (const row of await this.participants.listByThreads(
      request.orgId,
      snapshot.rows.map((thread) => thread.id),
    )) {
      const list = participantsByThread.get(row.threadId) ?? [];
      list.push({
        id: row.id,
        provider: row.provider,
        providerUserId: row.providerUserId,
        displayName: row.displayName,
        username: row.username,
        role: row.role,
        lastSeenAt: row.lastSeenAt,
      });
      participantsByThread.set(row.threadId, list);
    }
    const items = snapshot.rows
      .filter((thread) => {
        const threadMembers = snapshot.memberMap.get(thread.id) ?? [];
        const memberRoles = new Map(threadMembers.map((row) => [row.actorId, row.role] as const));
        return canReadThread({
          kind: thread.kind,
          visibility: thread.visibility,
          actorId: viewerActor?.id ?? null,
          capabilities,
          memberRoles,
          memberActorIds: new Set(threadMembers.map((row) => row.actorId)),
          hasActiveOwner: hasActiveOwner(memberRoles, activeActorIds),
          linkedExternalRead: false,
        });
      })
      .map((thread) => {
        const threadMembers = snapshot.memberMap.get(thread.id) ?? [];
        const members: ThreadMemberPublic[] = threadMembers.flatMap((row) => {
          const actor = actorById.get(row.actorId);
          return actor === undefined
            ? []
            : [
                {
                  actor: toActorRef(actor),
                  agentId: actor.kind === 'agent' ? actor.refId : null,
                  role: row.role,
                  joinedAt: row.joinedAt,
                  mutedAt:
                    snapshot.readStateMap.get(`${thread.id}:${row.actorId}`)?.mutedAt ?? null,
                },
              ];
        });
        const viewerReadState =
          viewerActor === null
            ? undefined
            : snapshot.readStateMap.get(`${thread.id}:${viewerActor.id}`);
        return toThreadSummary({
          thread,
          members,
          participants: participantsByThread.get(thread.id) ?? [],
          active: snapshot.activeByThread.get(thread.id) ?? null,
          unread:
            viewerActor === null
              ? false
              : unreadOf({
                  thread,
                  readState: viewerReadState,
                  actorCreatedAt: viewerActor.createdAt,
                }),
          lastSeenAt: viewerReadState?.lastSeenAt ?? null,
          mutedAt: viewerReadState?.mutedAt ?? null,
          names,
          bindingLocked: snapshot.ranThreadIds.has(thread.id),
        });
      });
    return { items };
  }
}
