import { Injectable, Logger } from '@harnesys/brix';
import type { WorkspaceRef } from '@harnesys/contracts';
import { type ThreadEventField, threadEventText } from '@harnesys/studio-shared';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { retryDelayForOutcome } from '../../domain/issue/dispatch-decision.ts';
import { IssueAssignedToHumanException } from '../../domain/issue/issue.error.ts';
import type {
  IssueFireOutcome,
  IssueFireTrailEntry,
  IssuePatch,
  IssueRecord,
} from '../../domain/issue/issue.ts';
import { appendFireTrail } from '../../domain/issue/issue.ts';
import { IssueAttachmentRepositoryPort } from '../../domain/issue/issue-attachment-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { issueExecutionCorrelationId } from '../../domain/issue/issue-execution.ts';
import type { IssueFireRequest, IssueFireResult } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { RunConflictException } from '../../domain/thread/thread.error.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { requireRunAccepted } from '../threads/run-accepted.ts';
import { mechanicalRunStart } from '../threads/run-attribution.ts';
import { SendThreadRunUseCase } from '../threads/send-thread-run.use-case.ts';
import { ThreadBroadcastNotifier } from '../threads/thread-broadcast.notifier.ts';
import { ensureIssueThread } from './fire-issue-thread.ts';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function workspaceRefs(request: IssueFireRequest): { workspaceRef?: WorkspaceRef } {
  if (request.sourceId === undefined) {
    return {};
  }
  const subpath =
    request.workspaceSubpath === undefined ? {} : { subpath: request.workspaceSubpath };
  return request.worktreeId === undefined
    ? { workspaceRef: { kind: 'source', sourceId: request.sourceId, ...subpath } }
    : {
        workspaceRef: {
          kind: 'worktree',
          sourceId: request.sourceId,
          worktreeId: request.worktreeId,
          ...subpath,
        },
      };
}

