import { Injectable } from '@harnesys/brix';
import type {
  ListThreadsResponse,
  ThreadMemberPublic,
  ThreadParticipant,
} from '@harnesys/contracts';
import { type ActorRecord, toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type {
  ThreadMemberRecord,
  ThreadParticipantRecord,
  ThreadReadStateRecord,
  ThreadRecord,
} from '../../domain/thread/thread.ts';
import { canReadThread, hasActiveOwner } from '../../domain/thread/thread-access.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import {
  buildThreadListFilter,
  type ListThreadsFilterInput,
  sqlThreadListFilterOf,
} from './list-threads.filters.ts';
import { runAttributionNamesOf } from './run-attribution.ts';
import { type RunAttributionNames, toThreadSummary, unreadOf } from './thread.helpers.ts';

export interface ListThreadsRequest extends ListThreadsFilterInput {
  orgId: string;
  principal: Principal;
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
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
  ) {}

  async execute(request: ListThreadsRequest): Promise<ListThreadsResponse> {
    const sqlFilter = sqlThreadListFilterOf(request);
    const needsBoards = request.issueBoardId !== undefined || request.excludeFinished === true;
    const [allActors, viewerActor, activeRuns, candidateRows, boardRows] = await Promise.all([
      this.actors.listAll(request.orgId),
      request.principal.kind === 'user'
        ? this.actors.findByRef(request.orgId, 'user', request.principal.userId)
        : Promise.resolve(null),
      this.threads.listActiveRuns(request.orgId),
      typeof this.threads.listFiltered === 'function'
        ? this.threads.listFiltered(request.orgId, sqlFilter)
        : this.threads.listByOrg(request.orgId),
      needsBoards ? this.boards.listByOrg(request.orgId) : Promise.resolve(null),
    ]);
    const activeByThread = new Map(activeRuns.map((run) => [run.threadId, run] as const));
    const issueById = await this.loadIssueMap(request, candidateRows);
    const boardById =
      boardRows === null ? null : new Map(boardRows.map((board) => [board.id, board] as const));
    const excludedStatusKeys =
      request.excludeIssueStatusKeys === undefined ? null : new Set(request.excludeIssueStatusKeys);
    const rows = candidateRows.filter(
      buildThreadListFilter(request, { activeByThread, issueById, boardById, excludedStatusKeys }),
    );
    if (rows.length === 0) {
      return { items: [] };
    }
    const memberMap = groupMembersByThread(
      await this.members.listByThreads(
        request.orgId,
        rows.map((thread) => thread.id),
      ),
    );
    const visibleRows = filterVisibleThreads(rows, memberMap, allActors, viewerActor, request);
    if (visibleRows.length === 0) {
      return { items: [] };
    }
    const visibleThreadIds = visibleRows.map((thread) => thread.id);
    const visibleActiveRuns = visibleThreadIds.flatMap((id) => {
      const active = activeByThread.get(id);
      return active === undefined ? [] : [active];
    });
    const [readStateRows, participantRows, ranThreadIds, names] = await Promise.all([
      this.readStates.listByThreads(request.orgId, visibleThreadIds),
      this.participants.listByThreads(request.orgId, visibleThreadIds),
      typeof this.threads.threadIdsWithRunsForThreads === 'function'
        ? this.threads.threadIdsWithRunsForThreads(request.orgId, visibleThreadIds)
        : this.threads.threadIdsWithRuns(request.orgId),
      runAttributionNamesOf(
        this.users,
        this.nodes,
        request.orgId,
        visibleActiveRuns,
      ) satisfies Promise<RunAttributionNames>,
    ]);
    const actorById = new Map(allActors.map((actor) => [actor.id, actor] as const));
    const readStateMap = new Map(
      readStateRows.map((row) => [`${row.threadId}:${row.actorId}`, row] as const),
    );
    const participantsByThread = groupParticipantsByThread(participantRows);
    return {
      items: visibleRows.map((thread) =>
        buildThreadSummaryItem({
          thread,
          memberMap,
          actorById,
          readStateMap,
          participantsByThread,
          activeByThread,
          viewerActor,
          names,
          ranThreadIds,
        }),
      ),
    };
  }

  private async loadIssueMap(
    request: ListThreadsRequest,
    candidateRows: readonly ThreadRecord[],
  ): Promise<Map<string, IssueRecord> | null> {
    const hasIssueFilter =
      request.issueBoardId !== undefined ||
      request.excludeIssueStatusKeys !== undefined ||
      request.excludeFinished === true;
    if (!hasIssueFilter) {
      return null;
    }
    const candidateIssueIds = [
      ...new Set(
        candidateRows
          .map((thread) => thread.issueId)
          .filter((issueId): issueId is string => issueId !== undefined && issueId !== null),
      ),
    ];
    if (candidateIssueIds.length === 0) {
      return new Map();
    }
    const matchedIssues =
      typeof this.issues.listByIds === 'function'
        ? await this.issues.listByIds(request.orgId, candidateIssueIds)
        : await this.issues.listByOrg(request.orgId);
    return new Map(matchedIssues.map((issue) => [issue.id, issue] as const));
  }
}

