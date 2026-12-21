import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ThreadSummary } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadMemberInvalid, ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { isHiddenThreadKind, type ThreadRecord } from '../../domain/thread/thread.ts';
import { effectiveThreadVisibility } from '../../domain/thread/thread-access.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { agentMembersOf } from '../../domain/thread/thread-roster.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { loadThreadRoster } from './thread-roster.helpers.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface RemoveThreadMemberRequest {
  orgId: string;
  threadId: string;
  actorId: string;
  principal: Principal;
}

@Injectable()
export class RemoveThreadMemberUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly access: ThreadAccessService,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly audience: ThreadAudienceResolver,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: RemoveThreadMemberRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const caller = await this.access.resolveUserActor(request.orgId, request.principal);
    const selfLeave = caller !== undefined && caller.id === request.actorId;
    const context = selfLeave
      ? await this.access.assertRead(request.orgId, thread, request.principal)
      : await this.access.assertManage(request.orgId, thread, request.principal);
    if (isHiddenThreadKind(thread.kind)) {
      throw new ForbiddenException('workflow threads are read-only');
    }
    if (thread.kind === 'direct') {
      throw new ThreadMemberInvalid('direct thread membership is immutable');
    }
    if (thread.kind === 'issue') {
      throw new ThreadMemberInvalid(`a ${thread.kind} thread has exactly one runtime agent member`);
    }
    const target = context.members.find((row) => row.actorId === request.actorId);
    if (target === undefined) {
      throw new ThreadMemberInvalid(`actor ${request.actorId} is not a member of this thread`);
    }
    const owners = context.members.filter((row) => row.role === 'owner');
    const removingLastOwner = target.role === 'owner' && owners.length <= 1;
    if (selfLeave && removingLastOwner) {
      throw new ThreadMemberInvalid(
        'the last owner cannot leave; promote another member to owner first',
      );
    }
    await this.members.remove(request.orgId, thread.id, request.actorId);
    await this.repointAutoReply(request.orgId, thread, request.actorId);
    if (removingLastOwner) {
      await this.promoteOldestActiveMember(request.orgId, thread.id);
    }
    this.audience.invalidate(request.orgId, thread.id);
    const updated = (await this.threads.findById(request.orgId, thread.id)) ?? thread;
    const summary = await this.assembler.execute({
      orgId: request.orgId,
      thread: updated,
      ...(context.actor === undefined ? {} : { actorId: context.actor.id }),
    });
    if (effectiveThreadVisibility(thread.kind, thread.visibility) === 'members') {
      this.notifier.publishRemoved(request.orgId, thread.id, {
        kind: 'actors',
        actorIds: [request.actorId],
      });
    }
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }

  private async repointAutoReply(
    orgId: string,
    thread: ThreadRecord,
    removedActorId: string,
  ): Promise<void> {
    if (thread.autoReplyAgentId === null) {
      return;
    }
    const removedActor = await this.actors.findById(orgId, removedActorId);
    if (removedActor?.kind !== 'agent' || removedActor.refId !== thread.autoReplyAgentId) {
      return;
    }
    const roster = await loadThreadRoster(
      { members: this.members, actors: this.actors },
      orgId,
      thread.id,
    );
    const next = agentMembersOf(roster)[0]?.agentId ?? null;
    await this.threads.patch(orgId, thread.id, { autoReplyAgentId: next });
  }

  private async promoteOldestActiveMember(orgId: string, threadId: string): Promise<void> {
    const remaining = await this.members.listByThread(orgId, threadId);
    if (remaining.some((row) => row.role === 'owner')) {
      return;
    }
    const active = new Set(
      (await this.actors.listAll(orgId))
        .filter((actor) => actor.status === 'active')
        .map((actor) => actor.id),
    );
    const candidate = [...remaining]
      .filter((row) => active.has(row.actorId))
      .sort((left, right) => left.joinedAt.localeCompare(right.joinedAt))[0];
    if (candidate !== undefined) {
      await this.members.setRole(orgId, threadId, candidate.actorId, 'owner');
    }
  }
}
