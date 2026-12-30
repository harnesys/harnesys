// biome-ignore-all lint/style/noExcessiveLinesPerFile: threads pack tool surface and search projection stay together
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
  type ThreadCreateInput,
  type ThreadHistoryPage,
  type ThreadHistoryQuery,
  type ThreadQueueItem,
  type ThreadQueueQuery,
  type ThreadSearchQuery,
  type ThreadSearchResult,
  type ThreadSummary,
  type ThreadsPort,
  type ThreadTailQuery,
  type ThreadUpdateInput,
  type ThreadWakeInput,
  type ThreadWakeResult,
} from 'harnesys';
import { AddThreadAgentUseCase } from '../../../application/threads/add-thread-agent.use-case.ts';
import { RemoveThreadAgentUseCase } from '../../../application/threads/remove-thread-agent.use-case.ts';
import type { ThreadAuthoringDeps } from '../../../application/threads/thread-authoring.executor.ts';
import { loadThreadRosters } from '../../../application/threads/thread-roster.helpers.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { ManagerTailPort } from '../../../domain/manager/manager-tail.port.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import {
  isHiddenThreadKind,
  SUBAGENT_THREAD_KIND,
  type ThreadRecord,
  WORKFLOW_THREAD_KIND,
} from '../../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { agentMembersOf } from '../../../domain/thread/thread-roster.ts';
import type { ThreadSearchPort } from '../../../domain/thread/thread-search.port.ts';
import { OrgThreadsAuthoring } from './org-threads-authoring.ts';
import { requireSummary, summariesOf } from './org-threads-summary.ts';

export interface ThreadMembershipDeps {
  add: AddThreadAgentUseCase;
  remove: RemoveThreadAgentUseCase;
}

export interface OrgThreadsPortDeps {
  threads: ThreadRepositoryPort;
  threadMembers: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
  agents: AgentRegistryPort;
  events?: RunEventStore;
  search?: ThreadSearchPort;
  episodic?: EpisodicPort;
  tail?: ManagerTailPort;
  executor?: LocalExecutorPort;
  membership?: ThreadMembershipDeps;
  authoring?: ThreadAuthoringDeps;
}

const TAIL_LIMIT_MAX = 100;
const INBOX_LIMIT_MAX = 100;

export class OrgThreadsPort implements ThreadsPort {
  constructor(private readonly deps: OrgThreadsPortDeps) {}

  async list(scope: CapabilityScope): Promise<ThreadSummary[]> {
    const rows = (await this.deps.threads.listByOrg(scope.orgId)).filter(
      (thread) => !isHiddenThreadKind(thread.kind) && (thread.archivedAt ?? null) === null,
    );
    return await summariesOf(this.deps, scope.orgId, rows);
  }

  async addAgent(
    scope: CapabilityScope,
    threadId: string,
    agentId: string,
  ): Promise<ThreadSummary> {
    const membership = this.membershipOf();
    await this.assertGroupMember(scope, threadId);
    await membership.add.execute({ orgId: scope.orgId, threadId, body: { agentId } });
    return await requireSummary(this.deps, scope.orgId, threadId);
  }

  async removeAgent(
    scope: CapabilityScope,
    threadId: string,
    agentId: string,
  ): Promise<ThreadSummary> {
    const membership = this.membershipOf();
    await this.assertGroupMember(scope, threadId);
    await membership.remove.execute({ orgId: scope.orgId, threadId, agentId });
    return await requireSummary(this.deps, scope.orgId, threadId);
  }

  async create(scope: CapabilityScope, input: ThreadCreateInput): Promise<ThreadSummary> {
    return await this.authoringOf().create(scope, input);
  }

  async update(
    scope: CapabilityScope,
    threadId: string,
    input: ThreadUpdateInput,
  ): Promise<ThreadSummary> {
    await this.threadInOrg(scope, threadId);
    return await this.authoringOf().update(scope, threadId, input);
  }

  async remove(scope: CapabilityScope, threadId: string): Promise<void> {
    await this.threadInOrg(scope, threadId);
    await this.authoringOf().remove(scope, threadId);
  }

  private authoringOf(): OrgThreadsAuthoring {
    if (this.deps.authoring === undefined) {
      throw new Error('thread authoring is not wired on this host');
    }
    return new OrgThreadsAuthoring({
      threads: this.deps.threads,
      threadMembers: this.deps.threadMembers,
      actors: this.deps.actors,
      authoring: this.deps.authoring,
      summary: (orgId, threadId) => requireSummary(this.deps, orgId, threadId),
    });
  }

  private membershipOf(): ThreadMembershipDeps {
    if (this.deps.membership === undefined) {
      throw new Error('thread membership is not wired on this host');
    }
    return this.deps.membership;
  }

  private async assertGroupMember(scope: CapabilityScope, threadId: string): Promise<void> {
    const thread = await this.deps.threads.findById(scope.orgId, threadId);
    if (thread === undefined || isHiddenThreadKind(thread.kind)) {
      throw new Error(`thread not found: ${threadId} — list threads with threads action "list"`);
    }
    if (thread.kind !== 'group') {
      throw new Error(
        `thread ${threadId} is a ${thread.kind} thread: agents are managed only in group threads; personal threads hold exactly one agent`,
      );
    }
    const actor =
      scope.agentId === undefined
        ? null
        : await this.deps.actors.findByRef(scope.orgId, 'agent', scope.agentId);
    if (actor === null) {
      throw new Error('the calling agent has no actor in this org');
    }
    const member = await this.deps.threadMembers.find(scope.orgId, threadId, actor.id);
    if (member === undefined) {
      throw new Error(`only a member of group thread ${threadId} can change its agents`);
    }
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
    const threadId = await this.threadForSearch(scope, query.threadId);
    if (this.deps.search !== undefined) {
      const result = await this.deps.search.search({
        orgId: scope.orgId,
        threadId,
        query: query.query,
        limit: clampSearchLimit(query.limit),
        conversationalOnly: true,
      });
      return {
        hits: result.hits.map((hit) => ({
          threadId: hit.threadId,
          threadSeq: hit.threadSeq,
          role: hit.role,
          ...(hit.author === undefined ? {} : { author: hit.author }),
          text: snippetText(hit.text, query.query),
        })),
        hasMore: result.hasMore,
      };
    }
    const events = await this.eventsOf(threadId);
    return searchThreadHistory(events, threadId, query);
  }

