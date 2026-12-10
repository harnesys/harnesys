import { Injectable } from '@harnesys/brix';
import type { AddThreadAgentBody, ThreadSummary } from '@harnesys/contracts';
import { AgentNotFoundException } from '../../domain/agent/agent.error.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { isMultiAgentThreadKind } from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface AddThreadAgentRequest {
  orgId: string;
  threadId: string;
  body: AddThreadAgentBody;
  principal?: Principal;
}

@Injectable()
export class AddThreadAgentUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly actorDirectory: ActorDirectory,
    private readonly agents: AgentRegistryPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly access: ThreadAccessService,
    private readonly audience: ThreadAudienceResolver,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: AddThreadAgentRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertManage(request.orgId, thread, request.principal);
    }
    if (!isMultiAgentThreadKind(thread.kind)) {
      throw new ThreadValidationException(
        `thread ${thread.id} is a personal ${thread.kind} thread with exactly one agent; create a group thread to run several agents`,
      );
    }
    if (!(await this.agents.findById(request.orgId, request.body.agentId))) {
      throw new AgentNotFoundException(request.body.agentId);
    }
    const actor = await this.actorDirectory.ensureAgentActor(request.orgId, request.body.agentId);
    if (actor === null) {
      throw new AgentNotFoundException(request.body.agentId);
    }
    await this.members.ensure({
      orgId: request.orgId,
      threadId: thread.id,
      actorId: actor.id,
      role: 'member',
      joinedAt: new Date().toISOString(),
    });
    if (!thread.autoReplyAgentId) {
      await this.threads.patch(request.orgId, thread.id, {
        autoReplyAgentId: request.body.agentId,
      });
    }
    this.audience.invalidate(request.orgId, thread.id);
    const summary = await this.assembler.execute({
      orgId: request.orgId,
      thread: (await this.threads.findById(request.orgId, thread.id)) ?? thread,
    });
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }
}
