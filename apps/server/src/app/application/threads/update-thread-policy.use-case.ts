import { Injectable } from '@harnesys/brix';
import type { ThreadSummary, UpdateThreadPolicyBody } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import type { ThreadContextFile, ThreadPolicy } from '../../domain/thread/thread-policy.ts';
import { normalizeContextFiles } from '../../domain/thread/thread-policy.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { agentMembersOf } from '../../domain/thread/thread-roster.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { loadThreadRoster } from './thread-roster.helpers.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface UpdateThreadPolicyRequest {
  orgId: string;
  threadId: string;
  body: UpdateThreadPolicyBody;
  principal?: Principal;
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
  applyMessageFeedback(policy, body.messageFeedback);
  return policy;
}

function applyMessageFeedback(policy: ThreadPolicy, messageFeedback: boolean | undefined): void {
  if (messageFeedback !== undefined) {
    policy.messageFeedback = messageFeedback;
  }
}

@Injectable()
export class UpdateThreadPolicyUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly access: ThreadAccessService,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: UpdateThreadPolicyRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertWrite(request.orgId, thread, request.principal);
    }
    const { autoReplyAgentId } = request.body;
    if (autoReplyAgentId) {
      const member = agentMembersOf(
        await loadThreadRoster(
          { members: this.members, actors: this.actors },
          request.orgId,
          thread.id,
        ),
      ).some((row) => row.agentId === autoReplyAgentId);
      if (!member) {
        throw new ThreadValidationException('auto-reply agent must be a thread member');
      }
    }
    const policy = applyPolicyUpdate(thread.policy, request.body);
    const _updated = await this.threads.patch(request.orgId, thread.id, {
      ...(autoReplyAgentId !== undefined ? { autoReplyAgentId } : {}),
      policy,
    });
    const summary = await this.assembler.execute({
      orgId: request.orgId,
      thread: (await this.threads.findById(request.orgId, thread.id)) ?? thread,
    });
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }
}