  async tail(scope: CapabilityScope, query: ThreadTailQuery): Promise<ManagerThreadTailItem[]> {
    const target = await this.threadInOrg(scope, query.threadId);
    if (this.deps.tail === undefined) {
      throw new Error(
        'threads action "tail" is unavailable: thread journal port is not configured',
      );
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
    if (thread === undefined || isHiddenThreadKind(thread.kind)) {
      throw new Error(`thread not found: ${threadId} — list threads with threads action "list"`);
    }
    if (thread.kind === 'group') {
      throw new Error(
        `threads action "wake" is not available in group threads: ${threadId} — address the agent in the group chat instead`,
      );
    }
    if (this.deps.executor === undefined) {
      throw new Error('threads action "wake" is unavailable: executor is not wired');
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
      throw new Error('threads action "inbox" is unavailable: executor is not wired');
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
    const limit = clampSearchLimit(query.limit);
    const threadId =
      query.threadId === undefined ? undefined : await this.threadForSearch(scope, query.threadId);
    if (this.deps.search !== undefined) {
      const result = await this.deps.search.search({
        orgId: scope.orgId,
        query: query.query,
        ...(threadId === undefined ? {} : { threadId }),
        limit,
        conversationalOnly: true,
        excludeHiddenThreads: true,
      });
      return {
        hits: result.hits.map((hit) => ({
          threadId: hit.threadId,
          threadSeq: hit.threadSeq,
          role: hit.role,
          ...(hit.author === undefined ? {} : { author: hit.author }),
          text: snippetText(hit.text, query.query),
        })),
        hasMore: result.hasMore,
      };
    }
    if (this.deps.episodic === undefined) {
      throw new Error(
        'threads action "search" scope=org is unavailable: episodic port is not configured',
      );
    }
    const hits = await this.deps.episodic.search({
      orgId: scope.orgId,
      query: query.query,
      ...(threadId !== undefined ? { threadId } : {}),
      limit,
      conversationalOnly: true,
    });
    const hidden = new Set<string>();
    const hitThreadIds = [...new Set(hits.map((hit) => hit.threadId))];
    for (const id of hitThreadIds) {
      const thread = await this.deps.threads.findById(scope.orgId, id);
      if (thread !== undefined && (await this.isSearchExcludedThread(scope.orgId, thread))) {
        hidden.add(id);
      }
    }
    const visibleHits = hits.filter((hit) => !hidden.has(hit.threadId));
    return {
      hits: visibleHits.map((hit) => ({
        threadId: hit.threadId,
        threadSeq: hit.threadSeq ?? 0,
        role: hit.role ?? 'assistant',
        ...(hit.author !== undefined ? { author: hit.author } : {}),
        text: snippetText(hit.text, query.query),
      })),
      hasMore: visibleHits.length >= limit,
    };
  }

  private async threadInOrg(
    scope: CapabilityScope,
    explicitThreadId: string | undefined,
  ): Promise<string> {
    const threadId = explicitThreadId ?? scope.threadId;
    const thread = await this.deps.threads.findById(scope.orgId, threadId);
    if (thread === undefined || isHiddenThreadKind(thread.kind)) {
      throw new Error(`thread not found: ${threadId}`);
    }
    return threadId;
  }

  private async threadForSearch(
    scope: CapabilityScope,
    explicitThreadId: string | undefined,
  ): Promise<string> {
    const threadId = explicitThreadId ?? scope.threadId;
    const thread = await this.deps.threads.findById(scope.orgId, threadId);
    if (thread === undefined || (await this.isSearchExcludedThread(scope.orgId, thread))) {
      throw new Error(`thread not found: ${threadId}`);
    }
    return threadId;
  }

  private async isSearchExcludedThread(orgId: string, thread: ThreadRecord): Promise<boolean> {
    if (thread.kind === WORKFLOW_THREAD_KIND) {
      return true;
    }
    if (thread.kind !== SUBAGENT_THREAD_KIND) {
      return false;
    }
    return !(await this.subagentParentVisible(orgId, thread));
  }

  private async subagentParentVisible(orgId: string, thread: ThreadRecord): Promise<boolean> {
    let current = thread;
    const seen = new Set([thread.id]);
    for (;;) {
      const parentId = current.parentThreadId;
      if (!parentId || seen.has(parentId)) {
        return false;
      }
      seen.add(parentId);
      const parent = await this.deps.threads.findById(orgId, parentId);
      if (parent === undefined) {
        return false;
      }
      if (parent.kind !== SUBAGENT_THREAD_KIND) {
        return parent.kind !== WORKFLOW_THREAD_KIND;
      }
      current = parent;
    }
  }

  private async eventsOf(threadId: string): Promise<SessionEvent[]> {
    if (this.deps.events === undefined) {
      throw new Error('thread transcript is unavailable: run event store is not configured');
    }
    return await this.deps.events.listByThread(threadId);
  }
}
