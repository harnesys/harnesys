import { Injectable } from '@harnesys/brix';
import type { CreateThreadBody, ThreadKind, ThreadPublic } from '@harnesys/contracts';
import { AgentNotFoundException } from '../../domain/agent/agent.error.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import { UserNotFoundException } from '../../domain/identity/identity.error.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { collectInheritedEvents } from '../../domain/thread/fork-logs.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import type { ThreadParticipantInsert, ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadAgentRepositoryPort } from '../../domain/thread/thread-agent-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { DEFAULT_HISTORY_LAST } from '../../domain/thread/thread-policy.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import {
  DEFAULT_THREAD_TITLE,
  membersOf,
  participantsOf,
  toThreadPublic,
} from './thread.helpers.ts';

export interface CreateThreadRequest {
  orgId: string;
  body: CreateThreadBody;
}

interface ForkInfo {
  parentThreadId: string | null;
  forkAt: string | null;
  inheritedEventCount: number;
}

interface PersistThreadInput {
  orgId: string;
  threadId: string;
  kind: ThreadKind;
  agent: AgentRecord;
  agentIds: string[];
  participantRows: ThreadParticipantInsert[];
  issueId: string | null;
  fork: ForkInfo;
  now: string;
  body: CreateThreadBody;
}

@Injectable()
export class CreateThreadUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly threadAgents: ThreadAgentRepositoryPort,
    private readonly participants: ThreadParticipantRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly users: UserRepository,
    private readonly executor: LocalExecutorPort,
    private readonly events: EventBusPort,
    private readonly issues: IssueRepositoryPort,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async execute(request: CreateThreadRequest): Promise<ThreadPublic> {
    const { agent, agentIds, kind } = await this.resolveAgents(request);
    const issueId = await this.resolveIssue(request, kind);
    const fork = await this.resolveFork(request, kind);
    const now = new Date().toISOString();
    const threadId = crypto.randomUUID();
    const participantRows = await this.resolveParticipants(request, threadId, now);
    const thread = await this.transactions.runInTransaction(request.orgId, () =>
      this.persistThread({
        orgId: request.orgId,
        threadId,
        kind,
        agent,
        agentIds,
        participantRows,
        issueId,
        fork,
        now,
        body: request.body,
      }),
    );
    this.events.publish(request.orgId, 'platform:threads:created', {
      orgId: request.orgId,
      threadId: thread.id,
      title: thread.title,
      kind,
      agentId: agent.id,
      createdAt: now,
    });
    const deps = {
      threadAgents: this.threadAgents,
      participants: this.participants,
      agents: this.agents,
    };
    return toThreadPublic({
      thread,
      members: await membersOf(deps, request.orgId, thread.id),
      participants: await participantsOf(deps, request.orgId, thread.id),
      active: null,
      events: [],
      inheritedEventCount: fork.inheritedEventCount,
    });
  }

  private async persistThread(input: PersistThreadInput): Promise<ThreadRecord> {
    const { body, agent, kind, orgId, now } = input;
    const created = await this.threads.insert({
      id: input.threadId,
      orgId,
      title: body.title?.trim() || DEFAULT_THREAD_TITLE,
      kind,
      autoReplyAgentId: agent.id,
      policy: {
        version: 2,
        ...(kind === 'group'
          ? { historyMode: 'last' as const, historyLast: DEFAULT_HISTORY_LAST }
          : {}),
        ...body.policy,
        // Stored explicitly so the legacy-row backfill never flips new rows.
        responderMode: body.policy?.responderMode ?? (kind === 'group' ? 'mention' : 'auto'),
      },
      lastThreadSeq: 0,
      conversationCount: 0,
      parentThreadId: input.fork.parentThreadId,
      forkAt: input.fork.forkAt,
      inheritedEventCount: input.fork.inheritedEventCount,
      metadata: {
        runMode: agent.defaultModeId ?? undefined,
        ...(body.icon !== undefined ? { icon: body.icon } : {}),
        ...(body.color !== undefined ? { color: body.color } : {}),
      },
      runProfileId: null,
      runDirectory: null,
      workspaceRef: null,
      ...(input.issueId !== null ? { issueId: input.issueId } : {}),
      createdAt: now,
      updatedAt: now,
      lastReadAt: now,
    });
    for (const agentId of input.agentIds) {
      await this.threadAgents.ensure(orgId, created.id, agentId);
    }
    for (const row of input.participantRows) {
      await this.participants.ensure(row);
    }
    return created;
  }

  private async resolveAgents(request: CreateThreadRequest): Promise<{
    agent: AgentRecord;
    agentIds: string[];
    kind: ThreadKind;
  }> {
    const agent = await this.agents.findById(request.orgId, request.body.agentId);
    if (!agent) {
      throw new AgentNotFoundException(request.body.agentId);
    }
    const agentIds = [...new Set([agent.id, ...(request.body.agentIds ?? [])])];
    for (const agentId of agentIds) {
      if (!(await this.agents.findById(request.orgId, agentId))) {
        throw new AgentNotFoundException(agentId);
      }
    }
    let defaultKind: ThreadKind = 'chat';
    if (agentIds.length > 1) {
      defaultKind = 'group';
    } else if (request.body.issueId) {
      defaultKind = 'issue';
    }
    const requestedKind = request.body.kind ?? defaultKind;
    if (agentIds.length > 1 && requestedKind === 'chat') {
      throw new ThreadValidationException('a chat thread has exactly one agent');
    }
    if (request.body.issueId && agentIds.length > 1) {
      throw new ThreadValidationException('an issue thread has exactly one agent');
    }
    return { agent, agentIds, kind: agentIds.length > 1 ? 'group' : requestedKind };
  }

  private async resolveIssue(
    request: CreateThreadRequest,
    kind: ThreadKind,
  ): Promise<string | null> {
    if (!request.body.issueId) {
      return null;
    }
    if (kind !== 'issue') {
      throw new ThreadValidationException('issueId requires kind "issue"');
    }
    if (!(await this.issues.findById(request.orgId, request.body.issueId))) {
      throw new IssueNotFoundException(request.body.issueId);
    }
    return request.body.issueId;
  }

  private async resolveFork(request: CreateThreadRequest, kind: ThreadKind): Promise<ForkInfo> {
    let parentThreadId: string | null = null;
    let forkAt: string | null = null;
    let inheritedEventCount = 0;
    if (request.body.parentThreadId) {
      const parent = await this.threads.findById(request.orgId, request.body.parentThreadId);
      if (!parent) {
        throw new ThreadNotFoundException(request.body.parentThreadId);
      }
      if (parent.kind === 'group' || kind === 'group') {
        throw new ThreadValidationException('forking a group thread is not supported');
      }
      parentThreadId = parent.id;
      forkAt = request.body.forkAt?.trim() ? request.body.forkAt.trim() : null;
      if (forkAt) {
        const events = await this.executor.events(request.orgId);
        const inherited = await collectInheritedEvents(
          (threadId) => events.listByThread(threadId),
          (threadId) => this.threads.findById(request.orgId, threadId),
          parent,
        );
        inheritedEventCount = inherited.length;
      }
    } else if (request.body.forkAt?.trim()) {
      throw new ThreadValidationException('parent required for fork');
    }
    return { parentThreadId, forkAt, inheritedEventCount };
  }

  private async resolveParticipants(
    request: CreateThreadRequest,
    threadId: string,
    now: string,
  ): Promise<ThreadParticipantInsert[]> {
    return await Promise.all(
      (request.body.participantUserIds ?? []).map(async (userId) => {
        const user = await this.users.findById(userId);
        if (!user) {
          throw new UserNotFoundException(userId);
        }
        return {
          id: crypto.randomUUID(),
          orgId: request.orgId,
          threadId,
          provider: 'app',
          providerUserId: user.id,
          displayName: user.name,
          username: user.login,
          role: 'member',
          firstSeenAt: now,
          lastSeenAt: now,
          createdAt: now,
          updatedAt: now,
        };
      }),
    );
  }
}
