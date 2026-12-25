import type {
  CapabilityScope,
  ThreadCreateInput,
  ThreadSummary,
  ThreadUpdateInput,
} from 'harnesys';
import type { ThreadAuthoringDeps } from '../../../application/threads/thread-authoring.executor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';

export interface OrgThreadsAuthoringDeps {
  threads: ThreadRepositoryPort;
  threadMembers: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
  authoring: ThreadAuthoringDeps;
  summary: (orgId: string, threadId: string) => Promise<ThreadSummary>;
}

export class OrgThreadsAuthoring {
  constructor(private readonly deps: OrgThreadsAuthoringDeps) {}

  async create(scope: CapabilityScope, input: ThreadCreateInput): Promise<ThreadSummary> {
    const agentIds = [...new Set(input.agentIds ?? [])];
    const kind = input.kind ?? (agentIds.length > 1 ? 'group' : 'chat');
    this.assertKind(kind, agentIds, scope.agentId);
    const memberActorIds = await this.memberActorIdsOf(scope, agentIds);
    const created = await this.deps.authoring.create.execute({
      orgId: scope.orgId,
      agentId: scope.agentId,
      body: {
        kind: input.issueId === undefined ? kind : 'issue',
        agentId: agentIds[0] ?? scope.agentId,
        ...(input.title === undefined ? {} : { title: input.title }),
        ...(input.icon === undefined ? {} : { icon: input.icon }),
        ...(input.color === undefined ? {} : { color: input.color }),
        ...(input.issueId === undefined ? {} : { issueId: input.issueId }),
        ...(memberActorIds.length === 0 ? {} : { memberActorIds }),
      },
    });
    return await this.deps.summary(scope.orgId, created.id);
  }

  async update(
    scope: CapabilityScope,
    threadId: string,
    input: ThreadUpdateInput,
  ): Promise<ThreadSummary> {
    await this.assertMember(scope, threadId, 'member');
    if (input.meta !== undefined) {
      await this.deps.authoring.updateMeta.execute({
        orgId: scope.orgId,
        threadId,
        body: input.meta,
      });
    }
    if (input.policy !== undefined) {
      await this.deps.authoring.updatePolicy.execute({
        orgId: scope.orgId,
        threadId,
        body: input.policy,
      });
    }
    if (input.issueId !== undefined) {
      await this.deps.authoring.updateIssue.execute({
        orgId: scope.orgId,
        threadId,
        body: { issueId: input.issueId },
      });
    }
    return await this.deps.summary(scope.orgId, threadId);
  }

  async remove(scope: CapabilityScope, threadId: string): Promise<void> {
    await this.assertMember(scope, threadId, 'owner');
    await this.deps.authoring.remove.execute({ orgId: scope.orgId, threadId });
  }

  private assertKind(kind: 'chat' | 'group', agentIds: string[], callerAgentId: string): void {
    if (kind === 'group' && agentIds.length < 2) {
      throw new Error('a group thread needs at least two agentIds from agents_list');
    }
    if (
      kind === 'chat' &&
      (agentIds.length > 1 || (agentIds[0] !== undefined && agentIds[0] !== callerAgentId))
    ) {
      throw new Error(
        'a chat thread runs exactly one agent — you; use kind "group" with two or more agentIds for several agents',
      );
    }
  }

  private async memberActorIdsOf(scope: CapabilityScope, agentIds: string[]): Promise<string[]> {
    const memberActorIds: string[] = [];
    for (const agentId of agentIds.slice(1)) {
      const actor = await this.deps.actors.findByRef(scope.orgId, 'agent', agentId);
      if (actor === null) {
        throw new Error(`agent ${agentId} has no actor in this org — use agents_list ids`);
      }
      memberActorIds.push(actor.id);
    }
    return memberActorIds;
  }

  private async assertMember(
    scope: CapabilityScope,
    threadId: string,
    role: 'member' | 'owner',
  ): Promise<void> {
    const thread = await this.deps.threads.findById(scope.orgId, threadId);
    if (thread === undefined) {
      throw new Error(`thread not found: ${threadId} — list threads with threads action "list"`);
    }
    const actor = await this.deps.actors.findByRef(scope.orgId, 'agent', scope.agentId);
    if (actor === null) {
      throw new Error('the calling agent has no actor in this org');
    }
    const member = await this.deps.threadMembers.find(scope.orgId, threadId, actor.id);
    if (member === undefined) {
      throw new Error(`only a member of thread ${threadId} can change it`);
    }
    if (role === 'owner' && member.role !== 'owner') {
      throw new Error(`only the owner of thread ${threadId} can delete it`);
    }
  }
}
