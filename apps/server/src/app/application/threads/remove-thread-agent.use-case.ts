import { Injectable } from '@harnesys/brix';
import type { ThreadSummary } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { agentMembersOf } from '../../domain/thread/thread-roster.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { loadThreadRoster } from './thread-roster.helpers.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface RemoveThreadAgentRequest {
  orgId: string;
  threadId: string;
  agentId: string;
  principal?: Principal;
}

@Injectable()
export class RemoveThreadAgentUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly access: ThreadAccessService,
    private readonly audience: ThreadAudienceResolver,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: RemoveThreadAgentRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertManage(request.orgId, thread, request.principal);
    }
    const actor = await this.actors.findByRef(request.orgId, 'agent', request.agentId);
    if (actor === null) {
      throw new ThreadNotFoundException(`${thread.id}:${request.agentId}`);
    }
    const roster = await loadThreadRoster(
      { members: this.members, actors: this.actors },
      request.orgId,
      thread.id,
    );
    const agents = agentMembersOf(roster);
    if (!agents.some((member) => member.agentId === request.agentId)) {
      throw new ThreadNotFoundException(`${thread.id}:${request.agentId}`);
    }
    const remaining = agents.filter((member) => member.agentId !== request.agentId);
    if (thread.kind !== 'group') {
      throw new ThreadValidationException(
        `a ${thread.kind} thread has exactly one runtime agent; delete the thread or use thread members for a group`,
      );
    }
    if (remaining.length === 0) {
      throw new ThreadValidationException(
        'a thread must keep at least one agent; delete the thread instead',
      );
    }
    if (thread.autoReplyAgentId === request.agentId) {
      await this.threads.patch(request.orgId, thread.id, {
        autoReplyAgentId: remaining[0]?.agentId ?? null,
      });
    }
    await this.members.remove(request.orgId, thread.id, actor.id);
    this.audience.invalidate(request.orgId, thread.id);
    const summary = await this.assembler.execute({
      orgId: request.orgId,
      thread: (await this.threads.findById(request.orgId, thread.id)) ?? thread,
    });
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }
}
