import { Injectable } from '@harnesys/brix';
import type { IssuePublic } from '@harnesys/contracts';
import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadBroadcastNotifier } from '../threads/thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from '../threads/thread-summary.assembler.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { IssuePublicService } from './issue-public.service.ts';

export interface SetIssueArchiveRequest {
  orgId: string;
  issueId: string;
  archived: boolean;
}

interface ArchiveCascadeContext {
  orgId: string;
  archived: boolean;
  now: string;
  visited: Set<string>;
  latestById: Map<string, IssueRecord>;
}

@Injectable()
export class SetIssueArchiveUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly publics: IssuePublicService,
    private readonly threads: ThreadRepositoryPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly notifier: ThreadBroadcastNotifier,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
  ) {}

  async execute(request: SetIssueArchiveRequest): Promise<{ issue: IssuePublic }> {
    const issue = await this.issues.findById(request.orgId, request.issueId);
    if (!issue) {
      throw new IssueNotFoundException(request.issueId);
    }
    const now = new Date().toISOString();
    const context: ArchiveCascadeContext = {
      orgId: request.orgId,
      archived: request.archived,
      now,
      visited: new Set<string>(),
      latestById: new Map<string, IssueRecord>(),
    };
    await this.cascade(context, issue);
    const latest =
      context.latestById.get(issue.id) ??
      (await this.issues.findById(request.orgId, issue.id)) ??
      issue;
    return { issue: await this.publics.one(request.orgId, latest) };
  }

  private async cascade(context: ArchiveCascadeContext, issue: IssueRecord): Promise<void> {
    if (context.visited.has(issue.id)) {
      return;
    }
    context.visited.add(issue.id);
    const { orgId, archived, now } = context;
    const updated = await this.issues.update(orgId, issue.id, {
      archivedAt: archived ? (issue.archivedAt ?? now) : null,
      updatedAt: now,
    });
    if (archived) {
      await this.scripts?.cancelForIssue(orgId, issue.id, {
        reason: 'issue archived',
        discard: true,
      });
      await this.workflows?.cancelForIssue(orgId, issue.id, {
        reason: 'issue archived',
        discard: true,
      });
    }
    const latest = (await this.issues.findById(orgId, issue.id)) ?? updated;
    context.latestById.set(issue.id, latest);
    this.events.emit(orgId, { type: 'issue', issue: latest });
    await this.setLinkedThreadsArchived(orgId, issue.id, archived, now);
    const children = await this.issues.listChildren(orgId, issue.id);
    for (const child of children) {
      await this.cascade(context, child);
    }
  }

  private async setLinkedThreadsArchived(
    orgId: string,
    issueId: string,
    archived: boolean,
    now: string,
  ): Promise<void> {
    const threads = await this.threads.listByIssue(orgId, issueId);
    for (const thread of threads) {
      const current = thread.archivedAt ?? null;
      const next = archived ? (current ?? now) : null;
      if (current === next) {
        continue;
      }
      const updated = await this.threads.patch(orgId, thread.id, { archivedAt: next });
      const summary = await this.assembler.execute({ orgId, thread: updated });
      await this.notifier.publishSummary(orgId, summary);
    }
  }
}
