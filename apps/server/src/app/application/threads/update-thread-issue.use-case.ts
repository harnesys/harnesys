import { Injectable } from '@harnesys/brix';
import type { ThreadKind, ThreadSummary, UpdateThreadIssueBody } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface UpdateThreadIssueRequest {
  orgId: string;
  threadId: string;
  body: UpdateThreadIssueBody;
  principal?: Principal;
}

@Injectable()
export class UpdateThreadIssueUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly issues: IssueRepositoryPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly access: ThreadAccessService,
    private readonly notifier: ThreadBroadcastNotifier,
    private readonly audience: ThreadAudienceResolver,
  ) {}

  async execute(request: UpdateThreadIssueRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertWrite(request.orgId, thread, request.principal);
    }
    const updated =
      request.body.issueId === null
        ? await this.threads.patch(request.orgId, thread.id, {
            issueId: null,
            ...(thread.kind === 'issue' ? { kind: 'chat' } : {}),
          })
        : await this.bindIssue(request.orgId, thread.id, request.body.issueId, thread.kind);
    this.audience.invalidate(request.orgId, thread.id);
    const summary = await this.assembler.execute({
      orgId: request.orgId,
      thread: updated,
    });
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }

  private async bindIssue(
    orgId: string,
    threadId: string,
    issueId: string,
    kind: ThreadKind,
  ): Promise<ThreadRecord> {
    if (!(await this.issues.findById(orgId, issueId))) {
      throw new IssueNotFoundException(issueId);
    }
    if (kind !== 'issue' && kind !== 'chat') {
      throw new ThreadValidationException(`a ${kind} thread cannot be bound to an issue`);
    }
    return await this.threads.patch(orgId, threadId, { issueId, kind: 'issue' });
  }
}
