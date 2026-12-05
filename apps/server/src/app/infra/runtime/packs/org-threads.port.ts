import {
  type CapabilityScope,
  clampSearchLimit,
  type EpisodicPort,
  type ManagerThreadTailItem,
  type RunEventStore,
  readThreadHistory,
  type SessionEvent,
  searchThreadHistory,
  snippetText,
  type ThreadHistoryPage,
  type ThreadHistoryQuery,
  type ThreadQueueItem,
  type ThreadQueueQuery,
  type ThreadSearchQuery,
  type ThreadSearchResult,
  type ThreadSummary,
  type ThreadsPort,
  type ThreadTailQuery,
  type ThreadWakeInput,
  type ThreadWakeResult,
} from 'harnesys';
import { loadThreadRosters } from '../../../application/threads/thread-roster.helpers.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { ManagerTailPort } from '../../../domain/manager/manager-tail.port.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { agentMembersOf, personMembersOf } from '../../../domain/thread/thread-roster.ts';

export interface OrgThreadsPortDeps {
  threads: ThreadRepositoryPort;
  threadMembers: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
  agents: AgentRegistryPort;
  events?: RunEventStore;
  episodic?: EpisodicPort;
  tail?: ManagerTailPort;
  executor?: LocalExecutorPort;
}

const TAIL_LIMIT_MAX = 100;
const INBOX_LIMIT_MAX = 100;

export class OrgThreadsPort implements ThreadsPort {
  constructor(private readonly deps: OrgThreadsPortDeps) {}

  async list(scope: CapabilityScope): Promise<ThreadSummary[]> {
    const rows = await this.deps.threads.listByOrg(scope.orgId);
    const rosters = await loadThreadRosters(
      { members: this.deps.threadMembers, actors: this.deps.actors },
      scope.orgId,
      rows.map((row) => row.id),
    );
    return rows.map((row) => {
      const roster = rosters.get(row.id);
      const agents = roster === undefined ? [] : agentMembersOf(roster);
      const people = roster === undefined ? [] : personMembersOf(roster);
      const first = agents.at(0);
      return {
        id: row.id,
        title: row.title,
        kind: row.kind,
        agentId: first?.agentId ?? null,
        agentName: first?.name ?? null,
        members: [
          ...agents.map((member) => ({
            actorId: member.actorId,
            kind: 'agent' as const,
            displayName: member.name,
            handle: null,
            agentId: member.agentId,
            role: (roster?.members.find((row) => row.actorId === member.actorId)?.role ??
              'member') as 'owner' | 'member',
          })),
          ...people.map((member) => ({
            actorId: member.actorId,
            kind: 'user' as const,
            displayName: member.name,
            handle: member.handle,
            agentId: null,
            role: (roster?.members.find((row) => row.actorId === member.actorId)?.role ??
              'member') as 'owner' | 'member',
          })),
        ],
      };
    });
  }

  async history(scope: CapabilityScope, query: ThreadHistoryQuery): Promise<ThreadHistoryPage> {
    const threadId = await this.threadInOrg(scope, query.threadId);
    const events = await this.eventsOf(threadId);
    return readThreadHistory(events, threadId, query);
  }

  async search(scope: CapabilityScope, query: ThreadSearchQuery): Promise<ThreadSearchResult> {
    if (query.scope === 'org') {
      return await this.searchOrg(scope, query);
    }
    const threadId = await this.threadInOrg(scope, query.threadId);
    const events = await this.eventsOf(threadId);
    return searchThreadHistory(events, threadId, query);
  }

  async tail(scope: CapabilityScope, query: ThreadTailQuery): Promise<ManagerThreadTailItem[]> {
    const target = await this.threadInOrg(scope, query.threadId);
    if (this.deps.tail === undefined) {
      throw new Error('threads_tail is unavailable: thread journal port is not configured');
    }
    const requested = Math.max(1, Math.min(query.limit, TAIL_LIMIT_MAX));
    return await this.deps.tail.tail(scope.orgId, target, requested);
  }

