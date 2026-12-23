import { Injectable } from '@harnesys/brix';
import type {
  ListThreadsResponse,
  ThreadCategory,
  ThreadMemberPublic,
  ThreadParticipant,
} from '@harnesys/contracts';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  isHiddenThreadKind,
  type ThreadActiveRun,
  type ThreadMemberRecord,
  type ThreadRecord,
} from '../../domain/thread/thread.ts';
import { originOf } from './thread-origin.ts';
import { canReadThread, hasActiveOwner } from '../../domain/thread/thread-access.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { runAttributionNamesOf } from './run-attribution.ts';
import { type RunAttributionNames, toThreadSummary, unreadOf } from './thread.helpers.ts';

export interface ListThreadsRequest {
  orgId: string;
  principal: Principal;
  includeArchived?: boolean;
  includeWorkflows?: boolean;
  categories?: readonly ThreadCategory[];
  issueBoardId?: string;
  issueStatusKeys?: readonly string[];
  onlyActive?: boolean;
  excludeFinished?: boolean;
}

const LIVE_RUN_STATUSES = new Set(['queued', 'running', 'waiting', 'needs_input']);

function threadCategoryOf(thread: ThreadRecord): ThreadCategory {
  const origin = originOf(thread);
  if (thread.kind === 'workflow') {
    return 'workflows';
  }
  if (origin === 'eval') {
    return 'evals';
  }
  if (thread.kind === 'issue') {
    return 'issues';
  }
  if (thread.kind === 'direct') {
    return 'people';
  }
  if (thread.kind === 'group') {
    return 'groups';
  }
  if (origin === 'automation') {
    return 'runs';
  }
  return 'agents';
}

function isThreadActive(run: ThreadActiveRun | undefined): boolean {
  return run !== undefined && LIVE_RUN_STATUSES.has(run.status);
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
      const categories = request.categories === undefined ? null : new Set(request.categories);
      const activeByThread = new Map(
        (await this.threads.listActiveRuns(request.orgId)).map(
          (run) => [run.threadId, run] as const,
        ),
      );
      const hasIssueFilter =
        request.issueBoardId !== undefined ||
        request.issueStatusKeys !== undefined ||
        request.excludeFinished === true;
      const issueById = hasIssueFilter
        ? new Map(
            (await this.issues.listByOrg(request.orgId)).map((issue) => [issue.id, issue] as const),
          )
        : null;
      const boardById =
        request.issueBoardId !== undefined || request.excludeFinished === true
          ? new Map(
              (await this.boards.listByOrg(request.orgId)).map((board) => [board.id, board] as const),
            )
          : null;
      const statusKeys =
        request.issueStatusKeys === undefined ? null : new Set(request.issueStatusKeys);
      const rows = (await this.threads.listByOrg(request.orgId)).filter((thread) => {
        if (isHiddenThreadKind(thread.kind)) {
          const includeWorkflow =
            (request.includeWorkflows === true || categories?.has('workflows') === true) &&
            thread.kind === 'workflow';
          if (!includeWorkflow) {
            return false;
          }
        }
        if (request.includeArchived !== true && (thread.archivedAt ?? null) !== null) {
          return false;
        }
        const category = threadCategoryOf(thread);
        if (categories !== null && !categories.has(category)) {
          return false;
        }
        if (request.onlyActive === true && !isThreadActive(activeByThread.get(thread.id))) {
          return false;
        }
        if (category !== 'issues' || !hasIssueFilter) {
          return true;
        }
        const issue = thread.issueId ? issueById?.get(thread.issueId) : undefined;
        if (request.issueBoardId !== undefined && issue?.boardId !== request.issueBoardId) {
          return false;
        }
        if (statusKeys !== null && (issue === undefined || !statusKeys.has(issue.statusKey))) {
          return false;
        }
        if (request.excludeFinished === true && issue !== undefined) {
          const status = boardById?.get(issue.boardId)?.statuses.find(
            (entry) => entry.key === issue.statusKey,
          );
          if (status?.category === 'finished' || status?.category === 'cancelled') {
            return false;
          }
        }
        return true;
      });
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
