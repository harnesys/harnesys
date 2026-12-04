import { Injectable } from '@harnesys/brix';
import type { CreateThreadBody, ThreadKind, ThreadPolicy, ThreadPublic } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentNotFoundException } from '../../domain/agent/agent.error.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { collectInheritedEvents } from '../../domain/thread/fork-logs.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { DEFAULT_HISTORY_LAST } from '../../domain/thread/thread-policy.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import {
  defaultKind,
  defaultVisibility,
  type ResolvedCreate,
  resolveMemberActors,
  validateThreadKind,
} from './create-thread.helpers.ts';
import {
  DEFAULT_THREAD_TITLE,
  membersOf,
  participantsOf,
  toThreadPublic,
} from './thread.helpers.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface CreateThreadRequest {
  orgId: string;
  body: CreateThreadBody;
  principal?: Principal;
  actorId?: string;
  agentId?: string;
}

interface ForkInfo {
  parentThreadId: string | null;
  forkAt: string | null;
  inheritedEventCount: number;
}

@Injectable()
export class CreateThreadUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly readStates: ThreadReadStateRepositoryPort,
    private readonly participants: ThreadParticipantRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly actorDirectory: ActorDirectory,
    private readonly actorResolver: CollaborationActorResolver,
    private readonly executor: LocalExecutorPort,
    private readonly events: EventBusPort,
    private readonly issues: IssueRepositoryPort,
    private readonly transactions: OrgTransactionPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: CreateThreadRequest): Promise<ThreadPublic> {
    if (request.principal) {
      await this.access.assertCreate(request.orgId, request.principal);
    }
    const resolved = await this.resolveCreate(request);
    const fork = await this.resolveFork(request, resolved.kind);
    const now = new Date().toISOString();
    const threadId = crypto.randomUUID();
    const thread = await this.transactions.runInTransaction(request.orgId, () =>
      this.persist(request, resolved, fork, threadId, now),
    );
    this.events.publish(request.orgId, 'platform:threads:created', {
      orgId: request.orgId,
      threadId: thread.id,
      title: thread.title,
      kind: resolved.kind,
      agentId: resolved.agent?.id ?? null,
      createdAt: now,
    });
    const deps = {
      members: this.members,
      readStates: this.readStates,
      participants: this.participants,
      actors: this.actors,
    };
    return toThreadPublic({
      thread,
      members: await membersOf(deps, request.orgId, thread.id),
      participants: await participantsOf(deps, request.orgId, thread.id),
      active: null,
      unread: false,
      lastSeenAt: resolved.creator === null ? null : now,
      mutedAt: null,
      events: [],
      inheritedEventCount: fork.inheritedEventCount,
    });
  }

  private async persist(
    request: CreateThreadRequest,
    resolved: ResolvedCreate,
    fork: ForkInfo,
    threadId: string,
    now: string,
  ): Promise<ThreadRecord> {
    const created = await this.threads.insert({
      id: threadId,
      orgId: request.orgId,
      title: request.body.title?.trim() || DEFAULT_THREAD_TITLE,
      kind: resolved.kind,
      visibility: resolved.visibility,
      autoReplyAgentId: resolved.agent?.id ?? null,
      policy: threadPolicyOf(request.body, resolved.kind),
      lastThreadSeq: 0,
      conversationCount: 0,
      parentThreadId: fork.parentThreadId,
      forkAt: fork.forkAt,
      inheritedEventCount: fork.inheritedEventCount,
      metadata: threadMetadataOf(request.body, resolved.agent),
      runProfileId: null,
      runDirectory: null,
      workspaceRef: null,
      ...(resolved.issueId !== null ? { issueId: resolved.issueId } : {}),
      createdAt: now,
      updatedAt: now,
    });
    for (const member of this.createdMembersOf(resolved)) {
      await this.members.ensure({
        orgId: request.orgId,
        threadId: created.id,
        actorId: member.actor.id,
        role: member.role,
        joinedAt: now,
      });
    }
    if (resolved.creator !== null) {
      await this.readStates.markRead(request.orgId, created.id, resolved.creator.id, now);
    }
    return created;
  }

  private createdMembersOf(
    resolved: ResolvedCreate,
  ): Array<{ actor: ActorRecord; role: 'owner' | 'member' }> {
    if (resolved.kind === 'issue' || resolved.kind === 'schedule' || resolved.kind === 'webhook') {
      return resolved.agentActor === null ? [] : [{ actor: resolved.agentActor, role: 'member' }];
    }
    const out: Array<{ actor: ActorRecord; role: 'owner' | 'member' }> = [];
    if (resolved.creator !== null) {
      out.push({ actor: resolved.creator, role: 'owner' });
    }
    for (const actor of resolved.members) {
      out.push({ actor, role: 'member' });
    }
    return out;
  }

  private async resolveCreate(request: CreateThreadRequest): Promise<ResolvedCreate> {
    const requestedKind = request.body.kind ?? defaultKind(request.body);
    if (requestedKind === 'direct') {
      throw new ThreadValidationException(
        'direct threads are created through POST /threads/dm, not POST /threads',
      );
    }
    const agent = request.body.agentId
      ? await this.requireAgent(request.orgId, request.body.agentId)
      : null;
    const issueId = await this.resolveIssueId(request, requestedKind);
    const creator = await this.resolveCreator(request, agent);
    const memberActors = await resolveMemberActors(
      this.actors,
      request.orgId,
      request.body.memberActorIds ?? [],
    );
    const agentActor =
      agent === null ? null : await this.actorDirectory.ensureAgentActor(request.orgId, agent.id);
    const kind = validateThreadKind({
      kind: requestedKind,
      agent,
      agentActor,
      issueId,
      creator,
      memberActors,
    });
    const members = memberActors.filter(
      (actor) => actor.id !== creator?.id && actor.id !== agentActor?.id,
    );
    if (kind === 'issue' || kind === 'schedule' || kind === 'webhook') {
      if (agentActor === null) {
        throw new ThreadValidationException(`a ${kind} thread requires an agent`);
      }
      if (memberActors.length > 0) {
        throw new ThreadValidationException(`a ${kind} thread has exactly one runtime agent`);
      }
    }
    if (agentActor !== null && kind !== 'issue' && kind !== 'schedule' && kind !== 'webhook') {
      members.push(agentActor);
    }
    return {
      kind,
      visibility: defaultVisibility(kind),
      agent,
      agentActor,
      members,
      creator,
      issueId,
    };
  }

  private async resolveIssueId(
    request: CreateThreadRequest,
    kind: ThreadKind,
  ): Promise<string | null> {
    if (!request.body.issueId) {
      return null;
    }
    if (kind !== 'issue') {
      throw new ThreadValidationException('issueId requires kind "issue"');
    }
    const issueId = request.body.issueId;
    if (!(await this.issues.findById(request.orgId, issueId))) {
      throw new IssueNotFoundException(issueId);
    }
    return issueId;
  }

  private async resolveCreator(
    request: CreateThreadRequest,
    agent: AgentRecord | null,
  ): Promise<ActorRecord | null> {
    if (request.actorId) {
      return (await this.actors.findById(request.orgId, request.actorId)) ?? null;
    }
    if (request.principal) {
      const actorId = await this.actorResolver.resolveRequired({
        orgId: request.orgId,
        principal: request.principal,
      });
      return (await this.actors.findById(request.orgId, actorId)) ?? null;
    }
    if (request.agentId) {
      return this.actorDirectory.ensureAgentActor(request.orgId, request.agentId);
    }
    if (agent !== null) {
      return this.actorDirectory.ensureAgentActor(request.orgId, agent.id);
    }
    return null;
  }

  private async requireAgent(orgId: string, agentId: string): Promise<AgentRecord> {
    const agent = await this.agents.findById(orgId, agentId);
    if (agent === undefined) {
      throw new AgentNotFoundException(agentId);
    }
    return agent;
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
}

function threadPolicyOf(body: CreateThreadBody, kind: ThreadKind): ThreadPolicy {
  return {
    version: 2,
    ...(kind === 'group'
      ? { historyMode: 'last' as const, historyLast: DEFAULT_HISTORY_LAST }
      : {}),
    ...body.policy,
    responderMode: body.policy?.responderMode ?? (kind === 'group' ? 'mention' : 'auto'),
  };
}

function threadMetadataOf(
  body: CreateThreadBody,
  agent: AgentRecord | null,
): Record<string, unknown> {
  return {
    runMode: agent?.defaultModeId ?? undefined,
    ...(body.icon !== undefined ? { icon: body.icon } : {}),
    ...(body.color !== undefined ? { color: body.color } : {}),
  };
}
