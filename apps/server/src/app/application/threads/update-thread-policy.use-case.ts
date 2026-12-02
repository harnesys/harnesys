import { Injectable } from '@harnesys/brix';
import type { ThreadSummary, UpdateThreadPolicyBody } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { ThreadAgentRepositoryPort } from '../../domain/thread/thread-agent-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import type { ThreadContextFile, ThreadPolicy } from '../../domain/thread/thread-policy.ts';
import { normalizeContextFiles } from '../../domain/thread/thread-policy.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { membersOf, participantsOf, toThreadSummary } from './thread.helpers.ts';

export interface UpdateThreadPolicyRequest {
  orgId: string;
  threadId: string;
  body: UpdateThreadPolicyBody;
}

function applyContextFiles(
  policy: ThreadPolicy,
  contextFiles: readonly ThreadContextFile[] | null | undefined,
): void {
  if (contextFiles === undefined) {
    return;
  }
  if (contextFiles === null) {
    delete policy.contextFiles;
    return;
  }
  const normalized = normalizeContextFiles(contextFiles);
  if (normalized.invalid) {
    throw new ThreadValidationException(
      `invalid context file "${normalized.invalid.path}": ${normalized.invalid.reason}`,
    );
  }
  policy.contextFiles = normalized.entries;
}

function applyPolicyUpdate(current: ThreadPolicy, body: UpdateThreadPolicyBody): ThreadPolicy {
  const policy: ThreadPolicy = { ...current, version: 2 };
  if (body.mentionGating !== undefined) {
    policy.mentionGating = body.mentionGating;
  }
  if (body.responderMode !== undefined) {
    policy.responderMode = body.responderMode;
  }
  if (body.historyMode !== undefined) {
    policy.historyMode = body.historyMode;
  }
  if (body.historyLast !== undefined) {
    if (body.historyLast === null) {
      delete policy.historyLast;
    } else {
      policy.historyLast = body.historyLast;
    }
  }
  if (body.historyFromRunId !== undefined) {
    if (body.historyFromRunId === null) {
      delete policy.historyFromRunId;
    } else {
      policy.historyFromRunId = body.historyFromRunId;
    }
  }
  if (body.historyFromSeq !== undefined) {
    if (body.historyFromSeq === null) {
      delete policy.historyFromSeq;
    } else {
      policy.historyFromSeq = body.historyFromSeq;
    }
  }
  applyContextFiles(policy, body.contextFiles);
  return policy;
}

@Injectable()
export class UpdateThreadPolicyUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly threadAgents: ThreadAgentRepositoryPort,
    private readonly participants: ThreadParticipantRepositoryPort,
    private readonly agents: AgentRegistryPort,
  ) {}

  async execute(request: UpdateThreadPolicyRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const { autoReplyAgentId } = request.body;
    if (autoReplyAgentId) {
      const member = (await this.threadAgents.listByThread(request.orgId, thread.id)).some(
        (row) => row.agentId === autoReplyAgentId,
      );
      if (!member) {
        throw new ThreadValidationException('auto-reply agent must be a thread member');
      }
    }
    const policy = applyPolicyUpdate(thread.policy, request.body);
    const updated = await this.threads.patch(request.orgId, thread.id, {
      ...(autoReplyAgentId !== undefined ? { autoReplyAgentId } : {}),
      policy,
    });
    const deps = {
      threadAgents: this.threadAgents,
      participants: this.participants,
      agents: this.agents,
    };
    return toThreadSummary({
      thread: updated,
      members: await membersOf(deps, request.orgId, thread.id),
      participants: await participantsOf(deps, request.orgId, thread.id),
      active: (await this.threads.findActiveRun(request.orgId, thread.id)) ?? null,
      bindingLocked: await this.threads.threadHasRuns(request.orgId, thread.id),
    });
  }
}
