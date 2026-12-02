import { Injectable } from '@harnesys/brix';
import type { AddThreadAgentBody, ThreadSummary } from '@harnesys/contracts';
import { AgentNotFoundException } from '../../domain/agent/agent.error.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { isMultiAgentThreadKind } from '../../domain/thread/thread.ts';
import { ThreadAgentRepositoryPort } from '../../domain/thread/thread-agent-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { membersOf, participantsOf, toThreadSummary } from './thread.helpers.ts';

export interface AddThreadAgentRequest {
  orgId: string;
  threadId: string;
  body: AddThreadAgentBody;
}

@Injectable()
export class AddThreadAgentUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly threadAgents: ThreadAgentRepositoryPort,
    private readonly participants: ThreadParticipantRepositoryPort,
    private readonly agents: AgentRegistryPort,
  ) {}

  async execute(request: AddThreadAgentRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (!isMultiAgentThreadKind(thread.kind)) {
      throw new ThreadValidationException(
        `thread ${thread.id} is a personal ${thread.kind} thread with exactly one agent; create a group thread to run several agents`,
      );
    }
    if (!(await this.agents.findById(request.orgId, request.body.agentId))) {
      throw new AgentNotFoundException(request.body.agentId);
    }
    await this.threadAgents.ensure(request.orgId, thread.id, request.body.agentId);
    if (!thread.autoReplyAgentId) {
      await this.threads.patch(request.orgId, thread.id, {
        autoReplyAgentId: request.body.agentId,
      });
    }
    const deps = {
      threadAgents: this.threadAgents,
      participants: this.participants,
      agents: this.agents,
    };
    const members = await membersOf(deps, request.orgId, thread.id);
    return toThreadSummary({
      thread: (await this.threads.findById(request.orgId, thread.id)) ?? thread,
      members,
      participants: await participantsOf(deps, request.orgId, thread.id),
      active: (await this.threads.findActiveRun(request.orgId, thread.id)) ?? null,
      bindingLocked: await this.threads.threadHasRuns(request.orgId, thread.id),
    });
  }
}