@Injectable()
export class FireIssueUseCase {
  private readonly log: Logger;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly attachments: IssueAttachmentRepositoryPort,
    private readonly sources: SourceRegistryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly events: IssueEventsPort,
    private readonly threadEvents: ThreadEventsPort,
    private readonly sendThreadRun: SendThreadRunUseCase,
    private readonly transactions: OrgTransactionPort,
    private readonly notifier: ThreadBroadcastNotifier,
    logger: Logger,
  ) {
    this.log = logger.child('fire-issue');
  }

  async execute(request: IssueFireRequest): Promise<IssueFireResult> {
    const issue = await this.issues.findById(request.orgId, request.issueId);
    if (!issue) {
      return { outcome: 'failed', error: `issue not found: ${request.issueId}` };
    }
    if (issue.assignee?.kind === 'user') {
      throw new IssueAssignedToHumanException(issue.id);
    }
    try {
      return await this.fireIssue(request, issue);
    } catch (error) {
      return await this.recordFireFailure(request, issue, error);
    }
  }

  private async fireIssue(request: IssueFireRequest, issue: IssueRecord): Promise<IssueFireResult> {
    const board = await this.boards.findById(request.orgId, issue.boardId);
    const thread = await ensureIssueThread(
      {
        threads: this.threads,
        members: this.threadMembers,
        actors: this.actors,
        transactions: this.transactions,
        notifier: this.notifier,
      },
      {
        orgId: request.orgId,
        issueId: issue.id,
        agentId: request.agentId,
        title: issue.title,
      },
    );
    const sourceRefs = await this.sourceRefs(request.orgId, issue.id);
    const labels = await this.labelTitles(request.orgId, issue.labels);
    const fields: ThreadEventField[] = [
      { label: 'priority', value: String(issue.priority) },
      { label: 'type', value: issue.type },
    ];
    const body = [
      this.descriptionWithSources(issue.description, sourceRefs),
      labels.length > 0 ? `labels: ${labels.join(', ')}` : '',
    ]
      .filter((part) => part.trim() !== '')
      .join('\n\n');
    const accepted = requireRunAccepted(
      await this.sendThreadRun.execute({
        orgId: request.orgId,
        threadId: thread.id,
        body: {
          text: threadEventText({
            kind: 'issue',
            code: issue.id,
            status: issue.statusKey,
            badge: request.reason,
            ...(board ? { source: board.name } : {}),
            at: new Date().toISOString(),
            title: issue.title,
            fields,
            body,
          }),
          correlationId:
            request.correlationId ??
            issueExecutionCorrelationId(request.issueId, issue.statusKey, request.agentId),
          ...workspaceRefs(request),
        },
        issueRuleProfileId: request.issueRuleProfileId ?? null,
        priority: issue.priority,
        attribution: mechanicalRunStart(request.ownerUserId ?? null),
        trigger: { kind: 'issue', id: issue.id },
        ...(request.branch ? { branch: request.branch } : {}),
      }),
    );
    await this.runBookkeeping(
      request.orgId,
      { threadId: thread.id, runId: accepted.runId },
      'issue fire bookkeeping failed after run acceptance',
      async () => {
        await this.threads.touch(request.orgId, thread.id);
        await this.clearThreadLaunchError(request.orgId, thread.id, accepted.runId);
        await this.recordTrail(request.orgId, issue, request, 'fired');
      },
    );
    if (request.matchedLabelId) {
      this.log.info(
        {
          orgId: request.orgId,
          issueId: issue.id,
          agentId: request.agentId,
          matchedLabelId: request.matchedLabelId,
        },
        'issue fire matched rule label',
      );
    }
    return { outcome: 'fired', runId: accepted.runId };
  }

  private async recordFireFailure(
    request: IssueFireRequest,
    issue: IssueRecord,
    error: unknown,
  ): Promise<IssueFireResult> {
    if (error instanceof RunConflictException) {
      this.log.info(
        { orgId: request.orgId, issueId: issue.id, agentId: request.agentId },
        'issue thread busy, run skipped',
      );
      await this.runBookkeeping(
        request.orgId,
        { issueId: issue.id, agentId: request.agentId },
        'issue fire thread-busy bookkeeping failed',
        async () => {
          await this.recordTrail(request.orgId, issue, request, 'thread-busy');
        },
      );
      return { outcome: 'thread-busy' };
    }
    this.log.warn(
      {
        orgId: request.orgId,
        issueId: issue.id,
        agentId: request.agentId,
        err: errorMessage(error),
      },
      'issue fire failed',
    );
    const message = errorMessage(error);
    await this.runBookkeeping(
      request.orgId,
      { issueId: issue.id, agentId: request.agentId },
      'issue fire failure bookkeeping failed',
      async () => {
        await this.recordThreadLaunchError(request.orgId, issue.id, request.agentId, message);
        await this.recordTrail(request.orgId, issue, request, 'failed', message);
      },
    );
    return { outcome: 'failed', error: message };
  }

  private async runBookkeeping(
    orgId: string,
    fields: Record<string, unknown>,
    message: string,
    work: () => Promise<void>,
  ): Promise<void> {
    try {
      await this.transactions.runInTransaction(orgId, work);
    } catch (error) {
      this.log.warn({ orgId, ...fields, err: errorMessage(error) }, message);
    }
  }

  private async sourceRefs(
    orgId: string,
    issueId: string,
  ): Promise<Array<{ name: string; relativePath: string }>> {
    const refs: Array<{ name: string; relativePath: string }> = [];
    for (const row of await this.attachments.listByIssue(orgId, issueId)) {
      if (row.kind !== 'source' || !row.sourceId || !row.sourcePath) {
        continue;
      }
      const source = await this.sources.findById(orgId, row.sourceId);
      refs.push({ name: source?.name ?? 'Unavailable', relativePath: row.sourcePath });
    }
    return refs;
  }

  private descriptionWithSources(
    description: string,
    refs: Array<{ name: string; relativePath: string }>,
  ): string {
    if (refs.length === 0) {
      return description;
    }
    const lines = refs.map((ref) => `- ${ref.name}: ${ref.relativePath}`);
    const duplicateNames = new Set(
      refs
        .filter((ref, index) => refs.findIndex((other) => other.name === ref.name) !== index)
        .map((ref) => ref.name),
    );
    const hint =
      duplicateNames.size > 0
        ? "\nSome attachments share a source name; use issue_get for each attachment's absolute path."
        : '';
    const block = `Source attachments:\n${lines.join('\n')}${hint}`;
    return description.trim() ? `${description.trim()}\n\n${block}` : block;
  }

  private async recordTrail(
    orgId: string,
    issue: IssueRecord,
    request: IssueFireRequest,
    outcome: IssueFireOutcome,
    error?: string,
  ): Promise<void> {
    const now = new Date().toISOString();
    const delay = retryDelayForOutcome(outcome);
    const retryAt = delay === null ? null : new Date(Date.now() + delay).toISOString();
    const entry: IssueFireTrailEntry = {
      agentId: request.agentId,
      statusKey: issue.statusKey,
      ...(request.ruleId ? { ruleId: request.ruleId } : {}),
      reason: request.reason,
      outcome,
      ...(error ? { error } : {}),
      ...(retryAt !== null ? { retryAt } : {}),
      at: now,
    };
    const previous = (await this.issues.findById(orgId, issue.id))?.fireTrail ?? [];
    const patch: IssuePatch = { fireTrail: appendFireTrail(previous, entry), updatedAt: now };
    if (outcome === 'fired') {
      patch.retryAt = null;
      patch.blockedReason = null;
    }
    if (retryAt !== null) {
      patch.retryAt = retryAt;
    }
    const updated = await this.issues.update(orgId, issue.id, patch);
    this.transactions.afterCommit(orgId, () => {
      this.events.emit(orgId, { type: 'issue', issue: updated });
    });
  }

  private async recordThreadLaunchError(
    orgId: string,
    issueId: string,
    agentId: string,
    message: string,
  ): Promise<void> {
    const thread = await this.threads.findByIssueAndAgent(orgId, issueId, agentId);
    if (!thread) {
      return;
    }
    const at = new Date().toISOString();
    const runId = `launch:${issueId}:${at}`;
    await this.threads.patch(orgId, thread.id, {
      metadata: { ...thread.metadata, lastError: { runId, message, at } },
    });
    await this.threads.touch(orgId, thread.id);
    this.transactions.afterCommit(orgId, () => {
      this.threadEvents.emit(orgId, { type: 'failed', threadId: thread.id, runId, message, at });
    });
  }

  private async clearThreadLaunchError(
    orgId: string,
    threadId: string,
    runId: string,
  ): Promise<void> {
    const thread = await this.threads.findById(orgId, threadId);
    if (!thread || thread.metadata.lastError === undefined) {
      return;
    }
    const { lastError: _dropped, ...metadata } = thread.metadata;
    await this.threads.patch(orgId, threadId, { metadata });
    this.transactions.afterCommit(orgId, () => {
      this.threadEvents.emit(orgId, { type: 'cleared', threadId, runId });
    });
  }

  private async labelTitles(orgId: string, labelIds: string[]): Promise<string[]> {
    const titles: string[] = [];
    for (const labelId of labelIds) {
      const label = await this.labels.findById(orgId, labelId);
      titles.push(label?.title ?? labelId);
    }
    return titles;
  }
}