  async wake(
    scope: CapabilityScope,
    threadId: string,
    input: ThreadWakeInput,
  ): Promise<ThreadWakeResult> {
    const thread = await this.deps.threads.findById(scope.orgId, threadId);
    if (thread === undefined) {
      throw new Error(`thread not found: ${threadId} — list threads with threads_list`);
    }
    if (thread.kind === 'group') {
      throw new Error(
        `threads_wake is not available in group threads: ${threadId} — address the agent in the group chat instead`,
      );
    }
    if (this.deps.executor === undefined) {
      throw new Error('threads_wake is unavailable: executor is not wired');
    }
    const roster = (
      await loadThreadRosters(
        { members: this.deps.threadMembers, actors: this.deps.actors },
        scope.orgId,
        [threadId],
      )
    ).get(threadId);
    const agentId = roster === undefined ? undefined : agentMembersOf(roster).at(0)?.agentId;
    if (agentId === undefined) {
      throw new Error(
        `thread ${threadId} has no agent member to wake; add an agent in thread settings first`,
      );
    }
    const enqueued = await this.deps.executor.enqueueThreadMessage(scope.orgId, {
      threadId,
      text: input.text,
      origin: 'agent',
      targetAgentIds: [agentId],
      clientEventId: input.dedupKey ? `agent-wake:${scope.agentId}:${input.dedupKey}` : null,
    });
    if (enqueued.duplicate) {
      return { status: 'coalesced' };
    }
    const drained = await this.deps.executor.drainMessageQueue(scope.orgId, threadId);
    if (drained.status === 'delivered') {
      return { status: 'delivered', runId: drained.runId };
    }
    if (drained.status === 'busy' && drained.reason === 'pending_ask') {
      return { status: 'queued', reason: 'pending_ask' };
    }
    return { status: 'queued', reason: 'active_run' };
  }

  async queue(scope: CapabilityScope, query: ThreadQueueQuery): Promise<ThreadQueueItem[]> {
    const target = await this.threadInOrg(scope, query.threadId);
    if (this.deps.executor === undefined) {
      throw new Error('threads_inbox is unavailable: executor is not wired');
    }
    const roster = (
      await loadThreadRosters(
        { members: this.deps.threadMembers, actors: this.deps.actors },
        scope.orgId,
        [target],
      )
    ).get(target);
    if (roster === undefined || agentMembersOf(roster).length === 0) {
      throw new Error(
        `thread ${target} has no agent member; inbox items need an agent target — add an agent in thread settings first`,
      );
    }
    const requested = Math.max(1, Math.min(query.limit, INBOX_LIMIT_MAX));
    const items = await this.deps.executor.listThreadQueue(scope.orgId, target, requested);
    return items.map((item) => ({
      itemId: item.itemId,
      text: item.text,
      origin: item.origin,
      targetRunId: item.targetRunId,
      clientEventId: item.clientEventId,
      queuedAt: item.queuedAt,
    }));
  }

  private async searchOrg(
    scope: CapabilityScope,
    query: ThreadSearchQuery,
  ): Promise<ThreadSearchResult> {
    if (this.deps.episodic === undefined) {
      throw new Error('threads_search scope=org is unavailable: episodic port is not configured');
    }
    const limit = clampSearchLimit(query.limit);
    const threadId =
      query.threadId === undefined ? undefined : await this.threadInOrg(scope, query.threadId);
    const hits = await this.deps.episodic.search({
      orgId: scope.orgId,
      query: query.query,
      ...(threadId !== undefined ? { threadId } : {}),
      limit,
      conversationalOnly: true,
    });
    return {
      hits: hits.map((hit) => ({
        threadId: hit.threadId,
        threadSeq: hit.threadSeq ?? 0,
        role: hit.role ?? 'assistant',
        ...(hit.author !== undefined ? { author: hit.author } : {}),
        text: snippetText(hit.text, query.query),
      })),
      hasMore: hits.length >= limit,
    };
  }

  private async threadInOrg(
    scope: CapabilityScope,
    explicitThreadId: string | undefined,
  ): Promise<string> {
    const threadId = explicitThreadId ?? scope.threadId;
    if ((await this.deps.threads.findById(scope.orgId, threadId)) === undefined) {
      throw new Error(`thread not found: ${threadId}`);
    }
    return threadId;
  }

  private async eventsOf(threadId: string): Promise<SessionEvent[]> {
    if (this.deps.events === undefined) {
      throw new Error('thread transcript is unavailable: run event store is not configured');
    }
    return await this.deps.events.listByThread(threadId);
  }
}