function groupMembersByThread(
  rows: readonly ThreadMemberRecord[],
): Map<string, ThreadMemberRecord[]> {
  const map = new Map<string, ThreadMemberRecord[]>();
  for (const row of rows) {
    const list = map.get(row.threadId) ?? [];
    list.push(row);
    map.set(row.threadId, list);
  }
  return map;
}

function filterVisibleThreads(
  rows: readonly ThreadRecord[],
  memberMap: ReadonlyMap<string, ThreadMemberRecord[]>,
  allActors: readonly ActorRecord[],
  viewerActor: ActorRecord | null,
  request: ListThreadsRequest,
): ThreadRecord[] {
  const activeActorIds = new Set(
    allActors.filter((actor) => actor.status === 'active').map((actor) => actor.id),
  );
  const capabilities = request.principal.kind === 'user' ? request.principal.capabilities : [];
  return rows.filter((thread) => {
    const threadMembers = memberMap.get(thread.id) ?? [];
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
  });
}

function groupParticipantsByThread(
  rows: readonly ThreadParticipantRecord[],
): Map<string, ThreadParticipant[]> {
  const map = new Map<string, ThreadParticipant[]>();
  for (const row of rows) {
    const list = map.get(row.threadId) ?? [];
    list.push({
      id: row.id,
      provider: row.provider,
      providerUserId: row.providerUserId,
      displayName: row.displayName,
      username: row.username,
      role: row.role,
      lastSeenAt: row.lastSeenAt,
    });
    map.set(row.threadId, list);
  }
  return map;
}

function buildThreadSummaryItem(input: {
  thread: ThreadRecord;
  memberMap: ReadonlyMap<string, ThreadMemberRecord[]>;
  actorById: ReadonlyMap<string, ActorRecord>;
  readStateMap: ReadonlyMap<string, ThreadReadStateRecord>;
  participantsByThread: ReadonlyMap<string, ThreadParticipant[]>;
  activeByThread: ReadonlyMap<string, { runId: string; status: string; threadId: string }>;
  viewerActor: ActorRecord | null;
  names: RunAttributionNames;
  ranThreadIds: ReadonlySet<string>;
}) {
  const { thread, viewerActor, readStateMap } = input;
  const threadMembers = input.memberMap.get(thread.id) ?? [];
  const members: ThreadMemberPublic[] = threadMembers.flatMap((row) => {
    const actor = input.actorById.get(row.actorId);
    return actor === undefined
      ? []
      : [
          {
            actor: toActorRef(actor),
            agentId: actor.kind === 'agent' ? actor.refId : null,
            role: row.role,
            joinedAt: row.joinedAt,
            mutedAt: readStateMap.get(`${thread.id}:${row.actorId}`)?.mutedAt ?? null,
          },
        ];
  });
  const viewerReadState =
    viewerActor === null ? undefined : readStateMap.get(`${thread.id}:${viewerActor.id}`);
  return toThreadSummary({
    thread,
    members,
    participants: input.participantsByThread.get(thread.id) ?? [],
    active: input.activeByThread.get(thread.id) ?? null,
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
    names: input.names,
    bindingLocked: input.ranThreadIds.has(thread.id),
  });
}
